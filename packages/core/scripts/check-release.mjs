#!/usr/bin/env node
/**
 * Checks before a release is published (CI on a `core-v<version>` tag; RELEASING.md):
 * - the tag names this package's version;
 * - the packed Python core comes from a tagged core commit (python/core.json `describe` is a plain tag);
 * - CHANGELOG.md has a section for the version; a breaking one names its upgrade note, and the note exists.
 *
 *   node scripts/check-release.mjs core-v0.1.0
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(PKG, f), "utf8");

export function releaseProblems(tag, pkg, core, changelog, noteExists) {
  const out = [];
  const v = pkg.version;
  if (tag !== `core-v${v}`) out.push(`tag ${tag} does not match package.json version ${v} (expected core-v${v})`);
  if (!/^v\d+\.\d+\.\d+$/.test(core.describe ?? "")) {
    out.push(`the packed Python core is ${core.describe}, not a tagged commit: tag content-engineer-dashboard, then pack:core <tag>`);
  }
  const m = new RegExp(`^## ${v.replace(/\./g, "\\.")}\\b[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, "m").exec(changelog);
  if (!m) out.push(`CHANGELOG.md has no "## ${v}" section (move Unreleased under it)`);
  else if (/\*\*Breaking\*\*/.test(m[1]) && !noteExists(`upgrades/${v}.md`)) out.push(`breaking release without upgrades/${v}.md`);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME ?? "";
  const problems = releaseProblems(tag, JSON.parse(read("package.json")), JSON.parse(read("python/core.json")), read("CHANGELOG.md"), (f) => existsSync(join(PKG, f)));
  if (problems.length) {
    for (const p of problems) console.error(`✗ ${p}`);
    process.exit(1);
  }
  console.log(`ok: ${tag}`);
}
