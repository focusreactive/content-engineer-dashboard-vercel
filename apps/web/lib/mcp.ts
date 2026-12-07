import { DataError, imageOf, dataInstructions } from "@content-engineer/core";
import { createMcpHandler } from "mcp-handler";
import { dataApi } from "./data";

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
                const out = await d.call(t.name, args);
                const img = imageOf(out);
                if (img) {
                  return { content: [
                    { type: "image" as const, data: Buffer.from(img.png).toString("base64"), mimeType: "image/png" },
                    { type: "text" as const, text: JSON.stringify({ title: img.title, data: img.data }) },
                  ] };
                }
                return { content: [{ type: "text" as const, text: JSON.stringify(out) }] };
              } catch (e) {
                const text = e instanceof DataError ? JSON.stringify({ error: e.message, ...e.extra }) : `internal error: ${(e as Error).message}`;
                return { content: [{ type: "text" as const, text }], isError: true };
              }
            },
          );
        }
      },
      { instructions: dataInstructions(cfg?.site), serverInfo: { name: "content-engineer", version: "0.0.0" } },
    );
  })().catch((e) => {
    handler = undefined; // try again on the next request
    throw e;
  });
  return handler;
}
