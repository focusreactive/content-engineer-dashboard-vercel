import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { Busy, MemoryStore, PUBLISHED_MANIFEST, pullChanges, pushWorkspace, readJson, withLock } from "../src/index.js";
import { steady } from "../src/sandbox/sync.js";
import { localSandbox } from "./helpers.js";

describe("workspace sync between the store and a sandbox", () => {
  it("pushes data files only, pulls back changed, new and deleted files", async () => {
    const store = new MemoryStore();
    await store.put("config.json", '{"site":"https://example.com"}');
    await store.put("snapshots/2026-11-22/pages.csv", "url\n/a/\n");
    await store.put("snapshots/2026-11-29/pages.csv", "url\n/b/\n");
    await store.put("data/history.csv", "week\n2026-11-22\n");
    await store.put("versions/2026-11-22/old/pages.csv", "old\n");
    await store.put("site/index.html", "<built dashboard>"); // derived: must not travel
    await store.put("locks/run.json", "{}");

    const sb = await localSandbox();
    const { files, before } = await pushWorkspace(store, sb, "ws", { batchBytes: 10 });
    expect(files).toBe(5);
    expect(before.size).toBe(5);
    expect(await readFile(join(sb.root, "ws/snapshots/2026-11-29/pages.csv"), "utf8")).toBe("url\n/b/\n");
    expect(await sb.readFileToBuffer({ path: "ws/site/index.html" })).toBeNull();

    // what a Python run does: rebuild a week, add history, rotate an old version, write analysis + derived files
    await writeFile(join(sb.root, "ws/snapshots/2026-11-29/pages.csv"), "url\n/b/\n/c/\n");
    await writeFile(join(sb.root, "ws/data/history.csv"), "week\n2026-11-22\n"); // same content: not changed
    await mkdir(join(sb.root, "ws/analysis/decay"), { recursive: true });
    await writeFile(join(sb.root, "ws/analysis/decay/report.md"), "# report");
    await rm(join(sb.root, "ws/versions/2026-11-22"), { recursive: true });
    await mkdir(join(sb.root, "ws/.mcp"), { recursive: true });
    await writeFile(join(sb.root, "ws/.mcp/cache.json"), "{}");

    const r = await pullChanges(store, sb, "ws", before);
    expect(r.written).toEqual([".mcp/cache.json", "analysis/decay/report.md", "snapshots/2026-11-29/pages.csv"]);
    expect(r.deleted).toEqual(["versions/2026-11-22/old/pages.csv"]);
    expect(new TextDecoder().decode((await store.get("snapshots/2026-11-29/pages.csv"))!)).toBe("url\n/b/\n/c/\n");
    expect(await store.get("versions/2026-11-22/old/pages.csv")).toBeNull();
    expect(new TextDecoder().decode((await store.get(".mcp/cache.json"))!)).toBe("{}"); // read model: published
    expect(await store.get("site/index.html")).not.toBeNull(); // untouched
  });

  it("tries a hanging or failing transfer again, and gives up with the file's name", async () => {
    let n = 0;
    expect(await steady("read a", () => (++n === 1 ? new Promise<string>(() => {}) : Promise.resolve("ok")), { ms: 20 })).toBe("ok");
    await expect(steady("read b", () => Promise.reject(new Error("reset")), { ms: 20, tries: 2 })).rejects.toThrow("read b: reset (2 tries)");
  });

  it("gives every copied file the same time, so no stored week looks changed", async () => {
    const store = new MemoryStore();
    for (const f of ["plan.json", "pages.csv", "raw/a.json", "raw/b.json"]) await store.put(`snapshots/2026-11-29/${f}`, f);
    const sb = await localSandbox();
    await pushWorkspace(store, sb, "ws", { batchBytes: 1, concurrency: 1 });
    const times = await Promise.all(["plan.json", "pages.csv", "raw/a.json", "raw/b.json"].map(async (f) => (await stat(join(sb.root, "ws/snapshots/2026-11-29", f))).mtimeMs));
    expect(new Set(times).size).toBe(1);
    expect(times[0]).toBeLessThan(Date.now() - 1000); // anything the run writes is newer
  });

  it("publishes the read model without sending it back; uploads only what changed", async () => {
    const store = new MemoryStore();
    await store.put("config.json", "{}");
    const mcp = async (sb: { root: string }, files: Record<string, string>) => {
      await rm(join(sb.root, "ws/.mcp"), { recursive: true, force: true });
      for (const [p, c] of Object.entries(files)) { await mkdir(dirname(join(sb.root, "ws/.mcp", p)), { recursive: true }); await writeFile(join(sb.root, "ws/.mcp", p), c); }
    };
    let sb = await localSandbox();
    let { before } = await pushWorkspace(store, sb, "ws");
    await mcp(sb, { "index.json": "1", "pages/2026-11-22.json": "a", "pages/2026-11-29.json": "b" });
    expect((await pullChanges(store, sb, "ws", before)).written).toEqual([".mcp/index.json", ".mcp/pages/2026-11-22.json", ".mcp/pages/2026-11-29.json"]);

    sb = await localSandbox(); // next run: a new sandbox
    ({ before } = await pushWorkspace(store, sb, "ws"));
    expect(await sb.readFileToBuffer({ path: "ws/.mcp/index.json" })).toBeNull(); // never sent back
    await mcp(sb, { "index.json": "2", "pages/2026-11-29.json": "b" }); // one week gone, index changed, one same
    const r = await pullChanges(store, sb, "ws", before);
    expect(r.written).toEqual([".mcp/index.json"]);
    expect(r.deleted).toEqual([".mcp/pages/2026-11-22.json"]);

    sb = await localSandbox(); // a run that does not rebuild the read model keeps it
    ({ before } = await pushWorkspace(store, sb, "ws"));
    expect(await pullChanges(store, sb, "ws", before)).toEqual({ written: [], deleted: [] });
    expect(await store.get(".mcp/pages/2026-11-29.json")).not.toBeNull();
  });

  it("publishes the dashboard (site/) next to the read model; a run that builds only one keeps the other", async () => {
    const store = new MemoryStore();
    await store.put("config.json", "{}");
    const put = async (sb: { root: string }, files: Record<string, string>) => {
      for (const [p, c] of Object.entries(files)) { await mkdir(dirname(join(sb.root, "ws", p)), { recursive: true }); await writeFile(join(sb.root, "ws", p), c); }
    };
    let sb = await localSandbox();
    let { before } = await pushWorkspace(store, sb, "ws");
    await put(sb, { ".mcp/index.json": "1", "site/index.html": "<html>", "site/data/snapshots.json": "[]" });
    expect((await pullChanges(store, sb, "ws", before)).written).toEqual([".mcp/index.json", "site/data/snapshots.json", "site/index.html"]);

    sb = await localSandbox(); // only the read model rebuilt (the dashboard build failed): site/ stays
    ({ before } = await pushWorkspace(store, sb, "ws"));
    await put(sb, { ".mcp/index.json": "2" });
    expect(await pullChanges(store, sb, "ws", before)).toEqual({ written: [".mcp/index.json"], deleted: [] });
    expect(Object.keys((await readJson<Record<string, string>>(store, PUBLISHED_MANIFEST))!)).toEqual([".mcp/index.json", "site/data/snapshots.json", "site/index.html"]);

    sb = await localSandbox(); // only the dashboard rebuilt, one file gone: .mcp stays
    ({ before } = await pushWorkspace(store, sb, "ws"));
    await put(sb, { "site/index.html": "<html>" });
    expect(await pullChanges(store, sb, "ws", before)).toEqual({ written: [], deleted: ["site/data/snapshots.json"] });
    expect(await store.get(".mcp/index.json")).not.toBeNull();
  });
});

describe("lock", () => {
  it("lets one run at a time, frees the lock after, takes over a stale one", async () => {
    const store = new MemoryStore();
    let inner: unknown;
    await withLock(store, "workspace", "run-1", 60_000, async () => {
      inner = await withLock(store, "workspace", "run-2", 60_000, async () => "ran").catch((e) => e);
    });
    expect(inner).toBeInstanceOf(Busy);
    expect(await store.get("locks/workspace.json")).toBeNull();
    await store.put("locks/workspace.json", JSON.stringify({ owner: "crashed", at: "2026-01-01T00:00:00Z", until: "2026-01-01T00:10:00Z" }));
    expect(await withLock(store, "workspace", "run-3", 60_000, async () => "ok")).toBe("ok");
    await expect(withLock(store, "workspace", "x", 1, async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    expect(await store.get("locks/workspace.json")).toBeNull();
  });
});
