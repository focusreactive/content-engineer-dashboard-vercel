import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { BlobStore, FsStore, MemoryStore, cleanPath, readJson, readText, writeJson, writeText, type Store } from "../src/index.js";

const dirs: string[] = [];
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }); });

// The same contract for every backend. Blob runs only when a token is given (CE_TEST_BLOB=1 + BLOB_READ_WRITE_TOKEN).
const backends: [string, () => Promise<Store>][] = [
  ["memory", async () => new MemoryStore()],
  ["folder", async () => { const d = await mkdtemp(join(tmpdir(), "ce-store-")); dirs.push(d); return new FsStore(d); }],
];
if (process.env.CE_TEST_BLOB && process.env.BLOB_READ_WRITE_TOKEN)
  backends.push(["blob", async () => new BlobStore({ prefix: `test/${Date.now()}-${Math.random().toString(36).slice(2)}` })]);

describe.each(backends)("%s store", (_name, make) => {
  it("creates a file only once (putNew)", async () => {
    const s = await make();
    expect(await s.putNew("locks/x.json", "1")).toBe(true);
    expect(await s.putNew("locks/x.json", "2")).toBe(false);
    expect(new TextDecoder().decode((await s.get("locks/x.json"))!)).toBe("1");
    await s.delete("locks/x.json");
  }, 60_000);

  it("puts, gets, lists and deletes files", async () => {
    const s = await make();
    expect(await s.get("snapshots/2026-11-29/pages.csv")).toBeNull();
    await s.put("snapshots/2026-11-29/pages.csv", "url,clicks\n/a,1\n");
    await s.put("snapshots/2026-11-22/pages.csv", new Uint8Array([1, 2, 3]));
    await s.put("config.json", "{}");
    expect(new TextDecoder().decode((await s.get("snapshots/2026-11-29/pages.csv"))!)).toBe("url,clicks\n/a,1\n");
    expect([...(await s.get("snapshots/2026-11-22/pages.csv"))!]).toEqual([1, 2, 3]);
    expect((await s.list("snapshots/")).map((e) => e.path)).toEqual(["snapshots/2026-11-22/pages.csv", "snapshots/2026-11-29/pages.csv"]);
    expect((await s.list("snapshots/2026-11-2")).length).toBe(2);
    expect((await s.list()).length).toBe(3);
    await s.put("config.json", '{"a":1}');
    expect(new TextDecoder().decode((await s.get("config.json"))!)).toBe('{"a":1}');
    await s.delete(["config.json", "missing.json"]);
    expect(await s.get("config.json")).toBeNull();
    await s.delete((await s.list()).map((e) => e.path));
    expect(await s.list()).toEqual([]);
  }, 60_000);

  it("reads and writes text and JSON, gzip by extension", async () => {
    const s = await make();
    await writeJson(s, "raw/gsc.json.gz", { rows: [1, 2, 3], name: "ü" });
    expect(await readJson(s, "raw/gsc.json.gz")).toEqual({ rows: [1, 2, 3], name: "ü" });
    const raw = (await s.get("raw/gsc.json.gz"))!;
    expect([raw[0], raw[1]]).toEqual([0x1f, 0x8b]); // gzip magic bytes
    await writeText(s, "notes.txt", "привет");
    expect(await readText(s, "notes.txt")).toBe("привет");
    expect(await readJson(s, "nothing.json")).toBeNull();
    await s.delete((await s.list()).map((e) => e.path));
  }, 60_000);
});

describe("paths", () => {
  it("rejects paths that leave the store", () => {
    expect(cleanPath("/a/b.csv")).toBe("a/b.csv");
    expect(cleanPath("a\\b.csv")).toBe("a/b.csv");
    for (const bad of ["", "../x", "a/../../x", "a//b", "./a"]) expect(() => cleanPath(bad)).toThrow();
  });
});
