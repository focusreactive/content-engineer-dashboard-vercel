# content-engineer on Vercel — plan

Aligned with the manager meeting (notes: "Перенос контент-дашборда на Vercel: деплой, хранение данных, SPA").

## What we are building

Two tested scenarios:
1. **Local** (stays as is): someone installs it on their computer to try it out (content-engineer-dashboard).
2. **Deployed** (this plan): a Vercel project that runs on its own: weekly collection and analysis on a schedule,
   REST API, MCP, Slack bot and the dashboard, all always on. FR uses this scenario itself.

The deployed project is a nearly empty repository: `package.json` (core and plugins from GitHub Packages), a settings file,
the project's own plugins in a folder, `.env.local` for local work. Updating = bumping the package version (Dependabot).

## Decisions

| Topic | Decision | Source |
|---|---|---|
| Host | Vercel (FR is on the Vercel stack; MCP and the rest connect easily) | meeting |
| Collection + analysis | **The Python core, unchanged, runs in Vercel Sandbox** (no TypeScript rewrite) | meeting; checked 0.10 |
| Storage | Vercel persistent storage instead of a git repo: **Vercel Blob** (functions read it directly). Sandbox Drives are an option for the Python working copy | meeting; 0.2, 0.3 |
| Long runs | Vercel Workflow (`"use workflow"`/`"use step"`), as in focusreactive.com-front | 0.4 |
| Server framework | **Fastify** (built by Nitro for Vercel, as in Workflow's Fastify guide), not Next.js: no pages, only routes. Next.js was dropped on 2026-12-08 (manager's review) | 2026-12-08 |
| REST API | One set of data functions, served as REST API (key) and MCP; the dashboard uses the REST API | meeting |
| Dashboard | Two versions: **static** (today's, stays) and **dynamic SPA** over the REST API; TanStack Router, all filters in the URL; per-user saved settings dropped | meeting |
| Access | **Google sign-in with a domain allow-list**; empty list = nobody gets in; option "no sign-in" for those who protect it their own way | meeting |
| Keys | Vercel environment variables; `.env.local` (not committed) for local work | meeting |
| Updates | npm packages; the project's own plugins live in its repo and keep working; a breaking release ships a skill that updates local plugins | meeting |
| FR deploy | Into the existing Vercel project **`content-marketing-api`** (focusreactive team), so links and the Slack bot keep working | meeting |
| FR data | Move today's data into the storage and continue from there; **Otterly is not re-synced** (limits), its history comes from `otterly-marketing-data`; Ahrefs may be re-synced fully | meeting |
| Copy per client | Each client deploys their own copy (Deploy button / their own repo) | user, 2026-12-04 |
| Paid plugins for clients | Not discussed in the meeting: later (GitHub Packages works, see 0.9) | — |

Status marks: `[ ]` to do, `[~]` in progress, `[x]` done, `[!]` blocked (reason next to it), `[-]` dropped.

## Stage 0 — risk checks (done)

Spike app: `spikes/s0` → project `ce-spike` on team `focusreactive` (Pro), https://ce-spike.vercel.app, private Blob
store `ce-spike-store`. Every route needs the test key (scratchpad `spike.key`, not in git). Deleted 2026-12-10:
both Vercel projects (`ce-spike`, `ce-spike-template`), `@focusreactive/ce-spike-pkg`, the key. Left for a person: the
Blob stores `ce-spike-store` and `ce-spike-template-blob` (Vercel lets no agent delete a store) and the repo
`ce-spike-template` (only an org owner may delete repos).

- [x] 0.1 Vercel CLI (`npx vercel`) signed in by the user; team `focusreactive` is on Pro.
- [x] 0.2 Deploy button: `stores=[{"type":"blob","access":"private"}]` creates and connects a Blob store; it sets
      `BLOB_STORE_ID` only (no `BLOB_READ_WRITE_TOKEN`), the SDK uses Vercel OIDC. `env=…` asks for values. The button
      copies the repo into the person's GitHub. Never require `BLOB_READ_WRITE_TOKEN`.
- [x] 0.3 Limits on Pro: functions up to 800 s. Blob: 2 MB put 0.2 s, get 0.06 s.
- [x] 0.4 Steps: a self-calling route stops after 5 hops (recursion guard) → **Vercel Workflow**: 30 steps < 90 s;
      3 × 400 s steps ran fine.
- [x] 0.5 Slack over HTTP (Events API, signature check, reply from a Workflow step): works in the user's test Slack.
- [x] 0.6 Ahrefs from the server: **API key only** (`AHREFS_API_KEY`; FR's key since 2026-12-09). Ahrefs' terms
      forbid its MCP server from scripts and servers ("not a general-purpose programmatic API", docs.ahrefs.com/mcp,
      Terms of use), so the server-side Ahrefs MCP sign-in was dropped (it never worked anyway: "Something went
      wrong" after "Allow"). The server answers planned Ahrefs calls through the API (`mcp/ahrefs.ts`).
- [x] 0.7 Otterly from the server via its MCP with the person's own sign-in: works (get_account_info from Vercel).
      Sign-in lasts **30 days, no refresh token** → reconnect monthly; warn in Slack before it expires.
      API keys (`data.otterly.ai/v1`) need an Otterly admin.
- [x] 0.8 Remote MCP (`mcp-handler` 2.5) at `/api/mcp/<secret>`: initialize + tools/call work; wrong secret → 401.
- [x] 0.9 Private package from GitHub Packages installed in a Vercel build (classic read:packages token).
- [x] 0.10 **Python core in Vercel Sandbox** (2026-12-07; same pattern as focusreactive.com-front
      `payload/src/plugins/scriptRunnerSite.ts`): a function took core v0.2.15 (1 MB) + the FR workspace (44 MB
      tar.gz) from Blob, `Sandbox.create` (`@vercel/sandbox` 5.2, default image, 2 vCPU), uv from astral.sh,
      `uv sync --frozen`, ran the CLI, returned the results to Blob.
      - `analyze`: 50 s in total (42 s analysis). Same 26 priority rows; all numbers identical to a local run on the
        same data. Only difference: which "top query" is shown when several queries tie (order of equal rows) → 1.3.
      - `run --as-of 2026-11-29 --force` (GSC, URL inspection, GA4, page fetch; Bing/Ahrefs/Otterly off): 104 s,
        raw files byte-identical in size to the local ones; week built, history rebuilt.
      - Sandbox in SDK 5.x: no `runtime` option (it is `image`); the default image has Python 3.14.
      - `@vercel/drives`: persistent disks mountable only inside a Sandbox (1 GiB Hobby, 1 TiB Pro) — an option to
        keep the Python working copy between runs instead of moving 44 MB each time.

## Stage 1 — Python core ready for the server (repo content-engineer-dashboard)

- [x] 1.1 Workspace sync (2026-12-07, `packages/core`: `pushWorkspace` / `pullChanges` / `withLock` / `copyStore`).
      Blob is the main copy, file by file, same layout as the local workspace; only data travels (`config.json`,
      `register.csv`, `data/`, `snapshots/`, `versions/`, `analysis/`), derived folders (`site/`, `.mcp/`, `plugins/`)
      never. After the run, sha256 before/after → only changed and new files go back, vanished files are deleted.
      One run at a time: lock file created with `putNew` (Blob `allowOverwrite: false`), stale after its TTL.
      Live on FR data: import of 1,606 files (64.5 MB) into Blob 13 s; a run: push 9–10 s, uv + install 2–3 s,
      analyze 58 s, pull 14 changed files 1.4 s; a run without changes writes nothing back; a second run started
      during the first got "Another run is in progress". Tests with a local fake sandbox (46) + Blob (10).
      Drive (`@vercel/drives`) not used: it would save only the ~10 s push and is reachable only from a Sandbox.
- [~] 1.2 Ahrefs/Otterly without an agent (2026-12-07, `packages/core/src/mcp`): no change in the Python core.
      The core prints `CALL …` lines (exit 2); the server answers them through the service's MCP with the person's
      own sign-in (`Connections`: OAuth + PKCE + dynamic registration, sign-ins encrypted in the store with
      `CE_SECRET`; `McpClient`), writes the answers as `raw/inbox/<id>.txt` (what `submit` does) and runs `collect`
      until done (`runAnsweringCalls`). A call answered once and asked again counts as failed (never re-asked);
      calls of a service that is not connected stay planned, as in the local version.
      Live on FR (week 2026-11-29, GSC + GA4 + Otterly): the run planned 7 Otterly calls, the server answered all 7
      through Otterly's MCP, `collect` ran; Otterly answered "Request limit exceeded for this billing period"
      (2,000/2,000 MCP requests, resets 2026-12-16), so they ended as failed after 2 rounds, no loop. Still to do:
      a run with data after 2026-12-16; Ahrefs (blocked, see 0.6); an API-key mode for those who have keys.
- [x] 1.3 Deterministic ties (2026-12-07, core commit "Stable sorts", not released yet): pandas' default sort is
      not stable and numpy sorts ties differently on ARM (Mac) and x86 (Sandbox). All 23 `sort_values` in the core
      now use `kind="stable"`. Check: the FR analysis in the Sandbox and on the Mac on the same data → every output
      file identical except the "generated" time. Core tests 74 passed.
- [x] 1.4 Read model for the API (2026-12-07): the core's existing MCP data folder `.mcp/` is the read model. It is
      split already: `pages/<week>.json` (max 388 KB), `kw/<week>.json`, `rank/<week>.json`, `decay/<date>.json`,
      `gscq/NN.json` (16 shards, max 6 MB), `index.json` (6 MB: snapshot docs and trends of all weeks). FR: 187
      files, ~70 MB.
      - Sync: `.mcp/` is published only (sandbox → store, never sent back); its checksums live in
        `sync/published.json`, so only changed files are uploaded; a run that does not rebuild it leaves it as it is
        (`packages/core/src/sandbox/sync.ts`, tests).
      - Core commit "MCP data: same data, same bytes": `generated` in `.mcp/index.json` and the AI search index is
        the newest data date, not the clock (else the 6 MB index was uploaded on every run).
      - Core fix (not committed yet, waiting for consent): the monitor read a week without AI visit data (source
        off) as 0 visits against a NaN expectation and `analyze` crashed with "cannot convert float NaN to
        integer"; such an assistant is now left out. Regression test; core tests 75 passed.
      - Measured on FR in the Sandbox: first run published 187 files (pull 2.9 s); the next run uploaded 1 read-model
        file (the decay report, which really is rebuilt) and 3 analysis files, pull 0.6 s. Push 8–10 s,
        analyze 28–30 s.
      - Later (stage 2.2/2.3): the MCP server's `Store` (`mcp/src/store.ts`, sync fs) gets an async Blob version;
        `index.json` could be split into a light index + per-week docs if the API needs a smaller first load.
      - Note: the spike's `| tail` hid the analyze exit code; the real runner must check exit codes.
- [ ] 1.5 Otterly citations / AI search: finish it. Test with a minimal sync (one prompt, one engine, 14 days).
- [x] 1.6 Python core inside the npm package (2026-12-07): `node scripts/pack-python.mjs <core clone> <tag>` packs
      one core commit into `packages/core/python/core.tar.gz` (296 KB: `src`, `pyproject.toml`, `uv.lock`, license
      files; reproducible, same commit = same bytes) + `python/core.json` (version, `git describe`, commit, sha256).
      - `installPythonCore(sandbox)`: writes the archive (checked against the sha256), installs uv 0.13.10 (pinned),
        `uv sync --frozen --no-dev`. `runCore(sandbox, ws, args)`: `content-engineer --workspace ws …` as an argument
        list (no shell); exit codes are returned, a failed install throws. Tests with a fake sandbox.
      - Next.js needs `outputFileTracingIncludes: { "/api/**": ["./node_modules/@focusreactive/content-engineer-dashboard-core/python/**"] }`.
      - Checked on Vercel (spike py2, FR data): install 1.8 s, analyze 27 s, exit code checked.
      - Packed now: core `v0.2.15-3-g523d7bc` (3 unreleased commits). Before the first npm publish: tag a core
        release (needs the user's consent: the core repo is separate) and pack that tag.

## Stage 2 — server package `@focusreactive/content-engineer-dashboard-core` (npm, TypeScript host)

`packages/core` already has the Store (Blob / folder / memory, tested on real Blob). The TS ports of config and
secrets (1.3 of the old plan) are not needed for collection any more; keep only what the host uses.

- [x] 2.1 Runner (2026-12-07). `packages/core/src/runner/`:
      - Jobs registry (`parseJob`/`planJob`): `week`, `backfill` (≤ 26 Sundays, `noCalls`, `force`), `analyze`,
        `recheck`, `ai-search`, `gsc-ai` (0.1.3), `skip` (0.1.5); options checked, argument lists only (no shell, no free-form commands).
      - `runJob`: workspace lock → sandbox with a network allow-list (install hosts, Google/Bing/Ahrefs APIs, the
        site's hosts from config.json, `CE_NETWORK_ALLOW` for plugins) → push → install the packed core → run,
        answering planned calls through the MCP sign-ins (three ref kinds: week, `recheck:…`, AI search) → pull
        (also after a failure) → stop. Only the core's key variables reach the sandbox; their values are masked in
        logs. Record `runs/<id>.json`: queued / running / done / waiting (calls open) / failed / busy / lost.
      - `@focusreactive/content-engineer-dashboard-core/vercel`: Blob store, Sandbox, MCP answerer from env. `ai_search/` is now synced.
      - App `apps/web` (becomes the template in stage 4): Workflow `coreRun` (one step, no retries, 800 s),
        `POST/GET /api/runs`, `GET /api/runs/:id` (key `CE_API_KEY`), weekly cron `/api/cron/week` (`CRON_SECRET`;
        `CE_SCHEDULE=off` on test copies). Deployed into the `ce-spike` project (root `apps/web`; the spike routes are
        gone from it, their code stays in `spikes/`).
      - Checked live on FR data: analyze through the API 47 s (analyze 30 s); a week re-fetched (GSC, 366 URL
        inspections, GA4, 366 pages) 102 s, all inside the allow-list.
      - Learned: Next/Workflow bundling moves modules, so the core finds its Python archive through node_modules
        (`pythonDir`), and the package is `serverExternalPackages`; `packages/*/dist` must not be uploaded
        (`.vercelignore`), Vercel builds it; uv's installer needs `releases.astral.sh` listed exactly.
      - Tests: 62 (jobs, allow-list, a fake core in a local sandbox: calls answered, keys masked, busy, failures).
- [x] 2.2 REST API (2026-12-07). The data functions are the core's own MCP tools (23: snapshots, metrics, site,
      pages, page, history, keywords, rankings, competitors, AI search), not a rewrite:
      - `scripts/pack-core.mjs` (was pack-python) bundles `mcp/src` + the dashboard's pure modules of the same core
        commit into `vendor/data.mjs` (870 KB, esbuild), next to the Python archive; `core.json` records both.
      - `DataApi` (`packages/core/src/data/`): a copy of `.mcp/` in `/tmp` per function instance, brought up to date
        from `sync/published.json` (only changed files, index last, checked at most every 30 s); `call`, `tools`
        (JSON Schema of the arguments), `argsFromQuery`, CSV. Tests on a demo read model (synthetic data).
      - App: `GET /api/v1` (the functions), `GET /api/v1/<path>?args` and `POST` with a JSON body, `?format=csv`;
        key `CE_API_KEY`; errors 400 / 404 / 503 with a message.
      - Live on FR data: first call 5 s (copies 70 MB), then 0.3–0.6 s from here.
      - Learned: in the monorepo Turbopack bundles the linked package anyway and replaces `import()`; the bundle is
        loaded with a runtime-built import.
- [x] 2.3 Remote MCP (2026-12-07): `/api/mcp` (streamable HTTP, `mcp-handler`), the same 23 functions as the
      REST API, read-only, with the core's server instructions; key as `Authorization: Bearer` or, for clients that
      take only a URL, `/api/mcp/k/<key>` (the key then shows in URLs: header preferred). Checked with raw protocol
      calls on FR data: initialize, tools/list (JSON Schemas), tools/call 0.2–1.1 s, bad arguments → a tool error,
      no key → 401. Not added to this computer's Claude Code (asks first). Sign-in for MCP clients that need OAuth
      (Claude.ai connectors) comes with 2.5.
- [x] 2.4 Slack bot over the Events API (2026-12-07), in the slack plugin's own repo (proprietary; user's decision):
      `src/server.ts` → `@focusreactive/content-engineer-dashboard-slack/server`, a server plugin. Signed Events API requests
      (`SLACK_SIGNING_SECRET`), mentions / DMs / followed threads, one answer per event across instances
      (`putNew`), the same agent as the local bot over the host's data functions; Claude through the Vercel AI
      Gateway with the deployment's OIDC token (no key), or ANTHROPIC_API_KEY / AI_GATEWAY_API_KEY. `afterRun`:
      week in + decay top 5, calls waiting, failures, "Otterly / Ahrefs sign-in expires in N days"
      (`plugins.slack.notify_channel`). Usage records in `logs/slack/`. `slack-manifest-server.yml`. 9 tests.
      - Live on ce-spike with FR data (test Slack app): an answer in 8.5 s (2 data calls; ~4.8k input + 13k cached
        + 0.9k output tokens, about $0.03 on Sonnet); the decay notification after an analyze run.
      - Not yet: the plugin's changes are not committed (waiting for consent) nor published to GitHub Packages; the
        test deploy used a packed copy that is not in this repo. `site_context` lines come from the mcp-pro plugin,
        not ported yet.
- [~] 2.5 Google sign-in with a domain allow-list (empty = nobody), or none. Ask Artur for the Google OAuth client
      used for the FR CMS sign-in.
      Code done (2026-12-09): `/login/google` → Google (state + nonce in a signed 10-minute cookie) →
      `/login/google/callback` trades the code with the client secret, checks iss/aud/exp/nonce/email_verified and
      `CE_ACCESS` (address, or domain + the Workspace `hd` claim), then the usual session. FR next: the client ID,
      secret and `CE_ACCESS=fr.team, gitnation.org, focusreactive.com` are set; waiting for the redirect URI
      https://content-marketing-api-next.vercel.app/login/google/callback in the client's settings.
- [x] 2.6 Keys from Vercel env vars. Sign-ins to Ahrefs/Otterly (tokens that change) stored encrypted in Blob.
      Done (2026-12-07): keys never enter the run sandbox (`packages/core/src/runner/keys.ts`); its network proxy
      adds them. Google: the host makes a 1-hour access token from the service-account key (`google.ts`, a run takes
      ≤ 13 min) and a header rule on `*.googleapis.com` sets `Authorization`; the core runs with `GOOGLE_AUTH=proxy`
      (placeholder credentials, GA4 over REST because gRPC does not pass the proxy, `HTTPLIB2_CA_CERTS` = the image's
      CA bundle, which trusts the proxy). Ahrefs: a header rule on `api.ahrefs.com` (it replaces the placeholder
      header the core sends; checked on an echo service). Bing (key in the query string): `forwardURL` to
      `/api/proxy/bing`, which checks the sandbox's OIDC token (this project only), allows only Webmaster API paths,
      adds the key and masks it in errors. Checked live on ce-spike: one week with `force`: Search Console, 366 URL
      inspections, GA4 (101 s, same as with the key inside). Not checked live: Ahrefs API and Bing (no keys on
      ce-spike); their mechanics were checked with an echo service and a forwarding route.
      Local use without seeing the secrets: Vercel "Sensitive" env vars cannot be read back or pulled (to check); a
      local run could then get keys the same way (a short-lived Google token and the Bing/Ahrefs forwarding behind
      `CE_API_KEY`, a local proxy in front of the core). Not built: nobody runs locally against the server yet.
- [x] 2.7 Plugins. Done (2026-12-07): server plugins (`packages/core/src/plugins.ts`): routes at
      `/api/plugins/<id>/…`, `afterRun` after every run, a context (store, data functions, sign-ins, config,
      startRun, waitUntil); the project lists them in `apps/web/plugins.ts` (packages, or a folder of its repo).
      Core plugins (a folder with plugin.json: Python + `mcp` data functions) are listed in the same file with
      `workspacePlugin("<package or ./folder>")`: each run copies the folder into the sandbox's `plugins/<id>/` (the
      Python part runs as on a computer; tests and node_modules left out; never copied back), and the data
      functions load its `mcp` module through the core's own loader (`loadTools`, `register(api)`: addTool /
      extendTool / replaceTool, settings from `config.json` `plugins.<id>`). Pictures (`{image: {png}}`): REST
      answers the PNG (`?format=json`: title, numbers, base64), MCP an image block plus text, as the local server.
      Fixed on the way: the data functions' reader never dropped its cache, so a warm function kept serving the
      data of before a run. Checked live on ce-spike with a local copy of mcp-pro 0.6.0 (not committed): 33
      functions (23 + 10), `site_context` in answers, `make_chart` as PNG over REST and MCP (2.8 s), analyze with the
      plugin in the sandbox (30 s). Published (2026-12-07, private, GitHub Packages): `@focusreactive/content-engineer-dashboard-slack`
      0.4.0 (charts go to the thread as pictures, Claude gets their title and numbers) and
      `@focusreactive/content-engineer-dashboard-mcp-pro` 0.6.0 (the plugin folder, built). Checked from the registry's own
      tarballs on ce-spike: 33 functions, `make_chart` over MCP. A project lists them in `plugins.ts`
      (`slack()`, `workspacePlugin("@focusreactive/content-engineer-dashboard-mcp-pro")`) and the package's folder in
      `outputFileTracingIncludes`; installing from GitHub Packages on Vercel needs an `.npmrc` with a token (0.9).
      Not in this repo (it stays generic).
      Breaking releases (2026-12-07): the package ships `upgrades/<version>.md` (one note per breaking release:
      who is affected as runnable checks, what changed, steps, check; format and tests in `upgrades/README.md`,
      `test/upgrades.test.ts`), the skill `skills/content-engineer-upgrade` (an agent in the project finds the notes
      between the old and new version and fixes only the project's own plugins; plugin packages are bumped, not
      edited) and the command `content-engineer-upgrade --from <old>` (prints the notes; `MISMATCH`, exit 3, when
      the installed core's PLUGIN_API contradicts its notes). `PLUGIN_API` (1) + `api` on server plugins: a plugin
      for another API is stopped at start with what to do. `RELEASING.md`: what counts as breaking and the steps.
      Tried with three agents that had only the skill, on a toy project (two own plugins, one plugin package) and a
      simulated 0.2.0 with a note: (1) on a release whose code contradicted its note it applied the note anyway →
      the command now stops with MISMATCH (code vs note, code vs types) and the skill checks the installed types
      first; (2) on a half-fixed release it stopped and changed nothing, as it should; (3) on a consistent release
      it fixed the affected plugin by the steps, gave the other the new `api`, left the package alone and reported
      it as a blocker, committed on `core-0.2.0-upgrade`. Each run's feedback went into the skill.
      Again on the Fastify template (2026-12-08): a toy project exported from the template (two own server plugins,
      a `workspacePlugin` folder, a third-party plugin package for core 0.1 only), a simulated core 0.2.0 (routes get
      `{ path, viewer }`, PLUGIN_API 2, a note), a Renovate-style bump commit, and two fresh agents with only the
      skill. Both fixed the right plugin, set `api: 2` on both own plugins, left the package and committed on
      `core-0.2.0-upgrade`. Fixed from their reports: Nitro picked rolldown and installed it by itself during a build
      (template: `rolldown` pinned, `builder: "rolldown"`); the skill now says a package blocker is not a stop (fix
      and commit, recommend holding the update), how a package's old peer range breaks `npm install`/`npm ci`, how
      to judge a package (peerDependencies, `npm view`), that `workspacePlugin` folders carry no `api` and their
      `core` range is the Python core's, and a local server start (`CE_HOST=node … node .output/server/index.mjs`)
      that catches a plugin on the old API; notes quote glob patterns (zsh).

## Stage 3 — dashboard

- [x] 3.1 Static version stays (today's dashboard with its data bundle) for "share a snapshot anywhere".
      Checked (2026-12-08, core d954ab3): `content-engineer dashboard build` → `site/` works from any static server and
      a subfolder (the core's e2e tests now serve it that way, on every push to main); the footer shows the version and
      build time; opened as a file, the page says to use a web server. Not re-checked: the claude-artifact target.
- [~] 3.2 Dynamic SPA: today's React views over the REST API; TanStack Router; every filter and choice in the URL
      (shareable links); per-user saved settings dropped; data loaded in parts, newest first.
      Done (2026-12-07, core 1808cce): the address holds the view (`#/rankings?asOf=…&win=d28`, only non-default
      settings; a copied address opens exactly that view; the browser remembers the last settings only for a plain
      address; the shared-view banner is gone; old share links still open). Data is one file per week
      (`data/snapshots/<week>.json`, ~175 KB each for FR), newest first; a view appears once the weeks its
      comparison and range need are in. Same numbers as before on FR data (pages, a page, rankings, site compared
      text for text; equal rows are now listed in URL order). The views keep reading the data files, which each run
      republishes, instead of the REST API.
      TanStack Router (2026-12-08, manager's call, Python core v0.2.18): hash history, code-based routes
      (`dashboard/src/router.tsx`); `prefs.ts` reads and writes the address through the router's history. Same
      addresses; old, share and `#page-` links still open; checked on FR next in a browser against the old build.
- [~] 3.3 Served by the same Vercel project behind the Google sign-in. Done (2026-12-07): today's dashboard on the
      server, same files as the static version: the packed core includes the built app (`dashboard/dist`); after
      every run that did not fail the runner runs `content-engineer dashboard build` (3 s) and publishes `site/`
      (app, data, reports) next to `.mcp/` (only changed files; each tree kept when a run did not build it).
      `/dashboard/` serves it from the store (`dashboardFile`): ETag from the published checksum (304 after the
      first load), files over 1 MB streamed (a buffered response is limited to 4.5 MB; snapshots.json is 6.2 MB),
      no own compression (Vercel compresses: 6.2 MB → 286 KB brotli; compressing here too sent it twice). Sign-in:
      a signed session cookie (`session.ts`, 30 days, key from CE_SECRET); `/login` takes the API key for now, Google
      sign-in (2.5) will issue the same cookie. Checked on ce-spike in a browser: pages, a page, reports; no errors.
      First publish 1895 files in 9 s. To do: Google sign-in (2.5).
- [~] 3.4 Custom dashboards (2026-12-07): a project's own dashboards are folders of its repo (`dashboards/<name>/`,
      any static build: plain HTML, React/Vite output) served at `/d/<name>/` behind the same sign-in; they read the
      data functions (`/api/v1`), which now accept the dashboard session too (browser POST only from this site:
      CSRF), so they show each run's numbers without a rebuild. Example: `apps/web/dashboards/example` (KPIs,
      weekly chart, top pages; checked in a browser). Runs stay key-only.
      Access lists (2026-12-07), ready for Google sign-in: `CE_ACCESS` (domains and addresses; empty: nobody signs in
      with Google) for everything, and `dashboards/<name>/.access` (not served) to narrow one dashboard. Checked on
      every request, so taking someone off a list ends their access at once; a signed-in account not on the list
      gets 403 with its address (no sign-in loop); the API key is the admin. Checked on ce-spike with sessions
      minted for three addresses: all 9 answers as expected. To do: Google sign-in itself (2.5).
      shadcn UI (2026-12-08): the main dashboard is on Tailwind CSS v4 + shadcn/ui (Python core v0.2.22); its theme
      is one file (`dashboard/src/theme.css`) that the npm core ships as `…/theme.css`. Template: `dashboards-src/
      <name>/` (Vite) is built into `dashboards/<name>/` before the server (`scripts/build-dashboards.mjs`; the output
      ignores itself in git); `dashboards-src/example-react` (React, shadcn cards / charts / table / toggle, the theme)
      checked on FR data in both themes and served by the built server behind the sign-in.

## Stage 4 — project template and updates

- [~] 4.1 Template repo: `package.json` (core + plugins), settings file, `plugins/`, `vercel.json` (cron),
      `.env.example`; Deploy button (Blob store + env vars).
      Done (2026-12-07): `apps/web` is the template. The server moved into the package (`@focusreactive/content-engineer-dashboard-core/server`:
      auth, sessions, runs, cron, data functions, MCP, plugins, dashboards, sign-in); every route is one line
      (`export const GET = ce.runs.GET`), so a version bump updates them. The project keeps `content-engineer.ts`
      (plugins + `after` + `launch`), `workflows/run.ts` (the workflow compiler transforms only the app's own files),
      `plugins.ts`, `next.config.ts`, `vercel.json`, `dashboards/`, `.env.example`, `README.md` and its settings:
      `content-engineer.config.json` (start from `.example`), checked and stored as config.json before every run
      (problems: 400 with the list; no file: the store's config.json, as on ce-spike). Checked on ce-spike: every
      route, an analyze run through the workflow, the dashboard in a browser.
      To do: the template's own repo with `@focusreactive/content-engineer-dashboard-core` from GitHub Packages (after 4.2) and the Deploy button.
- [~] 4.2 Publish `@focusreactive/content-engineer-dashboard-core` from CI on a tag to **GitHub Packages** (decided at the team
      meeting 2026-12-09; npm dropped: everyone who installs it has GitHub anyway, and the plugins are there).
      Done (2026-12-09): `release-core.yml` publishes to npm.pkg.github.com with `GITHUB_TOKEN` (`packages: write`),
      package.json `repository` links it to this repo (it inherits the repo's access; starts private; public later,
      by a package admin); the exported template has `.npmrc` (`${GH_PKG_TOKEN}`), the Deploy button asks for
      GH_PKG_TOKEN, `.github/dependabot.yml` (core + @focusreactive plugins in one grouped PR, registry token from
      the Dependabot secret GH_PKG_TOKEN) and auto-merge of patch releases (`dependabot/fetch-metadata`).
      History (2026-12-07, npm plan):
      Done (2026-12-07): renamed from `@content-engineer/core` (user: scope @focusreactive, template public, so the core
      is on npmjs, not GitHub Packages, which always needs a token); LICENSE.md (FSL-1.1-ALv2, as the Python core) in
      the package; `check:release` (tag = version, Python core packed from a tag, changelog, breaking note); CI
      (`ci.yml`) and `release-core.yml` (tag `core-v*` → checks → npm publish). `scripts/export-template.mjs` writes
      the template repo (core from npm, Deploy button with a Blob store and the required variables); checked: the
      exported template installs a packed core and builds on its own, tracing the Python archive.
      Done too: releases 0.1.0 and 0.1.1; repo focusreactive/content-engineer-dashboard-template (private); FR's project
      from GitHub Packages. To do: package and template public (a package admin; the org must allow public packages).
- [x] 4.3 Dependabot in the template; one real update via pull request → redeploy. Done 2026-12-09: core 0.1.1 →
      Dependabot PR #1 in content-marketing-api → merged by the workflow → Vercel deployed (next is connected to the
      repo; commits must have a GitHub author, or Vercel blocks the deployment). Cooldown: RELEASING.md.
- [ ] 4.4 Later (not from the meeting): paid plugins for clients — GitHub Packages works (0.9); a FR service
      account instead of a personal token; a licence-key proxy so clients need no GitHub access.

## Stage 5 — FR on the new stack (version 0.1)

- [~] 5.1 Import: the `~/content-marketing-fr` workspace into FR's Blob store; Otterly history from
      `otterly-marketing-data` (no re-sync); Ahrefs history may be re-synced.
      Decided (2026-12-07): collection stays local for now (Ahrefs and Payload tracked keywords need the agent's MCP
      sign-ins; the Ahrefs server sign-in (0.6) does not work), the server serves. New in the core:
      `content-engineer-push` (changed data files only, sha256 against `sync/data.json`, which every run writes) and
      the job `build` (rebuild the newest week: history, read model, dashboard). Done: FR's workspace pushed to the
      new project's store (1685 files, 70.7 MB, 29 s), rebuilt on the server (35 s); a second push finds 0 changed
      files (the server's rebuild is byte-identical). To do: Otterly history (after 2026-12-16, 1.5).
- [~] 5.2 Deploy into the existing project `content-marketing-api`; same URLs; the FR Slack bot keeps working.
      Decided: first a separate project; switch `content-marketing-api` only with the user's go-ahead. Done
      (2026-12-07): private repo focusreactive/content-marketing-api (from the template: FR settings, mcp-pro,
      payload; packages from `vendor/` until npm), Vercel project `content-marketing-api-next` with its own private
      Blob store, `CE_SCHEDULE=off`; live: health, 33 functions, dashboard. Found and fixed in the template: the core
      must be bundled by Next.js (unbundled, @vercel/drives require()s an ES module and the run fails), and
      `framework: nextjs` in vercel.json. Then (2026-12-07): Slack 0.5.0 (renamed core, `api: 1`; GitHub Packages)
      in the project; core hook `onDataCall` (REST, MCP and plugin calls, after the answer; `PLUGIN_API` stays 1);
      `plugins/fr` in the project repo: Payload alerts (port of api-service notify.ts, 12 tests) and the usage log
      from `onDataCall` (one row per call; 7 tests); rewrites for the old URLs (`/v1/*`, `/v1/openapi.json`,
      `/v1/notify/slack`, `/mcp`, `/health`, `/api/slack/events`). Live: every old URL answers on the new project.
      Not set yet on the new project: Slack, notify and usage-log keys (the live Slack app stays on the old service).
      The old service keeps changing (2026-12-05..07: `get_top_pages_decay`, `null` for missing data and coverage per
      source, GSC AI clicks, data-quality check): port these into the core / mcp-pro before the switch (5.3).
- [~] 5.3 Agents compare old and new (API answers, dashboard numbers, Slack answers); then switch.
      REST + MCP (2026-12-07): the old service run in-process from its own commit (8162895, Otterly b2c5ec9; its
      API key is a Sensitive variable, unreadable) against the live new project, 51 calls over all 33 functions.
      Fixed in the core: OpenAPI marked 72 arguments with defaults as required; concurrent first calls failed with
      EEXIST (plugins loaded twice; `site/daily` answered 500). Parameters of all shared functions match.
      Remaining differences are data, not the server: no Otterly data in the workspace (11 `ai/*` functions);
      no Bing AI citations (browser reports not imported); 3 decay reports instead of 12; Ahrefs history
      (`ahrefs_keywords`, `parent_topic`); collection dates (Ahrefs, CMS dates, crawl dates). Payload stopped
      serving post bodies to anonymous API calls around 2026-12-02: `cms_words` is 0 for the week 2026-11-29 (both
      pipelines from now on; needs Payload access). Features to port: `get_top_pages_decay`, coverage / `null` for
      missing data, links to FR's dashboard (`dashboard_url`). Still to compare: dashboard numbers, Slack.
      Data filled in (2026-12-07): Otterly store and Signal Drift reports imported from otterly-marketing-data
      (b2c5ec9; same layout as the core's `ai_search/`; settings `ai_search` in content-engineer.config.json);
      Bing AI report and Payload data (with word counts) for 2026-11-29 from content-marketing-data (8162895; the
      week before: versions/2026-11-29/20261207T143036Z); 9 older decay reports rebuilt with the core (raw data of
      those weeks byte-identical), 11-29 recomputed. Now 17/51 calls identical; `ai/*` match except Signal Drift:
      mcp-pro reads it from `<data>/../ai_search/reports`, which does not exist on the server (fix: bundle it).
      The Otterly import is one-off: the otterly-marketing-data routine keeps adding to its own repo.
      Ported and released (2026-12-07): core v0.2.17 (coverage / null, plugin hook `mcp_data`), mcp-pro 0.7.0
      (`get_top_pages_decay`; Signal Drift and AI visits bundled into the MCP data), Slack 0.5.1. Now 22/51 identical;
      the rest: dashboard links (intended), new fields, decay recomputed on 12-07, Ahrefs collection of 11-29.
      Dashboard (2026-12-07): the old app (data-viewer-dashboard at 8162895, its data built from the old repo's
      snapshots) and the live new one, views Pages, page, Site, Rankings, plus every weekly CSV cell by cell. Found:
      the workspace's older weeks were still built by an older core (0 instead of blank for Bing AI); rebuilt all 56
      weeks with v0.2.17. Now the weeks before 11-29 differ only in Ahrefs volume / KD / average position (the
      keyword volume cache has more keywords than when the old repo built them; e.g. "react framework" US 114,000
      moves /blog/react-frameworks-to-use/ from 4.2 to 6.9). Week 11-29: Ahrefs answered `parent_topic` for 35 of
      1,256 Rank Tracker keywords on the new collection (761 on the old one, same day), Ahrefs domain numbers off by
      1-5, crawl dates later. Same numbers otherwise; the new app adds the data-collected line and the pages-with-
      problems note. Still to compare: Slack.
      Again on 2026-12-09 (core 0.1.2, Fastify, the new side pinned to 11-29): 13/51 identical. Nothing that matched
      on 12-07 broke; the new differences are data: Bing numbers gone from the weeks 11-15, 11-22, 11-29 on FR next (they matched on 12-07; those
      weeks were rebuilt since, with Bing off in FR's settings: to check before the switch), fresher
      Google AI impressions (filled through 11-29, the old to 11-22), new fields (`google_ai_*` per section), the
      week 12-06 in the history lists. Dashboard loads without errors; week 12-06 lacks Otterly and Google AI reports.

- [x] 5.4 Server on Fastify instead of Next.js (2026-12-08, the manager's review: no pages, so no Next.js). The core's
      handlers stay web-standard; `@focusreactive/content-engineer-dashboard-core/fastify` mounts them (`contentEngineerRoutes`),
      `after` defaults to `waitUntil` (@vercel/functions). The template is Fastify (`server.ts`) built by Nitro
      (`nitro.config.ts`, module `workflow/nitro`: https://workflow-sdk.dev/docs/getting-started/fastify). Found on the
      way: (1) on Vercel the workflow gets its own function (`.well-known/workflow/v1/flow.func`), so the project's files
      (settings, `plugins/`, `dashboards/`) and the core's run-time files (`python/`, `vendor/`) are copied into every
      function at the end of the build; (2) the core's code must be bundled (unbundled, @vercel/drives require()s an
      ES module and the run fails), so it is not in `traceDeps`; (3) Node 24 pinned (`engines`); (4) Slack plugin
      0.5.2: its bundle declared `const require`, which the Workflow builder's own `require` check read too early.
      Checked: ce-spike (template) and content-marketing-api-next (FR): every route and old URL, password sign-in,
      MCP, a run through Workflow + Sandbox (analyze 61 s, build 38 s), cron registered; the 5.3 comparison unchanged
      (22/51). Note: a run started right after a deploy can be picked up by the previous deployment.

## Stage 6 — docs and both scenarios tested

- [~] 6.1 README: local install (try it) and deploy (use it). Deploy README rewritten (2026-12-08) from a fresh
      install: prerequisites (Pro, Google service account), variables, first week, a problems table.
- [~] 6.2 Fresh deploy on a clean account, start to finish; fresh local install.
      2026-12-08, in our team (project `ce-fresh-1`, deleted 2026-12-10; its Blob store `ce-fresh-1-blob` is left for a person; not a clean account yet): template exported, installed and built
      as a client would (core from a packed file: not on npm yet), deployed, routes and password sign-in work.
      Found and fixed: a Next.js build output committed in `apps/web/.next`; `npm install` reported 24
      vulnerabilities (template `overrides`); the core's "no Google credentials" message pointed to local commands
      (the run's `error` now names `GSC_SA_B64`); the empty dashboard page did not say where to look; the Deploy
      button asked for `CE_ACCESS`, which does nothing before Google sign-in. Waiting: a Google key in
      `ce-fresh-1` for a full week, then dashboard and MCP.
- [ ] 6.3 New install video (deployed scenario).

## Not only Vercel

Vercel-only parts sit behind small interfaces, so another host needs an adapter, not a rewrite.

| Part | Vercel | Elsewhere (Docker / any Node host) |
|---|---|---|
| Storage | Blob | folder on a disk/volume (exists); later S3-compatible |
| Python core | Vercel Sandbox | runs directly in the container |
| Long runs | Workflow on Vercel | Workflow with a self-hosted World, or a simple in-process runner |
| Schedule | Vercel Cron | any cron calling the same URL |

- [x] X.1 Docker image + `docker compose` example (2026-12-08). Core: `CE_HOST=node` (`src/node.ts`): folder store
      (`CE_DATA_DIR`), `processSandbox` (child processes in a temp folder, keys as env, no network isolation), runs
      start in the server process, weekly timer. Template: `Dockerfile` (Nitro `node-server` preset, uv + the
      Python core installed in the image so a run installs from the cache in ~2 s), `compose.yaml` (volume `data`).
      Checked from an exported template: image built in 37 s; with demo data a build run 2.5 s and analyze 2.2 s in
      the container; dashboard sign-in and views, REST (23 functions), MCP (23 tools); data kept after a restart.

## Known gaps

- AI Overviews / Bing reports need a signed-in Chrome: local version only for now.
- Vercel Hobby is non-commercial: companies need Pro.
- Otterly sign-in must be renewed every 30 days (0.7); Ahrefs on a server needs an API key (0.6).
