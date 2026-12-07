/**
 * This project's server: every route under app/ hands its requests to `ce`, so updating @focusreactive/content-engineer-core
 * updates them all. Project settings live in plugins.ts, next.config.ts, vercel.json and the env (.env.example).
 */
import { contentEngineer } from "@focusreactive/content-engineer-core/server";
import { after } from "next/server";
import { plugins } from "./plugins";

export const ce = contentEngineer({
  plugins,
  after,
  // the run workflow (workflows/run.ts), loaded on use so routes that never start runs do not bundle it
  launch: async (job, trigger, id) => {
    const [{ start }, { coreRun }] = await Promise.all([import("workflow/api"), import("./workflows/run")]);
    await start(coreRun, [job, trigger, id]);
  },
});
