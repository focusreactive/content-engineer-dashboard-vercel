#!/usr/bin/env node
/**
 * Writes the project template (the repo focusreactive/content-engineer-template) from apps/web: the same files, with
 * @focusreactive/content-engineer-core from GitHub Packages instead of the workspace, its own .gitignore, the .npmrc
 * that points @focusreactive to GitHub Packages, Dependabot (core and plugins in one pull request) with auto-merge of
 * patch releases, and the Deploy button. Run after a core release, then commit the output in the template repo.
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
    env: "GH_PKG_TOKEN,CE_API_KEY,CE_SECRET,CRON_SECRET,CE_DASHBOARD_PASSWORD,GSC_SA_B64",
    envDescription: "GH_PKG_TOKEN: a GitHub personal access token (classic) with read:packages, to install the package. API key, secret and cron secret: long random strings (openssl rand -hex 32). Dashboard password: at least 8 characters. GSC_SA_B64: your Google service account key file as base64 (base64 -i key.json); see the README",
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

/** @focusreactive packages come from GitHub Packages; npm reads the token from the GH_PKG_TOKEN variable (Vercel sets it). */
export const NPMRC = `@focusreactive:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=\${GH_PKG_TOKEN}
`;

/**
 * Dependabot: every day, new versions of the core and of @focusreactive plugins, in one pull request (so they never
 * go live out of step). It reads GitHub Packages with the Dependabot secret GH_PKG_TOKEN (Settings → Secrets and
 * variables → Dependabot).
 * Cooldown (decided 2026-12-09, RELEASING.md "Cooldown"): a version reaches client projects only after it has been
 * out for 1 day (patch), 3 days (minor: breaking while 0.x) or 7 days (major); FocusReactive's own project has none,
 * so it gets every release first. Without a `cooldown` entry Dependabot waits 3 days for everything.
 */
export const DEPENDABOT = `version: 2
registries:
  github-packages:
    type: npm-registry
    url: https://npm.pkg.github.com
    token: \${{ secrets.GH_PKG_TOKEN }}
updates:
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: daily
      time: "05:00" # UTC: before the working day and the Monday 06:00 run
    registries:
      - github-packages
    allow:
      - dependency-name: "@focusreactive/*"
    groups:
      content-engineer:
        patterns:
          - "@focusreactive/*"
    cooldown:
      default-days: 1
      semver-patch-days: 1
      semver-minor-days: 3
      semver-major-days: 7
`;

/**
 * Patch releases merge themselves; a minor release of 0.x (breaking, RELEASING.md) or a major one waits for a person.
 * With "Allow auto-merge" (public repositories, or private ones on a paid GitHub plan) and a required status check
 * (Vercel), the merge waits for the build; otherwise (a private repository on GitHub Free) it merges at once, and a
 * failing Vercel build leaves the previous deployment live.
 */
export const AUTO_MERGE = `name: Dependabot auto-merge
on: pull_request
permissions:
  contents: write
  pull-requests: write
jobs:
  dependabot:
    runs-on: ubuntu-latest
    if: github.event.pull_request.user.login == 'dependabot[bot]'
    steps:
      - name: Dependabot metadata
        id: metadata
        uses: dependabot/fetch-metadata@25dd0e34f4fe68f24cc83900b1fe3fe149efef98 # v3.1.0
        with:
          github-token: \${{ secrets.GITHUB_TOKEN }}
      - name: Auto-merge patch releases
        if: steps.metadata.outputs.update-type == 'version-update:semver-patch'
        run: gh pr merge --auto --squash "$PR_URL" || gh pr merge --squash "$PR_URL"
        env:
          PR_URL: \${{ github.event.pull_request.html_url }}
          GH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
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
  writeFileSync(join(out, ".npmrc"), NPMRC);
  mkdirSync(join(out, ".github/workflows"), { recursive: true });
  writeFileSync(join(out, ".github/dependabot.yml"), DEPENDABOT);
  writeFileSync(join(out, ".github/workflows/dependabot-auto-merge.yml"), AUTO_MERGE);
  console.log(`template with ${CORE}@^${version}: ${files.length} files -> ${out}`);
}
