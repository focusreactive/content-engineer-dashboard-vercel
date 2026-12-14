/**
 * One run of a core job on a server: lock the workspace, start a sandbox (network allow-list), copy the workspace in,
 * install the packed Python core, run the job (answering planned calls through the host: Otterly MCP sign-in,
 * Ahrefs API key), copy the changes back, stop the sandbox. Every run leaves a record in the store (`runs/<id>.json`).
 *
 * Keys: only the core's known key variables (`SECRET_ENV`) and the ones plugin folders declare (plugin.json `keys`)
 * are passed to the sandbox, from the host's env; their values are masked in the logs and records. With proxy keys
 * the core's keys stay outside the sandbox; plugin keys are passed as they are (the sandbox's network allow-list
 * still limits where they can go).
 */
import { randomBytes } from "node:crypto";
import { Busy, withLock } from "../lock.js";
import { runAnsweringCalls } from "../mcp/answer.js";
import type { PlannedCall } from "../mcp/calls.js";
import { installPythonCore, runCore } from "../python/index.js";
import { pullChanges, pushPluginFolders, pushWorkspace, type SandboxLike } from "../sandbox/sync.js";
import { readJson, writeJson, type Store } from "../store/index.js";
import { describeJob, planJob, type Job } from "./jobs.js";
import { allowWithRules, proxyKeys, type AllowList } from "./keys.js";
import { networkAllowList } from "./network.js";

/** Env variables the Python core reads as keys (`ws.secret(...)`). */
export const SECRET_ENV = ["GSC_SA_B64", "BING_API_KEY", "AHREFS_API_KEY"];

/**
 * queued: accepted, the workflow has not started it yet; running; done; waiting: calls left open (no connection or
 * a service error); failed; busy: another run held the workspace; lost: running or queued for too long (the function
 * was stopped).
 */
export type RunStatus = "queued" | "running" | "done" | "waiting" | "failed" | "busy" | "lost";

export interface RunRecord {
  id: string;
  job: Job;
  /** What started it: "schedule", "api", "slack", "manual". */
  trigger: string;
  status: RunStatus;
  started: string;
  finished?: string;
  /** The packed core (`git describe`). */
  core?: string;
  timings: Record<string, number>;
  rounds?: { args: string[]; exitCode: number | null; answered: number; open: number }[];
  /** Calls left open: no connected service to answer them, or the service answered with an error. */
  calls?: { answered: number; unanswerable: string[]; failed: string[] };
  written?: number;
  deleted?: number;
  /** The dashboard build after the run (site/). */
  dashboard?: "built" | "failed";
  /** A history run (job `history`): weeks it fetched, weeks still missing. */
  history?: { fetched: string[]; left: number };
  /** The run the server started after this one (history continues), when there is one. */
  next?: string;
  /** The end of the core's output (keys masked). */
  log: string;
  error?: string;
}

export interface RunnerSandbox extends SandboxLike {
  stop(): Promise<unknown>;
}

export interface RunnerDeps {
  store: Store;
  createSandbox(o: { allow: AllowList; timeoutMs: number; vcpus: number }): Promise<RunnerSandbox>;
  /**
   * How keys reach the core. "proxy" (Vercel): they stay on the host and the sandbox's network proxy adds them
   * (runner/keys.ts). "env" (default; a sandbox without such a proxy, tests): passed as env.
   */
  keys?: "proxy" | "env";
  /** This app's public address, for proxy rules that forward to it (Bing). */
  origin?: string;
  /** The host's env (keys); default `process.env`. */
  env?: Record<string, string | undefined>;
  /** Answers one planned call through a connected service; null = not connected here. Without it calls stay open. */
  answer?(call: PlannedCall): Promise<string | null>;
  /** Core plugin folders copied into the run's workspace (`plugins/<id>/`), from the app's plugin list. */
  plugins?: { id: string; dir: string; /** env variables passed into the run as keys (plugin.json `keys`) */ keys?: string[] }[];
  /** Extra hosts the sandbox may reach (plugins). */
  network?: string[];
  timeoutMs?: number;
  vcpus?: number;
}

export const RUNS_DIR = "runs/";
const LOG_CHARS = 8_000;

export const newRunId = (kind: string, now = new Date()) =>
  `${now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}-${kind}-${randomBytes(3).toString("hex")}`;

export const runPath = (id: string) => `${RUNS_DIR}${id}.json`;

/** A run that has been queued or running for longer than any run can take was stopped from outside. */
const LOST_AFTER_MS = 30 * 60_000;
const settle = (r: RunRecord, now = Date.now()): RunRecord =>
  (r.status === "running" || r.status === "queued") && now - Date.parse(r.started) > LOST_AFTER_MS ? { ...r, status: "lost" } : r;

