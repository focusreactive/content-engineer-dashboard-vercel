/**
 * The data functions (today's MCP tools of the core: weeks, pages, keywords, rankings, decay, AI search) over the
 * read model in the store. One set of functions, served as the REST API, the remote MCP and to the dashboard.
 *
 * The functions are the core's own code (`vendor/data.mjs`, bundled from the same core commit as the Python archive
 * by `scripts/pack-core.mjs`); they read `.mcp/` from a folder. A server keeps a copy of `.mcp/` in a local folder
 * (`/tmp` on Vercel) and brings it up to date from the store's manifest (`sync/published.json`): only files whose
 * checksum changed are downloaded, at most every `checkEveryMs`.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, symlink, writeFile, utimes } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { packageDir } from "../python/index.js";
import { PUBLISHED_MANIFEST } from "../sandbox/sync.js";
import { readJson, type Store } from "../store/index.js";

/** A zod type of the bundled zod (only what is used here). */
interface ZodLike {
  safeParse(v: unknown): { success: boolean };
}
export interface DataTool {
  name: string;
  title: string;
  description: string;
  /** REST path under the API root, e.g. `page/history`. */
  path: string;
  input: Record<string, ZodLike>;
  csv?: (out: any) => Record<string, unknown>[];
}
interface Vendor {
  TOOLS: DataTool[];
  callTool(name: string, args: unknown, store: unknown, registry?: Record<string, DataTool>): unknown;
  Store: new (dir: string) => { refresh(): void };
  /** The core's MCP plugin loader: `<workspace>/plugins/<id>/plugin.json` → its `mcp` module's `register(api)`. */
  loadTools(workspace: string): Promise<{ registry: Map<string, DataTool>; plugins: { id: string; version?: string; error?: string }[] }>;
  ApiError: new (status: number, message: string) => Error & { status: number; extra?: Record<string, unknown> };
  z: { object(shape: Record<string, ZodLike>): ZodLike; toJSONSchema(t: ZodLike, o?: { io?: "input" | "output" }): unknown };
}

export class DataError extends Error {
  constructor(readonly status: number, message: string, readonly extra?: Record<string, unknown>) {
    super(message);
  }
}

let vendor: Promise<Vendor> | undefined;
async function loadVendor(site: string | undefined): Promise<Vendor> {
  // the dashboard's modules read the site's name when they load
  if (site) {
    let siteName = site;
    try { siteName = new URL(site).hostname.replace(/^www\./, ""); } catch { /* not a URL: keep it */ }
    (globalThis as { __CONTENT_ENGINEER__?: unknown }).__CONTENT_ENGINEER__ = { site, siteName };
  }
  // A runtime import of a file next to the package. Bundlers (Rollup in Nitro, the Workflow builder) may replace
  // `import()` with their own loader, which cannot load a file it did not bundle; a function built at run time is
  // out of their sight.
  const url = pathToFileURL(join(packageDir(), "vendor", "data.mjs")).href;
  const nativeImport = new Function("u", "return import(u)") as (u: string) => Promise<unknown>;
  try {
    return (await nativeImport(url)) as Vendor;
  } catch {
    return (await import(url)) as Vendor; // test runners that run modules in a VM without that hook
  }
}

const PREFIX = ".mcp/";

export class DataApi {
  private checked = 0;
  private syncing?: Promise<void>;
  private v?: Vendor;
  private reader?: { refresh(): void };
  private registry?: Map<string, DataTool>;
  /** The plugins whose data functions were loaded (an error: the plugin's functions are missing). */
  loaded: { id: string; version?: string; error?: string }[] = [];

  constructor(
    readonly store: Store,
    readonly opts: {
      dir?: string; checkEveryMs?: number; concurrency?: number;
      /** Core plugin folders (plugin.json with `mcp`): their data functions are added (`workspacePlugin`). */
      plugins?: { id: string; dir: string }[];
    } = {},
  ) {}

