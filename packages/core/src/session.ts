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
  /** Who: an email (Google), "api-key", or "password:<fingerprint>" (the dashboard password). */
  sub: string;
  via: "key" | "google" | "password";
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

/**
 * An access list: entries separated by commas or new lines; `#` starts a comment. An entry is a domain
 * (`example.com` or `@example.com`: anyone with an address there, not its subdomains) or one address
 * (`anna@example.com`). Case does not matter.
 */
export function parseAccessList(text: string | undefined | null): string[] {
  return (text ?? "").split(/\n/).map((l) => l.replace(/#.*/, "")).join(",").split(",")
    .map((e) => e.trim().toLowerCase().replace(/^@/, "")).filter(Boolean);
}

export function emailAllowed(email: string, list: string[]): boolean {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return false;
  const domain = e.slice(at + 1);
  return list.some((x) => (x.includes("@") ? x === e : x === domain));
}

/**
 * May this session see something guarded by these lists (all must allow it: the project's, then e.g. one
 * dashboard's)? A session from the API key is the project's admin: always. A Google session: its email must be on
 * every list; an empty project list lets nobody in. Checked on every request, so taking someone off a list ends
 * their access at once.
 */
export function sessionAllowed(s: Session | null, projectList: string[], ...narrower: (string[] | null)[]): boolean {
  if (!s) return false;
  if (s.via === "key" || s.via === "password") return true;
  if (!emailAllowed(s.sub, projectList)) return false;
  return narrower.every((l) => !l || emailAllowed(s.sub, l));
}
