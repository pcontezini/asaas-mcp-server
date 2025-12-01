import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpClient, HttpError } from "../src/lib/http_client.js";
import type { AppConfig } from "../src/lib/config.js";

const baseConfig: AppConfig = {
  baseUrl: "https://api.test",
  apiKey: "token123",
  timeoutMs: 5000,
  retries: { attempts: 1, backoffMs: 10, maxBackoffMs: 20 },
  userAgent: "ua-test",
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("HttpClient", () => {
  it("sends headers and query params", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    const client = new HttpClient(baseConfig, fetchMock as unknown as typeof fetch);

    const res = await client.request<{ ok: boolean }>({
      method: "GET",
      path: "/v3/customers",
      params: { limit: 1 },
    });

    expect(res.data.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.test/v3/customers?limit=1");
    const headers = init.headers as Headers;
    expect(headers.get("access_token")).toBe("token123");
    expect(headers.get("user-agent")).toBe("ua-test");
  });

  it("retries on 429 and succeeds", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("{}", { status: 429, headers: { "content-type": "application/json" } }),
      )
      .mockResolvedValueOnce(
        new Response('{"ok":true}', {
          status: 200,
          headers: { "content-type": "application/json", "ratelimit-limit": "100" },
        }),
      );

    const client = new HttpClient(baseConfig, fetchMock as unknown as typeof fetch);
    const promise = client.request<{ ok: boolean }>({ method: "GET", path: "/v3/customers" });
    await vi.runAllTimersAsync();
    const res = await promise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.data.ok).toBe(true);
  });

  it("throws HttpError on non-2xx", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "bad" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        }),
      );
    const client = new HttpClient(baseConfig, fetchMock as unknown as typeof fetch);

    try {
      await client.request({ method: "POST", path: "/v3/customers", body: { name: "x" } });
    } catch (err) {
      const error = err as HttpError;
      expect(error.status).toBe(400);
      expect((error.data as Record<string, string>).error).toBe("bad");
      return;
    }

    throw new Error("Expected HttpError");
  });

  it("parses rate limit headers", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("{}", {
          status: 200,
          headers: {
            "content-type": "application/json",
            "ratelimit-limit": "100",
            "ratelimit-remaining": "99",
            "ratelimit-reset": "30",
          },
        }),
      );
    const client = new HttpClient(baseConfig, fetchMock as unknown as typeof fetch);

    const res = await client.request({ method: "GET", path: "/v3/customers" });
    expect(res.rateLimit).toEqual({ limit: 100, remaining: 99, reset: 30 });
  });
});
