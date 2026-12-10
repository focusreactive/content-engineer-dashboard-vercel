/**
 * This project's content-engineer server, mounted by server.ts. Project settings live in plugins.ts,
 * nitro.config.ts, vercel.json and the env (.env.example).
 */
import { contentEngineer } from "@focusreactive/content-engineer-dashboard-core/server";
import { plugins } from "./plugins";

export const ce = contentEngineer({
  plugins,
  // the run workflow (workflows/run.ts), loaded on use so routes that never start runs do not bundle it
  launch: async (job, trigger, id) => {
    const [{ start }, { coreRun }] = await Promise.all([import("workflow/api"), import("./workflows/run")]);
    await start(coreRun, [job, trigger, id]);
  },
});
