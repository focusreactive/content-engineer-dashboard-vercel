import { SESSION_COOKIE, cookieOf, parseAccessList, readSession, sessionAllowed, sessionKey, type Session } from "@content-engineer/core";
import { apiKeyOk } from "./auth";

/**
 * The viewer: a browser's session (cookie) whose email is on the project's access list (CE_ACCESS) and on every
 * `narrower` list (a dashboard's own), or an API client with the key. Null: signed out or not allowed.
 */
export function viewer(req: Request, ...narrower: (string[] | null)[]): Session | null {
  const s = readSession(cookieOf(req, SESSION_COOKIE), sessionKey());
  if (s) return sessionAllowed(s, parseAccessList(process.env.CE_ACCESS), ...narrower) ? s : null;
  return apiKeyOk(req) ? { sub: "api-key", via: "key", exp: 0 } : null;
}

/** Signed in, but this account is not on the list: say so (a redirect to the sign-in page would loop). */
export function notAllowed(req: Request): Response | null {
  const s = readSession(cookieOf(req, SESSION_COOKIE), sessionKey());
  if (!s) return null;
  const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return new Response(`<!doctype html><meta charset="utf-8"><title>No access</title><body style="font:15px system-ui;padding:40px">
<p>${esc(s.sub)} has no access here. Ask the project's owner to add you, or <a href="/logout">sign in with another account</a>.</p>`,
    { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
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
