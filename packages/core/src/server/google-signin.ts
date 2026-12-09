/**
 * Google sign-in (OpenID Connect, authorization code flow) for the dashboards: https://developers.google.com/identity/openid-connect/openid-connect
 *
 * /login/google sends the browser to Google with a random `state` and `nonce`, kept in a short signed cookie.
 * Google sends it back to /login/google/callback with a code; the server trades the code for an ID token directly
 * with Google over HTTPS, authenticated with the client secret (so the token is Google's: Google's guide, step 5),
 * checks it, and signs the person in with the usual session cookie.
 *
 * Who gets in: the project's access list, CE_ACCESS. An address on it: that address, verified by Google. A domain
 * on it: an account of the Google Workspace organization of that domain (the ID token's `hd` claim; Google: the
 * address alone does not prove that, anyone can open a Google account with any address they receive mail at).
 * A Workspace whose primary domain differs from the address (alias domains) needs both domains on the list.
 *
 * Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (a "Web application" OAuth client) with the redirect URI
 * <origin>/login/google/callback registered in the Google Cloud Console.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookieOf, parseAccessList, safeNext } from "../session.js";

type Env = Record<string, string | undefined>;

export const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
export const CALLBACK_PATH = "/login/google/callback";
const STATE_COOKIE = "ce_google";
const STATE_MINUTES = 10;

export const googleConfigured = (env: Env) => !!(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());

interface Pending { state: string; nonce: string; next: string; exp: number }

const mac = (key: Buffer, body: string) => createHmac("sha256", key).update("google-signin:" + body).digest("base64url");

function stateCookie(p: Pending | null, key: Buffer): string {
  const base = `${STATE_COOKIE}=`;
  const attrs = `; Path=/login/google; HttpOnly; Secure; SameSite=Lax`;
  if (!p) return `${base}${attrs}; Max-Age=0`;
  const body = Buffer.from(JSON.stringify(p)).toString("base64url");
  return `${base}${body}.${mac(key, body)}${attrs}; Max-Age=${STATE_MINUTES * 60}`;
}

function readPending(req: Request, key: Buffer, now: number): Pending | null {
  const [body, sig] = (cookieOf(req, STATE_COOKIE) ?? "").split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(mac(key, body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString()) as Pending;
    return p.exp * 1000 > now ? p : null;
  } catch {
    return null;
  }
}

/** The browser goes to Google; `origin` is where Google sends it back (must be registered there). */
export function googleStart(next: string, origin: string, env: Env, key: Buffer, now = Date.now()): Response {
  const pending: Pending = {
    state: randomBytes(24).toString("base64url"), nonce: randomBytes(24).toString("base64url"),
    next: safeNext(next), exp: Math.floor(now / 1000) + STATE_MINUTES * 60,
  };
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!.trim(), response_type: "code", scope: "openid email",
    redirect_uri: origin + CALLBACK_PATH, state: pending.state, nonce: pending.nonce, prompt: "select_account",
  });
  return new Response(null, { status: 303, headers: { location: `${GOOGLE_AUTH}?${q}`, "set-cookie": stateCookie(pending, key), "cache-control": "no-store" } });
}

export interface IdClaims { iss?: string; aud?: string; exp?: number; nonce?: string; email?: string; email_verified?: boolean | string; hd?: string }

/** May this Google account sign in? Null: yes; else the reason, for the sign-in page. */
export function googleRefusal(c: IdClaims, env: Env, nonce: string, now = Date.now()): string | null {
  if (c.iss !== "https://accounts.google.com" && c.iss !== "accounts.google.com") return "The answer did not come from Google.";
  if (c.aud !== env.GOOGLE_CLIENT_ID?.trim()) return "The answer was meant for another app.";
  if (!c.exp || c.exp * 1000 <= now) return "The Google sign-in expired. Try again.";
  if (c.nonce !== nonce) return "The Google sign-in did not match this browser. Try again.";
  const email = (c.email ?? "").toLowerCase();
  if (!email || !(c.email_verified === true || c.email_verified === "true")) return "Google has not verified this account's email address.";
  const list = parseAccessList(env.CE_ACCESS);
  if (list.includes(email)) return null;
  const domain = email.slice(email.lastIndexOf("@") + 1);
  const hd = (c.hd ?? "").toLowerCase();
  if (list.includes(domain) && hd && list.includes(hd)) return null;
  return `${email} has no access here. Ask the project's owner to add you.`;
}

/** Base64url JSON payload of a JWT (no signature check: see the header comment). */
function claimsOf(idToken: string): IdClaims | null {
  try {
    return JSON.parse(Buffer.from(idToken.split(".")[1] ?? "", "base64url").toString()) as IdClaims;
  } catch {
    return null;
  }
}

export type CallbackResult = { email: string; next: string } | { error: string; next: string };

/** Google's redirect back: check `state`, trade the code, check the ID token. */
export async function googleCallback(req: Request, origin: string, env: Env, key: Buffer, now = Date.now()): Promise<CallbackResult> {
  const url = new URL(req.url);
  const pending = readPending(req, key, now);
  const next = pending?.next ?? "/dashboard/";
  if (url.searchParams.get("error")) return { error: "Google sign-in was cancelled.", next };
  const code = url.searchParams.get("code"), state = url.searchParams.get("state") ?? "";
  if (!pending || !code || state.length !== pending.state.length || !timingSafeEqual(Buffer.from(state), Buffer.from(pending.state))) {
    return { error: "The Google sign-in did not match this browser, or took longer than 10 minutes. Try again.", next };
  }
  const r = await fetch(GOOGLE_TOKEN, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: env.GOOGLE_CLIENT_ID!.trim(), client_secret: env.GOOGLE_CLIENT_SECRET!.trim(),
      redirect_uri: origin + CALLBACK_PATH, grant_type: "authorization_code",
    }),
  });
  const body = (await r.json().catch(() => ({}))) as { id_token?: string; error?: string };
  const claims = r.ok && body.id_token ? claimsOf(body.id_token) : null;
  if (!claims) {
    console.error(`google sign-in: token exchange failed (${r.status} ${body.error ?? ""})`);
    return { error: "Google did not confirm the sign-in. Try again.", next };
  }
  const refusal = googleRefusal(claims, env, pending.nonce, now);
  return refusal ? { error: refusal, next } : { email: claims.email!.toLowerCase(), next };
}

export const clearGoogleState = (key: Buffer) => stateCookie(null, key);
