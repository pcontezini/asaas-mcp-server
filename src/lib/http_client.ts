import { type AppConfig } from "./config.js";

export type RateLimitInfo = {
  limit?: number;
  remaining?: number;
  reset?: number;
};

export type HttpResponse<T = unknown> = {
  status: number;
  data: T;
  headers: Record<string, string>;
  rateLimit?: RateLimitInfo;
  rawBody: string;
};

export type HttpRequestOptions = {
  method: string;
  path?: string;
  url?: string;
  params?: Record<string, unknown>;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  accessToken?: string;
};

export class HttpError extends Error {
  status: number;
  data: unknown;
  headers: Record<string, string>;
  rateLimit?: RateLimitInfo;

  constructor(
    message: string,
    status: number,
    data: unknown,
    headers: Record<string, string>,
    rateLimit?: RateLimitInfo,
  ) {
    super(message);
    this.status = status;
    this.data = data;
    this.headers = headers;
    this.rateLimit = rateLimit;
  }
}

const toPlainHeaders = (headers: Headers): Record<string, string> => {
  const result: Record<string, string> = {};
  headers.forEach((value, key) => {
    result[key.toLowerCase()] = value;
  });
  return result;
};

const parseRateLimit = (headers: Headers): RateLimitInfo | undefined => {
  const limit = headers.get("ratelimit-limit");
  const remaining = headers.get("ratelimit-remaining");
  const reset = headers.get("ratelimit-reset");
  if (!limit && !remaining && !reset) return undefined;
  return {
    limit: limit ? Number.parseInt(limit, 10) : undefined,
    remaining: remaining ? Number.parseInt(remaining, 10) : undefined,
    reset: reset ? Number.parseInt(reset, 10) : undefined,
  };
};

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const buildQueryString = (params: Record<string, unknown>): string => {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) {
      value.forEach((item) => searchParams.append(key, String(item)));
    } else {
      searchParams.append(key, String(value));
    }
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : "";
};

export class HttpClient {
  private readonly config: AppConfig;
  private readonly fetchFn: typeof fetch;

  constructor(config: AppConfig, fetchImpl: typeof fetch = fetch) {
    this.config = config;
    this.fetchFn = fetchImpl;
  }

  private buildUrl(path?: string, params?: Record<string, unknown>, url?: string): string {
    if (url) {
      return params ? `${url}${buildQueryString(params)}` : url;
    }
    const base = this.config.baseUrl.replace(/\/$/, "");
    const cleanPath = (path ?? "").replace(/^\/?/, "/");
    const query = params ? buildQueryString(params) : "";
    return `${base}${cleanPath}${query}`;
  }

  private buildHeaders(
    custom?: Record<string, string>,
    accessToken?: string,
    hasBody?: boolean,
  ): Headers {
    const headers = new Headers(custom);
    headers.set("accept", "application/json");
    headers.set("user-agent", this.config.userAgent);
    const token = accessToken ?? this.config.apiKey;
    if (token) headers.set("access_token", token);
    if (hasBody && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    return headers;
  }

  private computeBackoff(attempt: number): number {
    const { backoffMs, maxBackoffMs } = this.config.retries;
    const backoff = Math.min(maxBackoffMs, backoffMs * 2 ** attempt);
    return backoff;
  }

  async request<T = unknown>(options: HttpRequestOptions): Promise<HttpResponse<T>> {
    const { method, path, url, params, body, headers, timeoutMs, accessToken } = options;
    const finalUrl = this.buildUrl(path, params, url);
    const hasBody = body !== undefined && body !== null;

    const maxAttempts = Math.max(0, this.config.retries.attempts);
    let attempt = 0;

    // eslint-disable-next-line no-constant-condition
    while (true) {
      const controller = new AbortController();
      const timeout = timeoutMs ?? this.config.timeoutMs;
      const timeoutId = setTimeout(() => controller.abort(), timeout);

      try {
        const response = await this.fetchFn(finalUrl, {
          method,
          headers: this.buildHeaders(headers, accessToken, hasBody),
          body: hasBody ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        const rateLimit = parseRateLimit(response.headers);
        const plainHeaders = toPlainHeaders(response.headers);
        const rawBody = await response.text();
        let parsed: unknown = rawBody;
        try {
          parsed = rawBody ? JSON.parse(rawBody) : rawBody;
        } catch (_err) {
          // leave as text
        }

        if (response.ok) {
          return {
            status: response.status,
            data: parsed as T,
            headers: plainHeaders,
            rateLimit,
            rawBody,
          };
        }

        if (response.status === 429 && attempt < maxAttempts) {
          const backoff = this.computeBackoff(attempt);
          attempt += 1;
          await delay(backoff);
          continue;
        }

        throw new HttpError(
          `HTTP ${response.status}`,
          response.status,
          parsed,
          plainHeaders,
          rateLimit,
        );
      } catch (err: unknown) {
        clearTimeout(timeoutId);

        // Retry on aborted due to timeout or network errors only if attempts remain
        const isAbortError =
          err instanceof DOMException && err.name === "AbortError";
        const isFetchError =
          err instanceof TypeError && (err.message.includes("fetch") || err.message.includes("network"));

        if ((isAbortError || isFetchError) && attempt < maxAttempts) {
          const backoff = this.computeBackoff(attempt);
          attempt += 1;
          await delay(backoff);
          continue;
        }

        throw err;
      }
    }
  }
}
