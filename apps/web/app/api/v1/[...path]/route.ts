import { DataApi } from "@content-engineer/core";
import { unauthorized } from "../../../../lib/auth";
import { dataViewer } from "../../../../lib/session";
import { callByPath } from "../../../../lib/data";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ path: string[] }> };

/** `GET /api/v1/page/history?page=/blog/x/&weeks=12` — arguments in the query (`?format=csv` for a table). */
export async function GET(req: Request, ctx: Ctx) {
  if (!dataViewer(req)) return unauthorized();
  const q = new URL(req.url).searchParams;
  return callByPath((await ctx.params).path.join("/"), (tool) => DataApi.argsFromQuery(tool, q), q.get("format"));
}

/** `POST /api/v1/page/history` with the arguments as a JSON body. */
export async function POST(req: Request, ctx: Ctx) {
  if (!dataViewer(req)) return unauthorized();
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "body: JSON arguments" }, { status: 400 });
  }
  return callByPath((await ctx.params).path.join("/"), () => body, new URL(req.url).searchParams.get("format"));
}
