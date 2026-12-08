# content-engineer project

Weekly content analytics per page of your site (Search Console, GA4, Bing, Ahrefs, Otterly), a content decay
monitor, a dashboard, a REST API and an MCP server, running on Vercel on its own.

This repository holds only what is yours: settings, keys (in Vercel), plugins and your own dashboards. Everything
else comes from the npm package `@focusreactive/content-engineer-core`; updating is bumping its version.

| File | What it is |
|---|---|
| `content-engineer.config.json` | Settings: site, sources, markets, page types, plugin settings (start from `content-engineer.config.example.json`) |
| `.env.example` | The environment variables (set them in Vercel; `.env.local` for local work) |
| `plugins.ts` | Server plugins (Slack, extra data functions, …) |
| `plugins/` | Plugins of this project only |
| `dashboards/<name>/` | Your own dashboards, served at `/d/<name>/`; `.access` narrows who sees one |
| `server.ts` | The server: Fastify with every route from the package (API, MCP, plugins, dashboards, sign-in, runs); add your own routes here |
| `nitro.config.ts` | Build for Vercel (Nitro builds the Fastify server and compiles the workflows); packages read at run time |
| `vercel.json` | The weekly schedule (Monday 06:00 UTC) |
| `content-engineer.ts`, `workflows/` | Wiring into the package. Do not change them; an update may replace them |

## Set up

1. Create the project on Vercel from this repository.
2. Storage → Blob → create a store and connect it to the project (sets `BLOB_READ_WRITE_TOKEN`).
3. Set the variables from `.env.example` (`CE_API_KEY`, `CE_SECRET`, `CRON_SECRET`, `CE_ACCESS`, the keys of your
   sources).
4. Copy `content-engineer.config.example.json` to `content-engineer.config.json`, fill it in, commit. Every run
   checks it first; a problem stops the run with a list of what to fix.
5. Deploy, then start the first week: `curl -X POST -H "authorization: Bearer $CE_API_KEY" -d '{"kind":"week"}'
   https://<your app>/api/runs`. History: `{"kind":"backfill","weeks":["2026-11-01","2026-11-08"]}`.

## Use

- Dashboard: `/dashboard/` (sign in with Google, or with the API key).
- REST API: `GET /api/v1` lists the data functions (OpenAPI: `/api/v1/openapi.json`); `GET /api/v1/<path>?…` calls one
  (`?format=csv` for tables). Key: `Authorization: Bearer <CE_API_KEY>` or `x-api-key`.
- Health: `/api/health` (public: the latest week and the last run).
- MCP: `https://<your app>/api/mcp` with `Authorization: Bearer <CE_API_KEY>`.
- Runs: `GET /api/runs`, `GET /api/runs/<id>`.

## Update

Bump `@focusreactive/content-engineer-core` (Renovate / Dependabot open the pull request). A release that changes something your
own plugins use ships upgrade notes; an agent with the skill `content-engineer-upgrade` (in the package) applies
them (`npx content-engineer-upgrade --from <old version>` lists them).