  get dir() { return this.opts.dir ?? join(process.env.TMPDIR || "/tmp", "content-engineer", "mcp"); }

  /** Downloads what changed in the store's read model since the last check; at most every `checkEveryMs`. */
  async refresh(force = false): Promise<{ downloaded: number; deleted: number } | null> {
    if (!force && Date.now() - this.checked < (this.opts.checkEveryMs ?? 30_000) && existsSync(join(this.dir, "index.json"))) return null;
    let result: { downloaded: number; deleted: number } | null = null;
    this.syncing ??= (async () => {
      const remote = await readJson<Record<string, string>>(this.store, PUBLISHED_MANIFEST);
      if (!remote) throw new DataError(503, "No data yet: run the first week (or import a workspace).");
      const localPath = join(this.dir, ".published.json");
      const local: Record<string, string> = existsSync(localPath) ? JSON.parse(await readFile(localPath, "utf8")) : {};
      const want = Object.entries(remote).filter(([p, h]) => p.startsWith(PREFIX) && local[p] !== h).map(([p]) => p);
      // index.json last: the reader drops its cache when index.json changes
      want.sort((a, b) => Number(a === `${PREFIX}index.json`) - Number(b === `${PREFIX}index.json`));
      const gone = Object.keys(local).filter((p) => !(p in remote));
      const rest = want.filter((p) => p !== `${PREFIX}index.json`);
      const put = async (p: string) => {
        const body = await this.store.get(p);
        if (!body) return;
        const f = join(this.dir, p.slice(PREFIX.length));
        await mkdir(dirname(f), { recursive: true });
        await writeFile(`${f}.tmp`, body);
        await rename(`${f}.tmp`, f);
      };
      let i = 0;
      await Promise.all(Array.from({ length: Math.min(this.opts.concurrency ?? 32, rest.length) }, async () => {
        while (i < rest.length) await put(rest[i++]!);
      }));
      if (want.includes(`${PREFIX}index.json`)) await put(`${PREFIX}index.json`);
      for (const p of gone) await rm(join(this.dir, p.slice(PREFIX.length)), { force: true });
      // a report made again for the same week leaves index.json as it was: mark it new, or the old one stays in memory
      const index = join(this.dir, "index.json");
      if ((want.length || gone.length) && existsSync(index)) { const now = new Date(); await utimes(index, now, now); }
      await writeFile(localPath, JSON.stringify(remote));
      this.checked = Date.now();
      result = { downloaded: want.length, deleted: gone.length };
    })().finally(() => { this.syncing = undefined; });
    await this.syncing;
    return result;
  }

  private starting?: Promise<void>;

  private async ready() {
    await this.refresh();
    if (!this.v || !this.registry) {
      // once per instance, also when the first requests come in together (they would build the plugin folder twice)
      await (this.starting ??= (async () => {
        const cfg = await readJson<{ site?: string }>(this.store, "config.json");
        process.env.CONTENT_ENGINEER_MCP_DATA = this.dir;
        const v = await (vendor ??= loadVendor(cfg?.site));
        this.registry = await this.loadPlugins(v, cfg ?? {});
        this.reader = new v.Store(this.dir);
        this.v = v;
      })().catch((e) => {
        this.starting = undefined; // try again on the next call
        throw e;
      }));
    }
    this.reader!.refresh(); // drops its cache when index.json changed (a new run)
    return { v: this.v!, registry: this.registry!, reader: this.reader! };
  }

  /** The base functions, then each plugin's (the core's loader over a workspace folder that holds only config.json and the plugins). */
  private async loadPlugins(v: Vendor, cfg: Record<string, unknown>): Promise<Map<string, DataTool>> {
    const plugins = this.opts.plugins ?? [];
    if (!plugins.length) return new Map(v.TOOLS.map((t) => [t.name, t]));
    const ws = `${this.dir}-plugins`;
    await rm(ws, { recursive: true, force: true });
    await mkdir(join(ws, "plugins"), { recursive: true });
    await writeFile(join(ws, "config.json"), JSON.stringify(cfg));
    for (const p of plugins) await symlink(p.dir, join(ws, "plugins", p.id), "dir");
    const { registry, plugins: loaded } = await v.loadTools(ws);
    this.loaded = loaded.map((p) => ({ id: p.id, version: p.version, error: p.error }));
    for (const p of this.loaded) if (p.error) console.error(`data functions of plugin ${p.id}: ${p.error}`);
    return registry;
  }

