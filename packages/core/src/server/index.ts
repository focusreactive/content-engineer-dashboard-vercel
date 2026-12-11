/**
 * The whole server of a content-engineer project, as web-standard handlers (Request → Response). The project's
 * server (Fastify, see `@focusreactive/content-engineer-dashboard-core/fastify`) mounts them all at once, so an update of this
 * package updates every route:
 *
 *   // content-engineer.ts
 *   export const ce = contentEngineer({ plugins, launch });
 *   // server.ts
 *   await app.register(contentEngineerRoutes(ce));
 *
 * `launch` starts the run workflow: the workflow file stays in the project, because the workflow compiler only
 * transforms the app's own files (see the template's workflows/run.ts).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { waitUntil } from "@vercel/functions";
import { dashboardFile, folderFile } from "../dashboard.js";
import { DataApi, DataError, dataInstructions, imageOf, toCsv } from "../data/index.js";
import { afterRun, checkPlugins, pluginFolders, pluginRoute, type DataCall, type PluginContext, type ServerPlugin } from "../plugins.js";
import { BadJob, parseJob, type Job } from "../runner/jobs.js";
import { getRun, listRuns, nextHistoryJob, queueRun, runJob, setNext, type RunRecord } from "../runner/index.js";
import { parseAccessList, safeNext, sessionCookie, sessionKey, signSession, type Session } from "../session.js";
import { readJson, type Store } from "../store/index.js";
import { Workspace } from "../workspace.js";
import { bingKeyProxy, connectionsFromEnv, storeFromEnv, vercelRunnerDeps } from "../vercel.js";
import { isNodeHost, nodeRunnerDeps, nodeStoreFromEnv, weeklyTimer } from "../node.js";
import { clearGoogleState, googleCallback, googleConfigured, googleStart } from "./google-signin.js";
import { apiKeyOk, cronOk, dataViewer, keyOk, loginPage, ownerOk, passwordOk, passwordSub, signInFirst, unauthorized, viewer } from "./auth.js";
import { connectHandlers, page } from "./connect.js";

export { apiKeyOk, cronOk, dataViewer, keyOk, notAllowed, unauthorized, viewer } from "./auth.js";

type Env = Record<string, string | undefined>;

/** The project's settings file has problems: no run starts until they are fixed. */
export class SettingsError extends Error {
  constructor(readonly problems: string[]) {
    super(`content-engineer.config.json: ${problems.join("; ")}`);
  }
}
const settingsError = (e: SettingsError) => Response.json({ error: e.message, problems: e.problems }, { status: 400 });
type Handler = (req: Request, ctx: { params: Promise<any> }) => Promise<Response>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface ServerOptions {
  /** The project's server plugins (plugins.ts). */
  plugins: ServerPlugin[];
  /**
   * Starts the run workflow for a queued run (the project's workflows/run.ts). Not used on the Node host
   * (`CE_HOST=node`: Docker), where a run starts in this process.
   */
  launch(job: Job, trigger: string, id: string): Promise<void>;
  /**
   * Work that goes on after the response (plugins such as Slack). Default: `waitUntil` of @vercel/functions, which
   * keeps the function alive until it is done.
   */
  after?(task: () => unknown): void;
  /**
   * The project's folder at run time: its settings file and `dashboards/`. Default: CE_PROJECT_DIR, else the
   * working directory.
   */
  projectDir?: string;
  env?: Env;
  /**
   * The project's settings, same format as the workspace's config.json. Default: the file
   * `content-engineer.config.json` of the app, if there is one. Every run checks them and stores them as
   * config.json first, so the repository is where settings change. No settings: the store's config.json is used.
   */
  settings?: unknown;
  /** Where the data lives; default: the Vercel Blob store (storeFromEnv), on the Node host the folder CE_DATA_DIR. */
  store?: Store;
  /** Node host only: false = no weekly timer (tests). Default: on, unless CE_SCHEDULE=off. */
  schedule?: boolean;
  /** The project's own dashboards (`dashboards/<name>/`); default: `dashboards/` of the project folder. */
  dashboardsDir?: string;
}

