import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BadJob, MemoryStore, getRun, listRuns, networkAllowList, nextHistoryJob, parseJob, planJob, runJob, serverHint, serviceOf, withLock, type AllowList, type RunnerSandbox,
} from "../src/index.js";
import { localSandbox } from "./helpers.js";

const KEY = "sa-key-value-1234567890";

/** A local sandbox where `content-engineer` is a tiny fake core: `run` plans an Otterly and an Ahrefs call. */
async function fakeCoreSandbox(log: string[][]) {
  const sb = await localSandbox();
  const at = (p: string) => join(sb.root, "ws", p);
  const put = async (p: string, s: string) => { await mkdir(dirname(at(p)), { recursive: true }); await writeFile(at(p), s); };
  const has = (p: string) => readFile(at(p), "utf8").then(() => true, () => false);
  const res = (exitCode: number, out: string, err = "") => ({ exitCode, stdout: async () => out, stderr: async () => err });
  const CALLS = {
    o: `CALL 2026-12-06:otterly-up-1 server=otterly tool=list_user_analytics_pages args={"offset":0}`,
    a: `CALL 2026-12-06:ahrefs-kw-US server=ahrefs tool=site-explorer-organic-keywords args={"target":"example.com"}`,
  };
  const box: RunnerSandbox & { root: string; stopped: boolean; env?: Record<string, string> } = {
    ...sb, stopped: false,
    async stop() { box.stopped = true; },
    async runCommand(p) {
      const args = p.args ?? [];
      if (p.cmd === "bash" && args.join(" ").includes("uv sync")) return res(0, "");
      if (p.cmd !== "core/.venv/bin/content-engineer") return sb.runCommand(p);
      box.env = p.env;
      const cmd = args.slice(2); // after --workspace ws
      log.push(cmd);
      if (cmd[0] === "run") {
        await put("snapshots/2026-12-06/pages.csv", "url\n/a/\n");
        return res(2, `fetched with key ${p.env?.GSC_SA_B64}\nPENDING 2 calls\n${CALLS.o}\n${CALLS.a}`);
      }
      if (cmd[0] === "collect") {
        if (await has("snapshots/2026-12-06/raw/inbox/otterly-up-1.txt")) await put("snapshots/2026-12-06/otterly.csv", "x\n");
        return res(2, `PENDING 1 calls\n${CALLS.a}`);
      }
      if (cmd[0] === "history") {
        if (cmd.includes("--finish")) return res(0, "HISTORY finished: 3 weeks built");
        await put("snapshots/2026-11-22/pages.csv", "url\n/a/\n");
        return res(0, "HISTORY fetched=2 left=5 weeks=2026-11-15,2026-11-22");
      }
      if (cmd[0] === "analyze") return res(1, "", "Traceback …\nValueError: boom");
      if (cmd[0] === "dashboard") { await put("site/index.html", "<html>"); return res(0, "DASHBOARD site"); }
      return res(1, "", "unknown");
    },
  };
  return box;
}

async function setup() {
  const store = new MemoryStore();
  await store.put("config.json", JSON.stringify({ site: "https://www.example.com/", sources: { ga4: { hostnames: ["blog.example.com"] } } }));
  await store.put("snapshots/2026-11-29/pages.csv", "url\n/a/\n");
  const log: string[][] = [];
  const sb = await fakeCoreSandbox(log);
  const created: { allow: AllowList }[] = [];
  const deps = {
    store,
    env: { GSC_SA_B64: KEY, BING_API_KEY: undefined, PATH: "/bin", OTHER_SECRET: "never-passed" },
    createSandbox: async (o: { allow: AllowList; timeoutMs: number; vcpus: number }) => { created.push(o); return sb; },
    answer: async (c: { server: string; id: string }) => (serviceOf(c.server, ["otterly"]) ? `{"for":"${c.id}"}` : null),
  };
  return { store, log, sb, created, deps };
}

