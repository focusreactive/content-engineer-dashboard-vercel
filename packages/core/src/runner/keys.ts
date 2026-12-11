/**
 * Keys stay on the host: the sandbox's network proxy adds them to the requests that need them, and the core gets
 * placeholders. Google: the host turns the service account key into a 1-hour access token (a run takes at most
 * a few minutes) and the proxy sets `Authorization` on *.googleapis.com; the core runs with GOOGLE_AUTH=proxy (no key,
 * GA4 over REST, the system CA bundle that trusts the proxy). Ahrefs: the proxy sets `Authorization` on
 * api.ahrefs.com. Bing wants its key in the query string, which a header rule cannot set: its requests go to this
 * app (`forwardURL`, BING_PROXY_PATH), which puts the key in and passes them on.
 */
import { GOOGLE_SCOPES, googleAccessToken, serviceAccountFromEnv } from "../google.js";

type Env = Record<string, string | undefined>;
export type ProxyRule = { transform: { headers: Record<string, string> }[] } | { forwardURL: string };

/** `networkPolicy.allow` of `@vercel/sandbox`: hosts, or hosts → rules. */
export type AllowList = string[] | Record<string, ProxyRule[]>;

export const PLACEHOLDER = "set-by-proxy";
export const BING_PROXY_PATH = "/api/proxy/bing";
/** The CA bundle of the sandbox image; it includes the proxy's certificate (httplib2 brings its own otherwise). */
export const SANDBOX_CA = "/etc/ssl/certs/ca-certificates.crt";

export interface KeyPlan {
  /** host → rules, merged into the allow-list. */
  rules: Record<string, ProxyRule[]>;
  /** Env for the core in the sandbox: placeholders and switches, no key. */
  env: Record<string, string>;
  /** Values to mask in logs and errors (keys and the token). */
  secrets: string[];
  /** Sources left without a key, and why. */
  notes: string[];
}

const header = (name: string, value: string): ProxyRule[] => [{ transform: [{ headers: { [name]: value } }] }];

export async function proxyKeys(env: Env, o: { origin?: string; fetchFn?: typeof fetch } = {}): Promise<KeyPlan> {
  const plan: KeyPlan = { rules: {}, env: {}, secrets: [], notes: [] };
  const sa = serviceAccountFromEnv(env);
  if (sa) {
    const { token } = await googleAccessToken(sa, GOOGLE_SCOPES, o.fetchFn);
    plan.rules["*.googleapis.com"] = header("authorization", `Bearer ${token}`);
    Object.assign(plan.env, { GOOGLE_AUTH: "proxy", GOOGLE_CLIENT_EMAIL: sa.client_email, HTTPLIB2_CA_CERTS: SANDBOX_CA });
    plan.secrets.push(token, sa.private_key);
  }
  if (env.AHREFS_API_KEY) {
    plan.rules["api.ahrefs.com"] = header("authorization", `Bearer ${env.AHREFS_API_KEY}`);
    plan.env.AHREFS_API_KEY = PLACEHOLDER;
    plan.secrets.push(env.AHREFS_API_KEY);
  }
  if (env.BING_API_KEY) {
    if (o.origin) {
      plan.rules["ssl.bing.com"] = [{ forwardURL: `${o.origin.replace(/\/$/, "")}${BING_PROXY_PATH}` }];
      plan.env.BING_API_KEY = PLACEHOLDER;
      plan.secrets.push(env.BING_API_KEY);
    } else {
      plan.notes.push("Bing: no app address for its key proxy (CE_ORIGIN), so Bing is not fetched");
    }
  }
  for (const k of ["GSC_SA_B64", "GOOGLE_SERVICE_ACCOUNT_JSON"]) if (env[k]) plan.secrets.push(env[k]!);
  return plan;
}

/** The allow-list with rules: every host, the ones with keys carrying their rules. */
export function allowWithRules(hosts: string[], rules: Record<string, ProxyRule[]>): Record<string, ProxyRule[]> {
  const out: Record<string, ProxyRule[]> = Object.fromEntries(hosts.map((h) => [h, []]));
  return Object.assign(out, rules);
}

/** Bing API requests that reach the app through `forwardURL`: only Bing Webmaster API paths, key added, key masked in errors. */
export async function forwardBing(req: Request, key: string, fetchFn: typeof fetch = fetch): Promise<Response> {
  const u = new URL(req.url);
  if (u.hostname !== "ssl.bing.com" || !u.pathname.startsWith("/webmaster/api.svc/")) return new Response("not a Bing Webmaster API request", { status: 403 });
  u.searchParams.set("apikey", key);
  const r = await fetchFn(u, {
    method: req.method,
    headers: { accept: req.headers.get("accept") ?? "application/json", "user-agent": req.headers.get("user-agent") ?? "content-engineer" },
    body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
  });
  const type = r.headers.get("content-type") ?? "application/json";
  if (r.ok) return new Response(r.body, { status: r.status, headers: { "content-type": type } });
  return new Response((await r.text()).split(key).join("***"), { status: r.status, headers: { "content-type": type } });
}
