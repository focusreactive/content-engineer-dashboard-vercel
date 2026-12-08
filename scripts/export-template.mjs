#!/usr/bin/env node
/**
 * Writes the project template (the public repo focusreactive/content-engineer-template) from apps/web: the same
 * files, with @focusreactive/content-engineer-core from npm instead of the workspace, its own .gitignore and the
 * Deploy button. Run after a core release, then commit the output in the template repo.
 *
 *   node scripts/export-template.mjs <out dir> <core version, e.g. 0.1.0>
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "apps/web");
export const TEMPLATE_REPO = "https://github.com/focusreactive/content-engineer-template";
const CORE = "@focusreactive/content-engineer-core";

/** The Deploy button: clone, a Blob store, and the required variables. */
export function deployUrl() {
  const q = new URLSearchParams({
    "repository-url": TEMPLATE_REPO,
    "project-name": "content-engineer",
    env: "CE_API_KEY,CE_SECRET,CRON_SECRET,CE_DASHBOARD_PASSWORD,GSC_SA_B64",
    envDescription: "API key, secret and cron secret: long random strings (openssl rand -hex 32). Dashboard password: at least 8 characters. GSC_SA_B64: your Google service account key file as base64 (base64 -i key.json); see the README",
    envLink: `${TEMPLATE_REPO}/blob/main/.env.example`,
    stores: JSON.stringify([{ type: "blob" }]),
  });
  return `https://vercel.com/new/clone?${q}`;
}

export function templatePackage(pkg, version) {
  const out = structuredClone(pkg);
  out.name = "content-engineer-project";
  out.dependencies[CORE] = `^${version}`;
  // dashboards-src/<name>/ (React, shadcn/ui) are built into dashboards/<name>/ before the server
  out.scripts = { dev: "nitro dev", build: "node scripts/build-dashboards.mjs && nitro build", "build:dashboards": "node scripts/build-dashboards.mjs", typecheck: pkg.scripts.typecheck };
  out.engines = { node: "24.x" }; // the Vercel runtime the server is built for (see nitro.config.ts)
  // fixed versions of two libraries that Vercel's own packages still pin to vulnerable ones (zod in @vercel/blob's
  // OIDC client, minimatch in @vercel/queue and the workflow CLI); without them `npm install` reports 24 issues
  out.overrides = { zod: "^4.6.7", minimatch: "^11.0.11" };
  return out;
}

const GITIGNORE = `node_modules
.output
.nitro
.vercel
.env*
!.env.example
*.tsbuildinfo
/.swc
data
`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [out, version] = process.argv.slice(2);
  if (!out || !/^\d+\.\d+\.\d+$/.test(version ?? "")) {
    console.error("usage: node scripts/export-template.mjs <out dir> <core version>");
    process.exit(1);
  }
  if (existsSync(out) && readdirSync(out).some((f) => f !== ".git")) {
    console.error(`${out} is not empty (a .git folder alone is fine)`);
    process.exit(1);
  }
  const files = execFileSync("git", ["ls-files"], { cwd: APP, encoding: "utf8" }).split("\n").filter(Boolean);
  for (const f of files) {
    if (f === "package.json" || f === ".gitignore") continue;
    mkdirSync(dirname(join(out, f)), { recursive: true });
    let text = readFileSync(join(APP, f));
    if (f === "README.md") {
      text = readFileSync(join(APP, f), "utf8").replace(/^(# .+\n)/, `$1\n[![Deploy with Vercel](https://vercel.com/button)](${deployUrl()})\n`);
    }
    writeFileSync(join(out, f), text);
  }
  writeFileSync(join(out, "package.json"), JSON.stringify(templatePackage(JSON.parse(readFileSync(join(APP, "package.json"), "utf8")), version), null, 2) + "\n");
  writeFileSync(join(out, ".gitignore"), GITIGNORE);
  console.log(`template with ${CORE}@^${version}: ${files.length} files -> ${out}`);
}