type Simple = (req: Request) => Promise<Response>;

/** Route handlers by route (see each one's path), and what the workflow and plugins use. */
export interface ContentEngineerServer {
  pluginMap: Map<string, ServerPlugin>;
  dataApi(): DataApi;
  startRun(job: Job, trigger: string): Promise<RunRecord>;
  runStep(job: Job, trigger: string, id: string): Promise<{ id: string; status: RunRecord["status"]; plugins: { id: string; error?: string }[]; next?: string }>;
  runs: { GET: Simple; POST: Simple };
  run: { GET: Handler };
  cronWeek: { GET: Simple };
  functions: { GET: Simple };
  openapi: { GET: Simple };
  health: { GET: Simple };
  function: { GET: Handler; POST: Handler };
  mcp: Handler;
  mcpByUrlKey: Handler;
  plugins: Handler;
  bing: Handler;
  dashboard: { GET: Handler };
  projectDashboard: { GET: Handler };
  login: { GET: Simple; POST: Simple };
  /** /login/google and /login/google/callback (needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET) */
  loginGoogle: { GET: Simple; callback: Simple };
  logout: { GET: Simple };
  /** /connect/:service (GET status, POST sign in / disconnect) and /connect/:service/callback: the owner signs the server in to Otterly */
  connect: { GET: Handler; POST: Handler; callback: Handler };
}

/** OpenAPI 3.1 for the data functions: GET with the arguments in the query, POST with a JSON body. */
export function openapiDoc(tools: { name: string; title?: string; description?: string; path: string; input: unknown }[], origin: string) {
  const paths: Record<string, unknown> = {};
  for (const t of tools) {
    const input = (t.input ?? {}) as Record<string, unknown>;
    const props = (input.properties ?? {}) as Record<string, Record<string, unknown>>;
    const required = new Set((input.required ?? []) as string[]);
    const parameters = Object.entries(props).map(([name, schema]) => {
      const { description, ...rest } = schema;
      return { name, in: "query", required: required.has(name), description, schema: rest, ...(rest.type === "array" ? { style: "form", explode: false } : {}) };
    });
    const { $schema: _s, ...body } = input;
    const op = { operationId: t.name, summary: t.title ?? t.name, description: t.description };
    paths[`/api/v1/${t.path}`] = {
      get: { ...op, parameters, responses: { 200: { description: "JSON (or CSV with format=csv, PNG for charts)" } } },
      post: { ...op, operationId: `${t.name}_post`, requestBody: { content: { "application/json": { schema: body } } }, responses: { 200: { description: "as GET" } } },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "content-engineer data functions", version: "1" },
    servers: [{ url: origin }],
    components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" }, apiKey: { type: "apiKey", in: "header", name: "x-api-key" } } },
    security: [{ bearer: [] }, { apiKey: [] }],
    paths,
  };
}

export const SETTINGS_FILE = "content-engineer.config.json";

/** The project's settings file, if there is one (the build copies it into the function: see the template). */
async function settingsFile(dir: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(join(dir, SETTINGS_FILE), "utf8");
  } catch {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new SettingsError([`not valid JSON (${(e as Error).message})`]);
  }
}

