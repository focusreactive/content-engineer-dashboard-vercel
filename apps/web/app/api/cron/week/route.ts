import { cronOk, unauthorized } from "../../../../lib/auth";
import { startRun } from "../../../../lib/runs";

export const dynamic = "force-dynamic";

/**
 * The weekly schedule (vercel.json): the due week. The core decides what is due; a built week is not fetched again.
 * `CE_SCHEDULE=off` turns it off (test copies that share a client's Otterly / Ahrefs quota).
 */
export async function GET(req: Request) {
  if (!cronOk(req)) return unauthorized();
  if (process.env.CE_SCHEDULE === "off") return Response.json({ skipped: "CE_SCHEDULE=off" });
  const rec = await startRun({ kind: "week" }, "schedule");
  return Response.json({ id: rec.id });
}
