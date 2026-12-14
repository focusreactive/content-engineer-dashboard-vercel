# Reference

For people and AI agents working on a running project. Setting one up: [the README](../README.md) (with an AI agent,
[docs/AGENT-SETUP.md](AGENT-SETUP.md)).

## Files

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

## Use

- Dashboard: `/dashboard/`. Sign in with Google (accounts on `CE_ACCESS`), `CE_DASHBOARD_PASSWORD` or the API key. Every view is a link: the address holds the week, filters, columns and sort.
- REST API: `GET /api/v1` lists the data functions (OpenAPI: `/api/v1/openapi.json`); `GET /api/v1/<path>?…` calls one
  (`?format=csv` for tables). Key: `Authorization: Bearer <CE_API_KEY>` or `x-api-key`.
- MCP (Claude, Cursor, …): `https://<your app>/api/mcp` with the header `Authorization: Bearer <CE_API_KEY>`.
- Your own dashboards: `/d/<name>/`, behind the same sign-in; they read the data functions with the viewer's session.
  Copy `dashboards/example` (plain HTML, no build) or `dashboards-src/example-react` (React + shadcn/ui; its CSS
  imports `@focusreactive/content-engineer-dashboard-core/theme.css`, so it follows the main dashboard's colours and light/dark
  theme, and a core update brings theme changes too). While writing one: `npm run dev` (the server, port 3000; sign in
  at `/login`) and `npx vite --config dashboards-src/<name>/vite.config.ts` (proxies `/api` to it).
