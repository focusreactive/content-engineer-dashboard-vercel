import { apiKeyOk, unauthorized } from "../../../lib/auth";
import { dataError } from "../../../lib/data";
import { mcpHandler } from "../../../lib/mcp";

export const dynamic = "force-dynamic";

/** Remote MCP (streamable HTTP) at /api/mcp with `Authorization: Bearer <CE_API_KEY>`. */
async function handle(req: Request) {
  if (!apiKeyOk(req)) return unauthorized();
  try {
    return await (await mcpHandler())(req);
  } catch (e) {
    return dataError(e);
  }
}
export { handle as GET, handle as POST, handle as DELETE };