describe("jobs", () => {
  it("accepts only known jobs with checked options", () => {
    expect(planJob(parseJob({ kind: "week" })).first).toEqual(["run"]);
    expect(planJob(parseJob({ kind: "backfill", weeks: ["2026-11-29", "2026-11-22"], noCalls: true }))).toEqual({
      first: ["run", "--as-of", "2026-11-22", "2026-11-29", "--no-calls"], collect: null,
    });
    expect(planJob(parseJob({ kind: "ai-search", budget: 50 }))).toEqual({ first: ["ai-search", "plan", "--budget", "50"], collect: ["ai-search", "collect"] });
    expect(() => parseJob({ kind: "shell", cmd: "rm -rf /" })).toThrow(BadJob);
    expect(() => parseJob({ kind: "backfill", weeks: ["2026-11-28"] })).toThrow(/not a Sunday/);
    expect(() => parseJob({ kind: "backfill", weeks: ["2026-11-29; rm -rf /"] })).toThrow(BadJob);
    expect(() => parseJob({ kind: "analyze", asOf: "--help" })).toThrow(BadJob);
    expect(() => parseJob({ kind: "recheck", monthly: "yes" })).toThrow(BadJob);
  });

  it("plans history in portions: free by default, calls only when asked", () => {
    expect(planJob(parseJob({ kind: "history" }))).toEqual({ first: ["history", "--weeks", "52", "--budget", "90", "--no-calls"], collect: null });
    expect(planJob(parseJob({ kind: "history", weeks: 69, budget: 120, calls: true }))).toEqual({
      first: ["history", "--weeks", "69", "--budget", "120", "--yes"], collect: ["collect"],
    });
    expect(planJob(parseJob({ kind: "history", weeks: 10, finish: true })).first).toEqual(["history", "--weeks", "10", "--finish"]);
    expect(() => parseJob({ kind: "history", weeks: 70 })).toThrow(/1 to 69/);
    expect(() => parseJob({ kind: "history", budget: "90; rm" })).toThrow(BadJob);
  });

  it("lets the sandbox reach the install hosts, the sources and the site only", () => {
    const allow = networkAllowList({ site: "https://www.example.com/", sitemap: "https://cdn.example.net/sitemap.xml" }, ["api.cms.io"]);
    expect(allow).toEqual(expect.arrayContaining(["pypi.org", "*.googleapis.com", "example.com", "www.example.com", "cdn.example.net", "api.cms.io"]));
    expect(() => networkAllowList({}, ["*"])).toThrow();
  });
});

