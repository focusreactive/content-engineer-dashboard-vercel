/**
 * Ahrefs calls answered through the Ahrefs API v3 with the project's key (`AHREFS_API_KEY`). Ahrefs' terms allow its
 * MCP server only in supported AI tools, not from scripts or servers ("not a general-purpose programmatic API"):
 * https://docs.ahrefs.com/mcp/docs/introduction. So a server never calls the Ahrefs MCP; the planned calls (a
 * week in mode "agent", the recheck) go to the API, which takes the same parameters as the MCP tools
 * (tool `site-explorer-organic-keywords` = GET /v3/site-explorer/organic-keywords), as the Python core's API mode does.
 */
import { serviceOf, type PlannedCall } from "./calls.js";

const GROUPS = ["site-explorer", "rank-tracker", "keywords-explorer", "serp-overview", "batch-analysis", "management"];

/** The API path of an MCP tool name, or null when it is not an API endpoint. */
export function ahrefsApiPath(tool: string): string | null {
  const g = GROUPS.find((x) => tool.startsWith(x + "-"));
  return g ? `${g}/${tool.slice(g.length + 1)}` : null;
}

export const isAhrefsCall = (c: PlannedCall) => serviceOf(c.server, ["ahrefs"]) !== null;

/**
 * Answers Ahrefs calls with the API: the response body as the answer. An HTTP error becomes `Error: …` (not
 * stored by the core: the call stays open and is reported as failed); the key never appears in it.
 */
export function ahrefsApiAnswerer(key: string, f: typeof fetch = fetch) {
  return async (call: PlannedCall): Promise<string> => {
    const path = ahrefsApiPath(call.tool);
    if (!path) return `Error: no Ahrefs API endpoint for the tool ${call.tool}`;
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(call.args))
      params.set(k, Array.isArray(v) ? v.join(",") : typeof v === "object" && v !== null ? JSON.stringify(v) : String(v));
    try {
      const r = await f(`https://api.ahrefs.com/v3/${path}?${params}`, { headers: { authorization: `Bearer ${key}`, accept: "application/json" } });
      const text = await r.text();
      if (!r.ok) return `Error: Ahrefs API ${path}: HTTP ${r.status} ${text.split(key).join("***").slice(0, 300)}`;
      return text;
    } catch (e) {
      return `Error: Ahrefs API ${path}: ${(e as Error).message.split(key).join("***")}`.slice(0, 2_000);
    }
  };
}
