import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script shipped as the package's bin
import { apiMismatch, compareVersions, installedPluginApi, notesBetween, parseNote, readNotes } from "../bin/content-engineer-upgrade.mjs";
import { PLUGIN_API, checkPlugins } from "../src/index.js";

const FIX = join(import.meta.dirname, "fixtures", "upgrades");
const BIN = join(import.meta.dirname, "..", "bin", "content-engineer-upgrade.mjs");

describe("upgrade notes for breaking releases", () => {
  it("orders versions, a pre-release before its release", () => {
    expect(["0.10.0", "0.2.0", "0.3.0", "0.3.0-rc.1", "0.1.5"].sort(compareVersions)).toEqual(["0.1.5", "0.2.0", "0.3.0-rc.1", "0.3.0", "0.10.0"]);
    expect(() => compareVersions("1.2", "1.2.0")).toThrow(/not a version/);
  });

  it("picks the notes after the old version up to the new one, oldest first", () => {
    const notes = readNotes(FIX);
    expect(notesBetween(notes, "0.1.5", "0.3.0").map((n: { version: string }) => n.version)).toEqual(["0.2.0", "0.3.0-rc.1"]);
    expect(notesBetween(notes, "0.2.0", "0.2.9")).toEqual([]);
    expect(notes.find((n: { version: string }) => n.version === "0.2.0")).toMatchObject({ plugin_api: 2, summary: "afterRun gets the run's id only." });
  });

  it("catches a release whose code does not match its own notes", () => {
    const notes = readNotes(FIX); // 0.2.0 says plugin_api 2
    expect(apiMismatch(notes, "0.2.0", 1)).toMatch(/note 0.2.0 says PLUGIN_API 2, the installed core has 1/);
    expect(apiMismatch(notes, "0.2.0", 2)).toBeNull();
    expect(apiMismatch(notes, "0.1.9", 1)).toBeNull();
    expect(installedPluginApi()).toBe(PLUGIN_API);
    expect(apiMismatch(notes, "0.2.0", NaN)).toMatch(/code and its types disagree/);
  });

  it("rejects a note an agent could not follow", () => {
    const ok = "---\nversion: 1.0.0\nsummary: s\n---\n## Who is affected\n## What changed\n## Steps\n## Check\n";
    expect(parseNote(ok).version).toBe("1.0.0");
    expect(() => parseNote(ok.replace("## Steps\n", ""))).toThrow(/missing sections: Steps/);
    expect(() => parseNote(ok.replace("summary: s\n", ""))).toThrow(/needs summary/);
    expect(() => parseNote("## Steps")).toThrow(/front matter/);
  });

  it("every note this package ships is well formed", () => {
    expect(() => readNotes()).not.toThrow();
  });

  it("the command prints the notes, or that nothing breaks", () => {
    const out = execFileSync("node", [BIN, "--from", "0.0.0", "--to", "0.0.1"], { encoding: "utf8" });
    expect(out).toContain("NO BREAKING CHANGES");
    expect(() => execFileSync("node", [BIN], { stdio: "pipe" })).toThrow();
  });

  it("stops a server plugin written for another plugin API, with what to do", () => {
    expect(() => checkPlugins([{ id: "ours", api: PLUGIN_API }, { id: "old" }])).not.toThrow();
    expect(() => checkPlugins([{ id: "ours", api: PLUGIN_API + 1 }])).toThrow(/content-engineer-upgrade/);
  });
});
