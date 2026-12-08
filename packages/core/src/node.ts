/**
 * The Node host (`CE_HOST=node`): Docker or any long-running Node server instead of Vercel.
 *
 * - Store: a folder (`CE_DATA_DIR`, default `./data`), the same layout as the Blob store.
 * - Runs: the Python core runs as a child process in a temp folder (`processSandbox`), keys passed as env; a run
 *   starts in this process right away (no Workflow), so the server must stay up while it runs (a few minutes).
 * - Schedule: the week every Monday 06:00 UTC from a timer in this process (`CE_SCHEDULE=off` turns it off).
 *
 * Env: `CE_DATA_DIR`, `CE_RUN_DIR` (temp folders of runs; default the system temp), plus the same keys as on
 * Vercel (`CE_API_KEY`, `CE_SECRET`, `GSC_SA_B64`, …). Set `CE_ORIGIN` to the public address.
 */
import { resolve } from "node:path";
import { connectionsFromEnv, mcpAnswerer } from "./vercel.js";
import type { RunnerDeps } from "./runner/run.js";
import { processSandbox } from "./sandbox/process.js";
import { FsStore } from "./store/fs.js";
import type { Store } from "./store/types.js";

type Env = Record<string, string | undefined>;

export const isNodeHost = (env: Env = process.env) => env.CE_HOST === "node";

export function nodeStoreFromEnv(env: Env = process.env): Store {
  return new FsStore(resolve(env.CE_DATA_DIR || "data"));
}

/** Everything `runJob` needs on the Node host, from env. */
export function nodeRunnerDeps(env: Env, store: Store): RunnerDeps {
  const conns = connectionsFromEnv(store, env);
  return {
    store,
    env,
    createSandbox: (o) => processSandbox({ timeoutMs: o.timeoutMs, parent: env.CE_RUN_DIR || undefined }),
    answer: conns ? mcpAnswerer(conns) : undefined,
    keys: "env",
    origin: env.CE_ORIGIN?.replace(/\/$/, ""),
    network: [],
  };
}

/** The next Monday 06:00 UTC after `now` (as vercel.json's "0 6 * * 1"). */
export function nextWeeklyRun(now: Date): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 6, 0, 0));
  d.setUTCDate(d.getUTCDate() + ((1 - d.getUTCDay() + 7) % 7));
  if (d <= now) d.setUTCDate(d.getUTCDate() + 7);
  return d;
}

/** Calls `fire` every Monday 06:00 UTC. Returns a stop function. */
export function weeklyTimer(fire: () => Promise<unknown>, now: () => Date = () => new Date()): () => void {
  let t: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const arm = () => {
    if (stopped) return;
    const ms = nextWeeklyRun(now()).getTime() - now().getTime();
    t = setTimeout(() => { void fire().catch((e) => console.error(`weekly run failed to start: ${(e as Error).message}`)).finally(arm); }, ms);
    t.unref?.();
  };
  arm();
  return () => { stopped = true; if (t) clearTimeout(t); };
}
