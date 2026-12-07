import { runJob, type Job } from "@content-engineer/core";
import { vercelRunnerDeps } from "@content-engineer/core/vercel";

/** One core job in a sandbox. Not retried: a run that failed is recorded; a new run is a new decision. */
async function runStep(job: Job, trigger: string, id: string) {
  "use step";
  const rec = await runJob(vercelRunnerDeps(), job, { trigger, id });
  return { id: rec.id, status: rec.status };
}
runStep.maxRetries = 0;

export async function coreRun(job: Job, trigger: string, id: string) {
  "use workflow";
  return await runStep(job, trigger, id);
}
