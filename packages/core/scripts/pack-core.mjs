#!/usr/bin/env node
/**
 * Packs one commit of the core (content-engineer-dashboard) into this npm package, so one npm version = one core
 * version:
 * - `python/core.tar.gz`: the Python core the run sandbox installs (only what the server runs: the package, its lock
 *   file and the license files; the dashboard app, MCP build, skills and installers stay out);
 * - `vendor/data.mjs`: the data functions of the core's MCP server (`mcp/src`, with the dashboard's pure modules),
 *   bundled, so the REST API and the remote MCP give the same numbers as the dashboard and the local MCP;
 * - `python/core.json`: version, commit and checksums.
 *
 *   node scripts/pack-core.mjs <path to a content-engineer-dashboard clone> <tag or commit>
 *
 * The Python archive is reproducible (git archive + gzip without a timestamp). The data bundle needs the MCP
 * server's npm dependencies (installed from its lock file in a temp folder).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

export const PATHS = ["pyproject.toml", "uv.lock", "src", "dashboard/dist", "README.md", "LICENSE.md", "NOTICE"];
const DATA_SOURCES = ["mcp", "dashboard/src", "LICENSE.md"];

const [repo, ref] = process.argv.slice(2);
if (!repo || !ref) {
  console.error("usage: node scripts/pack-core.mjs <core repo> <tag or commit>");
  process.exit(1);
}
const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");
const sha256 = (b) => createHash("sha256").update(b).digest("hex");
const git = (...a) => execFileSync("git", ["-C", repo, ...a], { maxBuffer: 1 << 30 });
const commit = git("rev-parse", `${ref}^{commit}`).toString().trim();
const describe = git("describe", "--tags", "--always", commit).toString().trim(); // e.g. v0.2.15-3-g523d7bc
const version = /^version\s*=\s*"([^"]+)"/m.exec(git("show", `${commit}:pyproject.toml`).toString())?.[1];
if (!version) throw new Error("no version in pyproject.toml");

// 1. the Python core
const gz = gzipSync(git("archive", "--format=tar", commit, ...PATHS), { level: 9 });
mkdirSync(join(pkg, "python"), { recursive: true });
writeFileSync(join(pkg, "python", "core.tar.gz"), gz);

// 2. the data functions: the MCP server's modules from the same commit, bundled with esbuild
const tmp = mkdtempSync(join(tmpdir(), "ce-pack-"));
try {
  execFileSync("tar", ["-x", "-C", tmp], { input: git("archive", "--format=tar", commit, ...DATA_SOURCES), maxBuffer: 1 << 30 });
  execFileSync("npm", ["ci", "--prefix", join(tmp, "mcp"), "--ignore-scripts", "--no-audit", "--no-fund", "--loglevel=error"], { stdio: "inherit" });
  writeFileSync(join(tmp, "mcp", "src", "__lib.ts"), [
    "export { callTool, TOOLS } from './tools'",
    "export { Store, ApiError } from './store'",
    "export { loadTools, API_VERSION } from './plugins'",
    "export { z } from 'zod'",
    "",
  ].join("\n"));
  const mcpPkg = JSON.parse(readFileSync(join(tmp, "mcp", "package.json"), "utf8"));
  const esbuild = await import(join(tmp, "mcp", "node_modules", "esbuild", "lib", "main.js"));
  mkdirSync(join(pkg, "vendor"), { recursive: true });
  await esbuild.build({
    entryPoints: [join(tmp, "mcp", "src", "__lib.ts")], outfile: join(pkg, "vendor", "data.mjs"),
    bundle: true, platform: "node", format: "esm", target: "node20", nodePaths: [join(tmp, "mcp", "node_modules")],
    banner: { js: `// content-engineer-dashboard ${describe} (${commit}): mcp/src + dashboard/src, bundled by scripts/pack-core.mjs. Do not edit.\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);` },
    define: { __VERSION__: JSON.stringify(mcpPkg.version), __ARTIFACT_URL__: '""', __APP_ENV__: '""' },
    legalComments: "none", logLevel: "warning",
  });
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
const data = readFileSync(join(pkg, "vendor", "data.mjs"));

// 3. the dashboard's theme (palette + shadcn/ui variables) for a project's own dashboards:
//    `@import "@focusreactive/content-engineer-dashboard-core/theme.css"` (older cores have no theme file: skipped)
let theme = null;
try { theme = git("show", `${commit}:dashboard/src/theme.css`); } catch { /* before v0.2.23 */ }
mkdirSync(join(pkg, "ui"), { recursive: true });
if (theme) writeFileSync(join(pkg, "ui", "theme.css"), Buffer.concat([Buffer.from(`/* content-engineer-dashboard ${describe} (${commit}): dashboard/src/theme.css. Do not edit. */\n`), theme]));

const manifest = {
  version, ref, describe, commit,
  sha256: sha256(gz), bytes: gz.length, paths: PATHS,
  data: { file: "vendor/data.mjs", sha256: sha256(data), bytes: data.length },
  ...(theme ? { theme: { file: "ui/theme.css", sha256: sha256(theme) } } : {}),
};
writeFileSync(join(pkg, "python", "core.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`core ${describe}: python ${(gz.length / 1024).toFixed(0)} KB, data functions ${(data.length / 1024).toFixed(0)} KB`);