export async function getRun(store: Store, id: string) {
  if (!/^[0-9TZ]+-[a-z-]+-[0-9a-f]{6}$/.test(id)) return null;
  const r = await readJson<RunRecord>(store, runPath(id));
  return r && settle(r);
}

/** Records a run that a workflow will start (so its id can be looked up at once). */
export async function queueRun(store: Store, job: Job, trigger: string): Promise<RunRecord> {
  const rec: RunRecord = { id: newRunId(job.kind), job, trigger, status: "queued", started: new Date().toISOString(), timings: {}, log: "" };
  await writeJson(store, runPath(rec.id), rec);
  return rec;
}

/** The newest runs first (ids start with the time). */
/** After a history run: the run that continues it (the next portion, or the last one that rebuilds), or null. */
export function nextHistoryJob(rec: RunRecord): Job | null {
  const job = rec.job;
  if (job.kind !== "history" || job.finish || rec.status !== "done" || !rec.history?.fetched.length) return null;
  return { ...job, ...(rec.history.left === 0 ? { finish: true } : {}) };
}

/** Notes on a run record which run continues it. */
export async function setNext(store: Store, id: string, next: string) {
  const r = await readJson<RunRecord>(store, runPath(id));
  if (r) await writeJson(store, runPath(id), { ...r, next });
}

export async function listRuns(store: Store, limit = 20): Promise<RunRecord[]> {
  const ids = (await store.list(RUNS_DIR)).map((f) => (typeof f === "string" ? f : f.path)).filter((p) => p.endsWith(".json")).sort().reverse();
  const out = await Promise.all(ids.slice(0, limit).map((p) => readJson<RunRecord>(store, p)));
  return out.filter((r): r is RunRecord => !!r).map((r) => settle(r));
}

/** The core speaks to a person at a computer ("the workspace .env"); on the server the fix is a Vercel variable. */
const HINTS: [RegExp, string][] = [
  [/No Google credentials/, "No Google key: set GOOGLE_SERVICE_ACCOUNT_JSON (the service account's JSON key file, pasted whole) or GSC_SA_B64 (the same as base64) in the project's environment (Vercel: Project → Settings → Environment Variables, then redeploy; Docker: .env, then restart)."],
  [/sufficient permission for site '([^']+)'/, "Search Console: the Google key's robot has no access to $1. In Search Console → Settings → Users and permissions, add the robot's email (client_email in the key) with permission Full; or the property in content-engineer.config.json (sources.gsc.property) is not exactly the one Search Console shows (sc-domain:example.com for a domain property, https://www.example.com/ for a URL prefix)."],
  [/sufficient permissions for this property/, "Google Analytics: the Google key's robot has no access to the GA4 property. In GA4 → Admin → Property access management, add the robot's email (client_email in the key) as Viewer; or sources.ga4.property is not properties/<the Property ID>."],
  [/(Google Search Console API|Google Analytics Data API) has not been used in project|SERVICE_DISABLED/, "Google: an API is off in the key's Google Cloud project. Enable the Search Console API and the Google Analytics Data API there (console.cloud.google.com → APIs & Services → Library), wait a few minutes, run again."],
];
export function serverHint(log: string): string | undefined {
  for (const [re, hint] of HINTS) {
    const m = re.exec(log);
    if (m) return hint.replace("$1", m[1] ?? "the site");
  }
  return undefined;
}

export function masker(values: (string | undefined)[]) {
  const secrets = values.filter((v): v is string => !!v && v.length >= 6).sort((a, b) => b.length - a.length);
  return (s: string) => secrets.reduce((acc, v) => acc.split(v).join("***"), s);
}

