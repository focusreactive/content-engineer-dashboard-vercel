# content-engineer project

Weekly content analytics per page of your site (Search Console, GA4, Bing, Ahrefs, Otterly), a content decay
monitor, a dashboard, a REST API and an MCP server, running on Vercel on its own.

This repository holds only what is yours: settings, keys (in Vercel), plugins and your own dashboards. Everything
else comes from the package `@focusreactive/content-engineer-core` on GitHub Packages; updating is bumping its
version, and Dependabot does that for you.

| File | What it is |
|---|---|
| `content-engineer.config.json` | Settings: site, sources, markets, page types, plugin settings (start from `content-engineer.config.example.json`) |
| `.env.example` | The environment variables (set them in Vercel; `.env.local` for local work) |
| `plugins.ts` | Server plugins (Slack, extra data functions, …) |
| `plugins/` | Plugins of this project only |
| `dashboards/<name>/` | Your own dashboards, served at `/d/<name>/`; `.access` narrows who sees one. Plain HTML works as it is (`dashboards/example`) |
| `dashboards-src/<name>/` | A dashboard with a build (React, Tailwind CSS, shadcn/ui and the main dashboard's theme: `dashboards-src/example-react`); `npm run build` builds it into `dashboards/<name>/` |
| `server.ts` | The server: Fastify with every route from the package (API, MCP, plugins, dashboards, sign-in, runs); add your own routes here |
| `nitro.config.ts` | Build for Vercel (Nitro builds the Fastify server and compiles the workflows); packages read at run time |
| `vercel.json` | The weekly schedule (Monday 06:00 UTC) |
| `Dockerfile`, `compose.yaml` | Running it with Docker instead of Vercel |
| `content-engineer.ts`, `workflows/` | Wiring into the package. Do not change them; an update may replace them |

## Before you start

- **Vercel Pro.** Runs take up to 13 minutes (functions up to 800 s) and use Vercel Sandbox and Workflow; Hobby is
  also for non-commercial use only.
- **A Google service account** for Search Console (required) and GA4 (optional):
  1. https://console.cloud.google.com → create a project (or use one).
  2. APIs & Services → Library: enable **Google Search Console API** (GA4: also **Google Analytics Data API**).
  3. IAM & Admin → Service accounts → Create service account (no roles) → Keys → Add key → JSON. A file downloads.
  4. Search Console → Settings → Users and permissions → Add user: the account's email (`client_email` in the
     file), permission **Restricted**. GA4: Admin → Property access management → add it as **Viewer**.
- **A GitHub token to install the package** (GitHub Packages asks for one on every install):
  GitHub → Settings → Developer settings → Personal access tokens → **Tokens (classic)** → Generate new token
  (classic), scope **read:packages** only. Fine-grained tokens do not work with GitHub Packages. Its account needs
  access to `@focusreactive/content-engineer-core` (and to the plugins you use).
- Optional: a Bing Webmaster Tools API key, an Ahrefs API key, an Otterly report.

## Set up

1. **Create the project**: the Deploy button above (it creates the Blob store and asks for the required variables),
   or by hand: a Vercel project from your copy of this repository, then Storage → Blob → create a **private** store
   and connect it (that sets `BLOB_READ_WRITE_TOKEN`).
2. **Variables** (Project → Settings → Environment Variables, Production). `.env.example` explains each one.
   - `GH_PKG_TOKEN`: the GitHub token above (`.npmrc` reads it when Vercel installs the packages).
   - `CE_API_KEY`, `CE_SECRET`, `CRON_SECRET`: long random strings (`openssl rand -hex 32`). Keep `CE_API_KEY`; it
     is the admin key for the API, MCP and runs.
   - `CE_DASHBOARD_PASSWORD`: a shared password for the dashboard (at least 8 characters).
   - Optional, Google sign-in: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (Google Cloud → APIs & Services →
     Credentials → OAuth client, type "Web application", authorized redirect URI
     `https://<your app>/login/google/callback`) and `CE_ACCESS`, who may sign in (see `.env.example`).
   - `GSC_SA_B64`: the Google key file as base64 (`base64 -i key.json`, one line).
   - The keys of the other sources you turn on (`BING_API_KEY`, `AHREFS_API_KEY`).
   - While testing: `CE_SCHEDULE=off`, so the weekly schedule starts nothing.
3. **Settings**: copy `content-engineer.config.example.json` to `content-engineer.config.json`; set `site`,
   `brand_regex` (your brand in search queries), `page_types`, `markets` and the sources
   (`sources.gsc.property`: `sc-domain:example.com` or `https://example.com/`). Commit and push; Vercel deploys.
   Every run checks this file first; a problem stops the run with a list of what to fix.
4. **First week** (a run takes a few minutes):

   ```sh
   curl -X POST -H "authorization: Bearer $CE_API_KEY" -d '{"kind":"week"}' https://<your app>/api/runs
   # → {"id":"…","status":"queued"}; then, until status is done or failed:
   curl -H "authorization: Bearer $CE_API_KEY" https://<your app>/api/runs/<id>
   ```

   A failed run has `error` (what to fix) and `log` (the full output). Past weeks:
   `{"kind":"backfill","weeks":["2026-11-01","2026-11-08"]}` (up to 26 weeks, Sunday dates).
