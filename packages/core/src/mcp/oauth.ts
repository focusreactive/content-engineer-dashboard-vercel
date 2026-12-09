/**
 * The server as an MCP client of a third-party service (Otterly), signed in with the person's own account,
 * the way Claude Code does it: OAuth 2.1 with PKCE and dynamic client registration. No API key or admin needed.
 * Sign-ins are kept encrypted in the store (`connections/<service>.json`), never shown or logged.
 */
import { createHash, randomBytes } from "node:crypto";
import { seal, unseal } from "../secrets.js";
import { readJson, writeJson, type Store } from "../store/index.js";

export interface ServiceDef { id: string; mcpUrl: string; scope?: string }

export const SERVICES: Record<string, ServiceDef> = {
  otterly: { id: "otterly", mcpUrl: "https://data.otterly.ai/mcp" },
  // No Ahrefs: its terms allow the Ahrefs MCP only in AI tools, not from servers; a server uses the API key (mcp/ahrefs.ts).
};

interface Client { client_id: string }
interface Pending { service: string; verifier: string; resource: string; tokenEndpoint: string; clientId: string; redirectUri: string; at: string }
export interface Connection {
  service: string; accessToken: string; refreshToken?: string; expiresAt: string | null;
  tokenEndpoint: string; clientId: string; resource: string; connectedAt: string;
}

const sealedPath = (svc: string) => `connections/${svc}.json`;

async function discover(def: ServiceDef, f: typeof fetch) {
  const r = await f(def.mcpUrl, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: "{}" });
  const wa = r.headers.get("www-authenticate") ?? r.headers.get("x-amzn-remapped-www-authenticate") ?? "";
  const rmUrl = /resource_metadata="([^"]+)"/.exec(wa)?.[1];
  const origin = new URL(def.mcpUrl).origin;
  const rm: { resource?: string; authorization_servers?: string[] } = rmUrl ? await (await f(rmUrl)).json() as never : { resource: origin, authorization_servers: [origin] };
  const as = String(rm.authorization_servers?.[0] ?? origin).replace(/\/$/, "");
  const meta = await (await f(as + "/.well-known/oauth-authorization-server")).json() as { registration_endpoint: string; authorization_endpoint: string; token_endpoint: string };
  return { resource: String(rm.resource ?? origin), meta };
}

export class Connections {
  constructor(private readonly store: Store, private readonly secretKey: string, private readonly f: typeof fetch = fetch) {
    if (!secretKey) throw new Error("secretKey is required to keep sign-ins");
  }

