import { DataApi, DataError, toCsv } from "@content-engineer/core";
import { storeFromEnv } from "@content-engineer/core/vercel";

/** One per function instance: its copy of the read model in /tmp stays between requests. */
let api: DataApi | undefined;
export const dataApi = () => (api ??= new DataApi(storeFromEnv()));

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
    if (format === "csv") {
      if (!tool.csv) return Response.json({ error: `${tool.path} has no CSV form` }, { status: 400 });
      return new Response(toCsv(tool.csv(out)), { headers: { "content-type": "text/csv; charset=utf-8" } });
    }
    return Response.json(out);
  } catch (e) {
    return dataError(e);
  }
}