5. Open `https://<your app>/dashboard/` and sign in with the password (or the API key).

## Use

- Dashboard: `/dashboard/`. Sign in with Google (accounts on `CE_ACCESS`), `CE_DASHBOARD_PASSWORD` or the API key. Every view is a link: the address holds the week, filters, columns and sort.
- REST API: `GET /api/v1` lists the data functions (OpenAPI: `/api/v1/openapi.json`); `GET /api/v1/<path>?…` calls one
  (`?format=csv` for tables). Key: `Authorization: Bearer <CE_API_KEY>` or `x-api-key`.
- MCP (Claude, Cursor, …): `https://<your app>/api/mcp` with the header `Authorization: Bearer <CE_API_KEY>`.
- Your own dashboards: `/d/<name>/`, behind the same sign-in; they read the data functions with the viewer's session.
  Copy `dashboards/example` (plain HTML, no build) or `dashboards-src/example-react` (React + shadcn/ui; its CSS
  imports `@focusreactive/content-engineer-core/theme.css`, so it follows the main dashboard's colours and light/dark
  theme, and a core update brings theme changes too). While writing one: `npm run dev` (the server, port 3000; sign in
  at `/login`) and `npx vite --config dashboards-src/<name>/vite.config.ts` (proxies `/api` to it).
- Health: `/api/health` (public: the latest week and the last run's status).
- Runs: `GET /api/runs`, `GET /api/runs/<id>`. The schedule (`vercel.json`) runs the week every Monday 06:00 UTC.

## Problems

| You see | Fix |
|---|---|
| Run `error`: "No Google key" | Set `GSC_SA_B64`, then redeploy (variables reach new deployments only) |
| Run log: `has no access to sc-domain:…` | Add the service account in Search Console (step 4 above), or fix the property name (www, http, trailing slash) |
| `/dashboard/`: "No dashboard yet" | No run has collected data yet: see the last run in `/api/health` and its error in `/api/runs` |
| `/api/runs` answers 400 with `problems` | `content-engineer.config.json` has mistakes: fix them, commit, push |
| Vercel build: `401 Unauthorized` or `404` from `npm.pkg.github.com` | `GH_PKG_TOKEN` is missing, expired or lacks `read:packages`, or its account has no access to the package; fix it and redeploy |
| `npm install` reports vulnerabilities | `overrides` in `package.json` pin fixed versions; keep them when you edit the file |

## Run it with Docker (without Vercel)

The same project runs as one container on any server: `Dockerfile` and `compose.yaml` are in this repository.

1. Copy `.env.example` to `.env` and fill it in as above, without `BLOB_READ_WRITE_TOKEN`. Add
   `CE_ORIGIN=https://<the address people open>` (links in answers, Bing). `CE_SCHEDULE=off` while testing.
2. `content-engineer.config.json` as in step 3 above (it is built into the image).
3. `docker compose up -d --build`, then start the first week with `curl` as in step 4, on your address.

What differs from Vercel:

- Data is in the volume `data` (`/data` in the container), the same files as in the Blob store. Back it up like any
  folder.
- A run starts inside the container (Python is installed in the image), so keep it running during a run. The weekly
  run (Monday 06:00 UTC) comes from a timer in the server; `vercel.json` is not used.
- Runs are not network-isolated: they reach whatever the container reaches. Keys are passed to the run as environment
  variables.
- Put it behind HTTPS (a reverse proxy such as Caddy or nginx) before people sign in.
- Update: bump the package, then `docker compose up -d --build`.

## Update

Updates come by themselves once, after setting up, you do two things in your GitHub repository:

1. Settings → Secrets and variables → **Dependabot** → New repository secret `GH_PKG_TOKEN`: the same GitHub token.
2. Settings → General → Pull Requests → turn on **Allow auto-merge** (on GitHub Free it exists only for public
   repositories; without it a patch release merges at once instead of waiting for the build).

Then every day Dependabot (`.github/dependabot.yml`) looks for new versions of the core and the `@focusreactive`
plugins and opens one pull request for all of them; GitHub emails you about it. It offers a version once it has
been out for 1 day (patch), 3 days (minor) or 7 days (major): `cooldown` in `.github/dependabot.yml`. A patch release (0.4.1 → 0.4.2)
merges itself (`.github/workflows/dependabot-auto-merge.yml`) and Vercel deploys it. A release that may change
something (0.4.x → 0.5.0) waits for you to merge it. To make auto-merge wait for Vercel's build, add a branch rule
for `main` that requires the Vercel check. Without Dependabot: `npm update @focusreactive/content-engineer-core`,
commit, push.

A release that changes something your own plugins use ships upgrade notes; an agent with the skill `content-engineer-upgrade` (in the package) applies
them (`npx content-engineer-upgrade --from <old version>` lists them).
