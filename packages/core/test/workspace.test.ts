import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MemoryStore, NoWorkspace, Secrets, Workspace, loadConfig, mask, validate, writeJson } from "../src/index.js";

// Reference results produced by the Python (local) version on the same inputs.
const py = JSON.parse(readFileSync(new URL("./fixtures/workspace.py.json", import.meta.url), "utf8"));

async function open(cfg: unknown, env: Record<string, string> = {}) {
  const s = new MemoryStore();
  await writeJson(s, "config.json", cfg);
  return Workspace.open(s, "test-secret", env);
}

describe("workspace matches the Python version", () => {
  it("loads config with the same defaults (except the server default mode)", () => {
    const ts = loadConfig(py.config);
    const want = structuredClone(py.loaded);
    want.sources.ahrefs.mode = want.sources.otterly.mode = "api"; // a server has no agent: API mode by default
    expect(ts).toEqual(want);
  });

  it.each(py.urls as { in: string; key: string | null; section: string | null; excluded: boolean | null }[])(
    "url key of %j", async (c) => {
      const ws = await open(py.config);
      const key = ws.urlKey(c.in);
      expect(key).toBe(c.key);
      if (key) {
        expect(ws.section(key)).toBe(c.section);
        expect(ws.excluded(key)).toBe(c.excluded);
      }
    });

  it("brand queries and markets", async () => {
    const ws = await open(py.config);
    for (const [q, want] of Object.entries(py.brand)) expect(ws.isBrand(q)).toBe(want);
    expect([...ws.marketsIso3].sort()).toEqual(py.markets_iso3);
  });

  it("validation flags the same settings", () => {
    for (const v of py.validate as { in: unknown; errors: string[] }[]) {
      const fields = (errs: string[]) => errs.map((e) => e.split(":")[0]).sort();
      expect(fields(validate(loadConfig(v.in)))).toEqual(fields(v.errors));
    }
  });
});

describe("workspace", () => {
  it("says when there is no workspace yet", async () => {
    await expect(Workspace.open(new MemoryStore(), "k")).rejects.toBeInstanceOf(NoWorkspace);
  });

  it("saves a config only when it is valid", async () => {
    const s = new MemoryStore();
    expect((await Workspace.saveConfig(s, { site: "nope" })).length).toBeGreaterThan(0);
    expect(await s.get("config.json")).toBeNull();
    expect(await Workspace.saveConfig(s, py.config)).toEqual([]);
    expect((await Workspace.open(s, "k")).site).toBe("https://www.example.com");
  });
});

describe("secrets", () => {
  it("keeps keys encrypted; environment variables win", async () => {
    const s = new MemoryStore();
    const a = await Secrets.open(s, "secret-1", {});
    await a.set({ BING_API_KEY: "bing-value-123", OTHER: "other-value-456" });
    const file = new TextDecoder().decode((await s.get("secrets.enc.json"))!);
    expect(file).not.toContain("bing-value-123");
    const b = await Secrets.open(s, "secret-1", { BING_API_KEY: "from-env-789" });
    expect(b.get("BING_API_KEY")).toBe("from-env-789");
    expect(b.source("BING_API_KEY")).toBe("env");
    expect(b.get("OTHER")).toBe("other-value-456");
    expect(b.source("OTHER")).toBe("saved");
    await b.set({ OTHER: "" });
    expect((await Secrets.open(s, "secret-1", {})).get("OTHER")).toBeUndefined();
    await expect(Secrets.open(s, "secret-2", {})).rejects.toThrow(/secret they were saved with has changed/);
    expect(mask("key=bing-value-123 ok", ["bing-value-123"])).toBe("key=*** ok");
  });
});
