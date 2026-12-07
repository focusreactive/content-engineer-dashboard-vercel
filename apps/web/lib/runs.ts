import { queueRun, type Job } from "@content-engineer/core";
import { storeFromEnv } from "@content-engineer/core/vercel";
import { start } from "workflow/api";
import { coreRun } from "../workflows/run";

/** Queues a run and starts its workflow; returns at once with the run's id. */
export async function startRun(job: Job, trigger: string) {
  const rec = await queueRun(storeFromEnv(), job, trigger);
  await start(coreRun, [job, trigger, rec.id]);
  return rec;
}
