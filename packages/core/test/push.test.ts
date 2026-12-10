import { describe, expect, it } from "vitest";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DATA_MANIFEST, MemoryStore, parseJob, planJob, pushFolder, readJson } from "../src/index.js";

async function workspace(files: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), "ce-push-"));
  for (const [p, c] of Object.entries(files)) {
    await mkdir(join(dir, p, ".."), { recursive: true });
    await writeFile(join(dir, p), c);
  }
  return dir;
}

describe("content-engineer-push", () => {
  it("sends data files only, then only what changed; names the changed weeks", async () => {
    const dir = await workspace({
      "config.json": "{}", "register.csv": "a", "snapshots/2026-11-29/pages.csv": "p", "snapshots/2026-11-22/pages.csv": "q",
      "analysis/decay/x.json": "{}", "site/index.html": "no", "logs/run.log": "no", ".env": "SECRET=no",
    });
    const store = new MemoryStore();
    const first = await pushFolder(dir, store);
    expect(first.uploaded).toEqual(["analysis/decay/x.json", "register.csv", "snapshots/2026-11-22/pages.csv", "snapshots/2026-11-29/pages.csv"]);
    expect(first.weeks).toEqual(["2026-11-22", "2026-11-29"]);
    expect(await store.get("config.json")).toBeNull(); // the project's settings file is the server's
    expect(Object.keys((await readJson<Record<string, string>>(store, DATA_MANIFEST))!)).toHaveLength(4);

    await writeFile(join(dir, "snapshots/2026-11-29/pages.csv"), "p2");
    const again = await pushFolder(dir, store);
    expect(again).toMatchObject({ uploaded: ["snapshots/2026-11-29/pages.csv"], same: 3, weeks: ["2026-11-29"] });
    expect(new TextDecoder().decode((await store.get("snapshots/2026-11-29/pages.csv"))!)).toBe("p2");
  });

  it("dry run sends nothing", async () => {
    const dir = await workspace({ "register.csv": "a" });
    const store = new MemoryStore();
    expect((await pushFolder(dir, store, { dryRun: true })).uploaded).toEqual(["register.csv"]);
    expect(await store.get("register.csv")).toBeNull();
  });

  it("the build job rebuilds given weeks", () => {
    expect(planJob(parseJob({ kind: "build", weeks: ["2026-11-29", "2026-11-22"] }))).toEqual({ first: ["build", "2026-11-22", "2026-11-29"], collect: null });
    expect(() => parseJob({ kind: "build", weeks: ["2026-11-30"] })).toThrow(/Sunday/);
    expect(() => parseJob({ kind: "build" })).toThrow(/weeks/);
    // Google AI Overviews data for stored weeks (Search Console API): every week that lacks it, or the given ones
    expect(planJob(parseJob({ kind: "gsc-ai" }))).toEqual({ first: ["ai-reports", "fetch", "gsc"], collect: null });
    expect(planJob(parseJob({ kind: "gsc-ai", weeks: ["2026-11-29", "2026-11-22"] })))
      .toEqual({ first: ["ai-reports", "fetch", "gsc", "--as-of", "2026-11-22", "2026-11-29"], collect: null });
    expect(() => parseJob({ kind: "gsc-ai", weeks: ["2026-11-30"] })).toThrow(/Sunday/);
    expect(() => parseJob({ kind: "gsc-ai", weeks: [] })).toThrow(/weeks/);
    expect(planJob(parseJob({ kind: "skip", weeks: ["2026-12-06"], source: "otterly", reason: "quota used up" })))
      .toEqual({ first: ["skip", "2026-12-06", "--source", "otterly", "--reason", "quota used up"], collect: null });
    expect(planJob(parseJob({ kind: "skip", weeks: ["2026-12-06"] }))).toEqual({ first: ["skip", "2026-12-06"], collect: null });
    expect(() => parseJob({ kind: "skip", weeks: ["2026-12-07"] })).toThrow(/Sunday/);
    expect(() => parseJob({ kind: "skip", weeks: ["2026-12-06"], source: "--all" })).toThrow(/source/);
    expect(() => parseJob({ kind: "skip", weeks: ["2026-12-06"], reason: "a\nb" })).toThrow(/reason/);
  });
});
