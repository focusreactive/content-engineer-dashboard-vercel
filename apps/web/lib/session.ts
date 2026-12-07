import { SESSION_COOKIE, cookieOf, readSession, sessionKey, type Session } from "@content-engineer/core";
import { apiKeyOk } from "./auth";

/** The browser's session (cookie), or an API client with the key; null: signed out. */
export function viewer(req: Request): Session | null {
  const s = readSession(cookieOf(req, SESSION_COOKIE), sessionKey());
  if (s) return s;
  return apiKeyOk(req) ? { sub: "api-key", via: "key", exp: 0 } : null;
}
