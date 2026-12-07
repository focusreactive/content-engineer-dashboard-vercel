// The dashboard: the files the last run published (site/), for signed-in viewers.
import { dashboardFile } from "@content-engineer/core";
import { storeFromEnv } from "@content-engineer/core/vercel";
import { notAllowed, viewer } from "../../../lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ path?: string[] }> }) {
  const url = new URL(req.url);
  // the app loads ./data/… relative to its page: it must be served at /dashboard/, not /dashboard
  if (url.pathname === "/dashboard") return Response.redirect(new URL(`/dashboard/${url.search}`, url), 308);
  const path = ((await ctx.params).path ?? []).join("/") + (url.pathname.endsWith("/") && url.pathname !== "/dashboard/" ? "/" : "");
  if (!viewer(req)) {
    const page = !path || path.endsWith("/") || path.endsWith(".html");
    const denied = notAllowed(req);
    if (denied) return denied;
    if (page) return Response.redirect(new URL(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, url), 303);
    return Response.json({ error: "sign in first" }, { status: 401 });
  }
  return dashboardFile(storeFromEnv(), path, req);
}
