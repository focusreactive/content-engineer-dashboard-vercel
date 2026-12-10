/**
 * Who is calling: the API key (CE_API_KEY), Vercel Cron (CRON_SECRET), or a signed-in browser (session cookie on
 * the project's access list, CE_ACCESS, or signed in with the dashboard password, CE_DASHBOARD_PASSWORD).
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { SESSION_COOKIE, cookieOf, parseAccessList, readSession, sessionAllowed, sessionKey, type Session } from "../session.js";

type Env = Record<string, string | undefined>;

const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const bearer = (req: Request) => /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1]?.trim() ?? "";

/** One of `CE_API_KEY` (comma-separated, each at least 16 characters). No keys set: nobody gets in. */
export function keyOk(got: string, env: Env = process.env): boolean {
  const keys = (env.CE_API_KEY ?? "").split(",").map((k) => k.trim()).filter((k) => k.length >= 16);
  return !!got && keys.some((k) => same(got, k));
}

/** `Authorization: Bearer <key>`, or `x-api-key: <key>` (clients that cannot set Authorization). */
export const apiKeyOk = (req: Request, env: Env = process.env) => keyOk(bearer(req) || (req.headers.get("x-api-key") ?? "").trim(), env);

/**
 * The optional dashboard password (CE_DASHBOARD_PASSWORD, at least 8 characters): a simple shared sign-in to view
 * the dashboards and their data, until Google sign-in. Never runs: those need the API key.
 */
const password = (env: Env) => {
  const p = (env.CE_DASHBOARD_PASSWORD ?? "").trim();
  return p.length >= 8 ? p : "";
};
export const passwordOk = (got: string, env: Env = process.env) => !!password(env) && !!got && same(got.trim(), password(env));
/** Sessions name the password they were opened with, so changing or removing it signs everyone out. */
export const passwordSub = (env: Env = process.env) =>
  `password:${createHash("sha256").update(password(env)).digest("hex").slice(0, 12)}`;

/** The browser's session; one opened with a password that is no longer set counts as signed out. */
function sessionOf(req: Request, env: Env): Session | null {
  const s = readSession(cookieOf(req, SESSION_COOKIE), sessionKey(env));
  if (s?.via === "password" && !(password(env) && s.sub === passwordSub(env))) return null;
  return s;
}

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. */
export function cronOk(req: Request, env: Env = process.env): boolean {
  const s = env.CRON_SECRET;
  return !!s && same(bearer(req), s);
}

/** The project's owner: the API key in the request, or a browser signed in with it on /login. */
export function ownerOk(req: Request, env: Env = process.env): boolean {
  return apiKeyOk(req, env) || sessionOf(req, env)?.via === "key";
}

export const unauthorized = (): Response => Response.json({ error: "unauthorized" }, { status: 401 });

const KEY_SESSION: Session = { sub: "api-key", via: "key", exp: 0 };

/**
 * The viewer: a browser's session (cookie) whose email is on the project's access list (CE_ACCESS) and on every
 * `narrower` list (a dashboard's own), or an API client with the key. Null: signed out or not allowed.
 */
export function viewer(req: Request, narrower: (string[] | null)[] = [], env: Env = process.env): Session | null {
  const s = sessionOf(req, env);
  if (s) return sessionAllowed(s, parseAccessList(env.CE_ACCESS), ...narrower) ? s : null;
  return apiKeyOk(req, env) ? KEY_SESSION : null;
}

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Signed in, but this account is not on the list: say so (a redirect to the sign-in page would loop). */
export function notAllowed(req: Request, env: Env = process.env): Response | null {
  const s = sessionOf(req, env);
  if (!s) return null;
  return new Response(`<!doctype html><meta charset="utf-8"><title>No access</title><body style="font:15px system-ui;padding:40px">
<p>${esc(s.sub)} has no access here. Ask the project's owner to add you, or <a href="/logout">sign in with another account</a>.</p>`,
    { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

/**
 * Who may call the data functions: an API client (key), or a signed-in browser (the dashboards). A browser's
 * POST must come from this site (a cookie alone would let another site's page send it: CSRF).
 */
export function dataViewer(req: Request, env: Env = process.env): Session | null {
  if (apiKeyOk(req, env)) return KEY_SESSION;
  const s = viewer(req, [], env);
  if (!s) return null;
  if (req.method === "GET" || req.method === "HEAD") return s;
  const origin = req.headers.get("origin");
  return origin && origin === new URL(req.url).origin ? s : null;
}

/** A page for signed-in viewers: signed out → the sign-in page (pages) or 401 (files); not on the list → 403. */
export function signInFirst(req: Request, path: string, env: Env = process.env): Response {
  const denied = notAllowed(req, env);
  if (denied) return denied;
  const url = new URL(req.url);
  if (!path || path.endsWith("/") || path.endsWith(".html")) {
    return Response.redirect(new URL(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, url), 303);
  }
  return Response.json({ error: "sign in first" }, { status: 401 });
}

/** The sign-in page. Today: the dashboard password or the API key; Google sign-in (plan 2.5) will issue the same session. */
export function loginPage(next: string, error = "", google = false): Response {
  const g = google ? `<a class="google" href="/login/google?next=${encodeURIComponent(next)}">Sign in with Google</a>
<p class="or">or with the password</p>` : "";
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in</title><meta name="robots" content="noindex">
<style>body{font:15px/1.5 system-ui,sans-serif;background:#fafafa;color:#1d1d1f;display:grid;place-items:center;min-height:100vh;margin:0}
form{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:28px;width:min(360px,90vw)}h1{font-size:18px;margin:0 0 16px}
label{display:block;font-size:13px;color:#555;margin-bottom:6px}input{width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid #ccc;border-radius:8px;font:inherit}
button,.google{display:block;text-align:center;text-decoration:none;box-sizing:border-box;margin-top:14px;width:100%;padding:9px;border:0;border-radius:8px;background:#1d1d1f;color:#fff;font:inherit;cursor:pointer}
.google{margin-top:0}.or{text-align:center;color:#777;font-size:13px;margin:16px 0 8px}
.err{color:#b42318;font-size:13px;margin:10px 0 0}</style></head><body>
<form method="post"><h1>Content dashboard</h1>${g}<label for="key">Password or API key</label>
<input id="key" name="key" type="password" autocomplete="current-password" required${google ? "" : " autofocus"}>
<input type="hidden" name="next" value="${esc(next)}"><button>Sign in</button>${error ? `<p class="err">${esc(error)}</p>` : ""}</form></body></html>`,
    { status: error ? 401 : 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
