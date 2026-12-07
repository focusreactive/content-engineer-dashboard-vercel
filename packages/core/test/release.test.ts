import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS script
import { releaseProblems } from "../scripts/check-release.mjs";

const pkg = { version: "0.1.0" };
const core = { describe: "v0.2.16" };
const log = "# Changelog\n\n## Unreleased\n\n## 0.1.0\n\nFirst release.\n";

describe("release checks", () => {
  it("a consistent release passes", () => {
    expect(releaseProblems("core-v0.1.0", pkg, core, log, () => false)).toEqual([]);
  });
  it("wrong tag, untagged core, missing changelog section", () => {
    const p = releaseProblems("core-v0.1.1", pkg, { describe: "v0.2.15-5-g1808cce" }, "# Changelog\n\n## Unreleased\n", () => false);
    expect(p).toHaveLength(3);
  });
  it("a breaking release needs its note", () => {
    const b = "## 0.1.0\n\n**Breaking** see upgrades/0.1.0.md\n";
    expect(releaseProblems("core-v0.1.0", pkg, core, b, () => false)[0]).toMatch(/upgrades\/0.1.0.md/);
    expect(releaseProblems("core-v0.1.0", pkg, core, b, () => true)).toEqual([]);
  });
});
