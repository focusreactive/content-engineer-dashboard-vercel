import { BadJob, listRuns, parseJob } from "@content-engineer/core";
import { storeFromEnv } from "@content-engineer/core/vercel";
import { apiKeyOk, unauthorized } from "../../../lib/auth";
import { startRun } from "../../../lib/runs";

export const dynamic = "force-dynamic";

/** The latest runs (without their logs). */
export async function GET(req: Request) {
  if (!apiKeyOk(req)) return unauthorized();
  const limit = Math.min(Number(new URL(req.url).searchParams.get("limit")) || 20, 100);
  const runs = await listRuns(storeFromEnv(), limit);
  return Response.json({ runs: runs.map(({ log: _log, ...r }) => r) });
}

/** Starts a job: `{"kind":"week"}`, `{"kind":"backfill","weeks":["2026-11-29"]}`, `{"kind":"analyze"}`, … */
export async function POST(req: Request) {
  if (!apiKeyOk(req)) return unauthorized();
  let job;
  try {
    job = parseJob(await req.json());
  } catch (e) {
    return Response.json({ error: e instanceof BadJob ? e.message : "body: a JSON job" }, { status: 400 });
  }
  const rec = await startRun(job, "api");
  return Response.json({ id: rec.id, status: rec.status }, { status: 202 });
}
