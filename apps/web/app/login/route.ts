// Sign-in for the dashboard. Today: the API key (CE_API_KEY); Google sign-in (plan 2.5) will issue the same session.
import { safeNext, sessionCookie, sessionKey, signSession } from "@content-engineer/core";
import { keyOk } from "../../lib/auth";

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (next: string, error = "") => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in</title><meta name="robots" content="noindex">
<style>body{font:15px/1.5 system-ui,sans-serif;background:#fafafa;color:#1d1d1f;display:grid;place-items:center;min-height:100vh;margin:0}
form{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:28px;width:min(360px,90vw)}h1{font-size:18px;margin:0 0 16px}
label{display:block;font-size:13px;color:#555;margin-bottom:6px}input{width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid #ccc;border-radius:8px;font:inherit}
button{margin-top:14px;width:100%;padding:9px;border:0;border-radius:8px;background:#1d1d1f;color:#fff;font:inherit;cursor:pointer}
.err{color:#b42318;font-size:13px;margin:10px 0 0}</style></head><body>
<form method="post"><h1>Content dashboard</h1><label for="key">Access key</label>
<input id="key" name="key" type="password" autocomplete="current-password" required autofocus>
<input type="hidden" name="next" value="${esc(next)}"><button>Sign in</button>${error ? `<p class="err">${esc(error)}</p>` : ""}</form></body></html>`,
  { status: error ? 401 : 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });

export async function GET(req: Request) {
  return page(safeNext(new URL(req.url).searchParams.get("next")));
}

export async function POST(req: Request) {
  const form = await req.formData();
  const next = safeNext(String(form.get("next") ?? ""));
  const key = sessionKey();
  if (!key) return page(next, "Sign-in is not set up on this server (CE_SECRET).");
  if (!keyOk(String(form.get("key") ?? ""))) return page(next, "That key is not valid.");
  return new Response(null, { status: 303, headers: { location: next, "set-cookie": sessionCookie(signSession({ sub: "api-key", via: "key" }, key)) } });
}
