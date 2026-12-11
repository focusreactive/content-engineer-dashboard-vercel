/**
 * The Vercel host: Blob for the store, Sandbox for runs, the Otterly MCP sign-in and the Ahrefs API key for planned calls.
 *
 * Env:
 * - `BLOB_READ_WRITE_TOKEN` or the project's OIDC (Deploy button: `BLOB_STORE_ID`): the Blob store.
 * - `CE_STORE_PREFIX` (optional): a folder inside the Blob store for this workspace.
 * - `CE_SECRET`: encrypts the Otterly sign-in in the store.
 * - `CE_NETWORK_ALLOW` (optional): extra hosts the run sandbox may reach (plugins), comma-separated.
 * - `CE_ORIGIN` (optional): the app's public address, for the Bing key proxy; default: the production domain.
 * - `GSC_SA_B64` / `BING_API_KEY` / `AHREFS_API_KEY`: data source keys; they stay here (runner/keys.ts).
 * - The core's keys (`SECRET_ENV`: `GSC_SA_B64`, `BING_API_KEY`, `AHREFS_API_KEY`), and the keys plugin folders
 *   declare in plugin.json `keys` (e.g. `PAYLOAD_API_KEY`): passed into runs as they are.
 * - Sandbox auth: the deployment's OIDC on Vercel; elsewhere `VERCEL_TOKEN` + `VERCEL_TEAM_ID` + `VERCEL_PROJECT_ID`.
 */
import { forwardBing, type AllowList } from "./runner/keys.js";
import { ahrefsApiAnswerer, isAhrefsCall } from "./mcp/ahrefs.js";
import { McpClient } from "./mcp/client.js";
import { serviceOf, type PlannedCall } from "./mcp/calls.js";
import { Connections, SERVICES } from "./mcp/oauth.js";
import type { RunnerDeps, RunnerSandbox } from "./runner/run.js";
import { BlobStore } from "./store/blob.js";
import type { Store } from "./store/types.js";

type Env = Record<string, string | undefined>;

export function storeFromEnv(env: Env = process.env): Store {
  return new BlobStore({ prefix: env.CE_STORE_PREFIX || undefined });
}

export function connectionsFromEnv(store: Store, env: Env = process.env): Connections | null {
  return env.CE_SECRET ? new Connections(store, env.CE_SECRET) : null;
}

/**
 * Answers planned calls through the connected services. Not connected → null (the call stays open). A service
 * error becomes the answer `Error: …`, which the core does not store: the call stays open and is reported as failed.
 */
export function mcpAnswerer(conns: Connections) {
  const clients = new Map<string, Promise<McpClient | null>>();
  const client = (svc: string) => {
    if (!clients.has(svc))
      clients.set(svc, conns.get(svc).then((c) => (c ? new McpClient(SERVICES[svc]!.mcpUrl, c.accessToken) : null)));
    return clients.get(svc)!;
  };
  return async (call: PlannedCall): Promise<string | null> => {
    const svc = serviceOf(call.server, Object.keys(SERVICES));
    if (!svc) return null;
    const c = await client(svc);
    if (!c) return null;
    try {
      return (await c.callTool(call.tool, call.args)).join("\n");
    } catch (e) {
      return `Error: ${(e as Error).message}`.slice(0, 2_000);
    }
  };
}

/**
 * Planned calls on a server: Ahrefs through the API with `AHREFS_API_KEY` (never its MCP: Ahrefs' terms, mcp/ahrefs.ts),
 * the rest through the MCP sign-ins. Null: the call stays open.
 */
export function hostAnswerer(conns: Connections | null, env: Env = process.env) {
  const mcp = conns ? mcpAnswerer(conns) : null;
  const ahrefs = env.AHREFS_API_KEY ? ahrefsApiAnswerer(env.AHREFS_API_KEY) : null;
  if (!mcp && !ahrefs) return undefined;
  return async (call: PlannedCall): Promise<string | null> => {
    if (isAhrefsCall(call)) return ahrefs ? ahrefs(call) : null;
    return mcp ? mcp(call) : null;
  };
}

export async function vercelSandbox(o: { allow: AllowList; timeoutMs: number; vcpus: number }, env: Env = process.env): Promise<RunnerSandbox> {
  const { Sandbox } = await import("@vercel/sandbox");
  const creds = env.VERCEL_TOKEN && env.VERCEL_TEAM_ID && env.VERCEL_PROJECT_ID
    ? { token: env.VERCEL_TOKEN, teamId: env.VERCEL_TEAM_ID, projectId: env.VERCEL_PROJECT_ID } : {};
  const sb = await Sandbox.create({ resources: { vcpus: o.vcpus }, timeout: o.timeoutMs, networkPolicy: { allow: o.allow as never }, ...creds });
  return sb as unknown as RunnerSandbox;
}

/** Everything `runJob` needs on Vercel, from env. */
export function vercelRunnerDeps(env: Env = process.env, store: Store = storeFromEnv(env)): RunnerDeps {
  const conns = connectionsFromEnv(store, env);
  return {
    store,
    env,
    createSandbox: (o) => vercelSandbox(o, env),
    answer: hostAnswerer(conns, env),
    keys: "proxy",
    origin: originFromEnv(env),
    network: (env.CE_NETWORK_ALLOW ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    // the run's function may last 300 s (maxDuration, every Vercel plan): the sandbox stops before it, so the run
    // ends with a record that says why instead of being cut off
    timeoutMs: VERCEL_RUN_MS,
  };
}

/** How long one run's sandbox may live on Vercel, inside the 300-second function limit. */
export const VERCEL_RUN_MS = 270_000;

/** The app's public address: CE_ORIGIN, else Vercel's production domain. */
export function originFromEnv(env: Env = process.env): string | undefined {
  if (env.CE_ORIGIN) return env.CE_ORIGIN.replace(/\/$/, "");
  return env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined;
}

/** A route handler for `forwardURL` network rules: checks the sandbox's OIDC token (same project only), then calls `handler`. */
export async function sandboxProxy(handler: (req: Request, meta: { host: string; sandboxId: string }) => Promise<Response>) {
  const { defineSandboxProxy } = await import("@vercel/sandbox/proxy");
  return defineSandboxProxy(handler);
}

/** The Bing key proxy route (BING_PROXY_PATH): sandboxes of this project only; the key comes from BING_API_KEY. */
export async function bingKeyProxy(env: Env = process.env) {
  return sandboxProxy(async (req) => {
    const key = env.BING_API_KEY;
    if (!key) return new Response("BING_API_KEY is not set on the server", { status: 503 });
    return forwardBing(req, key);
  });
}