  /** Step 1 of "Connect <service>": the URL of the service's sign-in page to send the person to. */
  async start(service: string, redirectUri: string): Promise<string> {
    const def = SERVICES[service];
    if (!def) throw new Error(`unknown service ${service}`);
    const { resource, meta } = await discover(def, this.f);
    const cpath = `connections/clients/${service}.json`;
    let client = await readJson<Client & { redirect: string }>(this.store, cpath);
    if (!client || client.redirect !== redirectUri) {
      const reg = await this.f(meta.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_name: "content-engineer", redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"], token_endpoint_auth_method: "none", ...(def.scope ? { scope: def.scope } : {}) }) });
      if (!reg.ok) throw new Error(`${service}: client registration failed (${reg.status})`);
      client = { ...((await reg.json()) as Client), redirect: redirectUri };
      await writeJson(this.store, cpath, client);
    }
    const verifier = randomBytes(32).toString("base64url"), state = randomBytes(16).toString("base64url");
    const pending: Pending = { service, verifier, resource, tokenEndpoint: meta.token_endpoint, clientId: client!.client_id, redirectUri, at: new Date().toISOString() };
    await writeJson(this.store, `connections/pending/${state}.json`, seal({ p: JSON.stringify(pending) }, this.secretKey));
    const u = new URL(meta.authorization_endpoint);
    for (const [k, v] of Object.entries({ response_type: "code", client_id: client!.client_id, redirect_uri: redirectUri, state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", resource, ...(def.scope ? { scope: def.scope } : {}) }))
      u.searchParams.set(k, v);
    return u.toString();
  }

  /** Step 2: the service sent the person back with a code. Saves the sign-in; returns what the person should see. */
  async finish(code: string, state: string): Promise<{ service: string; expiresAt: string | null; renews: boolean }> {
    const path = `connections/pending/${state.replace(/[^A-Za-z0-9_-]/g, "")}.json`;
    const sealed = await readJson<Parameters<typeof unseal>[0]>(this.store, path);
    if (!sealed) throw new Error("This sign-in link has expired or was already used. Start again.");
    await this.store.delete(path);
    const p = JSON.parse(unseal(sealed, this.secretKey).p!) as Pending;
    if (Date.now() - Date.parse(p.at) > 15 * 60_000) throw new Error("This sign-in took too long. Start again.");
    const j = await this.token(p.tokenEndpoint, { grant_type: "authorization_code", code, redirect_uri: p.redirectUri, client_id: p.clientId, code_verifier: p.verifier, resource: p.resource });
    const c: Connection = { service: p.service, accessToken: j.access_token, refreshToken: j.refresh_token, tokenEndpoint: p.tokenEndpoint,
      clientId: p.clientId, resource: p.resource, connectedAt: new Date().toISOString(),
      expiresAt: j.expires_in ? new Date(Date.now() + j.expires_in * 1000).toISOString() : null };
    await this.save(c);
    return { service: c.service, expiresAt: c.expiresAt, renews: !!c.refreshToken };
  }

  /** A usable sign-in (renewed first when it is about to expire and the service allows it), or null. */
  async get(service: string): Promise<Connection | null> {
    const sealed = await readJson<Parameters<typeof unseal>[0]>(this.store, sealedPath(service));
    if (!sealed) return null;
    let c = JSON.parse(unseal(sealed, this.secretKey).c!) as Connection;
    const left = c.expiresAt ? Date.parse(c.expiresAt) - Date.now() : Infinity;
    if (left < 5 * 60_000 && c.refreshToken) {
      const j = await this.token(c.tokenEndpoint, { grant_type: "refresh_token", refresh_token: c.refreshToken, client_id: c.clientId, resource: c.resource });
      c = { ...c, accessToken: j.access_token, refreshToken: j.refresh_token ?? c.refreshToken,
        expiresAt: j.expires_in ? new Date(Date.now() + j.expires_in * 1000).toISOString() : null };
      await this.save(c);
    }
    return left > 0 || c.refreshToken ? c : null;
  }

  /** Status for the settings page and Slack reminders, without tokens. */
  async status(service: string): Promise<{ connected: boolean; expiresAt: string | null; renews: boolean; daysLeft: number | null }> {
    const sealed = await readJson<Parameters<typeof unseal>[0]>(this.store, sealedPath(service));
    if (!sealed) return { connected: false, expiresAt: null, renews: false, daysLeft: null };
    const c = JSON.parse(unseal(sealed, this.secretKey).c!) as Connection;
    const daysLeft = c.expiresAt ? Math.floor((Date.parse(c.expiresAt) - Date.now()) / 864e5) : null;
    return { connected: daysLeft === null || daysLeft >= 0 || !!c.refreshToken, expiresAt: c.expiresAt, renews: !!c.refreshToken, daysLeft };
  }

  async save(c: Connection) {
    await writeJson(this.store, sealedPath(c.service), seal({ c: JSON.stringify(c) }, this.secretKey));
  }

  async disconnect(service: string) { await this.store.delete(sealedPath(service)); }

  private async token(endpoint: string, params: Record<string, string>) {
    const r = await this.f(endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams(params) });
    const j = (await r.json().catch(() => ({}))) as { access_token?: string; error?: string };
    if (!r.ok || !j.access_token) throw new Error(`sign-in failed (${r.status} ${j.error ?? ""})`);
    return j as { access_token: string; refresh_token?: string; expires_in?: number };
  }
}
