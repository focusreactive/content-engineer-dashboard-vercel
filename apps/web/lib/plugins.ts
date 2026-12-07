import { checkPlugins, readJson, type PluginContext } from "@content-engineer/core";
import { connectionsFromEnv, storeFromEnv } from "@content-engineer/core/vercel";
import { plugins } from "../plugins";
import { dataApi } from "./data";

export const pluginMap = checkPlugins(plugins);

/** The public origin: the production domain on Vercel, else the request's. */
export function originOf(req?: Request) {
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (prod) return `https://${prod}`;
  return req ? new URL(req.url).origin : "http://localhost:3000";
}

export function pluginContext(o: { waitUntil(p: Promise<unknown>): void; origin: string }): PluginContext {
  const store = storeFromEnv();
  return {
    store,
    data: dataApi(),
    env: process.env,
    connections: connectionsFromEnv(store),
    config: async () => (await readJson<Record<string, unknown>>(store, "config.json")) ?? {},
    // loaded on use: the workflow module is not needed by plugins that never start runs
    startRun: async (job, trigger) => (await import("./runs")).startRun(job, trigger),
    waitUntil: o.waitUntil,
    origin: o.origin,
  };
}
