/**
 * Google access tokens minted by the host from the service-account key, so the key never enters a run's sandbox:
 * the sandbox's network proxy adds `Authorization: Bearer <token>` to its Google API requests (see
 * `runner/network.ts`), and the core runs with `GOOGLE_AUTH=host` (no key, a placeholder credential).
 * A token lives one hour; a run takes minutes.
 */
import { createSign } from "node:crypto";

export const GOOGLE_SCOPES = ["https://www.googleapis.com/auth/webmasters.readonly", "https://www.googleapis.com/auth/analytics.readonly"];

interface ServiceAccount { client_email: string; private_key: string; token_uri?: string }

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");

/** The signed JWT a service account exchanges for an access token (RFC 7523). */
export function serviceAccountJwt(sa: ServiceAccount, scopes = GOOGLE_SCOPES, now = Math.floor(Date.now() / 1000)): string {
  const aud = sa.token_uri ?? "https://oauth2.googleapis.com/token";
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: sa.client_email, scope: scopes.join(" "), aud, iat: now, exp: now + 3600 }));
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(sa.private_key);
  return `${head}.${body}.${b64url(sig)}`;
}

/** The key from env: `GSC_SA_B64` (base64 of the JSON) or `GOOGLE_SERVICE_ACCOUNT_JSON`. */
export function serviceAccountFromEnv(env: Record<string, string | undefined> = process.env): ServiceAccount | null {
  const raw = env.GOOGLE_SERVICE_ACCOUNT_JSON ?? (env.GSC_SA_B64 ? Buffer.from(env.GSC_SA_B64, "base64").toString("utf8") : "");
  if (!raw) return null;
  const sa = JSON.parse(raw) as ServiceAccount;
  if (!sa.client_email || !sa.private_key) throw new Error("The Google key has no client_email / private_key.");
  return sa;
}

export async function googleAccessToken(sa: ServiceAccount, scopes = GOOGLE_SCOPES, fetchFn: typeof fetch = fetch): Promise<{ token: string; expiresAt: number }> {
  const r = await fetchFn(sa.token_uri ?? "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: serviceAccountJwt(sa, scopes) }),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new Error(`Google token: ${j.error ?? r.status} ${j.error_description ?? ""}`.trim());
  return { token: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 3600) * 1000 };
}
