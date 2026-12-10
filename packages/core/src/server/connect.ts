/**
 * /connect/<service>: the project's owner signs the server in to a service with their own account (today Otterly,
 * through its MCP: OAuth with PKCE, see mcp/oauth.ts). Weekly runs then collect that service's data by themselves.
 * Owner only: signed in with the API key (on /login, or the key in the request). Sign-ins stay encrypted in the
 * store (CE_SECRET); this page shows only whether one is there and how long it lasts.
 */
import { SERVICES, type Connections } from "../mcp/oauth.js";

const LABEL: Record<string, string> = { otterly: "Otterly.AI" };
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function page(title: string, body: string, status = 200): Response {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="robots" content="noindex">
<style>body{font:15px/1.5 system-ui,sans-serif;background:#fafafa;color:#1d1d1f;display:grid;place-items:center;min-height:100vh;margin:0}
main{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:28px;width:min(460px,90vw)}h1{font-size:18px;margin:0 0 12px}
p{margin:0 0 12px}.ok{color:#067647}.warn{color:#b54708}.err{color:#b42318}form{display:inline}
button{padding:9px 14px;border:0;border-radius:8px;background:#1d1d1f;color:#fff;font:inherit;cursor:pointer;margin:4px 6px 0 0}
button.light{background:#eee;color:#1d1d1f}a{color:inherit}</style></head><body><main><h1>${esc(title)}</h1>${body}
<p style="margin-top:18px;font-size:13px;color:#666"><a href="/dashboard/">Back to the dashboard</a></p></main></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

export interface ConnectDeps {
  connections: () => Connections | null;
  origin: (req: Request) => string;
  /** The owner (API key, or a browser signed in with it); null when allowed. */
  ownerOnly: (req: Request, next: string) => Response | null;
}

/** The handlers of /connect/:service (GET: status, POST: sign in or disconnect) and /connect/:service/callback. */
type Handler = (req: Request, ctx: { params: Promise<Record<string, unknown>> }) => Promise<Response>;

export function connectHandlers(d: ConnectDeps): { GET: Handler; POST: Handler; callback: Handler } {
  const svcOf = async (ctx: { params: Promise<Record<string, unknown>> }) => {
    const id = String((await ctx.params).service ?? "");
    return SERVICES[id] ? id : null;
  };
  const noService = () => page("Unknown service", `<p>Services you can connect: ${Object.keys(SERVICES).map((s) => esc(LABEL[s] ?? s)).join(", ")}.</p>`, 404);
  const noSecret = () => page("Not set up", `<p class="err">Sign-ins are kept encrypted with <code>CE_SECRET</code>, which is not set on this server. Set it in the project's environment variables and redeploy.</p>`, 503);

  return {
    GET: async (req: Request, ctx: { params: Promise<Record<string, unknown>> }) => {
      const svc = await svcOf(ctx);
      if (!svc) return noService();
      const denied = d.ownerOnly(req, `/connect/${svc}`);
      if (denied) return denied;
      const conns = d.connections();
      if (!conns) return noSecret();
      const name = LABEL[svc] ?? svc;
      const st = await conns.status(svc);
      const state = !st.connected ? `<p class="warn">Not connected: weekly runs leave ${esc(name)} data blank.</p>`
        : st.renews ? `<p class="ok">Connected. The sign-in renews itself.</p>`
        : `<p class="ok">Connected${st.daysLeft !== null ? `, for ${st.daysLeft} more day${st.daysLeft === 1 ? "" : "s"}` : ""}.</p><p>Connect again before it runs out.</p>`;
      return page(`Connect ${name}`, `${state}
<p>Sign in with the ${esc(name)} account that has your report. The server then reads it in every weekly run; your password stays with ${esc(name)}.</p>
<form method="post"><input type="hidden" name="do" value="connect"><button>${st.connected ? "Connect again" : `Sign in to ${esc(name)}`}</button></form>
${st.connected ? `<form method="post"><input type="hidden" name="do" value="disconnect"><button class="light">Disconnect</button></form>` : ""}`);
    },
    POST: async (req: Request, ctx: { params: Promise<Record<string, unknown>> }) => {
      const svc = await svcOf(ctx);
      if (!svc) return noService();
      const denied = d.ownerOnly(req, `/connect/${svc}`);
      if (denied) return denied;
      // a form of this site only (a cookie alone would let another site's page send it)
      const from = req.headers.get("origin");
      if (from && from !== new URL(req.url).origin && from !== d.origin(req)) return page("Not allowed", `<p class="err">This form must be sent from this site.</p>`, 403);
      const conns = d.connections();
      if (!conns) return noSecret();
      const form = await req.formData().catch(() => null);
      if (form?.get("do") === "disconnect") {
        await conns.disconnect(svc);
        return Response.redirect(new URL(`/connect/${svc}`, d.origin(req)), 303);
      }
      try {
        const to = await conns.start(svc, `${d.origin(req)}/connect/${svc}/callback`);
        return Response.redirect(to, 303);
      } catch (e) {
        return page(`Connect ${LABEL[svc] ?? svc}`, `<p class="err">${esc(LABEL[svc] ?? svc)} did not start the sign-in: ${esc(String((e as Error).message ?? e))}. Try again later.</p>`, 502);
      }
    },
    callback: async (req: Request, ctx: { params: Promise<Record<string, unknown>> }) => {
      const svc = await svcOf(ctx);
      if (!svc) return noService();
      const denied = d.ownerOnly(req, `/connect/${svc}`);
      if (denied) return denied;
      const conns = d.connections();
      if (!conns) return noSecret();
      const url = new URL(req.url), name = LABEL[svc] ?? svc;
      const code = url.searchParams.get("code"), state = url.searchParams.get("state");
      if (!code || !state) {
        const why = url.searchParams.get("error_description") ?? url.searchParams.get("error") ?? "no sign-in code came back";
        return page(`Connect ${name}`, `<p class="err">The sign-in did not finish: ${esc(why)}.</p><p><a href="/connect/${svc}">Try again</a></p>`, 400);
      }
      try {
        const r = await conns.finish(code, state);
        const days = r.expiresAt ? Math.floor((Date.parse(r.expiresAt) - Date.now()) / 864e5) : null;
        return page(`${name} connected`, `<p class="ok">Done. Weekly runs now collect ${esc(name)} data.</p>
${r.renews || days === null ? "" : `<p>The sign-in lasts ${days} day${days === 1 ? "" : "s"}; connect again on this page before then.</p>`}`);
      } catch (e) {
        return page(`Connect ${name}`, `<p class="err">${esc(String((e as Error).message ?? e))}</p><p><a href="/connect/${svc}">Try again</a></p>`, 400);
      }
    },
  };
}

