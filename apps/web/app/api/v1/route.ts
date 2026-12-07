import { apiKeyOk, unauthorized } from "../../../lib/auth";
import { dataApi, dataError } from "../../../lib/data";

export const dynamic = "force-dynamic";

/** The data functions: name, REST path, description and the JSON Schema of their arguments. */
export async function GET(req: Request) {
  if (!apiKeyOk(req)) return unauthorized();
  try {
    return Response.json({ functions: await dataApi().tools() });
  } catch (e) {
    return dataError(e);
  }
}
