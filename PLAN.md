# content-engineer on Vercel — migration plan

Goal: every client runs their own copy on their own Vercel account. A thin Next.js template (deployed with a
"Deploy to Vercel" button) depends on npm packages; all logic lives in the packages; updates arrive as a
Renovate/Dependabot pull request that bumps a version, and Vercel redeploys.

Decisions (2026-12-04):
- One copy per client, not one shared service.
- Core rewritten in TypeScript, shipped on npm. Private plugins via GitHub Packages.
- Storage: Vercel Blob only (FR: ~70 MB per year of data; Hobby includes 1 GB).
- Test account: the FocusReactive Vercel team (to see real plan limits).
- The local Python version (content-engineer-dashboard) stays, bug fixes only.

Status marks: `[ ]` to do, `[~]` in progress, `[x]` done, `[!]` blocked (reason next to it).

## Stage 0 — risk checks (spikes, throwaway code)

Spike app: `spikes/s0` → project `ce-spike` on team `focusreactive` (Pro), https://ce-spike.vercel.app, private Blob
store `ce-spike-store`. Every route needs the test key (scratchpad `spike.key`, not in git). Delete after stage 0.

- [x] 0.1 Vercel CLI (`npx vercel`, v68.6) signed in by the user; team `focusreactive` is on Pro.
- [x] 0.2 Deploy button (public test repo github.com/focusreactive/ce-spike-template; clicked by the user 2026-12-07):
      `stores=[{"type":"blob","access":"private"}]` shows "Blob Store — Add" in the wizard, creates the store and
      connects it. It sets **`BLOB_STORE_ID` only, no `BLOB_READ_WRITE_TOKEN`**: the SDK (2.9) authenticates with
      Vercel OIDC at runtime. Write + read worked. `env=OWNER_PASSWORD` asked for the value. The button also copies
      the repo into the person's own GitHub.
      Consequence for core: never require BLOB_READ_WRITE_TOKEN; the secrets key falls back to OWNER_PASSWORD
      (CE_SECRET wins if set). Changing OWNER_PASSWORD then needs re-entering keys → later: wrap a random data key.
