/**
 * A local workspace sends its data to a project's store: only files that changed since the store's last run or
 * push (sha256 against `sync/data.json`). For projects whose weekly collection stays on a computer (sources the
 * server cannot reach, e.g. a signed-in Chrome or an agent's MCP sign-ins); the server then rebuilds the weeks
 * (`{"kind":"build"}`) and serves them. config.json stays out: the project's settings file is the server's.
 */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { DATA_MANIFEST, isDataPath } from "./sandbox/sync.js";
import { readJson, writeJson, type Store } from "./store/index.js";

const SKIP = new Set(["config.json"]);

async function localFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (rel: string) => {
    for (const e of await readdir(join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!e.name.startsWith(".")) await walk(r); }
      else if (e.isFile() && isDataPath(r) && !SKIP.has(r) && !e.name.startsWith(".")) out.push(r);
    }
  };
  await walk("");
  return out.sort();
}

export interface PushResult {
  /** Files sent (changed or new). */
  uploaded: string[];
  /** Files already the same in the store. */
  same: number;
  /** Weeks with a changed file under snapshots/<week>/, to rebuild on the server. */
  weeks: string[];
  bytes: number;
}

export async function pushFolder(dir: string, store: Store, opts: { concurrency?: number; dryRun?: boolean; onFile?: (p: string) => void } = {}): Promise<PushResult> {
  const remote = (await readJson<Record<string, string>>(store, DATA_MANIFEST)) ?? {};
  const files = await localFiles(dir);
  const changed: { path: string; sha: string; size: number }[] = [];
  const now: Record<string, string> = { ...remote };
  for (const f of files) {
    const buf = await readFile(join(dir, f));
    const sha = createHash("sha256").update(buf).digest("hex");
    now[f] = sha;
    if (remote[f] !== sha) changed.push({ path: f, sha, size: buf.length });
  }
  let i = 0;
  if (!opts.dryRun) {
    await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 16, changed.length) }, async () => {
      while (i < changed.length) {
        const c = changed[i++]!;
        await store.put(c.path, await readFile(join(dir, c.path)));
        opts.onFile?.(c.path);
      }
    }));
    // the manifest last: an interrupted push sends the remaining files next time
    await writeJson(store, DATA_MANIFEST, Object.fromEntries(Object.entries(now).sort()));
  }
  const weeks = [...new Set(changed.map((c) => /^snapshots\/(\d{4}-\d{2}-\d{2})\//.exec(c.path)?.[1]).filter((w): w is string => !!w))].sort();
  return { uploaded: changed.map((c) => c.path), same: files.length - changed.length, weeks, bytes: changed.reduce((n, c) => n + c.size, 0) };
}
