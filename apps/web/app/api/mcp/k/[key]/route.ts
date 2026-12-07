import { keyOk, unauthorized } from "../../../../../lib/auth";
import { dataError } from "../../../../../lib/data";
import { mcpHandler } from "../../../../../lib/mcp";

export const dynamic = "force-dynamic";

/**
 * The same MCP server for clients that take only a URL (no headers): /api/mcp/k/<CE_API_KEY>. The key is in the
 * URL, so it can end up in logs and history: prefer the header form where the client allows it.
 */
async function handle(req: Request, ctx: { params: Promise<{ key: string }> }) {
  if (!keyOk((await ctx.params).key)) return unauthorized();
  try {
    return await (await mcpHandler())(req);
  } catch (e) {
    return dataError(e);
  }
}
export { handle as GET, handle as POST, handle as DELETE };
