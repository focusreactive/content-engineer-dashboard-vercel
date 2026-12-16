# Changelog

`@focusreactive/content-engineer-dashboard-core`. A breaking release says **Breaking** and has an upgrade note (`upgrades/<version>.md`);
`npx content-engineer-upgrade --from <old>` prints the notes, the skill `content-engineer-upgrade` applies them.

## Unreleased

## 0.1.12

- A weekly run is faster: planned calls are answered four at a time (Otterly takes up to ten seconds per call), and
  the Python core (v0.2.31) fetches Search Console beside the other sources.
- A file transfer that hangs between the store and the sandbox is tried again after 30 seconds; before, one stuck
  connection could hold a run for five minutes.

## 0.1.11

- A weekly run no longer rebuilds old weeks for nothing: files are copied into the sandbox in batches, and a stored
  week could look changed because of the copy times, so the core rebuilt it and every later week (a site with a year
  of history could hit the 270-second limit).
- An error a service sends as plain text ("Internal error") is asked once more and is never stored as data (also in
  the Python core, v0.2.30).
- A report made again for the same week (`analyze`) reaches the API and MCP at once; a running server kept the old one.

## 0.1.10

- A run that Google refuses says why in plain words: the robot has no access to the Search Console property (with
  its name) or to the GA4 property, or an API is off in the key's Google Cloud project.
- The template: the person chooses how to sign in (admin key or Google accounts) in the setup's step 10; the setup
  is always in English; the README lists the ten steps; the app's address is read from the deployment's aliases;
  `sources.ga4.property` is written as `properties/<id>`.

## 0.1.9

- **Runs fit Vercel's free (Hobby) plan:** the template's functions last up to 300 seconds (was 800, which only Pro
  allows), and a run's sandbox stops at 270 seconds, so a run that does not fit ends as `failed` with "The run took
  longer than its time limit" instead of being cut off. A weekly run on a 370-page site takes 2–3 minutes (with
  a year of history it could hit the limit until 0.1.11); history runs about 2. Projects made from the template: set `maxDuration: 300` in `nitro.config.ts` to deploy on Hobby.
- The guides ask for a Vercel account, not the Pro plan, and give no setup time.

## 0.1.8

- **History in short runs:** `POST /api/runs {"kind":"history","weeks":52}` collects the past weeks (up to 69),
  newest first, about 90 seconds of fetching per run; each run starts the next, a last run rebuilds the history.
  The stored weeks are the progress: after a failure, start `history` again and it goes on. A run's record shows
  `history` (weeks fetched, weeks left) and `next`. Google and Bing only (free) unless `calls: true`. Plugins (Slack)
  hear about the last run only. Measured on a 370-page site: 52 weeks in about 20 minutes, every run under 2.5
  minutes.
- Python core v0.2.29 (`content-engineer history`).
- The template's guides and `scripts/agent-setup.mjs` use `history` (`run <app> history`; `wait` follows the runs).

## 0.1.7

- **Breaking: new names.** The package is now `@focusreactive/content-engineer-dashboard-core` (was
  `@focusreactive/content-engineer-core`); the plugins are `@focusreactive/content-engineer-dashboard-slack` and
  `@focusreactive/content-engineer-dashboard-mcp-pro`, the template `focusreactive/content-engineer-dashboard-template`.
  A project changes its dependency and imports once (upgrades/0.1.7.md); nothing else changed.
- Python core v0.2.28 (the same code, new names in its docs).
- The template: set-up with an AI agent (`docs/AGENT-SETUP.md`, `scripts/agent-setup.mjs`, `AGENTS.md`).

## 0.1.6

- **Connect Otterly from the browser:** `/connect/otterly` (the owner, signed in with the API key) signs the server in
  to Otterly with the person's own account; weekly runs then collect Otterly by themselves. The page shows whether a
  sign-in is there and for how long, and can disconnect it. Before, the sign-in code existed but no page started it.
- `GET /api/runs` and `/api/runs/<id>` also answer the owner's browser (signed in with the API key on `/login`), so a
  run's error can be read without a terminal.
- The Google key can be set as `GOOGLE_SERVICE_ACCOUNT_JSON` (the JSON file pasted whole) instead of `GSC_SA_B64`,
  also for runs without the network proxy (Docker).
- Template: the README is a step-by-step setup guide for people new to Vercel and API keys (technical reference in
  `docs/REFERENCE.md`); one way in ("Use this template", then import in Vercel), so the Deploy button is gone; the
  example settings turn Ahrefs on in `"mode": "api"`.

## 0.1.5

