import type { Job } from "@focusreactive/content-engineer-dashboard-core";

/** One core job in a sandbox, then the plugins' afterRun. Not retried: a failed run is recorded; a new run is a new decision. */
async function runStep(job: Job, trigger: string, id: string) {
  "use step";
  // loaded here, so the server and plugin code is not part of the workflow's own bundle
  const { ce } = await import("../content-engineer");
  return ce.runStep(job, trigger, id);
}
runStep.maxRetries = 0;

export async function coreRun(job: Job, trigger: string, id: string) {
  "use workflow";
  return await runStep(job, trigger, id);
}
