import { createHash } from "crypto";
import { mkdir, readFile, writeFile, stat } from "fs/promises";
import { dirname, join } from "path";

export type SpecMeta = {
  url: string;
  etag?: string;
  lastModified?: string;
  sha256?: string;
  size?: number;
  downloadedAt?: string;
};

export type LoadSpecOptions = {
  url?: string;
  cacheDir?: string;
  forceRefresh?: boolean;
  overridePath?: string;
  fetchFn?: typeof fetch;
  cacheOnly?: boolean;
};

export type SpecResult = {
  spec: unknown;
  path: string;
  fromCache: boolean;
  hash?: string;
  meta?: SpecMeta;
};

const DEFAULT_SPEC_URL =
  "https://www.asaas.com/openApi/document?version=3&languageCode=en-US";
const DEFAULT_CACHE_DIR = "cache";
const SPEC_FILENAME = "asaas-openapi.json";
const META_FILENAME = "asaas-openapi.meta.json";
const truthy = new Set(["1", "true", "yes", "on"]);

const toSha256 = async (buffer: Buffer): Promise<string> =>
  createHash("sha256").update(buffer).digest("hex");

const readIfExists = async <T>(
  path: string,
): Promise<{ parsed: T; raw: string } | undefined> => {
  try {
    const raw = await readFile(path, "utf-8");
    return { parsed: JSON.parse(raw) as T, raw };
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw err;
  }
};

const fileExists = async (path: string): Promise<boolean> => {
  try {
    await stat(path);
    return true;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
};

export const loadSpec = async (
  options: LoadSpecOptions = {},
): Promise<SpecResult> => {
  const fetchImpl = options.fetchFn ?? fetch;
  const overridePath = options.overridePath ?? process.env.ASAAS_SPEC_PATH;
  const cacheOnly =
    options.cacheOnly ??
    truthy.has(String(process.env.ASAAS_SPEC_CACHE_ONLY ?? "").toLowerCase());

  if (overridePath) {
    const override = await readIfExists<unknown>(overridePath);
    if (!override) {
      throw new Error(
        `Override spec not found at ${overridePath}. Set ASAAS_SPEC_PATH correctly.`,
      );
    }
    const hash = await toSha256(Buffer.from(override.raw));
    return {
      spec: override.parsed,
      path: overridePath,
      fromCache: true,
      hash,
    };
  }

  const url = options.url ?? DEFAULT_SPEC_URL;
  const cacheDir = options.cacheDir ?? DEFAULT_CACHE_DIR;
  const specPath = join(cacheDir, SPEC_FILENAME);
  const metaPath = join(cacheDir, META_FILENAME);

  await mkdir(cacheDir, { recursive: true });

  const cached = await readIfExists<unknown>(specPath);
  const cachedMeta = await readIfExists<SpecMeta>(metaPath);

  if (cacheOnly) {
    if (cached) {
      const hash = await toSha256(Buffer.from(cached.raw));
      return {
        spec: cached.parsed,
        path: specPath,
        fromCache: true,
        hash,
        meta: cachedMeta?.parsed,
      };
    }
    throw new Error(
      `Cache-only mode enabled (ASAAS_SPEC_CACHE_ONLY=true) but cache not found at ${specPath}`,
    );
  }

  const headers: Record<string, string> = { accept: "application/json" };
  if (!options.forceRefresh && cachedMeta?.parsed.etag) {
    headers["If-None-Match"] = cachedMeta.parsed.etag;
  }
  if (!options.forceRefresh && cachedMeta?.parsed.lastModified) {
    headers["If-Modified-Since"] = cachedMeta.parsed.lastModified;
  }

  try {
    // Fast-path HEAD to avoid downloading the spec when unchanged.
    if (cached && !options.forceRefresh) {
      try {
        const head = await fetchImpl(url, { method: "HEAD", headers });
        if (head.status === 304) {
          const hash = await toSha256(Buffer.from(cached.raw));
          return {
            spec: cached.parsed,
            path: specPath,
            fromCache: true,
            hash,
            meta: cachedMeta?.parsed,
          };
        }
        if (head.ok) {
          const etag = head.headers.get("etag");
          const lastModified = head.headers.get("last-modified");
          if (
            etag &&
            cachedMeta?.parsed.etag === etag
          ) {
            const hash = await toSha256(Buffer.from(cached.raw));
            return {
              spec: cached.parsed,
              path: specPath,
              fromCache: true,
              hash,
              meta: cachedMeta?.parsed,
            };
          }
          if (
            lastModified &&
            cachedMeta?.parsed.lastModified === lastModified
          ) {
            const hash = await toSha256(Buffer.from(cached.raw));
            return {
              spec: cached.parsed,
              path: specPath,
              fromCache: true,
              hash,
              meta: cachedMeta?.parsed,
            };
          }
        }
      } catch (_headErr) {
        // Fall back to GET below.
      }
    }

    const response = await fetchImpl(url, { method: "GET", headers });

    if (response.status === 304 && cached) {
      const hash = await toSha256(Buffer.from(cached.raw));
      return {
        spec: cached.parsed,
        path: specPath,
        fromCache: true,
        hash,
        meta: cachedMeta?.parsed,
      };
    }

    if (!response.ok) {
      if (cached) {
        const hash = await toSha256(Buffer.from(cached.raw));
        return {
          spec: cached.parsed,
          path: specPath,
          fromCache: true,
          hash,
          meta: cachedMeta?.parsed,
        };
      }
      throw new Error(`Failed to download spec: ${response.status}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const text = buffer.toString("utf-8");
    const parsed = JSON.parse(text);
    const hash = await toSha256(buffer);
    const nextMeta: SpecMeta = {
      url,
      etag: response.headers.get("etag") ?? undefined,
      lastModified: response.headers.get("last-modified") ?? undefined,
      sha256: hash,
      size: buffer.byteLength,
      downloadedAt: new Date().toISOString(),
    };
    await mkdir(dirname(specPath), { recursive: true });
    await writeFile(specPath, text, "utf-8");
    await writeFile(metaPath, JSON.stringify(nextMeta, null, 2), "utf-8");
    return {
      spec: parsed,
      path: specPath,
      fromCache: false,
      hash,
      meta: nextMeta,
    };
  } catch (err: unknown) {
    if (cached) {
      const hash = await toSha256(Buffer.from(cached.raw));
      return {
        spec: cached.parsed,
        path: specPath,
        fromCache: true,
        hash,
        meta: cachedMeta?.parsed,
      };
    }
    throw err;
  }
};

export const DEFAULTS = {
  url: DEFAULT_SPEC_URL,
  cacheDir: DEFAULT_CACHE_DIR,
  specFilename: SPEC_FILENAME,
  metaFilename: META_FILENAME,
};
