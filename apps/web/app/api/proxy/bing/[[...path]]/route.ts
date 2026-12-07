// Bing's key goes in the query string, so a header rule cannot add it: the run sandbox's proxy forwards Bing
// requests here (forwardURL), and the key is added on the server. Only sandboxes of this project get through.
import { bingKeyProxy } from "@content-engineer/core/vercel";

export const dynamic = "force-dynamic";

const handle = async (req: Request) => (await bingKeyProxy())(req);
export const GET = handle;
export const POST = handle;
