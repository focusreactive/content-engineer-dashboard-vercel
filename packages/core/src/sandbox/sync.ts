/**
 * Move a workspace between the store (the main copy, file by file) and a sandbox (where the Python core runs).
 *
 * pushWorkspace: every data file of the workspace goes into `<dir>` in the sandbox, and a checksum list is taken.
 * pullChanges: after the run, files whose checksum changed (or that are new) go back to the store, files that
 * disappeared are deleted from it. Derived folders (built dashboard, plugins code) never travel.
 *
 * The read model (`.mcp/`: per-week pages, keywords, rankings, decay reports, sharded queries) is what the API, MCP
 * and dashboard read. The core rebuilds it on every run, so it is only published: sandbox → store, never back.
 * Its checksums are kept in the store (`sync/published.json`), so only files that really changed are uploaded.
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { readJson, writeJson, type Store } from "../store/index.js";

/** The part of a sandbox this module uses (`@vercel/sandbox` Sandbox matches it; tests use a local fake). */
export interface SandboxLike {
  writeFiles(files: { path: string; content: Uint8Array }[]): Promise<void>;
  readFileToBuffer(file: { path: string }): Promise<Uint8Array | null>;
  runCommand(params: { cmd: string; args?: string[]; env?: Record<string, string>; cwd?: string }): Promise<{
    exitCode: number | null; stdout(): Promise<string>; stderr(): Promise<string>;
  }>;
}

/** What belongs to the workspace's data (same layout as the local version's workspace folder). */
export const DATA_PATHS = ["config.json", "register.csv", "data/", "snapshots/", "versions/", "analysis/", "ai_search/"];

/**
 * Built by the core in the sandbox and published to the store for readers: the read model of the data functions
 * (`.mcp/`) and the dashboard (`site/`: the app, its data and reports). Each is replaced as a whole when a run built it.
 */
export const PUBLISHED_PATHS = [".mcp/", "site/"];
export const PUBLISHED_MANIFEST = "sync/published.json";
/** sha256 of every data file in the store, as of the last run or push: what `content-engineer-push` compares with. */
export const DATA_MANIFEST = "sync/data.json";

const under = (paths: string[]) => (p: string) => paths.some((d) => (d.endsWith("/") ? p.startsWith(d) : p === d));
export const isDataPath = under(DATA_PATHS);
export const isPublishedPath = under(PUBLISHED_PATHS);

export type Checksums = Map<string, string>;

/** One file's transfer may take this long; then it is asked again (a connection can hang for minutes). */
const FILE_MS = 30_000;
/** `fn`, again when it fails or hangs: for reads and whole-file writes, which are safe to repeat. */
export async function steady<T>(what: string, fn: () => Promise<T>, o: { ms?: number; tries?: number } = {}): Promise<T> {
  const ms = o.ms ?? FILE_MS, tries = o.tries ?? 3;
  for (let i = 1; ; i++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([fn(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error(`no answer in ${ms / 1000} s`)), ms); })]);
    } catch (e) {
      if (i >= tries) throw new Error(`${what}: ${(e as Error).message} (${tries} tries)`);
    } finally {
      clearTimeout(timer);
    }
  }
}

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

/** sha256 of every data (or `which`) file under `dir`, keyed by path relative to it. */
export async function checksums(sb: SandboxLike, dir: string, which: (p: string) => boolean = isDataPath): Promise<Checksums> {
  const out = await sh(sb, `cd ${q(dir)} && find . -type f -print0 | xargs -0 -r sha256sum`);
  const m: Checksums = new Map();
  for (const line of out.split("\n")) {
    const hit = /^([0-9a-f]{64}) {2}\.\/(.+)$/.exec(line);
    if (hit && which(hit[2]!)) m.set(hit[2]!, hit[1]!);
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
    const content = await steady(`read ${e.path} from the store`, () => store.get(e.path));
    if (!content) return; // deleted meanwhile
    batch.push({ path: `${dir}/${e.path}`, content });
    size += content.length; bytes += content.length;
    if (size >= maxBatch) { const w = writing.then(flush); writing = w; await w; }
  });
  await writing; await flush();
  // the files arrive in batches: one time for all, or a stored week whose raw data landed after its pages.csv would
  // look changed to the core, which then rebuilds it and every later week
  await sh(sb, `cd ${q(dir)} && find . -type f -print0 | xargs -0 -r touch -t 202001010000`);
  return { files: entries.length, bytes, before: await checksums(sb, dir) };
}

const SKIP_DIRS = new Set(["node_modules", ".git", "__pycache__", ".venv", "tests", ".pytest_cache"]);

/** Copies plugin folders from the host into `<dir>/plugins/<id>/` (code: it never comes back, see DATA_PATHS). */
export async function pushPluginFolders(sb: SandboxLike, dir: string, folders: { id: string; dir: string }[]) {
  const files: { path: string; content: Uint8Array }[] = [];
  const walk = async (root: string, rel: string, id: string) => {
    for (const e of await readdir(join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) await walk(root, r, id); }
      else if (e.isFile()) files.push({ path: `${dir}/plugins/${id}/${r}`, content: await readFile(join(root, r)) });
    }
  };
  for (const f of folders) await walk(f.dir, "", f.id);
  for (let i = 0; i < files.length; i += 200) await sb.writeFiles(files.slice(i, i + 200));
  return { files: files.length };
}

export async function pullChanges(store: Store, sb: SandboxLike, dir: string, before: Checksums, opts: SyncOptions = {}) {
  const all = await checksums(sb, dir, (p) => isDataPath(p) || isPublishedPath(p));
  const data = new Map([...all].filter(([p]) => isDataPath(p)));
  const pub = new Map([...all].filter(([p]) => isPublishedPath(p)));
  const published = new Map(Object.entries((await readJson<Record<string, string>>(store, PUBLISHED_MANIFEST)) ?? {}));
  const changed = (now: Checksums, was: Checksums) => [...now].filter(([p, h]) => was.get(p) !== h).map(([p]) => p);
  const gone = (now: Checksums, was: Checksums) => [...was.keys()].filter((p) => !now.has(p));
  // per published tree: one the run did not build (none of its files in the sandbox) stays as it was
  const manifest = new Map<string, string>();
  const pubWritten: string[] = [], pubGone: string[] = [];
  for (const root of PUBLISHED_PATHS) {
    const inRoot = (m: Checksums) => new Map([...m].filter(([p]) => p.startsWith(root)));
    const now = inRoot(pub), was = inRoot(published);
    if (!now.size) { for (const [p, h] of was) manifest.set(p, h); continue; }
    pubWritten.push(...changed(now, was));
    pubGone.push(...gone(now, was));
    for (const [p, h] of now) manifest.set(p, h);
  }
  const written = [...changed(data, before), ...pubWritten].sort();
  const deleted = [...gone(data, before), ...pubGone].sort();
  await pool(written, opts.concurrency ?? 32, async (p) => {
    const content = await steady(`read ${p} from the sandbox`, () => sb.readFileToBuffer({ path: `${dir}/${p}` }));
    // the file was listed a moment ago: without it the checksum list would promise data the store does not have
    if (!content) throw new Error(`read ${p} from the sandbox: no content`);
    await steady(`write ${p} to the store`, () => store.put(p, content));
  });
  if (deleted.length) await store.delete(deleted);
  if (pub.size) await writeJson(store, PUBLISHED_MANIFEST, Object.fromEntries([...manifest].sort()));
  await writeJson(store, DATA_MANIFEST, Object.fromEntries([...data].sort()));
  return { written, deleted };
}
