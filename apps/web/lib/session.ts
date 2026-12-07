import { SESSION_COOKIE, cookieOf, readSession, sessionKey, type Session } from "@content-engineer/core";
import { apiKeyOk } from "./auth";

/** The browser's session (cookie), or an API client with the key; null: signed out. */
export function viewer(req: Request): Session | null {
  const s = readSession(cookieOf(req, SESSION_COOKIE), sessionKey());
  if (s) return s;
  return apiKeyOk(req) ? { sub: "api-key", via: "key", exp: 0 } : null;
}

/**
 * Who may call the data functions: an API client (key), or a signed-in browser (the dashboards). A browser's
 * POST must come from this site (a cookie alone would let another site's page send it: CSRF).
 */
export function dataViewer(req: Request): Session | null {
  if (apiKeyOk(req)) return { sub: "api-key", via: "key", exp: 0 };
  const s = viewer(req);
  if (!s) return null;
  if (req.method === "GET" || req.method === "HEAD") return s;
  const origin = req.headers.get("origin");
  return origin && origin === new URL(req.url).origin ? s : null;
}
