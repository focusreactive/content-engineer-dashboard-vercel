import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { googleAccessToken, serviceAccountFromEnv, serviceAccountJwt } from "../src/index.js";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const sa = { client_email: "bot@test.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };

describe("Google tokens from the service-account key", () => {
  it("signs a JWT Google accepts the shape of", () => {
    const jwt = serviceAccountJwt(sa, ["s1", "s2"], 1_800_000_000);
    const [h, b, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h!, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(JSON.parse(Buffer.from(b!, "base64url").toString())).toEqual({
      iss: sa.client_email, scope: "s1 s2", aud: "https://oauth2.googleapis.com/token", iat: 1_800_000_000, exp: 1_800_003_600,
    });
    expect(createVerify("RSA-SHA256").update(`${h}.${b}`).verify(publicKey, Buffer.from(s!, "base64url"))).toBe(true);
  });

  it("exchanges it for an access token", async () => {
    let body = "";
    const f = (async (_u: string, init: RequestInit) => {
      body = String(init.body);
      return new Response(JSON.stringify({ access_token: "ya29.x", expires_in: 3599 }), { status: 200 });
    }) as unknown as typeof fetch;
    const t = await googleAccessToken(sa, undefined, f);
    expect(t.token).toBe("ya29.x");
    expect(body).toContain("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer");
    const bad = (async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })) as unknown as typeof fetch;
    await expect(googleAccessToken(sa, undefined, bad)).rejects.toThrow(/invalid_grant/);
  });

  it("reads the key from env", () => {
    expect(serviceAccountFromEnv({ GSC_SA_B64: Buffer.from(JSON.stringify(sa)).toString("base64") })?.client_email).toBe(sa.client_email);
    expect(serviceAccountFromEnv({})).toBeNull();
  });
});