  async tools(): Promise<{ name: string; title: string; description: string; path: string; input: unknown }[]> {
    const { v, registry } = await this.ready();
    return [...registry.values()].map((t) => ({ name: t.name, title: t.title, description: t.description, path: t.path, input: v.z.toJSONSchema(v.z.object(t.input), { io: "input" }) }));
  }

  /** The functions with their zod input shapes and the bundle's `z.object` (for an MCP server's `inputSchema`). */
  async schemaTools(): Promise<{ tools: DataTool[]; object: (shape: Record<string, ZodLike>) => ZodLike }> {
    const { v, registry } = await this.ready();
    return { tools: [...registry.values()], object: (shape) => v.z.object(shape) };
  }

  async toolByPath(path: string): Promise<DataTool | null> {
    const { registry } = await this.ready();
    const want = path.replace(/^\/+|\/+$/g, "");
    return [...registry.values()].find((t) => t.path === want) ?? null;
  }

  /** Runs one function. Throws `DataError` (status 400 bad arguments, 404 nothing found, 503 no data yet). */
  async call(name: string, args: unknown): Promise<unknown> {
    const { v, registry, reader } = await this.ready();
    try {
      return await v.callTool(name, args, reader, Object.fromEntries(registry));
    } catch (e) {
      if (e instanceof v.ApiError) throw new DataError(e.status, e.message, e.extra);
      throw e;
    }
  }

  /** Arguments from a URL's query: each value as the tool's input accepts it (text, number, true/false, list). */
  static argsFromQuery(tool: DataTool, q: URLSearchParams): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of new Set(q.keys())) {
      if (key === "format") continue;
      const all = q.getAll(key);
      const raw = all.length > 1 ? all : all[0]!;
      const schema = tool.input[key];
      const tries: unknown[] = [raw];
      if (typeof raw === "string") {
        try { tries.push(JSON.parse(raw)); } catch { /* not JSON */ }
        tries.push(raw.split(","));
      }
      out[key] = schema ? (tries.find((t) => schema.safeParse(t).success) ?? raw) : raw;
    }
    return out;
  }
}

/** What an AI client should know about the data functions (MCP server instructions, Slack bot system prompt). */
export const dataInstructions = (site = "the site") => `Weekly content data of ${site}: one snapshot per week (as-of = Sunday) of every sitemap URL with the connected sources (Google Search Console, GA4, Bing Webmaster, Ahrefs keywords and Rank Tracker, Otterly AI agent visits), CMS dates and the live page; plus the weekly content decay monitor. Same numbers as the content dashboard.
Start with get_page for one page (accepts a URL, path or title words), list_pages for rankings of pages, get_site_overview for the whole site, get_page_history for trends. list_metrics explains every metric id. AI search visibility (when Otterly is connected): ai_search_* tools. Values are raw numbers; change_pct is a fraction (0.25 = +25%). Positions: lower is better.`;

/** Rows → CSV (RFC 4180; objects and lists as JSON). */
/** A function's picture (`make_chart` of the mcp-pro plugin: `{ image: { png, title }, data }`), or null. */
export function imageOf(out: unknown): { png: Uint8Array; title?: string; data?: unknown } | null {
  const o = out as { image?: { png?: unknown; title?: string }; data?: unknown } | null;
  return o?.image?.png instanceof Uint8Array ? { png: o.image.png, title: o.image.title, data: o.data } : null;
}

export function toCsv(rows: Record<string, unknown>[]): string {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n") + "\n";
}
