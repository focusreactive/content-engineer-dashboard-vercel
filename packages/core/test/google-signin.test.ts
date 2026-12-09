import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE, readSession, sessionKey } from "../src/index.js";
import { googleRefusal } from "../src/server/google-signin.js";
import { contentEngineer } from "../src/server/index.js";
import { MemoryStore } from "../src/index.js";

const env = { CE_SECRET: "s".repeat(32), GOOGLE_CLIENT_ID: "client-1", GOOGLE_CLIENT_SECRET: "secret-1", CE_ACCESS: "fr.team, focusreactive.com, ivan@gmail.com", CE_ORIGIN: "https://app" };
const key = sessionKey(env)!;
const ce = contentEngineer({ plugins: [], launch: async () => {}, after: () => {}, env, store: new MemoryStore() });
const jwt = (claims: object) => `e30.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`;
const cookies = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
afterEach(() => vi.unstubAllGlobals());

/** /login/google, then Google's redirect back with these ID token claims (nonce from the start, unless given). */
async function signIn(claims: Record<string, unknown>, opts: { state?: string } = {}) {
  const start = await ce.loginGoogle.GET(new Request("https://app/login/google?next=%2Fdashboard%2F%23%2Fsite"));
  expect(start.status).toBe(303);
  const to = new URL(start.headers.get("location")!);
  const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
    const form = new URLSearchParams(String(init.body));
    expect(form.get("code")).toBe("the-code");
    expect(form.get("client_secret")).toBe("secret-1");
    expect(form.get("redirect_uri")).toBe("https://app/login/google/callback");
    return Response.json({ id_token: jwt({ iss: "https://accounts.google.com", aud: "client-1", exp: Date.now() / 1000 + 600, nonce: to.searchParams.get("nonce"), email_verified: true, ...claims }) });
  });
  vi.stubGlobal("fetch", fetchMock);
  const back = new Request(`https://app/login/google/callback?code=the-code&state=${opts.state ?? to.searchParams.get("state")}`, { headers: { cookie: cookies(start) } });
  return { to, res: await ce.loginGoogle.callback(back), fetchMock };
}
const session = (r: Response) => readSession(r.headers.getSetCookie().find((c) => c.startsWith(SESSION_COOKIE + "=") && !c.includes("Max-Age=0"))?.split(";")[0]?.split("=")[1] ?? null, key);

describe("Google sign-in", () => {
  it("goes to Google with the client, the callback, state and nonce", async () => {
    const { to } = await signIn({ email: "anna@fr.team", hd: "fr.team" });
    expect(to.origin + to.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(to.searchParams)).toMatchObject({ client_id: "client-1", response_type: "code", scope: "openid email", redirect_uri: "https://app/login/google/callback" });
    expect(to.searchParams.get("state")!.length).toBeGreaterThan(20);
  });

  it("a Workspace account of a listed domain gets a session and its page", async () => {
    const { res } = await signIn({ email: "Anna@fr.team", hd: "fr.team" });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/dashboard/#/site");
    expect(session(res)).toMatchObject({ sub: "anna@fr.team", via: "google" });
  });

  it("an alias domain counts when the organization's domain is listed too", async () => {
    expect(session((await signIn({ email: "anna@fr.team", hd: "focusreactive.com" })).res)?.sub).toBe("anna@fr.team");
  });

  it("a listed domain without a Workspace organization (no hd) is refused; a listed address is not", async () => {
    const r = (await signIn({ email: "anna@fr.team" })).res;
    expect(r.status).toBe(401);
    expect(await r.text()).toContain("anna@fr.team has no access here");
    expect(session(r)).toBeNull();
    expect(session((await signIn({ email: "ivan@gmail.com" })).res)?.sub).toBe("ivan@gmail.com");
  });

  it("refuses an unlisted account, an unverified email, a foreign state", async () => {
    expect(session((await signIn({ email: "x@other.com", hd: "other.com" })).res)).toBeNull();
    expect(session((await signIn({ email: "anna@fr.team", hd: "fr.team", email_verified: false })).res)).toBeNull();
    const { res, fetchMock } = await signIn({ email: "anna@fr.team", hd: "fr.team" }, { state: "x".repeat(32) });
    expect(session(res)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("checks issuer, audience, expiry and nonce", () => {
    const ok = { iss: "accounts.google.com", aud: "client-1", exp: Date.now() / 1000 + 60, nonce: "n", email: "anna@fr.team", email_verified: true, hd: "fr.team" };
    expect(googleRefusal(ok, env, "n")).toBeNull();
    expect(googleRefusal({ ...ok, iss: "https://evil" }, env, "n")).toMatch(/Google/);
    expect(googleRefusal({ ...ok, aud: "client-2" }, env, "n")).toMatch(/another app/);
    expect(googleRefusal({ ...ok, exp: Date.now() / 1000 - 1 }, env, "n")).toMatch(/expired/);
    expect(googleRefusal(ok, env, "other")).toMatch(/did not match/);
    expect(googleRefusal(ok, { ...env, CE_ACCESS: "" }, "n")).toMatch(/no access/);
  });

  it("from another host, it first moves to the public origin (the registered redirect URI)", async () => {
    const r = await ce.loginGoogle.GET(new Request("https://preview-123.vercel.app/login/google?next=%2Fd%2Fx%2F"));
    expect(r.headers.get("location")).toBe("https://app/login/google?next=%2Fd%2Fx%2F");
  });

  it("the sign-in page shows the Google button only when it is set up", async () => {
    expect(await (await ce.login.GET(new Request("https://app/login"))).text()).toContain("Sign in with Google");
    const plain = contentEngineer({ plugins: [], launch: async () => {}, after: () => {}, env: { CE_SECRET: env.CE_SECRET }, store: new MemoryStore() });
    expect(await (await plain.login.GET(new Request("https://app/login"))).text()).not.toContain("Sign in with Google");
  });
});
