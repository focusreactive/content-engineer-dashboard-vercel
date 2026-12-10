/**
 * Server plugins: npm packages (public, private on GitHub Packages, or a folder in the project's own repo) that add
 * routes, react to finished runs, and use the same data and store as the host. The project lists them in one file
 * (`plugins.ts` of the app), so an update of the core never touches them.
 *
 *   import slack from "@focusreactive/content-engineer-dashboard-slack/server";
 *   export const plugins = [slack()];
 *
 * The core's own plugins (a folder with plugin.json: Python collection and analysis, `mcp` data functions) are listed
 * the same way, from a package or a folder of the project's repo:
 *
 *   workspacePlugin("@focusreactive/content-engineer-dashboard-mcp-pro"), workspacePlugin("./plugins/our-cms")
 *
 * The runner copies the folder into each run's workspace (`plugins/<id>/`), so the Python part runs as it does on a
 * computer, and the data functions load its `mcp` module (REST, MCP, Slack get its functions).
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { DataApi } from "./data/index.js";
import type { Job } from "./runner/jobs.js";
import type { RunRecord } from "./runner/run.js";
import type { Connections } from "./mcp/oauth.js";
import type { Store } from "./store/types.js";

export interface PluginContext {
  store: Store;
  /** The data functions (REST / MCP): `call`, `tools`, `schemaTools`. */
  data: DataApi;
  /** The host's env (keys of the plugin's own, e.g. SLACK_BOT_TOKEN). */
  env: Record<string, string | undefined>;
  /** The Otterly sign-in (status, expiry), or null when CE_SECRET is not set. (Ahrefs: API key only.) */
  connections: Connections | null;
  /** `config.json` (the plugin's settings are in `plugins.<id>`). */
  config(): Promise<Record<string, unknown>>;
  /** Starts a core job (as the REST API does). */
  startRun(job: Job, trigger: string): Promise<{ id: string }>;
  /** Keeps work going after the response is sent (Slack wants an answer within 3 s). */
  waitUntil(work: Promise<unknown>): void;
  /** The app's public origin, e.g. https://content.example.com. */
  origin: string;
}

/**
 * One call of a data function, as `onDataCall` gets it: who asked (REST, MCP, or a plugin such as Slack), what, how
 * long it took and how it ended. `result` is the function's own answer (do not change it; it may be shared).
 */
export interface DataCall {
  surface: "rest" | "mcp" | "plugin";
  /** The plugin that made the call (surface "plugin"). */
  plugin?: string;
  /** The caller's `x-api-client` header, else its user agent (REST, MCP). */
  client?: string;
  /** Who: a signed-in email, or "api-key". */
  viewer?: string;
  tool: string;
  args: unknown;
  ms: number;
  ok: boolean;
  /** 200, or the error's status (400 bad arguments, 404 nothing found, 503 no data yet, 500). */
  status: number;
  error?: string;
  result?: unknown;
}

export type PluginRoute = (req: Request, ctx: PluginContext, path: string[]) => Promise<Response>;

/**
 * The server plugin interface's version. It changes only in a breaking release, which ships upgrade notes
 * (`upgrades/<version>.md`) and the skill content-engineer-upgrade that applies them to a project's own plugins.
 */
export const PLUGIN_API = 1;

export interface ServerPlugin {
  /** Lowercase id: routes are served at /api/plugins/<id>/<route>. */
  id: string;
  /** The PLUGIN_API the plugin is written for. Set it: a plugin for another one is stopped at start with a clear message. */
  api?: number;
  version?: string;
  /** Routes by first path segment ("events" → /api/plugins/<id>/events/…). */
  routes?: Record<string, PluginRoute>;
  /** Called after every run (done, waiting, failed, busy). Errors are logged, never fail the run. */
  afterRun?(run: RunRecord, ctx: PluginContext): Promise<void>;
  /**
   * Called after every data function call (REST, MCP, other plugins), once the answer is on its way: a usage log,
   * metrics. Errors are logged; calls made with this `ctx.data` are not reported again.
   */
  onDataCall?(call: DataCall, ctx: PluginContext): Promise<void> | void;
  /** A folder with the core's plugin.json (see `workspacePlugin`). */
  folder?: string;
  /**
   * Env variables the plugin's Python part reads as keys (`ws.secret(...)`, e.g. PAYLOAD_API_KEY): passed from the
   * host's env into every run, masked in logs. `workspacePlugin` takes them from plugin.json `keys`.
   */
  keys?: string[];
}

