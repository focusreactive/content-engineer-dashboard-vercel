import { describe, expect, it } from "vitest";
import { cookieOf, readSession, safeNext, sessionCookie, sessionKey, signSession } from "../src/index.js";

describe("dashboard sessions", () => {
  const key = sessionKey({ CE_SECRET: "x".repeat(32) })!;
  it("signs and reads a session; rejects a changed, foreign or expired one", () => {
    const t = signSession({ sub: "api-key", via: "key" }, key, 1_800_000_000_000);
    expect(readSession(t, key, 1_800_000_000_000)).toMatchObject({ sub: "api-key", via: "key" });
    const [b, s] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "boss@x.com", via: "google", exp: 9e9 })).toString("base64url");
    expect(readSession(`${forged}.${s}`, key, 1_800_000_000_000)).toBeNull();
    expect(readSession(t, sessionKey({ CE_SECRET: "y".repeat(32) }), 1_800_000_000_000)).toBeNull();
    expect(readSession(t, key, 1_800_000_000_000 + 31 * 86_400_000)).toBeNull();
    expect(readSession(`${b}`, key)).toBeNull();
    expect(readSession(t, null)).toBeNull();
    expect(sessionKey({})).toBeNull();
  });
  it("cookies and redirects", () => {
    const req = new Request("https://x", { headers: { cookie: "a=1; ce_session=abc.def; b=2" } });
    expect(cookieOf(req, "ce_session")).toBe("abc.def");
    expect(sessionCookie("t")).toMatch(/^ce_session=t; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000$/);
    expect(sessionCookie(null)).toMatch(/Max-Age=0$/);
    expect(safeNext("/dashboard/?p=1")).toBe("/dashboard/?p=1");
    expect(safeNext("//evil.com")).toBe("/dashboard/");
    expect(safeNext("https://evil.com")).toBe("/dashboard/");
    expect(safeNext("/\\evil.com")).toBe("/dashboard/");
  });
});
