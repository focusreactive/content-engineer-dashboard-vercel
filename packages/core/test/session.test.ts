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

describe("access lists", () => {
  it("domains and addresses, comments, case", async () => {
    const { emailAllowed, parseAccessList } = await import("../src/index.js");
    const list = parseAccessList("focusreactive.com, @Partner.io\n# a client contact\nanna@client.com");
    expect(list).toEqual(["focusreactive.com", "partner.io", "anna@client.com"]);
    expect(emailAllowed("Bob@FocusReactive.com", list)).toBe(true);
    expect(emailAllowed("x@partner.io", list)).toBe(true);
    expect(emailAllowed("anna@client.com", list)).toBe(true);
    expect(emailAllowed("boss@client.com", list)).toBe(false);
    expect(emailAllowed("eve@evil-focusreactive.com", list)).toBe(false);
    expect(emailAllowed("eve@sub.focusreactive.com", list)).toBe(false);
    expect(emailAllowed("focusreactive.com", list)).toBe(false);
  });

  it("the project's list, then a dashboard's; the API key is the admin; empty lets nobody in", async () => {
    const { sessionAllowed } = await import("../src/index.js");
    const g = (sub: string) => ({ sub, via: "google" as const, exp: 9e9 });
    expect(sessionAllowed(g("bob@focusreactive.com"), ["focusreactive.com"])).toBe(true);
    expect(sessionAllowed(g("bob@focusreactive.com"), [])).toBe(false);
    expect(sessionAllowed(g("bob@focusreactive.com"), ["focusreactive.com"], ["anna@focusreactive.com"])).toBe(false);
    expect(sessionAllowed(g("anna@focusreactive.com"), ["focusreactive.com"], ["anna@focusreactive.com"])).toBe(true);
    expect(sessionAllowed(g("anna@client.com"), ["focusreactive.com"], ["anna@client.com"])).toBe(false); // the project's list comes first
    expect(sessionAllowed({ sub: "api-key", via: "key", exp: 9e9 }, [], [])).toBe(true);
    expect(sessionAllowed(null, ["focusreactive.com"])).toBe(false);
  });
});
