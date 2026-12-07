import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryStore, PUBLISHED_MANIFEST, dashboardFile, folderFile, writeJson } from "../src/index.js";

async function site() {
  const store = new MemoryStore();
  const files: Record<string, string> = {
    "site/index.html": "<html>app</html>", "site/assets/index-abc.js": "x".repeat(5000), "site/data/snapshots.json": JSON.stringify(Array(200_000).fill({ a: 1 })),
    "site/reports/index.html": "<h1>r</h1>", ".mcp/index.json": "{}",
  };
  for (const [p, c] of Object.entries(files)) await store.put(p, c);
  await writeJson(store, PUBLISHED_MANIFEST, Object.fromEntries(Object.keys(files).map((p, i) => [p, `${i}`.repeat(64)])));
  return store;
}
const req = (h: Record<string, string> = {}) => new Request("https://app/dashboard/", { headers: h });

describe("the dashboard from the store", () => {
  it("serves the app and its data (large files streamed), with an ETag", async () => {
    const store = await site();
    const index = await dashboardFile(store, "", req(), { maxAgeMs: 0 });
    expect(index.headers.get("content-type")).toMatch(/text\/html/);
    expect(await index.text()).toBe("<html>app</html>");
    const data = await dashboardFile(store, "data/snapshots.json", req({ "accept-encoding": "gzip, br" }), { maxAgeMs: 0 });
    expect(data.headers.get("content-encoding")).toBeNull(); // the platform compresses
    expect(data.body).toBeInstanceOf(ReadableStream);
    expect(JSON.parse(await data.text())).toHaveLength(200_000);
    expect(data.headers.get("cache-control")).toBe("private, no-cache");
    const again = await dashboardFile(store, "data/snapshots.json", req({ "if-none-match": data.headers.get("etag")! }), { maxAgeMs: 0 });
    expect(again.status).toBe(304);
    expect((await dashboardFile(store, "assets/index-abc.js", req(), { maxAgeMs: 0 })).headers.get("cache-control")).toMatch(/immutable/);
    expect(await (await dashboardFile(store, "reports/", req(), { maxAgeMs: 0 })).text()).toBe("<h1>r</h1>");
  });

  it("serves nothing outside the published site", async () => {
    const store = await site();
    for (const p of ["../.mcp/index.json", "data/../../config.json", "nope.json", "data//x", "a\\b"]) {
      expect((await dashboardFile(store, p, req(), { maxAgeMs: 0 })).status).toBe(404);
    }
    const empty = new MemoryStore();
    expect((await dashboardFile(empty, "", req(), { maxAgeMs: 0 })).status).toBe(503);
  });
});

describe("a project's own dashboard folder", () => {
  it("serves its files, nothing outside, and 304 when unchanged", async () => {
    const root = await mkdtemp(join(tmpdir(), "ce-dash-"));
    const dir = join(root, "sales");
    await mkdir(join(dir, "js"), { recursive: true });
    await writeFile(join(dir, "index.html"), "<h1>sales</h1>");
    await writeFile(join(dir, "js", "app.js"), "1");
    await writeFile(join(dir, ".env"), "SECRET=1");
    await writeFile(join(root, "other.txt"), "x");
    const r = await folderFile(dir, "", req());
    expect(await r.text()).toBe("<h1>sales</h1>");
    expect((await folderFile(dir, "js/app.js", req())).headers.get("content-type")).toMatch(/javascript/);
    expect((await folderFile(dir, "", req({ "if-none-match": r.headers.get("etag")! }))).status).toBe(304);
    for (const p of ["../other.txt", ".env", "js/../../other.txt", "nope.html"]) expect((await folderFile(dir, p, req())).status).toBe(404);
  });
});
