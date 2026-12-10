/**
 * Every route of a content-engineer project as one Fastify plugin. The core's handlers are web-standard (Request →
 * Response); this file turns Fastify's request into a Request and the Response back into Fastify's reply.
 *
 *   import Fastify from "fastify";
 *   import { contentEngineerRoutes } from "@focusreactive/content-engineer-dashboard-core/fastify";
 *   const app = Fastify();
 *   await app.register(contentEngineerRoutes(ce));
 *
 * The plugin takes every request body as raw bytes (the handlers read it themselves: JSON, forms, Slack's signed
 * bodies), inside its own scope only, so the project's own routes keep Fastify's parsers.
 */
import { Readable } from "node:stream";
import type { FastifyInstance, FastifyReply, FastifyRequest, HTTPMethods } from "fastify";
import type { ContentEngineerServer } from "./server/index.js";

type Handler = (req: Request, ctx: { params: Promise<Record<string, unknown>> }) => Promise<Response>;

/** Each route: path (Fastify syntax), methods, handler, and how its params look to the handler. */
export interface CoreRoute {
  path: string;
  methods: HTTPMethods[];
  handler: Handler;
  /** The handler's params from Fastify's: `*` → `path` (segments), named params as they are. */
  catchAll?: boolean;
}

/** The project's routes, in one list (the same addresses the Next.js template had). */
export function coreRoutes(ce: ContentEngineerServer): CoreRoute[] {
  const s = (h: (req: Request) => Promise<Response>): Handler => (req) => h(req);
  const h = (x: unknown) => x as Handler;
  return [
    // the site's root opens the dashboard
    { path: "/", methods: ["GET"], handler: async (req) => Response.redirect(new URL("/dashboard/", req.url), 307) },
    { path: "/api/health", methods: ["GET"], handler: s(ce.health.GET) },
    { path: "/api/cron/week", methods: ["GET"], handler: s(ce.cronWeek.GET) },
    { path: "/api/runs", methods: ["GET"], handler: s(ce.runs.GET) },
    { path: "/api/runs", methods: ["POST"], handler: s(ce.runs.POST) },
    { path: "/api/runs/:id", methods: ["GET"], handler: h(ce.run.GET) },
    { path: "/api/v1", methods: ["GET"], handler: s(ce.functions.GET) },
    { path: "/api/v1/openapi.json", methods: ["GET"], handler: s(ce.openapi.GET) },
    { path: "/api/v1/*", methods: ["GET"], handler: h(ce.function.GET), catchAll: true },
    { path: "/api/v1/*", methods: ["POST"], handler: h(ce.function.POST), catchAll: true },
    { path: "/api/mcp", methods: ["GET", "POST", "DELETE"], handler: h(ce.mcp) },
    { path: "/api/mcp/k/:key", methods: ["GET", "POST", "DELETE"], handler: h(ce.mcpByUrlKey) },
    { path: "/api/plugins/*", methods: ["GET", "POST"], handler: h(ce.plugins), catchAll: true },
    { path: "/api/proxy/bing", methods: ["GET", "POST"], handler: h(ce.bing), catchAll: true },
    { path: "/api/proxy/bing/*", methods: ["GET", "POST"], handler: h(ce.bing), catchAll: true },
    { path: "/dashboard", methods: ["GET"], handler: h(ce.dashboard.GET), catchAll: true },
    { path: "/dashboard/*", methods: ["GET"], handler: h(ce.dashboard.GET), catchAll: true },
    { path: "/d/:name", methods: ["GET"], handler: h(ce.projectDashboard.GET), catchAll: true },
    { path: "/d/:name/*", methods: ["GET"], handler: h(ce.projectDashboard.GET), catchAll: true },
    { path: "/login", methods: ["GET"], handler: s(ce.login.GET) },
    { path: "/login", methods: ["POST"], handler: s(ce.login.POST) },
    { path: "/login/google", methods: ["GET"], handler: s(ce.loginGoogle.GET) },
    { path: "/login/google/callback", methods: ["GET"], handler: s(ce.loginGoogle.callback) },
    { path: "/logout", methods: ["GET"], handler: s(ce.logout.GET) },
    { path: "/connect/:service", methods: ["GET"], handler: h(ce.connect.GET) },
    { path: "/connect/:service", methods: ["POST"], handler: h(ce.connect.POST) },
    { path: "/connect/:service/callback", methods: ["GET"], handler: h(ce.connect.callback) },
  ];
}

/** Fastify's request as a web Request (the full URL, headers, the raw body). */
export function toRequest(req: FastifyRequest): Request {
  const proto = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim() || req.protocol || "http";
  const host = (req.headers["x-forwarded-host"] as string | undefined)?.split(",")[0]?.trim() || req.headers.host || "localhost";
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [String(v)]) headers.append(k, one);
  }
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : (req.body as Buffer | undefined);
  return new Request(`${proto}://${host}${req.url}`, { method: req.method, headers, body: body?.length ? new Uint8Array(body) : undefined });
}

/** A web Response sent through Fastify's reply (status, every header including each set-cookie, streamed body). */
export async function sendResponse(reply: FastifyReply, res: Response): Promise<FastifyReply> {
  reply.code(res.status);
  const cookies = res.headers.getSetCookie();
  res.headers.forEach((v, k) => {
    if (k !== "set-cookie") reply.header(k, v);
  });
  if (cookies.length) reply.header("set-cookie", cookies);
  if (!res.body) return reply.send();
  return reply.send(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream));
}

/** The params as the handlers expect them: `path` as segments for catch-all routes (trailing slash dropped). */
function paramsOf(req: FastifyRequest, catchAll?: boolean): Record<string, unknown> {
  const { "*": rest, ...named } = (req.params ?? {}) as Record<string, string>;
  return catchAll ? { ...named, path: (rest ?? "").split("/").filter(Boolean) } : named;
}

/** Every core route as a Fastify plugin (encapsulated: its raw-body parser does not reach the project's routes). */
export function contentEngineerRoutes(ce: ContentEngineerServer) {
  return async function routes(app: FastifyInstance) {
    app.removeAllContentTypeParsers();
    app.addContentTypeParser("*", { parseAs: "buffer" }, (_req, body, done) => done(null, body));
    for (const r of coreRoutes(ce)) {
      app.route({
        method: r.methods,
        url: r.path,
        bodyLimit: 16 * 1024 * 1024,
        handler: async (req, reply) => sendResponse(reply, await r.handler(toRequest(req), { params: Promise.resolve(paramsOf(req, r.catchAll)) })),
      });
    }
  };
}
