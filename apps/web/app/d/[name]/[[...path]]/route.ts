// The project's own dashboards: dashboards/<name>/ of this repo at /d/<name>/, for signed-in viewers. Their pages
// read the data functions (/api/v1/…) with the same session, so they show the latest run without a rebuild.
import { join } from "node:path";
import { folderFile } from "@content-engineer/core";
import { viewer } from "../../../../lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ name: string; path?: string[] }> }) {
  const url = new URL(req.url);
  const { name, path = [] } = await ctx.params;
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) return new Response("not found", { status: 404 });
  // pages load ./… relative to the dashboard's folder: serve it at /d/<name>/
  if (url.pathname === `/d/${name}`) return Response.redirect(new URL(`/d/${name}/${url.search}`, url), 308);
  const rel = path.join("/") + (url.pathname.endsWith("/") && path.length ? "/" : "");
  if (!viewer(req)) {
    if (!rel || rel.endsWith("/") || rel.endsWith(".html")) return Response.redirect(new URL(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, url), 303);
    return Response.json({ error: "sign in first" }, { status: 401 });
  }
  return folderFile(join(process.cwd(), "dashboards", name), rel, req);
}