export async function runJob(deps: RunnerDeps, job: Job, opts: { trigger: string; id?: string }): Promise<RunRecord> {
  const { store } = deps;
  const env = deps.env ?? process.env;
  const envKeys = Object.fromEntries(SECRET_ENV.filter((k) => env[k]).map((k) => [k, env[k]!]));
  // the Google key pasted as JSON reaches the Python core as its base64 form (without the proxy, e.g. Docker)
  if (!envKeys.GSC_SA_B64 && env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim()) envKeys.GSC_SA_B64 = Buffer.from(env.GOOGLE_SERVICE_ACCOUNT_JSON.trim()).toString("base64");
  const pluginKeyNames = [...new Set((deps.plugins ?? []).flatMap((p) => p.keys ?? []))].filter((k) => !SECRET_ENV.includes(k));
  const pluginKeys = Object.fromEntries(pluginKeyNames.filter((k) => env[k]).map((k) => [k, env[k]!]));
  let keys: Record<string, string> = { ...envKeys, ...pluginKeys };
  let mask = masker([...Object.values(envKeys), ...Object.values(pluginKeys)]);
  const timeoutMs = deps.timeoutMs ?? 13 * 60_000;
  const rec: RunRecord = {
    id: opts.id ?? newRunId(job.kind), job, trigger: opts.trigger, status: "running", started: new Date().toISOString(), timings: {}, log: "",
  };
  const save = () => writeJson(store, runPath(rec.id), rec);
  const t0 = Date.now();
  let t = t0;
  const lap = (k: string) => { rec.timings[k] = Date.now() - t; t = Date.now(); };
  const logs: string[] = [];
  await save();
  try {
    await withLock(store, "workspace", `${rec.id} (${describeJob(job)})`, timeoutMs + 2 * 60_000, async () => {
      const cfg = await readJson<Record<string, unknown>>(store, "config.json");
      if (!cfg) throw new Error("No settings yet (config.json is missing): add content-engineer.config.json to the project (copy content-engineer.config.example.json), or import a workspace.");
      let allow: AllowList = networkAllowList(cfg, deps.network);
      if (deps.keys === "proxy") {
        const plan = await proxyKeys(env, { origin: deps.origin });
        mask = masker([...Object.values(envKeys), ...Object.values(pluginKeys), ...plan.secrets]);
        keys = { ...plan.env, ...pluginKeys };
        allow = allowWithRules(allow, plan.rules);
        for (const n of plan.notes) logs.push(`note: ${n}`);
        lap("keys_ms");
      }
      const sb = await deps.createSandbox({ allow, timeoutMs, vcpus: deps.vcpus ?? 2 });
      lap("create_ms");
      try {
        const pushed = await pushWorkspace(store, sb, "ws");
        if (deps.plugins?.length) await pushPluginFolders(sb, "ws", deps.plugins);
        lap("push_ms");
        rec.core = (await installPythonCore(sb)).manifest.describe;
        lap("install_ms");
        const plan = planJob(job);
        const exec = async (args: string[]) => {
          // CONTENT_ENGINEER_SERVER: no agent answers calls here (the week's data health says so)
          const r = await runCore(sb, "ws", args, { env: { ...keys, CONTENT_ENGINEER_SERVER: "1" } });
          logs.push(`$ content-engineer ${args.join(" ")}  (exit ${r.exitCode})\n${r.stdout}${r.stderr ? `\n${r.stderr}` : ""}`);
          return r;
        };
        let exitCode: number | null;
        if (plan.collect) {
          const r = await runAnsweringCalls({
            first: plan.first, collect: plan.collect, exec,
            answer: async (c) => (deps.answer ? deps.answer(c) : null),
            writeFiles: (files) => sb.writeFiles(files.map((f) => ({ path: `ws/${f.path}`, content: new TextEncoder().encode(f.content) }))),
          });
          exitCode = r.exitCode;
          rec.rounds = r.rounds.map((x) => ({ args: x.args, exitCode: x.exitCode, answered: x.answered.length, open: x.open.length }));
          rec.calls = { answered: r.rounds.reduce((n, x) => n + x.answered.length, 0), unanswerable: r.unanswerable.map((c) => c.ref), failed: r.failed.map((c) => c.ref) };
        } else {
          exitCode = (await exec(plan.first)).exitCode;
        }
        lap("run_ms");
        const h = [...logs.join("\n").matchAll(/^HISTORY fetched=(\d+) left=(\d+)(?: weeks=(\S*))?/gm)].pop();
        if (h) rec.history = { fetched: h[3] ? h[3].split(",") : [], left: Number(h[2]) };
        // the dashboard (site/: app, data, reports), published with the read model; never fails the run
        if (exitCode === 0 || exitCode === 2) {
          const d = await exec(["dashboard", "build"]);
          rec.dashboard = d.exitCode === 0 ? "built" : "failed";
          lap("dashboard_ms");
        }
        // whatever the core wrote goes back, also after a failure (it keeps old versions itself)
        const pulled = await pullChanges(store, sb, "ws", pushed.before);
        lap("pull_ms");
        rec.written = pulled.written.length;
        rec.deleted = pulled.deleted.length;
        rec.status = exitCode === 0 ? "done" : exitCode === 2 ? "waiting" : "failed";
        if (rec.status === "failed") rec.error = serverHint(logs.join("\n")) ?? `The core exited with ${exitCode}.`;
      } finally {
        await sb.stop().catch(() => undefined);
      }
    });
  } catch (e) {
    if (e instanceof Busy) {
      rec.status = "busy";
      rec.error = e.message;
    } else {
      rec.status = "failed";
      rec.error = mask((e as Error).message ?? String(e)).slice(0, 2_000);
    }
  }
  if (rec.status === "failed" && Date.now() - t0 >= timeoutMs - 5_000)
    rec.error = `The run took longer than its time limit (${Math.round(timeoutMs / 1000)} s) and was stopped. ${rec.error ?? ""}`.trim();
  const log = mask(logs.join("\n\n"));
  rec.log = log.length > LOG_CHARS ? `…${log.slice(-LOG_CHARS)}` : log;
  rec.finished = new Date().toISOString();
  await save();
  return rec;
}