describe("runJob", () => {
  it("runs the week, answers what it can, brings the changes back, records the run", async () => {
    const { store, log, sb, created, deps } = await setup();
    const rec = await runJob(deps, { kind: "week" }, { trigger: "schedule" });
    expect(log).toEqual([["run"], ["collect"], ["dashboard", "build"]]);
    expect(rec.dashboard).toBe("built");
    expect(await store.get("site/index.html")).not.toBeNull();
    expect(rec.status).toBe("waiting"); // the Ahrefs call has no connection here
    expect(rec.calls).toEqual({ answered: 1, unanswerable: ["2026-12-06:ahrefs-kw-US"], failed: [] });
    expect(await store.get("snapshots/2026-12-06/otterly.csv")).not.toBeNull();
    expect(await store.get("snapshots/2026-12-06/raw/inbox/otterly-up-1.txt")).not.toBeNull();
    expect(sb.stopped).toBe(true);
    expect(created[0]!.allow).toEqual(expect.arrayContaining(["www.example.com", "example.com", "blog.example.com"]));
    // keys: only the core's own variables reach the sandbox, and never the record
    expect(sb.env).toEqual({ GSC_SA_B64: KEY, CONTENT_ENGINEER_SERVER: "1" });
    expect(rec.log).toContain("fetched with key ***");
    expect(JSON.stringify(await getRun(store, rec.id))).not.toContain(KEY);
    expect((await listRuns(store)).map((r) => r.id)).toEqual([rec.id]);
    expect(await store.get("locks/workspace.json")).toBeNull();
  });

  it("with proxy-held keys, gives the sandbox placeholders and the proxy the keys", async () => {
    const { sb, created, deps } = await setup();
    const env = { AHREFS_API_KEY: "ahrefs-key-123456", BING_API_KEY: "bing-key-123456" };
    const rec = await runJob({ ...deps, env, keys: "proxy", origin: "https://app.example.com" }, { kind: "week" }, { trigger: "api" });
    expect(sb.env).toEqual({ AHREFS_API_KEY: "set-by-proxy", BING_API_KEY: "set-by-proxy", CONTENT_ENGINEER_SERVER: "1" });
    const allow = created[0]!.allow as Record<string, unknown[]>;
    expect(allow["api.ahrefs.com"]).toEqual([{ transform: [{ headers: { authorization: "Bearer ahrefs-key-123456" } }] }]);
    expect(allow["ssl.bing.com"]).toEqual([{ forwardURL: "https://app.example.com/api/proxy/bing" }]);
    expect(allow["pypi.org"]).toEqual([]);
    expect(JSON.stringify(rec)).not.toMatch(/ahrefs-key|bing-key/);
  });

  it("passes the keys plugin folders declare (plugin.json keys), masked, also with proxy-held core keys", async () => {
    const { sb, deps } = await setup();
    const dir = join(import.meta.dirname, "fixtures", "plugin-demo");
    const env = { ...deps.env, PAYLOAD_API_KEY: "payload-key-123456", AHREFS_API_KEY: "ahrefs-key-123456" };
    const plugins = [{ id: "demo-extra", dir, keys: ["PAYLOAD_API_KEY", "UNSET_KEY"] }];
    await runJob({ ...deps, env, plugins }, { kind: "week" }, { trigger: "api" });
    expect(sb.env).toEqual({ GSC_SA_B64: KEY, AHREFS_API_KEY: "ahrefs-key-123456", PAYLOAD_API_KEY: "payload-key-123456", CONTENT_ENGINEER_SERVER: "1" });
    const proxyEnv = { PAYLOAD_API_KEY: "payload-key-123456", AHREFS_API_KEY: "ahrefs-key-123456" }; // no Google: no token call
    const rec = await runJob({ ...deps, env: proxyEnv, plugins, keys: "proxy", origin: "https://app.example.com" }, { kind: "week" }, { trigger: "api" });
    expect(sb.env).toEqual({ AHREFS_API_KEY: "set-by-proxy", PAYLOAD_API_KEY: "payload-key-123456", CONTENT_ENGINEER_SERVER: "1" });
    expect(JSON.stringify(rec)).not.toContain("payload-key");
  });

  it("copies the app's core plugin folders into the run's workspace, without tests, and never back", async () => {
    const { store, sb, deps } = await setup();
    const dir = join(import.meta.dirname, "fixtures", "plugin-demo");
    await runJob({ ...deps, plugins: [{ id: "demo-extra", dir }] }, { kind: "week" }, { trigger: "api" });
    const at = (p: string) => readFile(join(sb.root, "ws", "plugins", "demo-extra", p), "utf8");
    expect(JSON.parse(await at("plugin.json")).id).toBe("demo-extra");
    expect(await at("mcp.mjs")).toContain("register(api)");
    await expect(at("tests/test_x.py")).rejects.toThrow();
    expect((await store.list("plugins/")).length).toBe(0);
  });

  it("records a history portion and what runs next", async () => {
    const { deps, log } = await setup();
    const rec = await runJob(deps, { kind: "history", weeks: 8 }, { trigger: "api" });
    expect(log[0]).toEqual(["history", "--weeks", "8", "--budget", "90", "--no-calls"]);
    expect(rec.status).toBe("done");
    expect(rec.history).toEqual({ fetched: ["2026-11-15", "2026-11-22"], left: 5 });
    expect(nextHistoryJob(rec)).toEqual({ kind: "history", weeks: 8 });
    expect(nextHistoryJob({ ...rec, history: { fetched: ["2026-11-15"], left: 0 } })).toEqual({ kind: "history", weeks: 8, finish: true });
    // nothing fetched (all stored, or no progress), a failure or the last run: the chain ends
    expect(nextHistoryJob({ ...rec, history: { fetched: [], left: 5 } })).toBeNull();
    expect(nextHistoryJob({ ...rec, status: "failed" })).toBeNull();
    expect(nextHistoryJob({ ...rec, job: { kind: "history", finish: true } })).toBeNull();
    expect(nextHistoryJob({ ...rec, job: { kind: "week" } })).toBeNull();
    const fin = await runJob(deps, { kind: "history", weeks: 8, finish: true }, { trigger: "api" });
    expect(fin.status).toBe("done");
    expect(fin.history).toBeUndefined();
  });

  it("says when a run was stopped at its time limit", async () => {
    const { deps } = await setup();
    const slow = { ...deps, timeoutMs: 1, createSandbox: async () => { throw new Error("sandbox stopped"); } };
    const rec = await runJob(slow, { kind: "week" }, { trigger: "api" });
    expect(rec.status).toBe("failed");
    expect(rec.error).toMatch(/longer than its time limit.*sandbox stopped/);
  });

  it("records a failing command as failed, with its output", async () => {
    const { deps } = await setup();
    const rec = await runJob(deps, { kind: "analyze" }, { trigger: "api" });
    expect(rec.status).toBe("failed");
    expect(rec.log).toContain("ValueError: boom");
  });

  it("turns a core message meant for a local install into the server's fix", () => {
    expect(serverHint("sitemap: 402 urls\nNo Google credentials: put the service account JSON path in the workspace .env")).toContain("GSC_SA_B64");
    expect(serverHint("ValueError: boom")).toBeUndefined();
    expect(serverHint(`HttpError 403 … returned "User does not have sufficient permission for site 'sc-domain:example.com'. See also`))
      .toMatch(/robot has no access to sc-domain:example\.com/);
    expect(serverHint("PERMISSION_DENIED: User does not have sufficient permissions for this property.")).toMatch(/GA4/);
  });

  it("does not start while another run holds the workspace", async () => {
    const { store, deps, created } = await setup();
    let rec;
    await withLock(store, "workspace", "other run", 60_000, async () => { rec = await runJob(deps, { kind: "week" }, { trigger: "api" }); });
    expect(rec!.status).toBe("busy");
    expect(created).toEqual([]);
  });

  it("fails clearly without a workspace", async () => {
    const { deps } = await setup();
    const rec = await runJob({ ...deps, store: new MemoryStore() }, { kind: "week" }, { trigger: "api" });
    expect(rec).toMatchObject({ status: "failed", error: expect.stringContaining("config.json is missing") });
  });
});