export function contentEngineer(o: ServerOptions): ContentEngineerServer {
  const env = o.env ?? process.env;
  const projectDir = o.projectDir ?? env.CE_PROJECT_DIR ?? process.cwd();
  // Node host (Docker, any Node server): data in a folder, runs in this process, the schedule from a timer
  const nodeHost = isNodeHost(env);
  // after the response: on Vercel `waitUntil` keeps the function alive; the task starts once the handler is done
  const after = o.after ?? (nodeHost
    ? (task: () => unknown) => { setImmediate(() => { Promise.resolve().then(task).catch((e) => console.error(e)); }); }
    : (task: () => unknown) => waitUntil(new Promise((r) => setImmediate(r)).then(task)));
  const pluginMap = checkPlugins(o.plugins);
  const nodeStore = nodeHost && !o.store ? nodeStoreFromEnv(env) : undefined;
  const store = (): Store => o.store ?? nodeStore ?? storeFromEnv(env);
  const runnerDeps = () => (nodeHost ? nodeRunnerDeps(env, store()) : vercelRunnerDeps(env, store()));
  let api: DataApi | undefined;
  /** One per function instance: its copy of the read model in /tmp stays between requests. */
  const dataApi = () => (api ??= new DataApi(store(), { plugins: pluginFolders(pluginMap.values()) }));

  /** The public origin: the production domain on Vercel, else the request's. */
  const originOf = (req?: Request) => {
    if (env.CE_ORIGIN) return env.CE_ORIGIN.replace(/\/$/, "");
    if (env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
    return req ? new URL(req.url).origin : "http://localhost:3000";
  };

  // links to the dashboard in the data functions' answers (`dashboard`): this project's own dashboard by default
  process.env.CONTENT_ENGINEER_DASHBOARD_URL ??= env.CONTENT_ENGINEER_DASHBOARD_URL ?? `${originOf()}/dashboard/`

  async function startRun(job: Job, trigger: string): Promise<RunRecord> {
    const settings = o.settings !== undefined ? o.settings : await settingsFile(projectDir);
    if (settings !== undefined) {
      const problems = await Workspace.saveConfig(store(), settings);
      if (problems.length) throw new SettingsError(problems);
    }
    return launchRun(job, trigger);
  }

  async function launchRun(job: Job, trigger: string): Promise<RunRecord> {
    const rec = await queueRun(store(), job, trigger);
    if (nodeHost) after(() => server.runStep(job, trigger, rec.id));
    else await o.launch(job, trigger, rec.id);
    return rec;
  }

  /** Who is calling the data functions now (REST, MCP, a plugin), for the plugins' `onDataCall`. */
  type CallScope = Pick<DataCall, "surface" | "plugin" | "client" | "viewer"> & { waitUntil(p: Promise<unknown>): void; origin: string };
  const callScope = new AsyncLocalStorage<CallScope>();
  const watchers = [...pluginMap.values()].filter((p) => p.onDataCall);
  const later = (p: Promise<unknown>) => after(() => p.catch((e) => console.error("plugin work failed", e)));
  // (REST and MCP scopes start onDataCall themselves with `after`; `waitUntil` there is for the watchers' own work)
  const clientOf = (req: Request) => (req.headers.get("x-api-client")?.trim() || req.headers.get("user-agent")?.trim() || "unknown").slice(0, 120);

  /** Calls a data function and tells the plugins that watch calls (after the answer, never delaying it). */
  async function observedCall(name: string, args: unknown, s: CallScope | undefined): Promise<unknown> {
    const d = dataApi();
    if (!watchers.length || !s) return d.call(name, args);
    const t0 = performance.now();
    const report = (r: Pick<DataCall, "ok" | "status" | "error" | "result">) => {
      const { waitUntil, origin, ...who } = s;
      const call: DataCall = { ...who, tool: name, args, ms: Math.round(performance.now() - t0), ...r };
      const ctx = pluginContext({ waitUntil, origin }, false);
      const tell = () => Promise.all(watchers.map((p) => Promise.resolve().then(() => p.onDataCall!(call, ctx))
        .catch((e) => console.error(`plugin ${p.id} onDataCall failed`, e))));
      // REST / MCP: once the response is sent; a plugin's call: with the plugin's own work (it may answer later)
      if (s.surface === "plugin") waitUntil(tell());
      else after(tell);
    };
    try {
      const out = await d.call(name, args);
      report({ ok: true, status: 200, result: out });
      return out;
    } catch (e) {
      const status = e instanceof DataError ? e.status : 500;
      report({ ok: false, status, error: String((e as Error)?.message ?? e).slice(0, 300) });
      throw e;
    }
  }

  /** The data functions as a plugin sees them: its calls are reported as surface "plugin" (unless `observe` is off). */
  function pluginData(c: { waitUntil(p: Promise<unknown>): void; origin: string }, plugin: string | undefined, observe: boolean): DataApi {
    const d = dataApi();
    if (!observe || !watchers.length) return d;
    return new Proxy(d, {
      get(target, key) {
        if (key === "call") return (name: string, args: unknown) => observedCall(name, args, { surface: "plugin", plugin, ...c });
        const v = Reflect.get(target, key, target);
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
  }

  function pluginContext(c: { waitUntil(p: Promise<unknown>): void; origin: string }, observe = true, plugin?: string): PluginContext {
    const s = store();
    return {
      store: s,
      data: pluginData(c, plugin, observe),
      env,
      connections: connectionsFromEnv(s, env),
      config: async () => (await readJson<Record<string, unknown>>(s, "config.json")) ?? {},
      startRun,
      waitUntil: c.waitUntil,
      origin: c.origin,
    };
  }

  function dataError(e: unknown): Response {
    if (e instanceof DataError) return Response.json({ error: e.message, ...e.extra }, { status: e.status });
    console.error(e);
    return Response.json({ error: "internal error" }, { status: 500 });
  }

  /** A function's result as JSON, a PNG (charts), or CSV (`?format=csv`) when the function has a table form. */
  async function callByPath(req: Request, who: string, path: string, args: (tool: NonNullable<Awaited<ReturnType<DataApi["toolByPath"]>>>) => unknown, format: string | null) {
    try {
      const d = dataApi();
      const tool = await d.toolByPath(path);
      if (!tool) return Response.json({ error: `no such function: ${path} (GET /api/v1 lists them)` }, { status: 404 });
      const out = await observedCall(tool.name, args(tool), { surface: "rest", client: clientOf(req), viewer: who, waitUntil: later, origin: originOf(req) });
      const img = imageOf(out);
      if (img) {
        if (format === "json") return Response.json({ title: img.title, data: img.data, png_base64: Buffer.from(img.png).toString("base64") });
        return new Response(new Uint8Array(img.png), { headers: { "content-type": "image/png" } });
      }
      if (format === "csv") {
        if (!tool.csv) return Response.json({ error: `${tool.path} has no CSV form` }, { status: 400 });
        return new Response(toCsv(tool.csv(out)), { headers: { "content-type": "text/csv; charset=utf-8" } });
      }
      return Response.json(out);
    } catch (e) {
      return dataError(e);
    }
  }

  let mcp: Promise<(req: Request) => Promise<Response>> | undefined;
  /** The remote MCP server: the same functions as the REST API, read-only. Built once per function instance. */
  function mcpHandler() {
    mcp ??= (async () => {
      const { createMcpHandler } = await import("mcp-handler");
      const d = dataApi();
      const { tools, object } = await d.schemaTools();
      const cfg = await readJson<{ site?: string }>(d.store, "config.json");
      return createMcpHandler(
        (server) => {
          // the input schemas are zod types of the core's own bundled zod (Standard Schema): typed loosely here
          const reg = server as unknown as { registerTool(name: string, config: object, cb: (args: unknown) => Promise<object>): void };
          for (const t of tools) {
            reg.registerTool(
              t.name,
              { title: t.title, description: t.description, inputSchema: object(t.input), annotations: { readOnlyHint: true, openWorldHint: false } },
              async (args: unknown) => {
                try {
                  const out = await observedCall(t.name, args, callScope.getStore() ?? { surface: "mcp", waitUntil: later, origin: originOf() });
                  const img = imageOf(out);
                  if (img) {
                    return { content: [
                      { type: "image" as const, data: Buffer.from(img.png).toString("base64"), mimeType: "image/png" },
                      { type: "text" as const, text: JSON.stringify({ title: img.title, data: img.data }) },
                    ] };
                  }
                  return { content: [{ type: "text" as const, text: JSON.stringify(out) }] };
                } catch (e) {
                  const text = e instanceof DataError ? JSON.stringify({ error: e.message, ...e.extra }) : `internal error: ${(e as Error).message}`;
                  return { content: [{ type: "text" as const, text }], isError: true };
                }
              },
            );
          }
        },
        { instructions: dataInstructions(cfg?.site), serverInfo: { name: "content-engineer", version: "0.0.0" } },
      );
    })().catch((e) => {
      mcp = undefined; // try again on the next request
      throw e;
    });
    return mcp;
  }
  const mcpAnswer = async (req: Request) => {
    try {
      const handler = await mcpHandler();
      return await callScope.run({ surface: "mcp", client: clientOf(req), viewer: "api-key", waitUntil: later, origin: originOf(req) }, () => handler(req));
    } catch (e) {
      return dataError(e);
    }
  };

  const runs: ContentEngineerServer["runs"] = {
    /** The latest runs (without their logs). Also for the owner's browser (signed in with the key), to read errors. */
    GET: async (req: Request) => {
      if (!ownerOk(req, env)) return unauthorized();
      const limit = Math.min(Number(new URL(req.url).searchParams.get("limit")) || 20, 100);
      const list = await listRuns(store(), limit);
      return Response.json({ runs: list.map(({ log: _log, ...r }) => r) });
    },
    /** Starts a job: `{"kind":"week"}`, `{"kind":"history","weeks":52}`, `{"kind":"backfill","weeks":["2026-11-29"]}`, `{"kind":"analyze"}`, … */
    POST: async (req: Request) => {
      if (!apiKeyOk(req, env)) return unauthorized();
      let job;
      try {
        job = parseJob(await req.json());
      } catch (e) {
        return Response.json({ error: e instanceof BadJob ? e.message : "body: a JSON job" }, { status: 400 });
      }
      try {
        const rec = await startRun(job, "api");
        return Response.json({ id: rec.id, status: rec.status }, { status: 202 });
      } catch (e) {
        if (e instanceof SettingsError) return settingsError(e);
        throw e;
      }
    },
  };

  const server: ContentEngineerServer = {
    pluginMap,
    dataApi,
    startRun,

    /** The run itself, for the project's workflow step: the core job in a sandbox, then the plugins' afterRun. */
    async runStep(job: Job, trigger: string, id: string) {
      const rec = await runJob({ ...runnerDeps(), plugins: pluginFolders(pluginMap.values()) }, job, { trigger, id });
      // history goes on in the next run, each one short; the plugins hear about the last one only
      const nextJob = nextHistoryJob(rec);
      if (nextJob) {
        try {
          const next = await launchRun(nextJob, trigger);
          await setNext(store(), rec.id, next.id);
          return { id: rec.id, status: rec.status, plugins: [], next: next.id };
        } catch (e) {
          console.error(`history: the next run did not start: ${(e as Error).message}`);
        }
      }
      const work: Promise<unknown>[] = [];
      const notified = await afterRun(pluginMap.values(), rec, pluginContext({ waitUntil: (p) => work.push(p), origin: originOf() }));
      await Promise.allSettled(work);
      for (const n of notified) if (n.error) console.error(`plugin ${n.id} afterRun failed: ${n.error}`);
      return { id: rec.id, status: rec.status, plugins: notified };
    },

    /** /api/runs */
    runs,
    /** /api/runs/[id] */
    run: {
      GET: (async (req, ctx) => {
        if (!ownerOk(req, env)) return unauthorized();
        const rec = await getRun(store(), (await ctx.params).id);
        return rec ? Response.json(rec) : Response.json({ error: "no such run" }, { status: 404 });
      }) as Handler,
    },
    /** /api/cron/week: the weekly schedule (vercel.json). `CE_SCHEDULE=off` turns it off (test copies). */
    cronWeek: {
      GET: async (req: Request) => {
        if (!cronOk(req, env)) return unauthorized();
        if (env.CE_SCHEDULE === "off") return Response.json({ skipped: "CE_SCHEDULE=off" });
        try {
          const rec = await startRun({ kind: "week" }, "schedule");
          return Response.json({ id: rec.id });
        } catch (e) {
          if (e instanceof SettingsError) {
            console.error(e.message);
            return settingsError(e);
          }
          throw e;
        }
      },
    },

    /** /api/v1: the data functions (name, REST path, description, JSON Schema of the arguments). */
    functions: {
      GET: async (req: Request) => {
        if (!dataViewer(req, env)) return unauthorized();
        try {
          return Response.json({ functions: await dataApi().tools() });
        } catch (e) {
          return dataError(e);
        }
      },
    },
    /** /api/v1/openapi.json: the data functions as OpenAPI 3.1 (public, so tools can import it; no data in it). */
    openapi: {
      GET: async (req: Request) => {
        try {
          return Response.json(openapiDoc(await dataApi().tools(), originOf(req)), { headers: { "cache-control": "public, max-age=300" } });
        } catch (e) {
          return dataError(e);
        }
      },
    },
    /** /api/health: public; the latest week and the last run, nothing else. */
    health: {
      GET: async () => {
        try {
          const [snaps, runs] = await Promise.all([
            dataApi().call("list_snapshots", {}).catch(() => null) as Promise<{ latest?: string; snapshots?: unknown[] } | null>,
            listRuns(store(), 1),
          ]);
          const last = runs[0];
          return Response.json({
            ok: true, latest: snaps?.latest ?? null, snapshots: snaps?.snapshots?.length ?? 0,
            lastRun: last ? { status: last.status, job: last.job.kind, started: last.started } : null,
            docs: "/api/v1/openapi.json", mcp: "/api/mcp",
          }, { headers: { "cache-control": "no-store" } });
        } catch (e) {
          return dataError(e);
        }
      },
    },
    /** /api/v1/[...path]: GET with the arguments in the query (`?format=csv`), POST with a JSON body. */
    function: {
      GET: (async (req, ctx) => {
        const who = dataViewer(req, env);
        if (!who) return unauthorized();
        const q = new URL(req.url).searchParams;
        return callByPath(req, who.sub, (await ctx.params).path.join("/"), (tool) => DataApi.argsFromQuery(tool, q), q.get("format"));
      }) as Handler,
      POST: (async (req, ctx) => {
        const who = dataViewer(req, env);
        if (!who) return unauthorized();
        let body: unknown;
        try {
          body = await req.json();
        } catch {
          return Response.json({ error: "body: JSON arguments" }, { status: 400 });
        }
        return callByPath(req, who.sub, (await ctx.params).path.join("/"), () => body, new URL(req.url).searchParams.get("format"));
      }) as Handler,
    },

    /** /api/mcp: remote MCP (streamable HTTP) with `Authorization: Bearer <CE_API_KEY>`. */
    mcp: (async (req) => (apiKeyOk(req, env) ? mcpAnswer(req) : unauthorized())) as Handler,
    /** /api/mcp/k/[key]: the same for clients that take only a URL. The key is in the URL (logs, history). */
    mcpByUrlKey: (async (req, ctx) => (keyOk((await ctx.params).key, env) ? mcpAnswer(req) : unauthorized())) as Handler,

    /** /api/plugins/[...path]: each plugin checks its own callers (e.g. Slack's request signature). */
    plugins: (async (req, ctx) => {
      const path = (await ctx.params).path;
      const context = pluginContext({ waitUntil: later, origin: originOf(req) }, true, path[0]);
      return pluginRoute(pluginMap, req, path, context);
    }) as Handler,

    /** /api/proxy/bing/[[...path]]: Bing's key goes in the query, so the run sandbox's proxy forwards Bing here. */
    bing: (async (req) => (await bingKeyProxy(env))(req)) as Handler,

    /** /dashboard/[[...path]]: the files the last run published (site/), for signed-in viewers. */
    dashboard: {
      GET: (async (req, ctx) => {
        const url = new URL(req.url);
        // the app loads ./data/… relative to its page: it must be served at /dashboard/, not /dashboard
        if (url.pathname === "/dashboard") return Response.redirect(new URL(`/dashboard/${url.search}`, url), 308);
        const path = (((await ctx.params).path as string[] | undefined) ?? []).join("/") + (url.pathname.endsWith("/") && url.pathname !== "/dashboard/" ? "/" : "");
        if (!viewer(req, [], env)) return signInFirst(req, path, env);
        return dashboardFile(store(), path, req);
      }) as Handler,
    },
    /** /d/[name]/[[...path]]: the project's own dashboards; `dashboards/<name>/.access` narrows who sees one. */
    projectDashboard: {
      GET: (async (req, ctx) => {
        const url = new URL(req.url);
        const { name, path = [] } = (await ctx.params) as { name: string; path?: string[] };
        if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) return new Response("not found", { status: 404 });
        if (url.pathname === `/d/${name}`) return Response.redirect(new URL(`/d/${name}/${url.search}`, url), 308);
        const rel = path.join("/") + (url.pathname.endsWith("/") && path.length ? "/" : "");
        // read at run time from the deployment's files (the build copies dashboards/ into the function)
        const dir = join(o.dashboardsDir ?? join(projectDir, "dashboards"), name);
        const access = await readFile(join(dir, ".access"), "utf8").then(parseAccessList, () => null);
        if (!viewer(req, [access], env)) return signInFirst(req, rel, env);
        return folderFile(dir, rel, req);
      }) as Handler,
    },

    /** /login: Google (when set up), the dashboard password or the API key; all issue the same session. */
    login: {
      GET: async (req: Request) => loginPage(safeNext(new URL(req.url).searchParams.get("next")), "", googleConfigured(env)),
      POST: async (req: Request) => {
        const form = await req.formData();
        const next = safeNext(String(form.get("next") ?? ""));
        const key = sessionKey(env);
        if (!key) return loginPage(next, "Sign-in is not set up on this server (CE_SECRET).", googleConfigured(env));
        const got = String(form.get("key") ?? "");
        const who: Omit<Session, "exp"> | null = keyOk(got, env) ? { sub: "api-key", via: "key" }
          : passwordOk(got, env) ? { sub: passwordSub(env), via: "password" } : null;
        if (!who) return loginPage(next, "That password is not valid.", googleConfigured(env));
        return new Response(null, { status: 303, headers: { location: next, "set-cookie": sessionCookie(signSession(who, key)) } });
      },
    },
    loginGoogle: {
      /** To Google, from the public origin (the redirect URI registered there; the state cookie must be on that host). */
      GET: async (req: Request) => {
        const next = safeNext(new URL(req.url).searchParams.get("next"));
        const key = sessionKey(env);
        if (!googleConfigured(env) || !key) return loginPage(next, "Google sign-in is not set up on this server.");
        const origin = originOf(req), here = new URL(req.url);
        if (here.origin !== origin) return Response.redirect(`${origin}${here.pathname}${here.search}`, 303);
        return googleStart(next, origin, env, key);
      },
      /** Back from Google: the session, or the sign-in page with the reason. */
      callback: async (req: Request) => {
        const key = sessionKey(env);
        if (!googleConfigured(env) || !key) return loginPage("/dashboard/", "Google sign-in is not set up on this server.");
        const r = await googleCallback(req, originOf(req), env, key);
        if ("error" in r) {
          const page = loginPage(r.next, r.error, true);
          page.headers.append("set-cookie", clearGoogleState(key));
          return page;
        }
        const headers = new Headers({ location: r.next });
        headers.append("set-cookie", sessionCookie(signSession({ sub: r.email, via: "google" }, key)));
        headers.append("set-cookie", clearGoogleState(key));
        return new Response(null, { status: 303, headers });
      },
    },
    connect: connectHandlers({
      connections: () => connectionsFromEnv(store(), env),
      origin: (req) => originOf(req),
      ownerOnly: (req, next) => {
        if (ownerOk(req, env)) return null;
        if (viewer(req, [], env)) return page("Owner only", `<p>Connecting a service needs the project's API key. <a href="/logout">Sign out</a>, then sign in with the API key (CE_API_KEY) instead of the password or Google.</p>`, 403);
        return Response.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, originOf(req)), 303);
      },
    }) as ContentEngineerServer["connect"],
    /** /logout */
    logout: { GET: async () => new Response(null, { status: 303, headers: { location: "/login", "set-cookie": sessionCookie(null) } }) },
  };
  // the weekly schedule on the Node host (on Vercel: vercel.json's cron calls /api/cron/week)
  if (nodeHost && env.CE_SCHEDULE !== "off" && o.schedule !== false) weeklyTimer(() => startRun({ kind: "week" }, "schedule"));
  return server;
}