Python core v0.2.27. A new job `{"kind":"skip","weeks":["2026-12-06"],"source":"otterly","reason":"…"}` gives up on a
week's open calls (for example when the Otterly quota is used up) and rebuilds the week: the source is shown as not
collected that week, with the reason. The server runs the core with `CONTENT_ENGINEER_SERVER=1`, so open calls read
"not collected this week" instead of "waiting for your agent" (no agent answers them on a server). The dashboard's
data health note is yellow only when someone must act.

## 0.1.4

Python core v0.2.26: Ahrefs through `AHREFS_API_KEY` no longer asks for the same keywords twice. A range was split
and asked again at 250 rows (the MCP connector's page size) though the API had already returned all of them (up to
1,000); now it is split only when the API page is full. A `backfill` with `force` keeps the stored parts of a split
range instead of asking for the whole range again, and the unit estimate counts those parts.

## 0.1.3

Python core v0.2.25: Google AI Overviews / AI Mode impressions and clicks per page come from the Search Console API
(its new `scope: "generativeAi"`), so a server gets them in every weekly run with `GSC_SA_B64`; before, only a
computer with a signed-in Chrome could read that report. Same numbers as the report page. `ai_reports.gsc` is on by
default.

New job `{"kind":"gsc-ai"}` (`POST /api/runs`): fills stored weeks that lack these numbers (data since 2026-05-18),
or `{"kind":"gsc-ai","weeks":[…]}` the given weeks, then rebuilds them. Free (Search Console API).

## 0.1.2

Ahrefs on a server goes through the Ahrefs API with `AHREFS_API_KEY`, never through the Ahrefs MCP server. Ahrefs'
terms allow its MCP only in supported AI tools and forbid it from scripts and servers
(https://docs.ahrefs.com/mcp/docs/introduction, "Terms of use"). The server answers planned Ahrefs calls (a week in
mode "agent", the recheck) with the API (`mcp/ahrefs.ts`: tool `site-explorer-organic-keywords` → GET
`/v3/site-explorer/organic-keywords`, same parameters); `SERVICES` has no `ahrefs` any more, so an Ahrefs MCP
sign-in in the store is no longer used. Without `AHREFS_API_KEY` Ahrefs calls stay open. Otterly is unchanged.

## 0.1.1

README for the package page on GitHub Packages: what it is, the `.npmrc` and token to install it, updates, licence.

## 0.1.0

First release, on GitHub Packages (`@focusreactive:registry=https://npm.pkg.github.com`; installing needs a GitHub
token (classic) with `read:packages`). Python core v0.2.24.

Google sign-in to the dashboards: set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (an OAuth client of type "Web
application" with the redirect URI `<origin>/login/google/callback`) and the sign-in page shows "Sign in with
Google". `CE_ACCESS` decides who gets in: an address on it, that account (email verified by Google); a domain on it,
accounts of that domain's Google Workspace organization (the ID token's `hd`, not the address alone: anyone can
open a Google account with an address they receive mail at). New routes `/login/google` and
`/login/google/callback` (Fastify plugin included). The password and API key sign-in stay.

`@focusreactive/content-engineer-dashboard-core/theme.css`: the main dashboard's theme (palette in light and dark, shadcn/ui
variables, the `dark:` variant), packed from the Python core with it (`ui/theme.css`; `core.json` lists its sha256).
A project's own dashboards can be built: the template's `dashboards-src/<name>/` (Vite) are built into
`dashboards/<name>/` by `npm run build` (`scripts/build-dashboards.mjs`); `dashboards-src/example-react` is React,
Tailwind CSS v4 and shadcn/ui (cards, charts, table, toggle) with that theme. Plain HTML dashboards need nothing.

A core plugin folder can list the keys its Python part reads in plugin.json (`"keys": ["PAYLOAD_API_KEY"]`):
`workspacePlugin` reads them, and every run passes those variables from the project's environment into the run
(masked in logs; with proxy-held core keys, plugin keys still go in as they are). Before, only the core's own keys
(`GSC_SA_B64`, `BING_API_KEY`, `AHREFS_API_KEY`) reached a run. `ServerPlugin.keys` does the same for a plugin
written by hand.