export interface PluginFolder {
  id: string;
  dir: string;
  version?: string;
  keys?: string[];
}

const KEY_NAME = /^[A-Z][A-Z0-9_]{1,63}$/;

/**
 * A core plugin folder (plugin.json) from a package name or a path (relative to the app's folder). Pass `extra` to
 * add server parts (routes, afterRun) to the same plugin.
 */
export function workspacePlugin(where: string, extra: Partial<ServerPlugin> = {}, cwd = process.cwd()): ServerPlugin {
  let dir: string;
  if (isAbsolute(where) || where.startsWith(".")) dir = resolve(cwd, where);
  else {
    try {
      dir = dirname(createRequire(join(cwd, "package.json")).resolve(`${where}/plugin.json`));
    } catch {
      dir = join(cwd, "node_modules", where); // packages whose "exports" do not list plugin.json
    }
  }
  const mf = join(dir, "plugin.json");
  if (!existsSync(mf)) throw new Error(`plugin ${where}: no plugin.json in ${dir}`);
  const m = JSON.parse(readFileSync(mf, "utf8")) as { id?: string; version?: string; keys?: unknown };
  if (!m.id) throw new Error(`plugin ${where}: plugin.json has no id`);
  const keys = m.keys === undefined ? undefined : m.keys;
  if (keys !== undefined && !(Array.isArray(keys) && keys.every((k) => typeof k === "string" && KEY_NAME.test(k)))) {
    throw new Error(`plugin ${where}: plugin.json "keys" must be a list of env variable names like "PAYLOAD_API_KEY"`);
  }
  return { id: m.id, version: m.version, folder: dir, ...(keys?.length ? { keys: keys as string[] } : {}), ...extra };
}

export const pluginFolders = (plugins: Iterable<ServerPlugin>): PluginFolder[] =>
  [...plugins].filter((p) => p.folder).map((p) => ({ id: p.id, dir: p.folder!, version: p.version, ...(p.keys?.length ? { keys: p.keys } : {}) }));

const ID = /^[a-z][a-z0-9-]{0,39}$/;

export function checkPlugins(plugins: ServerPlugin[]): Map<string, ServerPlugin> {
  const out = new Map<string, ServerPlugin>();
  for (const p of plugins) {
    if (!ID.test(p.id)) throw new Error(`plugin id "${p.id}": lowercase letters, digits and dashes`);
    if (out.has(p.id)) throw new Error(`plugin id "${p.id}" is listed twice`);
    if (p.api !== undefined && p.api !== PLUGIN_API) {
      throw new Error(`plugin ${p.id} is written for plugin API ${p.api}, this core has ${PLUGIN_API}: update the plugin `
        + `(its own: skill content-engineer-upgrade, node_modules/@focusreactive/content-engineer-dashboard-core/skills/; a package: a newer version of it)`);
    }
    out.set(p.id, p);
  }
  return out;
}

/** Dispatches /api/plugins/<id>/<route>/… to the plugin's route. */
export async function pluginRoute(plugins: Map<string, ServerPlugin>, req: Request, path: string[], ctx: PluginContext): Promise<Response> {
  const [id, route, ...rest] = path;
  const fn = id ? plugins.get(id)?.routes?.[route ?? ""] : undefined;
  if (!fn) return Response.json({ error: "no such plugin route" }, { status: 404 });
  return fn(req, ctx, rest);
}

/** Runs every plugin's `afterRun`; a failing plugin is reported, the others still run. */
export async function afterRun(plugins: Iterable<ServerPlugin>, run: RunRecord, ctx: PluginContext): Promise<{ id: string; error?: string }[]> {
  const out: { id: string; error?: string }[] = [];
  for (const p of plugins) {
    if (!p.afterRun) continue;
    try {
      await p.afterRun(run, ctx);
      out.push({ id: p.id });
    } catch (e) {
      out.push({ id: p.id, error: String((e as Error)?.message ?? e).slice(0, 500) });
    }
  }
  return out;
}
