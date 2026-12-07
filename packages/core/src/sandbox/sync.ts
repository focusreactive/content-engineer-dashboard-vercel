/**
 * Move a workspace between the store (the main copy, file by file) and a sandbox (where the Python core runs).
 *
 * pushWorkspace: every data file of the workspace goes into `<dir>` in the sandbox, and a checksum list is taken.
 * pullChanges: after the run, files whose checksum changed (or that are new) go back to the store, files that
 * disappeared are deleted from it. Derived folders (built dashboard, MCP cache, plugins code) never travel.
 */
import type { Store } from "../store/index.js";

/** The part of a sandbox this module uses (`@vercel/sandbox` Sandbox matches it; tests use a local fake). */
export interface SandboxLike {
  writeFiles(files: { path: string; content: Uint8Array }[]): Promise<void>;
  readFileToBuffer(file: { path: string }): Promise<Uint8Array | null>;
  runCommand(params: { cmd: string; args?: string[]; env?: Record<string, string>; cwd?: string }): Promise<{
    exitCode: number | null; stdout(): Promise<string>; stderr(): Promise<string>;
  }>;
}

/** What belongs to the workspace's data (same layout as the local version's workspace folder). */
export const DATA_PATHS = ["config.json", "register.csv", "data/", "snapshots/", "versions/", "analysis/"];

export const isDataPath = (p: string) => DATA_PATHS.some((d) => (d.endsWith("/") ? p.startsWith(d) : p === d));

export type Checksums = Map<string, string>;

export interface SyncOptions {
  /** Parallel store reads/writes. */
  concurrency?: number;
  /** Max bytes per writeFiles call. */
  batchBytes?: number;
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]!);
  }));
}

async function sh(sb: SandboxLike, script: string) {
  const r = await sb.runCommand({ cmd: "bash", args: ["-c", script] });
  if (r.exitCode !== 0) throw new Error(`sandbox command failed (${r.exitCode}): ${script.slice(0, 80)}\n${(await r.stderr()).slice(-2000)}`);
  return r.stdout();
}

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** sha256 of every data file under `dir`, keyed by path relative to it. */
export async function checksums(sb: SandboxLike, dir: string): Promise<Checksums> {
  const out = await sh(sb, `cd ${q(dir)} && find . -type f -print0 | xargs -0 -r sha256sum`);
  const m: Checksums = new Map();
  for (const line of out.split("\n")) {
    const hit = /^([0-9a-f]{64}) {2}\.\/(.+)$/.exec(line);
    if (hit && isDataPath(hit[2]!)) m.set(hit[2]!, hit[1]!);
  }
  return m;
}

export async function pushWorkspace(store: Store, sb: SandboxLike, dir: string, opts: SyncOptions = {}) {
  const n = opts.concurrency ?? 32, maxBatch = opts.batchBytes ?? 16 * 1024 * 1024;
  const entries = (await store.list("")).filter((e) => isDataPath(e.path));
  await sh(sb, `mkdir -p ${q(dir)}`);
  let batch: { path: string; content: Uint8Array }[] = [], size = 0, bytes = 0;
  const flush = async () => { if (batch.length) { const b = batch; batch = []; size = 0; await sb.writeFiles(b); } };
  // read in parallel, write into the sandbox in batches (one batch in flight at a time)
  let writing = Promise.resolve();
  await pool(entries, n, async (e) => {
    const content = await store.get(e.path);
    if (!content) return; // deleted meanwhile
    batch.push({ path: `${dir}/${e.path}`, content });
    size += content.length; bytes += content.length;
    if (size >= maxBatch) { const w = writing.then(flush); writing = w; await w; }
  });
  await writing; await flush();
  return { files: entries.length, bytes, before: await checksums(sb, dir) };
}

export async function pullChanges(store: Store, sb: SandboxLike, dir: string, before: Checksums, opts: SyncOptions = {}) {
  const after = await checksums(sb, dir);
  const written = [...after].filter(([p, h]) => before.get(p) !== h).map(([p]) => p).sort();
  const deleted = [...before.keys()].filter((p) => !after.has(p)).sort();
  await pool(written, opts.concurrency ?? 32, async (p) => {
    const content = await sb.readFileToBuffer({ path: `${dir}/${p}` });
    if (content) await store.put(p, content);
  });
  if (deleted.length) await store.delete(deleted);
  return { written, deleted };
}
