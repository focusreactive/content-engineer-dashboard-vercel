/**
 * Server plugins: npm packages (public, private on GitHub Packages, or a folder in the project's own repo) that add
 * routes, react to finished runs, and use the same data and store as the host. The project lists them in one file
 * (`plugins.ts` of the app), so an update of the core never touches them.
 *
 *   import slack from "@focusreactive/content-engineer-slack/server";
 *   export const plugins = [slack()];
 *
 * Python plugins (collection, analysis) stay what they are in the core: folders in the workspace, run by the core in
 * the sandbox.
 */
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
  /** The Ahrefs / Otterly sign-ins (status, expiry), or null when CE_SECRET is not set. */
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

export type PluginRoute = (req: Request, ctx: PluginContext, path: string[]) => Promise<Response>;

export interface ServerPlugin {
  /** Lowercase id: routes are served at /api/plugins/<id>/<route>. */
  id: string;
  version?: string;
  /** Routes by first path segment ("events" → /api/plugins/<id>/events/…). */
  routes?: Record<string, PluginRoute>;
  /** Called after every run (done, waiting, failed, busy). Errors are logged, never fail the run. */
  afterRun?(run: RunRecord, ctx: PluginContext): Promise<void>;
}

const ID = /^[a-z][a-z0-9-]{0,39}$/;

export function checkPlugins(plugins: ServerPlugin[]): Map<string, ServerPlugin> {
  const out = new Map<string, ServerPlugin>();
  for (const p of plugins) {
    if (!ID.test(p.id)) throw new Error(`plugin id "${p.id}": lowercase letters, digits and dashes`);
    if (out.has(p.id)) throw new Error(`plugin id "${p.id}" is listed twice`);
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
