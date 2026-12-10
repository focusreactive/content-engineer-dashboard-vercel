import { describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { MemoryStore, PUBLISHED_MANIFEST, SESSION_COOKIE, sessionKey, signSession, writeJson } from "../src/index.js";
import { contentEngineer } from "../src/server/index.js";
import type { DataCall, ServerPlugin } from "../src/plugins.js";

const KEY = "k".repeat(20);
const env = { CE_API_KEY: KEY, CE_SECRET: "s".repeat(32), CRON_SECRET: "cron-secret-123", CE_ACCESS: "example.com" };
const params = (p: object) => ({ params: Promise.resolve(p) });

async function server(extra: Record<string, string> = {}, settings?: unknown) {
  const store = new MemoryStore();
  await store.put("site/index.html", "<html>app</html>");
  await writeJson(store, PUBLISHED_MANIFEST, { "site/index.html": "a".repeat(64) });
  const dir = await mkdtemp(join(tmpdir(), "ce-dash-"));
  await mkdir(join(dir, "team"));
  await writeFile(join(dir, "team", "index.html"), "<h1>team</h1>");
  await writeFile(join(dir, "team", ".access"), "anna@example.com");
  const launch = vi.fn(async () => {});
  const ce = contentEngineer({ plugins: [], launch, after: () => {}, env: { ...env, ...extra }, store, dashboardsDir: dir, settings });
  return { ce, launch, store };
}
const cookie = (email: string) => `${SESSION_COOKIE}=${signSession({ sub: email, via: "google" }, sessionKey(env)!)}`;

describe("the project server", () => {
  it("runs: key only; a job is queued and its workflow launched", async () => {
    const { ce, launch } = await server();
    expect((await ce.runs.POST(new Request("https://app/api/runs", { method: "POST", body: '{"kind":"analyze"}' }))).status).toBe(401);
    const res = await ce.runs.POST(new Request("https://app/api/runs", { method: "POST", body: '{"kind":"analyze"}', headers: { authorization: `Bearer ${KEY}` } }));
    expect(res.status).toBe(202);
    const { id } = (await res.json()) as { id: string };
    expect(launch).toHaveBeenCalledWith({ kind: "analyze" }, "api", id);
    const bad = await ce.runs.POST(new Request("https://app/api/runs", { method: "POST", body: '{"kind":"rm -rf"}', headers: { authorization: `Bearer ${KEY}` } }));
    expect(bad.status).toBe(400);
    const run = await ce.run.GET(new Request(`https://app/api/runs/${id}`, { headers: { authorization: `Bearer ${KEY}` } }), params({ id }));
    expect(((await run.json()) as { status: string }).status).toBe("queued");
    // the owner's browser (signed in with the key) reads runs; a Google viewer does not
    const owner = `${SESSION_COOKIE}=${signSession({ sub: "api-key", via: "key" }, sessionKey(env)!)}`;
    expect((await ce.runs.GET(new Request("https://app/api/runs", { headers: { cookie: owner } }))).status).toBe(200);
    expect((await ce.runs.GET(new Request("https://app/api/runs", { headers: { cookie: cookie("bob@example.com") } }))).status).toBe(401);
  });

  it("cron: the secret, and CE_SCHEDULE=off", async () => {
    const { ce, launch } = await server();
    expect((await ce.cronWeek.GET(new Request("https://app/api/cron/week"))).status).toBe(401);
    await ce.cronWeek.GET(new Request("https://app/api/cron/week", { headers: { authorization: "Bearer cron-secret-123" } }));
    expect(launch).toHaveBeenCalledWith({ kind: "week" }, "schedule", expect.any(String));
    const off = await server({ CE_SCHEDULE: "off" });
    expect(await (await off.ce.cronWeek.GET(new Request("https://app/api/cron/week", { headers: { authorization: "Bearer cron-secret-123" } }))).json()).toEqual({ skipped: "CE_SCHEDULE=off" });
  });

  it("dashboard: /dashboard → /dashboard/, signed out → sign-in, signed in → the app, not on the list → 403", async () => {
    const { ce } = await server();
    expect((await ce.dashboard.GET(new Request("https://app/dashboard"), params({}))).headers.get("location")).toBe("https://app/dashboard/");
    const out = await ce.dashboard.GET(new Request("https://app/dashboard/"), params({}));
    expect(out.headers.get("location")).toBe("https://app/login?next=%2Fdashboard%2F");
    const ok = await ce.dashboard.GET(new Request("https://app/dashboard/", { headers: { cookie: cookie("bob@example.com") } }), params({}));
    expect(await ok.text()).toBe("<html>app</html>");
    expect((await ce.dashboard.GET(new Request("https://app/dashboard/", { headers: { cookie: cookie("eve@other.com") } }), params({}))).status).toBe(403);
  });

  it("project dashboards: .access narrows the project's list", async () => {
    const { ce } = await server();
    const get = (email: string) => ce.projectDashboard.GET(new Request("https://app/d/team/", { headers: { cookie: cookie(email) } }), params({ name: "team", path: [] }));
    expect(await (await get("anna@example.com")).text()).toBe("<h1>team</h1>");
    expect((await get("bob@example.com")).status).toBe(403);
    expect((await ce.projectDashboard.GET(new Request("https://app/d/../x/"), params({ name: "..", path: [] }))).status).toBe(404);
  });

  it("connect: owner only (API key session); status, disconnect, a callback without a code", async () => {
    const { Connections } = await import("../src/mcp/oauth.js");
    const { ce, store } = await server();
    const owner = `${SESSION_COOKIE}=${signSession({ sub: "api-key", via: "key" }, sessionKey(env)!)}`;
    const get = (c?: string, svc = "otterly") => ce.connect.GET(new Request(`https://app/connect/${svc}`, c ? { headers: { cookie: c } } : {}), params({ service: svc }));
    expect((await get()).headers.get("location")).toBe("https://app/login?next=%2Fconnect%2Fotterly");
    expect((await get(cookie("bob@example.com"))).status).toBe(403);
    expect((await get(owner, "nope")).status).toBe(404);
    expect(await (await get(owner)).text()).toContain("Not connected");
    await new Connections(store, env.CE_SECRET).save({ service: "otterly", accessToken: "t", tokenEndpoint: "https://x/token", clientId: "c",
      resource: "https://x", connectedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 10 * 864e5 + 6e4).toISOString() });
    const html = await (await get(owner)).text();
    expect(html).toContain("Connected, for 10 more days");
    expect(html).not.toContain(">t<");
    const other = await ce.connect.POST(new Request("https://app/connect/otterly", { method: "POST", headers: { cookie: owner, origin: "https://evil.example" }, body: new URLSearchParams({ do: "disconnect" }) }), params({ service: "otterly" }));
    expect(other.status).toBe(403);
    const off = await ce.connect.POST(new Request("https://app/connect/otterly", { method: "POST", headers: { cookie: owner, origin: "https://app" }, body: new URLSearchParams({ do: "disconnect" }) }), params({ service: "otterly" }));
    expect(off.headers.get("location")).toBe("https://app/connect/otterly");
    expect(await (await get(owner)).text()).toContain("Not connected");
    const cb = await ce.connect.callback(new Request("https://app/connect/otterly/callback?error=access_denied", { headers: { cookie: owner } }), params({ service: "otterly" }));
    expect(cb.status).toBe(400);
    expect(await cb.text()).toContain("access_denied");
  });

  it("login: the key gives a session cookie; a wrong key does not", async () => {
    const { ce } = await server();
    const form = (key: string) => new Request("https://app/login", { method: "POST", body: new URLSearchParams({ key, next: "/dashboard/" }) });
    expect((await ce.login.POST(form("nope"))).status).toBe(401);
    const ok = await ce.login.POST(form(KEY));
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toBe("/dashboard/");
    expect(ok.headers.get("set-cookie")).toMatch(new RegExp(`^${SESSION_COOKIE}=`));
  });

  it("dashboard password: views the dashboard, never runs; changing it signs everyone out", async () => {
    const { ce } = await server({ CE_DASHBOARD_PASSWORD: "test-pass-1" });
    const form = (key: string) => new Request("https://app/login", { method: "POST", body: new URLSearchParams({ key, next: "/dashboard/" }) });
    const ok = await ce.login.POST(form("test-pass-1"));
    expect(ok.status).toBe(303);
    const c = ok.headers.get("set-cookie")!.split(";")[0];
    expect(await (await ce.dashboard.GET(new Request("https://app/dashboard/", { headers: { cookie: c } }), params({}))).text()).toBe("<html>app</html>");
    expect((await ce.runs.POST(new Request("https://app/api/runs", { method: "POST", body: '{"kind":"analyze"}', headers: { cookie: c } }))).status).toBe(401);
    const changed = await server({ CE_DASHBOARD_PASSWORD: "other-pass-2" });
    expect((await changed.ce.dashboard.GET(new Request("https://app/dashboard/", { headers: { cookie: c } }), params({}))).headers.get("location")).toBe("https://app/login?next=%2Fdashboard%2F");
    const short = await server({ CE_DASHBOARD_PASSWORD: "short" });
    expect((await short.ce.login.POST(form("short"))).status).toBe(401);
  });

  it("data functions: key or session; a cross-site POST with a cookie is refused", async () => {
    const { ce } = await server();
    expect((await ce.functions.GET(new Request("https://app/api/v1"))).status).toBe(401);
    const post = new Request("https://app/api/v1/site", { method: "POST", body: "{}", headers: { cookie: cookie("bob@example.com"), origin: "https://evil.test" } });
    expect((await ce.function.POST(post, params({ path: ["site"] }))).status).toBe(401);
  });

  it("settings from the repository: checked and stored before a run; problems stop it", async () => {
    const run = (ce: Awaited<ReturnType<typeof server>>["ce"]) =>
      ce.runs.POST(new Request("https://app/api/runs", { method: "POST", body: '{"kind":"week"}', headers: { authorization: `Bearer ${KEY}` } }));
    const bad = await server({}, { site: "https://example.com" });
    const res = await run(bad.ce);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { problems: string[] }).problems[0]).toMatch(/sources.gsc.property/);
    expect(bad.launch).not.toHaveBeenCalled();
    const settings = { site: "https://example.com", sources: { gsc: { property: "sc-domain:example.com" } } };
    const good = await server({}, settings);
    expect((await run(good.ce)).status).toBe(202);
    expect(JSON.parse(new TextDecoder().decode((await good.store.get("config.json"))!))).toEqual(settings);
  });

  it("x-api-key works like the bearer key", async () => {
    const { ce } = await server();
    expect((await ce.runs.GET(new Request("https://app/api/runs", { headers: { "x-api-key": KEY } }))).status).toBe(200);
    expect((await ce.runs.GET(new Request("https://app/api/runs", { headers: { "x-api-key": "wrong-key-wrong-key" } }))).status).toBe(401);
  });

  it("OpenAPI from the function list", async () => {
    const { openapiDoc } = await import("../src/server/index.js");
    const doc = openapiDoc([{ name: "get_page", title: "Page", path: "page", input: { type: "object", properties: { page: { type: "string", description: "URL" }, tags: { type: "array", items: { type: "string" } } }, required: ["page"] } }], "https://app") as any;
    const get = doc.paths["/api/v1/page"].get;
    expect(get.operationId).toBe("get_page");
    expect(get.parameters[0]).toMatchObject({ name: "page", in: "query", required: true, description: "URL", schema: { type: "string" } });
    expect(get.parameters[1]).toMatchObject({ style: "form", explode: false });
    expect(doc.servers[0].url).toBe("https://app");
  });

  it("onDataCall: REST, MCP-less plugin calls and errors are reported after the answer; the watcher's own calls are not", async () => {
    const FIX = join(import.meta.dirname, "fixtures", "demo");
    const store = new MemoryStore();
    const manifest: Record<string, string> = {};
    const walk = async (d: string): Promise<string[]> => (await Promise.all((await readdir(d, { withFileTypes: true }))
      .map((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)])))).flat();
    for (const f of await walk(join(FIX, "mcp"))) {
      const body = await readFile(f);
      const p = `.mcp/${relative(join(FIX, "mcp"), f)}`;
      await store.put(p, body);
      manifest[p] = createHash("sha256").update(body).digest("hex");
    }
    await store.put("config.json", await readFile(join(FIX, "config.json")));
    await writeJson(store, PUBLISHED_MANIFEST, manifest);
    const calls: DataCall[] = [];
    const later: (() => unknown)[] = [];
    const watcher: ServerPlugin = {
      id: "log",
      async onDataCall(call, ctx) {
        calls.push(call);
        await ctx.data.call("list_snapshots", {}); // not reported again
      },
      routes: { ask: async (_req, ctx) => Response.json(await ctx.data.call("list_snapshots", {})) },
    };
    const ce = contentEngineer({ plugins: [watcher], launch: async () => {}, after: (t) => later.push(t), env, store });
    const { functions } = (await (await ce.functions.GET(new Request("https://app/api/v1", { headers: { "x-api-key": KEY } }))).json()) as { functions: { name: string; path: string }[] };
    const path = functions.find((f) => f.name === "list_snapshots")!.path;
    const res = await ce.function.GET(new Request(`https://app/api/v1/${path}`, { headers: { "x-api-key": KEY, "x-api-client": "tests" } }), params({ path: path.split("/") }));
    expect(res.status).toBe(200);
    expect(calls).toEqual([]); // not before the answer
    const page = functions.find((f) => f.name === "get_page")!.path;
    expect((await ce.function.POST(new Request(`https://app/api/v1/${page}`, { method: "POST", body: '{"page":"/nope-nope/"}', headers: { authorization: `Bearer ${KEY}` } }), params({ path: page.split("/") }))).status).toBeGreaterThanOrEqual(400);
    expect((await ce.plugins(new Request("https://app/api/plugins/log/ask"), params({ path: ["log", "ask"] }))).status).toBe(200);
    for (const t of later) await t();
    await new Promise((r) => setTimeout(r, 0));
    // the plugin's call is reported with its own work (at once); REST calls once the answer is sent (`after`)
    expect(calls.map((c) => [c.surface, c.tool, c.ok, c.client ?? c.plugin])).toEqual([
      ["plugin", "list_snapshots", true, "log"],
      ["rest", "list_snapshots", true, "tests"],
      ["rest", "get_page", false, "unknown"],
    ]);
    expect(calls[1]).toMatchObject({ viewer: "api-key", status: 200 });
    expect(calls[1]!.result).toBeTruthy();
    expect(calls[2]!.status).toBeGreaterThanOrEqual(400);
  });
});