The project's server is Fastify instead of Next.js (no pages were ever rendered; Next.js only held one-line routes).
`@focusreactive/content-engineer-dashboard-core/fastify`: `contentEngineerRoutes(ce)` mounts every route (API, MCP, plugins,
dashboards, sign-in, runs; `/` opens the dashboard) as one Fastify plugin, `coreRoutes` lists them. The template
builds with Nitro (`nitro.config.ts`, module `workflow/nitro`, as in Vercel Workflow's Fastify guide), which also
copies the core package and the project's files (settings, `dashboards/`, `plugins/`) into the function.
`contentEngineer({ after })` is optional (default: `waitUntil` of @vercel/functions); `projectDir` / `CE_PROJECT_DIR`
says where the settings file and `dashboards/` are. The peer dependency on `next` is gone.

Python core v0.2.18: the dashboard routes with TanStack Router (same addresses; old and share links still open).

Python core v0.2.19: Google AI clicks (`google_ai_clicks` in the REST and MCP data; Search Console AI impressions are
now read by their tag: since Nov 2026 the old read gave clicks), and the `data-quality` check (its `DATA-QUALITY`
line is in every build's run log).

Python core v0.2.20: dashboard charts squeeze a spike into the top of the axis, page charts mark the first-published
week, and the Section filter starts with every section ticked (untick to leave one out, "only" per row).

Python core v0.2.21: the dashboard loads its views and charts on first open (350 KB of JavaScript up front instead of
768 KB); the keywords panel uses full country names.

Python core v0.2.22: the dashboard is built on Tailwind CSS v4 and shadcn/ui (buttons, switches, chips, checkboxes,
drop-down lists, popovers, chart tooltips) in the dashboard's own colours; screens look as before. 503 KB of JavaScript
up front (169 KB gzipped). The tables' CSS class `grid` is now `data-grid`.

Python core v0.2.24: the dashboard footer shows the content-engineer version and when it was built; opened as a
file, the static dashboard says to use a web server.

Python core v0.2.23: ⓘ explanations open by keyboard and with a tap on a phone; the page search has `/` and ⌘K and
a fuzzy match; the dashboard's theme is one file, shipped as `theme.css` (above).

Runs without Vercel: `CE_HOST=node` (Docker, any Node server) keeps the data in a folder (`CE_DATA_DIR`), runs the
Python core as a child process in a temp folder (`processSandbox`, keys as env) and starts a run in the server
process instead of the workflow; a timer starts the week every Monday 06:00 UTC (`CE_SCHEDULE=off` stops it). The
template has a `Dockerfile` (the same server built with Nitro's node-server preset; Python and the core's packages
installed in the image) and `compose.yaml`. `contentEngineer({ store })` is now also used by runs (it was only used
by the routes).

The skill `content-engineer-upgrade` covers the Fastify template (npm or pnpm, Docker), a plugin package blocker
(fix and commit the project's own plugins, recommend holding the update), core plugin folders and a local server
start. Template: Nitro's bundler is named and installed (`rolldown`), so a build never installs one by itself.

A failed run whose core message is meant for a local install now says what to set on the server (no Google key:
`GSC_SA_B64` in Vercel). The empty dashboard page says where to look (`/api/health`, `/api/runs`). Template: the
README covers a first install from start to end (Vercel Pro, Google service account, variables, first week,
problems); `overrides` for zod and minimatch, so `npm install` reports no vulnerabilities (Vercel's own packages
still pin vulnerable versions); the Deploy button asks for the dashboard password and the Google key instead of
`CE_ACCESS`.

`CE_DASHBOARD_PASSWORD` (optional, at least 8 characters): a simple shared password for the dashboards until
Google sign-in; it opens the dashboards and their data, never runs, and changing it signs everyone out. The sign-in
page asks for "Password or API key".

First release: the Python core in Vercel Sandbox (runs, Workflow), Blob storage, the data functions as REST API and
MCP, server plugins (`PLUGIN_API` 1) and core plugin folders (`workspacePlugin`), keys held by the sandbox proxy.
The whole server as route handlers (`@focusreactive/content-engineer-dashboard-core/server`, `contentEngineer({ plugins, launch, after })`):
a project's routes are one line each, so an update of this package updates them. A project's settings file
(`content-engineer.config.json`) is checked and stored before every run.
`/api/health` (public: latest week, last run), `/api/v1/openapi.json` (OpenAPI 3.1 of the data functions), and the
key also as `x-api-key`.
`content-engineer-push <workspace> --app <url>`: a local workspace sends its changed data files to the project's store
(sha256 against `sync/data.json`, written by every run), then the server rebuilds the newest week (job `build`). For
projects whose collection stays on a computer.
Server plugins may set `onDataCall(call, ctx)`: told about every data function call (REST, MCP, other plugins: tool,
arguments, time, outcome, the caller), after the answer is sent. For usage logs; adding it does not change `PLUGIN_API`.
The data functions' JSON schemas (`tools()`, OpenAPI, Slack's tools) are the input form: arguments with a default are
optional, not required.
Data functions: calls that arrive together on a fresh instance no longer fail with EEXIST (the plugins were loaded twice).
Links to the dashboard in data function answers point to this project's `/dashboard/` (`CONTENT_ENGINEER_DASHBOARD_URL`
replaces it). Python core v0.2.17: no data is not 0 (`coverage` of GSC AI, Bing AI and Otterly; null
instead of 0), plugin hook `mcp_data`.
