#!/usr/bin/env node
/**
 * Packs the Python core (content-engineer-dashboard) into this npm package: `python/core.tar.gz` + `python/core.json`.
 * One npm version = one Python core commit. Only what the server runs is packed (the package, its lock file and the
 * license files); the local-only parts (dashboard app, MCP server build, skills, installers) stay out.
 *
 *   node scripts/pack-python.mjs <path to a content-engineer-dashboard clone> <tag or commit>
 *
 * The archive is reproducible: the same commit gives the same bytes (git archive + gzip without a timestamp).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

export const PATHS = ["pyproject.toml", "uv.lock", "src", "README.md", "LICENSE.md", "NOTICE"];

const [repo, ref] = process.argv.slice(2);
if (!repo || !ref) {
  console.error("usage: node scripts/pack-python.mjs <core repo> <tag or commit>");
  process.exit(1);
}
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { maxBuffer: 1 << 30 });
const commit = git("rev-parse", `${ref}^{commit}`).toString().trim();
const describe = git("describe", "--tags", "--always", commit).toString().trim(); // e.g. v0.2.15-3-g523d7bc
const version = /^version\s*=\s*"([^"]+)"/m.exec(git("show", `${commit}:pyproject.toml`).toString())?.[1];
if (!version) throw new Error("no version in pyproject.toml");
const tar = git("archive", "--format=tar", commit, ...PATHS);
const gz = gzipSync(tar, { level: 9 });
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "python");
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "core.tar.gz"), gz);
const manifest = {
  version,
  ref,
  describe,
  commit,
  sha256: createHash("sha256").update(gz).digest("hex"),
  bytes: gz.length,
  paths: PATHS,
};
writeFileSync(join(out, "core.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`python core ${version} (${commit.slice(0, 7)}): ${(gz.length / 1024).toFixed(0)} KB`);
