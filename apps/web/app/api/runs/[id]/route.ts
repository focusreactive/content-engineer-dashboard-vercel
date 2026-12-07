import { getRun } from "@content-engineer/core";
import { storeFromEnv } from "@content-engineer/core/vercel";
import { apiKeyOk, unauthorized } from "../../../../lib/auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!apiKeyOk(req)) return unauthorized();
  const run = await getRun(storeFromEnv(), (await ctx.params).id);
  return run ? Response.json(run) : Response.json({ error: "no such run" }, { status: 404 });
}
