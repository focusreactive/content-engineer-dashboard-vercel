import { describe, expect, it, vi } from "vitest";
import Fastify from "fastify";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryStore, PUBLISHED_MANIFEST, writeJson } from "../src/index.js";
import { contentEngineer } from "../src/server/index.js";
import { contentEngineerRoutes, coreRoutes } from "../src/fastify.js";
import type { ServerPlugin } from "../src/plugins.js";

const KEY = "k".repeat(20);
const env = { CE_API_KEY: KEY, CE_SECRET: "s".repeat(32), CRON_SECRET: "cron-secret-123", CE_ACCESS: "example.com", CE_DASHBOARD_PASSWORD: "test-pass-1" };

async function app() {
  const store = new MemoryStore();
  await store.put("site/index.html", "<html>app</html>");
  await store.put("site/data/x.json", '{"a":1}');
  await writeJson(store, PUBLISHED_MANIFEST, { "site/index.html": "a".repeat(64), "site/data/x.json": "b".repeat(64) });
  const dir = await mkdtemp(join(tmpdir(), "ce-fy-"));
  await mkdir(join(dir, "dashboards", "team"), { recursive: true });
  await writeFile(join(dir, "dashboards", "team", "index.html"), "<h1>team</h1>");
  const seen: { path: string[]; body: string; method: string }[] = [];
  const echo: ServerPlugin = {
    id: "echo", api: 1,
    routes: { hook: async (req, _ctx, path) => { seen.push({ path, body: await req.text(), method: req.method }); return Response.json({ ok: true }); } },
  };
  const launch = vi.fn(async () => {});
  const ce = contentEngineer({ plugins: [echo], launch, after: () => {}, env, store, projectDir: dir });
  const f = Fastify();
  f.get("/own", async () => ({ own: true })); // the project's own route keeps Fastify's JSON parser
  f.post("/own", async (req) => ({ got: req.body }));
  await f.register(contentEngineerRoutes(ce));
  await f.ready();
  return { f, launch, seen };
}

describe("Fastify routes", () => {
  it("every address of the old Next.js app is routed", async () => {
    const paths = coreRoutes(contentEngineer({ plugins: [], launch: async () => {}, env, store: new MemoryStore() })).map((r) => `${r.methods.join(",")} ${r.path}`);
    expect(paths).toEqual(expect.arrayContaining(["GET /api/health", "POST /api/runs", "GET /api/runs/:id", "GET /api/v1/*", "GET,POST,DELETE /api/mcp", "GET,POST /api/plugins/*", "GET /dashboard/*", "GET /d/:name/*", "POST /login", "GET /logout"]));
  });

  it("health, auth, runs with a JSON body", async () => {
    const { f, launch } = await app();
    expect((await f.inject({ url: "/api/health" })).statusCode).toBe(200);
    expect((await f.inject({ method: "POST", url: "/api/runs", payload: { kind: "analyze" } })).statusCode).toBe(401);
    const ok = await f.inject({ method: "POST", url: "/api/runs", headers: { authorization: `Bearer ${KEY}`, "content-type": "application/json" }, payload: '{"kind":"analyze"}' });
    expect(ok.statusCode).toBe(202);
    expect(launch).toHaveBeenCalledWith({ kind: "analyze" }, "api", ok.json().id);
    const run = await f.inject({ url: `/api/runs/${ok.json().id}`, headers: { authorization: `Bearer ${KEY}` } });
    expect(run.json().status).toBe("queued");
  });

  it("login form → cookie → dashboard files; /dashboard redirects to /dashboard/", async () => {
    const { f } = await app();
    expect((await f.inject({ url: "/" })).headers.location).toMatch(/\/dashboard\/$/);
    expect((await f.inject({ url: "/dashboard" })).headers.location).toMatch(/\/dashboard\/$/);
    expect((await f.inject({ url: "/dashboard/" })).headers.location).toMatch(/\/login\?next=%2Fdashboard%2F$/);
    const login = await f.inject({ method: "POST", url: "/login", headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "key=test-pass-1&next=%2Fdashboard%2F" });
    expect(login.statusCode).toBe(303);
    const cookie = String(login.headers["set-cookie"]).split(";")[0];
    const page = await f.inject({ url: "/dashboard/", headers: { cookie } });
    expect(page.body).toBe("<html>app</html>");
    expect((await f.inject({ url: "/dashboard/data/x.json", headers: { cookie } })).body).toBe('{"a":1}');
    expect((await f.inject({ url: "/d/team/", headers: { cookie } })).body).toBe("<h1>team</h1>");
  });

  it("plugin routes get the path as segments and the raw body; the project's own routes keep their parsers", async () => {
    const { f, seen } = await app();
    const r = await f.inject({ method: "POST", url: "/api/plugins/echo/hook/a/b/", headers: { "content-type": "application/json" }, payload: '{"x": 1}' });
    expect(r.json()).toEqual({ ok: true });
    expect(seen[0]).toEqual({ path: ["a", "b"], body: '{"x": 1}', method: "POST" });
    expect((await f.inject({ method: "POST", url: "/own", payload: { y: 2 } })).json()).toEqual({ got: { y: 2 } });
  });

  it("data functions answer through the adapter (key in the header)", async () => {
    const { f } = await app();
    expect((await f.inject({ url: "/api/v1" })).statusCode).toBe(401);
    expect((await f.inject({ url: "/api/v1/openapi.json", headers: { authorization: `Bearer ${KEY}` } })).statusCode).not.toBe(401);
  });
});
