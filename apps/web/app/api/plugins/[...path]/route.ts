import { pluginRoute } from "@content-engineer/core";
import { after } from "next/server";
import { originOf, pluginContext, pluginMap } from "../../../../lib/plugins";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // answers that keep working after the response (Slack)

/** /api/plugins/<id>/<route>/…: each plugin checks its own callers (e.g. Slack's request signature). */
async function handle(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const context = pluginContext({ waitUntil: (p) => after(() => p.catch((e) => console.error("plugin work failed", e))), origin: originOf(req) });
  return pluginRoute(pluginMap, req, (await ctx.params).path, context);
}
export { handle as GET, handle as POST };
