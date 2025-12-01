import { describe, expect, it, vi, afterEach } from "vitest";
import { loadSpec, DEFAULTS, type SpecMeta } from "../src/lib/spec_manager.js";
import { mkdtempSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { writeFile, readFile } from "fs/promises";

const makeTmpDir = () => mkdtempSync(path.join(tmpdir(), "asaas-spec-"));

  afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.ASAAS_SPEC_PATH;
  delete process.env.ASAAS_SPEC_CACHE_ONLY;
});

const mockFetchResponse = (
  body: string,
  status = 200,
  headers: Record<string, string> = {},
) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: new Headers(headers),
  arrayBuffer: async () => Buffer.from(body),
});

describe("loadSpec", () => {
  it("loads from override path when ASAAS_SPEC_PATH is set", async () => {
    const dir = makeTmpDir();
    const filePath = path.join(dir, "override.json");
    await writeFile(filePath, JSON.stringify({ openapi: "3.0.0" }), "utf-8");
    process.env.ASAAS_SPEC_PATH = filePath;

    const result = await loadSpec({ cacheDir: dir, fetchFn: vi.fn() });
    expect(result.fromCache).toBe(true);
    expect(result.path).toBe(filePath);
    expect((result.spec as Record<string, unknown>).openapi).toBe("3.0.0");
    expect(result.hash).toBeDefined();
  });

  it("downloads and caches spec when no cache is present", async () => {
    const dir = makeTmpDir();
    const fakeSpec = JSON.stringify({ info: { title: "Asaas" }, openapi: "3.0.1" });

    const fetchMock = vi.fn().mockResolvedValueOnce(
      mockFetchResponse(fakeSpec, 200, {
        etag: '"abc123"',
        "last-modified": "Fri, 01 Nov 2024 12:00:00 GMT",
      }),
    );

    const result = await loadSpec({ cacheDir: dir, fetchFn: fetchMock });

    expect(result.fromCache).toBe(false);
    expect(result.meta?.etag).toBe('"abc123"');
    expect(result.meta?.lastModified).toBe("Fri, 01 Nov 2024 12:00:00 GMT");
    expect(result.hash).toBeDefined();

    const cached = JSON.parse(
      await readFile(path.join(dir, DEFAULTS.specFilename), "utf-8"),
    );
    expect(cached.info.title).toBe("Asaas");
  });

  it("uses cached spec on 304 Not Modified", async () => {
    const dir = makeTmpDir();
    const cachedSpec = { info: { title: "Cached" } };
    const cachePath = path.join(dir, DEFAULTS.specFilename);
    const metaPath = path.join(dir, DEFAULTS.metaFilename);
    const meta: SpecMeta = { url: "x", etag: '"etag1"', lastModified: "y" };
    await writeFile(cachePath, JSON.stringify(cachedSpec), "utf-8");
    await writeFile(metaPath, JSON.stringify(meta), "utf-8");

    const fetchMock = vi.fn().mockResolvedValueOnce(mockFetchResponse("", 304));

    const result = await loadSpec({ cacheDir: dir, fetchFn: fetchMock });

    expect(result.fromCache).toBe(true);
    expect((result.spec as Record<string, unknown>).info).toEqual({ title: "Cached" });
  });

  it("falls back to cache when download fails", async () => {
    const dir = makeTmpDir();
    const cachedSpec = { info: { title: "Fallback" } };
    const cachePath = path.join(dir, DEFAULTS.specFilename);
    await writeFile(cachePath, JSON.stringify(cachedSpec), "utf-8");

    const fetchMock = vi.fn().mockRejectedValueOnce(new Error("network down"));

    const result = await loadSpec({ cacheDir: dir, fetchFn: fetchMock });

    expect(result.fromCache).toBe(true);
    expect((result.spec as Record<string, unknown>).info).toEqual({ title: "Fallback" });
  });

  it("honors cacheOnly env flag", async () => {
    const dir = makeTmpDir();
    const cachePath = path.join(dir, DEFAULTS.specFilename);
    await writeFile(cachePath, JSON.stringify({ info: { title: "CacheOnly" } }), "utf-8");
    process.env.ASAAS_SPEC_CACHE_ONLY = "true";

    const result = await loadSpec({ cacheDir: dir, fetchFn: vi.fn() });
    expect(result.fromCache).toBe(true);
    expect((result.spec as Record<string, unknown>).info).toEqual({
      title: "CacheOnly",
    });
  });
});
