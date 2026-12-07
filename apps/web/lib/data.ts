import { DataApi, DataError, imageOf, pluginFolders, toCsv } from "@content-engineer/core";
import { storeFromEnv } from "@content-engineer/core/vercel";
import { plugins } from "../plugins";

/** One per function instance: its copy of the read model in /tmp stays between requests. */
let api: DataApi | undefined;
/** Core plugin folders with an `mcp` module add their functions (REST, MCP, Slack). */
export const dataApi = () => (api ??= new DataApi(storeFromEnv(), { plugins: pluginFolders(plugins) }));

export function dataError(e: unknown) {
  if (e instanceof DataError) return Response.json({ error: e.message, ...e.extra }, { status: e.status });
  console.error(e);
  return Response.json({ error: "internal error" }, { status: 500 });
}

/** A function's result as JSON, or as CSV (`?format=csv`) when the function has a table form. */
export async function callByPath(path: string, args: (tool: Awaited<ReturnType<DataApi["toolByPath"]>> & object) => unknown, format: string | null) {
  try {
    const d = dataApi();
    const tool = await d.toolByPath(path);
    if (!tool) return Response.json({ error: `no such function: ${path} (GET /api/v1 lists them)` }, { status: 404 });
    const out = await d.call(tool.name, args(tool));
    const img = imageOf(out);
    if (img) {
      // a picture (charts): the PNG itself; ?format=json for its title and numbers with the PNG as base64
      if (format === "json") return Response.json({ title: img.title, data: img.data, png_base64: Buffer.from(img.png).toString("base64") });
      return new Response(new Uint8Array(img.png), { headers: { "content-type": "image/png" } });
    }
    if (format === "csv") {
      if (!tool.csv) return Response.json({ error: `${tool.path} has no CSV form` }, { status: 400 });
      return new Response(toCsv(tool.csv(out)), { headers: { "content-type": "text/csv; charset=utf-8" } });
    }
    return Response.json(out);
  } catch (e) {
    return dataError(e);
  }
}
