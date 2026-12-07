import { DataError } from "@content-engineer/core";
import { createMcpHandler } from "mcp-handler";
import { dataApi } from "./data";

const INSTRUCTIONS = (site: string) => `Weekly content data of ${site}: one snapshot per week (as-of = Sunday) of every sitemap URL with the connected sources (Google Search Console, GA4, Bing Webmaster, Ahrefs keywords and Rank Tracker, Otterly AI agent visits), CMS dates and the live page; plus the weekly content decay monitor. Same numbers as the content dashboard.
Start with get_page for one page (accepts a URL, path or title words), list_pages for rankings of pages, get_site_overview for the whole site, get_page_history for trends. list_metrics explains every metric id. AI search visibility (when Otterly is connected): ai_search_* tools. Values are raw numbers; change_pct is a fraction (0.25 = +25%). Positions: lower is better.`;

let handler: Promise<(req: Request) => Promise<Response>> | undefined;

/** The remote MCP server: the same functions as the REST API, read-only. Built once per function instance. */
export function mcpHandler() {
  handler ??= (async () => {
    const d = dataApi();
    const { tools, object } = await d.schemaTools();
    const cfg = await (await import("@content-engineer/core")).readJson<{ site?: string }>(d.store, "config.json");
    return createMcpHandler(
      (server) => {
        // the input schemas are zod types of the core's own bundled zod (Standard Schema): typed loosely here
        const reg = server as unknown as {
          registerTool(name: string, config: object, cb: (args: unknown) => Promise<object>): void;
        };
        for (const t of tools) {
          reg.registerTool(
            t.name,
            { title: t.title, description: t.description, inputSchema: object(t.input), annotations: { readOnlyHint: true, openWorldHint: false } },
            async (args: unknown) => {
              try {
                return { content: [{ type: "text" as const, text: JSON.stringify(await d.call(t.name, args)) }] };
              } catch (e) {
                const text = e instanceof DataError ? JSON.stringify({ error: e.message, ...e.extra }) : `internal error: ${(e as Error).message}`;
                return { content: [{ type: "text" as const, text }], isError: true };
              }
            },
          );
        }
      },
      { instructions: INSTRUCTIONS(cfg?.site ?? "the site"), serverInfo: { name: "content-engineer", version: "0.0.0" } },
    );
  })().catch((e) => {
    handler = undefined; // try again on the next request
    throw e;
  });
  return handler;
}
