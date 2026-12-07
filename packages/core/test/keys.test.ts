import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { forwardBing, proxyKeys } from "../src/index.js";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const sa = { type: "service_account", client_email: "bot@p.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), token_uri: "https://oauth2.googleapis.com/token" };
const tokenFetch = (async () => new Response(JSON.stringify({ access_token: "ya29.token", expires_in: 3599 }))) as unknown as typeof fetch;

describe("keys held by the proxy", () => {
  it("Google: the host mints a token, the core runs keyless with GOOGLE_AUTH=proxy", async () => {
    const b64 = Buffer.from(JSON.stringify(sa)).toString("base64");
    const plan = await proxyKeys({ GSC_SA_B64: b64 }, { fetchFn: tokenFetch });
    expect(plan.rules["*.googleapis.com"]).toEqual([{ transform: [{ headers: { authorization: "Bearer ya29.token" } }] }]);
    expect(plan.env).toEqual({ GOOGLE_AUTH: "proxy", GOOGLE_CLIENT_EMAIL: sa.client_email, HTTPLIB2_CA_CERTS: "/etc/ssl/certs/ca-certificates.crt" });
    expect(JSON.stringify(plan.env)).not.toContain("PRIVATE KEY");
    expect(plan.secrets).toEqual(expect.arrayContaining(["ya29.token", b64]));
  });

  it("Bing without an app address is left out, not given its key", async () => {
    const plan = await proxyKeys({ BING_API_KEY: "bing-key-1" });
    expect(plan.env).toEqual({});
    expect(plan.rules).toEqual({});
    expect(plan.notes[0]).toMatch(/Bing/);
  });

  it("the Bing proxy adds the key, passes only Webmaster API requests, and masks the key in errors", async () => {
    const seen: string[] = [];
    const f = (async (u: URL) => {
      seen.push(String(u));
      return u.searchParams.get("siteUrl") === "bad" ? new Response(`bad key ${u.searchParams.get("apikey")}`, { status: 400 }) : new Response('{"d":[]}', { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const ok = await forwardBing(new Request("https://ssl.bing.com/webmaster/api.svc/json/GetUserSites?apikey=set-by-proxy"), "real-key", f);
    expect(await ok.json()).toEqual({ d: [] });
    expect(seen[0]).toBe("https://ssl.bing.com/webmaster/api.svc/json/GetUserSites?apikey=real-key");
    const err = await forwardBing(new Request("https://ssl.bing.com/webmaster/api.svc/json/X?siteUrl=bad&apikey=set-by-proxy"), "real-key", f);
    expect(err.status).toBe(400);
    expect(await err.text()).toBe("bad key ***");
    expect((await forwardBing(new Request("https://evil.example.com/webmaster/api.svc/x"), "real-key", f)).status).toBe(403);
    expect((await forwardBing(new Request("https://ssl.bing.com/other"), "real-key", f)).status).toBe(403);
    expect(seen).toHaveLength(2);
  });
});