- Health: `/api/health` (public: the latest week and the last run's status).
- Runs: `GET /api/runs`, `GET /api/runs/<id>`. The schedule (`vercel.json`) runs the week every Monday 06:00 UTC.

## Settings (`content-engineer.config.json`)

Start from `content-engineer.config.example.json`. The main settings:

| Setting | What to put |
|---|---|
| `site` | your site's address, e.g. `https://www.example.com` |
| `brand_regex` | your brand name as it appears in searches, lowercase, e.g. `example` (separate variants with `\|`) |
| `page_types` | groups of pages by their address: `["blog", "^/blog/"]` puts every page under `/blog/` into "blog" |
| `markets` | the countries you care about: `"name"` any label, `"countries"` two-letter codes, e.g. `["US", "GB"]` |
| `sources.gsc.property` | your Search Console property exactly as Search Console shows it: `sc-domain:example.com` for a domain property, or `https://www.example.com/` for a URL-prefix one |
| `sources.ga4` | *if you use GA4:* `"enabled": true`, `"property"`: `properties/` and the GA4 Property ID (Admin → Property details), e.g. `properties/123456789`, `"hostnames"`: `["www.example.com"]` |

A mistake in the file does not break anything: the next run stops with a list of what to fix.

## Optional parts

### Your team signs in with Google

So colleagues sign in with their Google accounts, not with your admin key.

1. [console.cloud.google.com](https://console.cloud.google.com), the same project → **Google Auth Platform**. The
   first time, it asks for an app name (e.g. `Content dashboard`), a support email, and the **Audience**: choose
   **Internal** if everyone is in your company's Google Workspace, else **External**.
2. **Clients** → **Create client** → type **Web application** → **Authorized redirect URIs** → **Add URI**:
   `https://<your app>/login/google/callback` → **Create**. Copy the **Client ID** and **Client secret** (the secret
   is shown only now).
3. Vercel variables: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `CE_ACCESS`: who may sign in, comma-separated:
   domains (`example.com` admits your company's accounts) and single addresses (`partner@agency.com`). Redeploy.
4. The sign-in page now has **Sign in with Google**. Google may take a few minutes to accept the new address.

### Ahrefs (keywords, positions, backlinks)

Ahrefs is a paid SEO tool. Its API works from the **Lite** plan up, and every request spends **API units** from
your plan (at least 50 per request; a weekly run of a mid-size site spends thousands to tens of thousands).

1. Ahrefs → **Account settings** → **API keys** → create a key (you must be an owner or admin of the Ahrefs
   workspace). Copy it.
2. Vercel variable `AHREFS_API_KEY`, redeploy.
3. In `content-engineer.config.json`: `"ahrefs": { "enabled": true, "mode": "api", "target": "example.com" }`
   (your domain). Keep `"mode": "api"`.

### Otterly.AI (AI search visibility, AI agent visits)

Otterly.AI tracks how AI assistants (ChatGPT, Perplexity, Claude…) see your brand and which AI agents visit your
pages. The project reads your Otterly report with your own Otterly sign-in; no key to copy.

1. In `content-engineer.config.json`: `"otterly": { "enabled": true, "report_id": "<id>" }`. The report ID is the
   brand report's ID in Otterly (in the report page's address). Commit.
2. Open `https://<your app>/connect/otterly` (sign in with your admin key) → **Sign in to Otterly.AI** → sign in and
   allow access. The page then says **Connected**.
3. The sign-in may last a limited time (the page says how long); come back to this page and connect again before it
   runs out.

Otterly counts each request against your plan's monthly limit.

### Bing

1. [Bing Webmaster Tools](https://www.bing.com/webmasters) → your site → **Settings** (top right) → **API Access** →
   **API Key** → **Generate API Key**. Copy it.
2. Vercel variable `BING_API_KEY`, redeploy. In the settings file: `"bing": { "enabled": true, "site": "https://www.example.com/" }`.

### The Slack bot

A bot that answers questions about your data in Slack ("how is /blog/x/ doing?", "which pages lost traffic?"), with
charts, and posts when a week is in. It uses Claude through Vercel AI Gateway, billed to your Vercel team; no AI key
to set (your Vercel team needs a payment method). The plugin is a paid FocusReactive package: ask FocusReactive to
give your GitHub account access first (the project's `GH_PKG_TOKEN` must belong to that account).

**Add the plugin** (in your GitHub repository, in the browser):

1. `package.json` → ✏️ edit → in `"dependencies"` add the line
   `"@focusreactive/content-engineer-dashboard-slack": "^0.5.3",` → **Commit changes**.
2. `plugins.ts` → ✏️ edit → replace its content with:

   ```ts
   import type { ServerPlugin } from "@focusreactive/content-engineer-dashboard-core";
   import slack from "@focusreactive/content-engineer-dashboard-slack/server";

   export const plugins: ServerPlugin[] = [slack()];
   ```

   **Commit changes** and wait for the deployment to finish.

**Create the Slack app:**

1. Open [api.slack.com/apps](https://api.slack.com/apps) → **Create New App** → **From a manifest** → pick your
   workspace → paste the manifest below, with your app's address in `request_url` → **Next** → **Create**.

   <details><summary>The manifest</summary>

   ```yaml
   display_information:
     name: Content Stats
     description: Answers questions about the site's content data
     background_color: "#1d1d1f"
   features:
     bot_user:
       display_name: content-stats
       always_online: true
     app_home:
       messages_tab_enabled: true
       messages_tab_read_only_enabled: false
   oauth_config:
     scopes:
       bot: [app_mentions:read, chat:write, files:write, reactions:write, channels:history, groups:history, im:history, channels:read, groups:read]
   settings:
     event_subscriptions:
       request_url: https://<your app>/api/plugins/slack/events
       bot_events: [app_mention, message.im, message.channels, message.groups]
     interactivity:
       is_enabled: false
     org_deploy_enabled: false
     socket_mode_enabled: false
     token_rotation_enabled: false
   ```

   </details>

2. **Install to Workspace** → **Allow**. (If your workspace needs approval for apps, its admin gets a request.)
3. **OAuth & Permissions** → copy the **Bot User OAuth Token** (`xoxb-…`). **Basic Information** → **Signing
   Secret** → **Show** → copy.
4. Vercel variables `SLACK_BOT_TOKEN` and `SLACK_SIGNING_SECRET`, redeploy.
5. Back in the Slack app: **Event Subscriptions** → next to the Request URL click **Retry**: it should say
   **Verified**. **Save Changes** if shown.
6. In Slack, in a channel: `/invite @content-stats`, then ask `@content-stats how is the site doing this month?`

Notifications when a week is in: in the settings file add `"plugins": { "slack": { "notify_channel": "C0123ABC" } }`
(the channel ID: in Slack, open the channel's name → the ID is at the bottom).

### mcp-pro (more answers for AI assistants and the bot)

Paid plugin with ready conclusions: what to fix first, why pages dropped, AI citation dips. Ask FocusReactive to
give your GitHub account access first (the project's `GH_PKG_TOKEN` must belong to that account).

1. `package.json`: add `"@focusreactive/content-engineer-dashboard-mcp-pro": "^0.7.1",` to `"dependencies"`.
2. `nitro.config.ts`: change `const PLUGIN_PACKAGES: string[] = [];` to
   `const PLUGIN_PACKAGES: string[] = ["@focusreactive/content-engineer-dashboard-mcp-pro*"];`
3. `plugins.ts`: import `workspacePlugin` and list it:

   ```ts
   import { workspacePlugin, type ServerPlugin } from "@focusreactive/content-engineer-dashboard-core";
   export const plugins: ServerPlugin[] = [workspacePlugin("@focusreactive/content-engineer-dashboard-mcp-pro")];
   ```

   (With the Slack bot as well: `[workspacePlugin("@focusreactive/content-engineer-dashboard-mcp-pro"), slack()]`, keeping the
   Slack import.)

### Your data in Claude, Cursor and other AI assistants

Add an MCP server (a "connector") in your assistant with the address `https://<your app>/api/mcp` and the header
`Authorization: Bearer <CE_API_KEY>`. If the assistant accepts only an address, use
`https://<your app>/api/mcp/k/<CE_API_KEY>`. Then ask it about your site's data.

### Past weeks

The dashboard compares weeks, so history helps (the decay monitor needs 13 weeks). Past weeks are started with your app's
address and your admin key:

```sh
curl -X POST -H "authorization: Bearer <CE_API_KEY>" \
  -d '{"kind":"history","weeks":52}' \
  https://<your app>/api/runs
```

This collects the last 52 weeks (up to 69: Search Console keeps 16 months), newest first, in short runs that start
one another; a last run rebuilds the history. Each run's record (`GET /api/runs/<id>`) shows the weeks it fetched,
the weeks left and the next run's id (`next`). Google and Bing only, free; add `"calls":true` for Ahrefs and
Otterly too (every Ahrefs week spends units). If a run fails, start `history` again: it goes on from the weeks
already stored. Given weeks only: `{"kind":"backfill","weeks":["2026-11-01","2026-11-08"]}` (Sundays, up to 26).

## Problems

| You see | Fix |
|---|---|
| Run `error`: "No Google key" | Set `GSC_SA_B64`, then redeploy (variables reach new deployments only) |
| Run log: `has no access to sc-domain:…` | Add the service account in Search Console (Users and permissions, Full), or fix the property name (www, http, trailing slash) |
| `/dashboard/`: "No dashboard yet" | No run has collected data yet: see the last run in `/api/health` and its error in `/api/runs` |
| `/api/runs` answers 400 with `problems` | `content-engineer.config.json` has mistakes: fix them, commit, push |
| Vercel build: `401 Unauthorized` or `404` from `npm.pkg.github.com` | `GH_PKG_TOKEN` is missing, expired or lacks `read:packages`, or its account has no access to the package; fix it and redeploy |
| A source's columns are blank, "not collected" | Its key or connection is missing for that week; the dashboard says which |
| Slack: Request URL not verified | `SLACK_SIGNING_SECRET` set and redeployed? Then **Retry** |
| `npm install` reports vulnerabilities | `overrides` in `package.json` pin fixed versions; keep them when you edit the file |

## Run it with Docker (without Vercel)

The same project runs as one container on any server: `Dockerfile` and `compose.yaml` are in this repository.

1. Copy `.env.example` to `.env` and fill it in (the same variables as on Vercel, docs/AGENT-SETUP.md steps 3–5), without `BLOB_READ_WRITE_TOKEN`. Add
   `CE_ORIGIN=https://<the address people open>` (links in answers, Bing). `CE_SCHEDULE=off` while testing.
2. `content-engineer.config.json` (see Settings above; it is built into the image).
3. `docker compose up -d --build`, then start the first week: `POST https://<your address>/api/runs` with `{"kind":"week"}` and the admin key.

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
for `main` that requires the Vercel check. Without Dependabot: `npm update @focusreactive/content-engineer-dashboard-core`,
commit, push.

A release that changes something your own plugins use ships upgrade notes; an agent with the skill `content-engineer-upgrade` (in the package) applies
them (`npx content-engineer-upgrade --from <old version>` lists them).
