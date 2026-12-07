import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";
import { Busy, MemoryStore, pullChanges, pushWorkspace, withLock, type SandboxLike } from "../src/index.js";

const run = promisify(execFile);
const dirs: string[] = [];
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }); });

/** A sandbox that is a temp folder on this machine (same calls as @vercel/sandbox). */
async function localSandbox(): Promise<SandboxLike & { root: string }> {
  const root = await mkdtemp(join(tmpdir(), "ce-sb-")); dirs.push(root);
  const abs = (p: string) => (isAbsolute(p) ? join(root, p) : join(root, p));
  return {
    root,
    async writeFiles(files) { for (const f of files) { await mkdir(dirname(abs(f.path)), { recursive: true }); await writeFile(abs(f.path), f.content); } },
    async readFileToBuffer({ path }) { try { return new Uint8Array(await readFile(abs(path))); } catch { return null; } },
    async runCommand({ cmd, args = [], env }) {
      try {
        const r = await run(cmd, args, { cwd: root, env: { ...process.env, ...env }, maxBuffer: 1 << 26 });
        return { exitCode: 0, stdout: async () => r.stdout, stderr: async () => r.stderr };
      } catch (e) {
        const x = e as { code: number; stdout: string; stderr: string };
        return { exitCode: x.code ?? 1, stdout: async () => x.stdout ?? "", stderr: async () => x.stderr ?? "" };
      }
    },
  };
}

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
    expect(r.written).toEqual(["analysis/decay/report.md", "snapshots/2026-11-29/pages.csv"]);
    expect(r.deleted).toEqual(["versions/2026-11-22/old/pages.csv"]);
    expect(new TextDecoder().decode((await store.get("snapshots/2026-11-29/pages.csv"))!)).toBe("url\n/b/\n/c/\n");
    expect(await store.get("versions/2026-11-22/old/pages.csv")).toBeNull();
    expect(await store.get(".mcp/cache.json")).toBeNull();
    expect(await store.get("site/index.html")).not.toBeNull(); // untouched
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
