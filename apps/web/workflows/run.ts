import { afterRun, runJob, type Job } from "@content-engineer/core";
import { vercelRunnerDeps } from "@content-engineer/core/vercel";

/** One core job in a sandbox. Not retried: a run that failed is recorded; a new run is a new decision. */
async function runStep(job: Job, trigger: string, id: string) {
  "use step";
  const rec = await runJob(vercelRunnerDeps(), job, { trigger, id });
  // plugins (notifications): loaded here, so a plugin's code is not part of the workflow's own bundle
  const { originOf, pluginContext, pluginMap } = await import("../lib/plugins");
  const work: Promise<unknown>[] = [];
  const notified = await afterRun(pluginMap.values(), rec, pluginContext({ waitUntil: (p) => work.push(p), origin: originOf() }));
  await Promise.allSettled(work);
  for (const n of notified) if (n.error) console.error(`plugin ${n.id} afterRun failed: ${n.error}`);
  return { id: rec.id, status: rec.status, plugins: notified };
}
runStep.maxRetries = 0;

export async function coreRun(job: Job, trigger: string, id: string) {
  "use workflow";
  return await runStep(job, trigger, id);
}
