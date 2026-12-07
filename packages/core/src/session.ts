/**
 * Browser sessions for the dashboard: a signed cookie (HMAC-SHA256), no server state. Whoever signs someone in
 * (the API key form today, Google sign-in later) issues the same cookie.
 *
 * Key: CE_SESSION_SECRET, else derived from CE_SECRET. Neither set: no sessions (nobody signs in).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

type Env = Record<string, string | undefined>;

export const SESSION_COOKIE = "ce_session";
export const SESSION_DAYS = 30;

export interface Session {
  /** Who: an email (Google) or "api-key". */
  sub: string;
  via: "key" | "google";
  /** Expiry, seconds since 1970. */
  exp: number;
}

export function sessionKey(env: Env = process.env): Buffer | null {
  if (env.CE_SESSION_SECRET && env.CE_SESSION_SECRET.length >= 16) return Buffer.from(env.CE_SESSION_SECRET);
  if (env.CE_SECRET) return createHmac("sha256", env.CE_SECRET).update("content-engineer session v1").digest();
  return null;
}

const mac = (key: Buffer, body: string) => createHmac("sha256", key).update(body).digest("base64url");

export function signSession(s: Omit<Session, "exp">, key: Buffer, now = Date.now(), days = SESSION_DAYS): string {
  const body = Buffer.from(JSON.stringify({ ...s, exp: Math.floor(now / 1000) + days * 86_400 })).toString("base64url");
  return `${body}.${mac(key, body)}`;
}

export function readSession(token: string | undefined | null, key: Buffer | null, now = Date.now()): Session | null {
  if (!token || !key) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = Buffer.from(mac(key, body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString()) as Session;
    return typeof s.exp === "number" && s.exp * 1000 > now && typeof s.sub === "string" ? s : null;
  } catch {
    return null;
  }
}

export function cookieOf(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

/** `Set-Cookie` for a session (HttpOnly, Secure, SameSite=Lax), or one that clears it (`token` null). */
export function sessionCookie(token: string | null, days = SESSION_DAYS): string {
  const base = `${SESSION_COOKIE}=${token ? encodeURIComponent(token) : ""}; Path=/; HttpOnly; Secure; SameSite=Lax`;
  return token ? `${base}; Max-Age=${days * 86_400}` : `${base}; Max-Age=0`;
}

/** Only a path on this site (no open redirects). */
export const safeNext = (next: string | null | undefined, fallback = "/dashboard/") =>
  next && /^\/(?!\/)[^\s\\]*$/.test(next) ? next : fallback;