- [x] 0.3 Function limits on Pro: a 320 s function finished (`maxDuration = 800`). Blob private store: put 2 MB
      gzip 176 ms, get 62 ms, list 39 ms. FR week raw files are ≤ 0.6 MB each. A real GSC fetch timing is measured in
      1.4 (needs the user's OK to use the FR Google key on Vercel); URL inspection (366 calls) goes in batches.
- [x] 0.4 Chaining: a route that calls itself with `after()` stops after 5 steps every time (Vercel's recursion
      guard) → rejected. **Chosen: Vercel Workflow SDK (`workflow` 5.9, `"use workflow"` / `"use step"`)**: 30 steps
      in one run finished in < 90 s, durable, retries steps. Long steps: 3 × 400 s ran one after another (≈ 6.7 min
      each), so a step may use the full function time.
  Real FR week from Vercel (GSC, as_of 2026-11-29, same query set as Python): 25 API calls in 18 s, 16,737
  page×query rows (identical to the Python snapshot), 639 KB gzip; URL inspection of all 366 URLs, 40 at a time:
  72 s, 0 errors. A whole GSC week fits in one step.
- [x] 0.5 Slack over HTTP (2026-12-07, user's test Slack, app "CE Vercel spike" from `spikes/s0/slack-manifest.yml`):
      Events API route checks the signing secret (unsigned → 401), answers at once, replies from a Workflow step
      (`chat.postMessage` in the thread, reads Blob). Request URL verified; @mention → reply in the thread worked.
      Slack's new "app is ready" screen installs the app at once and shows an xapp- token: not needed (Socket Mode).
- [ ] 0.6 Ahrefs from a server: API v3 key, which plan gives access, unit cost per week for FR.
- [ ] 0.7 Otterly from a server: REST API, or calling their MCP server directly with a stored token.
- [x] 0.8 Remote MCP: `mcp-handler` 2.5 (+ `@modelcontextprotocol/server` 2, zod 4) at `/api/mcp/<secret>`;
      initialize + tools/call answered over Streamable HTTP, wrong secret → 401. Still to try: adding it in Claude.
- [x] 0.9 Private package `@focusreactive/ce-spike-pkg` (private) published to GitHub Packages; the template's
      `.npmrc` (`//npm.pkg.github.com/:_authToken=${GH_PKG_TOKEN}`) + a read:packages classic token in the Vercel
      project env → installed and ran during the Vercel build (2026-12-07). The npm registry of GitHub Packages
      accepts only classic PATs (no org/App tokens): the test token is the user's, 7 days, read:packages only.
  Docs check 2026-12-04 (still to try live):
  - 0.2: Deploy button has a `stores` parameter (JSON array; can create a Blob store), docs: vercel.com/docs/deploy-button/source.
  - 0.6: Ahrefs API v3 is included on every paid plan from Lite (not Starter); units per plan; extra units only on Enterprise.
  - 0.7: Otterly has a public REST API: `https://data.otterly.ai/v1`, Bearer key from Settings → API Keys
    (per-workspace permissions). An older help page says "in development": confirm it works for FR.
- [ ] 0.10 Write the findings into this file; adjust stages 1–6.

## Stage 1 — packages (monorepo, pnpm)

- [~] 1.1 Monorepo skeleton (pnpm, TypeScript 5.9, vitest 4): `packages/core` done; still: `apps/template`, CI,
      changesets. npm scope `@content-engineer` is free on npm: register it before the first publish (4.1).
- [x] 1.2 (tested on real Blob too: `CE_TEST_BLOB=1`) Storage interface `Store` (get/put/list/delete of JSON, CSV and gzip files) with two backends:
      Vercel Blob and a local folder (development, tests).
- [x] 1.3 Config and secrets: `config.json` in the store, same format and validation as the local version
      (golden test vs Python: URL keys, sections, brand, markets, validation). Keys: env vars win; otherwise
      `secrets.enc.json` (AES-256-GCM) written by the settings page, key derived from `CE_SECRET` (else
      OWNER_PASSWORD; see 0.2). Ahrefs/Otterly default to `mode: "api"` on a server.
- [ ] 1.4 Sources, one at a time, each with fixtures from the Python version:
      sitemap/site → Google (GSC, URL inspection, GA4) → Bing → Ahrefs → Otterly → CMS dates.
- [ ] 1.5 Week build (port of build.py): pages, keywords, site tables, history.
- [ ] 1.6 Analysis: channels, monitor, decay, monthly, lint, data health, explain.
      Golden tests: run Python and TS on the same FR weeks, results must match.
- [ ] 1.7 Reports: weekly report, decay report, AI search data.
- [ ] 1.8 Runner: plan a week as steps, run steps, record what each source delivered (data health), resume
      after a failure, backfill N weeks.
- [ ] 1.9 Plugin interface (sources, reports, MCP tools, dashboard tabs) for npm plugins.

## Stage 2 — template app (Next.js)

- [ ] 2.1 App skeleton depending on `@content-engineer/core`; owner password (env var) for private pages.
- [ ] 2.2 Setup / settings page (port of setup_web): site, sources, keys, checks, Finish.
- [ ] 2.3 Dashboard: move today's React views; data from API routes over the store instead of static files.
      Hash router replaced by real routes.
- [ ] 2.4 Cron (weekly) + step routes + a status page (what ran, what failed, what waits).
- [ ] 2.5 Deploy button in README; first deploy on the FR team.

## Stage 3 — Slack and MCP on the server

- [ ] 3.1 Slack bot over Events API (port of the slack plugin: questions on the data, charts, notifications).
- [ ] 3.2 Remote MCP route (port of mcp/: the same tools over the store).

## Stage 4 — updates and plugins

- [ ] 4.1 Publish `core` to npm (public, FSL licence) from CI on a tag.
- [ ] 4.2 Renovate/Dependabot config in the template; check one real update via pull request → redeploy.
- [ ] 4.3 Port mcp-pro, slack, payload plugins to npm packages on GitHub Packages; install them in the FR copy.
- [ ] 4.4 FR service GitHub account (e.g. focusreactive-bot, read packages only) instead of a personal token.
- [ ] 4.5 License proxy registry for clients: client puts a licence key in their Vercel env as the npm token; a
      small FR service checks the key and serves the private plugin from GitHub Packages with the FR service
      token. One key per client, revocable; clients need no GitHub account.

## Stage 5 — FR on the new version

- [ ] 5.1 Import script: the whole `~/content-marketing-fr` history into the FR Blob store.
- [ ] 5.2 Two weeks in parallel (local Python and Vercel); compare tables and flagged pages.
- [ ] 5.3 Switch the FR Slack channel to the Vercel bot.

## Stage 6 — docs and release

- [ ] 6.1 README, install guide, docs for plugins and updates.
- [ ] 6.2 Fresh install by the Deploy button on a clean account, start to finish.
- [ ] 6.3 New install video.

## Not only Vercel (user's question 2026-12-07)

Vercel is the first target, not the only one. Rule for all code: Vercel-only things sit behind small interfaces,
so another host needs a new adapter, not a rewrite.

| Part | Vercel | Elsewhere (Docker / any Node host) |
|---|---|---|
| Storage | `BlobStore` | `FsStore` (a disk/volume) — exists; later `S3Store` (AWS S3, Cloudflare R2, MinIO…) |
| Steps (long runs) | Workflow SDK on Vercel | Workflow SDK with a self-hosted "World" (e.g. Postgres), or a simple in-process runner |
| Weekly schedule | Vercel Cron | any cron calling the same URL, or the built-in timer in the Docker image |
| App | Next.js on Vercel | the same Next.js app as a Node server (`next start`) / Docker image |

- [ ] X.1 Docker image of the template + `docker compose` example with a volume (after stage 2).
- [ ] X.2 `S3Store` (when a client asks for it).

## Known gaps (decide later)

- AI Overviews / Bing reports need a signed-in Chrome: not possible on Vercel; stay in the local version for now.
- Hobby plan is non-commercial: clients that are companies need Vercel Pro.
