# content-engineer project

Weekly analytics for every page of your website, on your own Vercel: a dashboard, a REST API, an MCP server for AI
assistants (Claude, Cursor) and, if you want it, a Slack bot. Data comes from Google Search Console (with Google AI
Overviews), Google Analytics 4 and, optionally, Ahrefs, Otterly.AI and Bing. A content decay monitor shows which pages
are losing traffic and why.

**This page takes you from nothing to a working project.** You don't need to know Vercel, GitHub or API keys. There
are two ways:

- **[With an AI agent](#set-it-up-with-an-ai-agent-recommended)** (recommended): you paste one message into an AI app
  on your computer, and it does the work with you; you only sign in and click a few things. About 30–60 minutes.
- **[By hand](#or-set-it-up-by-hand)**: each step says what a thing is, where to get it and where to put it. About an
  hour.

Already set up? The technical reference is in [docs/REFERENCE.md](docs/REFERENCE.md). How the parts fit together:
[the map](https://claude.ai/artifact/2LG7ZtVM8BcPkRkT8EEe6R) (FocusReactive team).

## What you need

| | What it is | Why |
|---|---|---|
| **GitHub account** | Where code lives. | Your project is a small repository in your account. Any GitHub account works; only the paid plugins (Slack bot, mcp-pro) need access from FocusReactive. |
| **Vercel account, Pro plan** | The hosting: runs the server, stores the data, starts the weekly run. | Runs need more than the free plan's 5-minute function limit, and the free plan is for non-commercial use only. |
| **Google account** | The one that owns (or can manage) your site in Search Console and Google Analytics. | To give the project read access to your site's data. |
| *Optional:* Ahrefs, Otterly.AI, Bing Webmaster Tools, Slack | Your accounts there. | More data (keywords, AI visibility, Bing), and the Slack bot. |

**Keys.** Several steps give you a *key*: a long secret text that lets one program use a service in your name. Treat
every key like a password: paste it only where this page says, never into a chat or an email. If one leaks, delete
it where you made it and make a new one.

---

## Set it up with an AI agent (recommended)

An *AI agent* is an AI app that can work on your computer: run programs, create files, open web pages for you. You
give it one message; it sets everything up, explains each step and asks you only for what needs you.

### 1. Get an AI app

Any one of these:

| App | Download | Plan |
|---|---|---|
| **Claude** (desktop app, *Code* tab) | [macOS](https://claude.ai/claude-code/desktop-download?platform=mac) · [Windows](https://claude.ai/claude-code/desktop-download?platform=win) | A paid Claude plan (Pro or higher) |
| **Cursor** | [cursor.com/download](https://cursor.com/download) | Free plan works, with limits |
| **Codex** in the ChatGPT desktop app | [chatgpt.com/download](https://chatgpt.com/download/) | Free plan works, with limits |

Install it and sign in. Already use Claude Code, Cursor or Codex in a terminal or in VS Code? That works too.

### 2. Open an empty folder in it

Make a new empty folder, for example `content-engineer` in your Documents. Then:

- **Claude:** the **Code** tab → under the message box, environment **Local** → **Project folder** → that folder.
- **Cursor:** **File** → **Open Folder…** → that folder; then press `Cmd+I` (macOS) or `Ctrl+I` (Windows) for the
  agent.
- **Codex:** open the folder (or create a project with it) → **Codex** → **New chat**.

### 3. Paste this message and send it

```text
Set up content-engineer for my website on Vercel. I'm new to this: explain each step simply, in my language, and
wait for me whenever you need me.

Your instructions are here; read them first and follow them step by step:
https://raw.githubusercontent.com/focusreactive/content-engineer-dashboard-template/main/docs/AGENT-SETUP.md
Never ask me to paste a key or password into this chat.
```

### 4. Work through it together

- **The app asks before it runs a program.** Read what it wants to do and allow it. In Claude you can switch the mode
  under the message box to **Auto** so it asks less. In Codex, choose **Full access** in the permissions menu for this
  setup: the default mode blocks the internet access the setup needs.
- **You sign in** to GitHub, Vercel and Google in your browser when the agent shows you a link (sometimes with a
  short code to enter).
- **Keys never go into the chat.** When the agent needs a key from you, it opens an empty file in a text editor: you
  paste the key there, save, close the file and write "done". The agent puts it where it belongs.
- **Some clicks are yours:** in Google Cloud, Search Console and Google Analytics (to give the project read access),
  and in Slack if you add the bot. The agent tells you exactly where.
- **Save your admin key** in your password manager when the agent asks: you sign in to the dashboard with it.

It costs nothing extra beyond the Vercel Pro plan (see [What you need](#what-you-need)); the agent asks before
anything that costs money. Stopped in the middle? Open the same folder again, paste the same message and add: *We
started already; continue from where we stopped.* Stuck? Tell the agent what you see, or do that step by hand with the guide
below.

Later, to change something (a setting, a new data source, the Slack bot), open your project's folder in the AI app
and ask in your own words.

---

## Or set it up by hand

The same setup, every step done by you in the browser. The steps marked *optional* can wait.

## Step 1. Your copy of the project (GitHub)

A *repository* is a folder of files on GitHub. FocusReactive keeps a ready-made one, a *template*; you make your own
copy of it with one button. Vercel will then build your project from your copy.

1. Sign in to [github.com](https://github.com) and open
   [github.com/focusreactive/content-engineer-dashboard-template](https://github.com/focusreactive/content-engineer-dashboard-template).
2. Above the list of files, on the right, there is a green button **Use this template**. Click it → **Create a new
   repository**. (No such button? Check that you are signed in at the top right.)
3. On the page that opens: **Owner**: you (or your company's organization). **Repository name**: for example
   `content-engineer`. Choose **Private**.
4. Click **Create repository**. After a few seconds you are in your own repository: its address is
   `github.com/<you>/content-engineer`.

This repository is yours. It holds only your settings; the program itself comes as packages and updates itself (see
[Updates](#updates)). There is no one-click "Deploy to Vercel" button: Vercel's button works only with public
templates, and FocusReactive's packages need a GitHub token first (step 2). Step 3 connects your copy to Vercel instead.

## Step 2. A GitHub token, so Vercel can install the packages

Vercel installs the program from GitHub Packages, and GitHub asks for a token there even for public packages. Any GitHub account's token works.

1. On GitHub: your picture (top right) → **Settings** → **Developer settings** (at the bottom of the left menu) →
   **Personal access tokens** → **Tokens (classic)** → **Generate new token** → **Generate new token (classic)**.
2. **Note**: `content-engineer packages`. **Expiration**: one year (put a reminder in your calendar to renew it).
3. Tick only **read:packages**. Click **Generate token**.
4. Copy the token (it starts with `ghp_`). GitHub shows it only once; keep it in your password manager.
5. If your company's GitHub uses single sign-on: next to the token, click **Configure SSO** → **Authorize** for
   `focusreactive`.

Fine-grained tokens do not work with GitHub Packages; it must be a classic token.

## Step 3. The project on Vercel

1. Make three **random strings** (they protect your project): use your password manager's generator, 40 characters,
   letters and digits only. One for each: `CE_API_KEY`, `CE_SECRET`, `CRON_SECRET`.
   - `CE_API_KEY` is your **admin key**: you sign in with it, and programs (Claude, scripts) use it. Keep it.
   - `CE_SECRET` encrypts sign-ins. `CRON_SECRET` lets only Vercel start the weekly run. You won't type them again.
2. On [vercel.com](https://vercel.com): **Add New…** → **Project**. Connect GitHub if Vercel asks, and allow it to see
   the repository from step 1. Click **Import** next to it.
3. Open **Environment Variables** on that page and add four, name and value each:

   | Name | Value |
   |---|---|
   | `GH_PKG_TOKEN` | the GitHub token from step 2 |
   | `CE_API_KEY` | random string 1 |
   | `CE_SECRET` | random string 2 |
   | `CRON_SECRET` | random string 3 |

4. Click **Deploy** and wait for it to finish (a few minutes). Your project's address is shown on the project page,
   for example `https://content-engineer-yourname.vercel.app`. This page calls it **your app**.

The build fails with `401` or `404` from `npm.pkg.github.com`? The token is wrong, expired or lacks `read:packages`
(with the Slack bot or mcp-pro: or your account has no access to those yet; ask FocusReactive).

## Step 4. Storage for the data

The project keeps its weeks of data in Vercel Blob (file storage).

1. In your Vercel project: **Storage** → **Create** → **Blob** → name it (e.g. `content-engineer`) → access
   **Private** → **Create**, and connect it to this project (all environments). Vercel adds the variables it needs
   (such as `BLOB_STORE_ID`) itself.
2. Redeploy, so the project sees it: **Deployments** → the newest one → **⋯** → **Redeploy**.

**Every time you add or change a variable, redeploy like this.** Variables reach only new deployments.

## Step 5. The Google key (Search Console and GA4)

The project reads your Google data as a *service account*: a robot Google user with its own key. You create it once
and give it read access to your site, the way you would add a colleague.

**5.1 Create the service account and its key**

1. Open [console.cloud.google.com](https://console.cloud.google.com) with your Google account. At the top, pick a
   project or create one (**New project**, any name, e.g. `content-engineer`).
2. **APIs & Services** → **Library**: search and **Enable** both **Google Search Console API** and **Google
   Analytics Data API**.
3. **IAM & Admin** → **Service Accounts** → **Create service account**. Name: `content-engineer`. Click **Create
   and continue**, skip roles, **Done**.
4. Click the new account → **Keys** tab → **Add key** → **Create new key** → **JSON** → **Create**. A file
   downloads. It is the key: keep it safe, Google won't show it again.
5. Open the file in a text editor and find `"client_email"`: an address like
   `content-engineer@your-project.iam.gserviceaccount.com`. You need it below.

Google says key creation is not allowed? Your company's Google Cloud blocks keys
(`iam.disableServiceAccountKeyCreation`): ask its admin to allow it for this project.

**5.2 Give it access to your site**

1. [Search Console](https://search.google.com/search-console) → your property → **Settings** → **Users and
   permissions** → **Add user** → the `client_email` address → permission **Full** → **Add**. (Only an owner of the
   property can do this.)
2. *If you use GA4:* [Google Analytics](https://analytics.google.com) → **Admin** → **Access management** (under
   Property) → **+** → **Add users** → the same address → role **Viewer** → **Add**. While you are in Admin, open
   **Property settings** and note the **Property ID** (a number, not the `G-…` tag).

**5.3 Give the key to Vercel**

1. Vercel project → **Settings** → **Environment Variables** → name `GOOGLE_SERVICE_ACCOUNT_JSON`, value: the
   whole content of the JSON file (open it, select all, copy, paste). Mark it **Sensitive**. **Save**.
2. Redeploy (step 4.2). You can now delete the downloaded file, or keep it in your password manager.

## Step 6. Your site's settings

The project reads one settings file, `content-engineer.config.json`, from your repository. You can write it in the
browser.

1. In your GitHub repository, open `content-engineer.config.example.json` and copy its text.
2. Click **Add file** → **Create new file**, name it `content-engineer.config.json`, paste, and change:

   | Setting | What to put |
   |---|---|
   | `site` | your site's address, e.g. `https://www.example.com` |
   | `brand_regex` | your brand name as it appears in searches, lowercase, e.g. `example` (separate variants with `\|`) |
   | `page_types` | groups of pages by their address: `["blog", "^/blog/"]` puts every page under `/blog/` into "blog" |
   | `markets` | the countries you care about: `"name"` any label, `"countries"` two-letter codes, e.g. `["US", "GB"]` |
   | `sources.gsc.property` | your Search Console property exactly as Search Console shows it: `sc-domain:example.com` for a domain property, or `https://www.example.com/` for a URL-prefix one |
   | `sources.ga4` | *if you use GA4:* `"enabled": true`, `"property"`: the Property ID from step 5.2, `"hostnames"`: `["www.example.com"]` |

3. **Commit changes**. Vercel redeploys by itself.

A mistake in the file does not break anything: the next run stops with a list of what to fix.

## Step 7. The first week of data

The project collects one week (Monday to Sunday) every Monday at 06:00 UTC. Start the first one now:

1. Vercel project → **Settings** → **Cron Jobs** → next to `/api/cron/week` click **Run**.
2. A run takes 2 to 10 minutes. Open `https://<your app>/api/health`: when `lastRun` shows `"status":"done"`, the
   week is in.
3. `"failed"`? Sign in at `https://<your app>/login` with your admin key, then open `https://<your app>/api/runs`:
   the newest run's `error` says what to fix (usually step 5.2, Search Console access, or the property name in step 6).

## Step 8. Open the dashboard

Open `https://<your app>/dashboard/` and sign in with your admin key (`CE_API_KEY`). Every view is a link you can
share with people who may sign in (next step).

**Your project works.** Everything below adds more.

---

## Optional: your team signs in with Google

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

## Optional: Ahrefs (keywords, positions, backlinks)

Ahrefs is a paid SEO tool. Its API works from the **Lite** plan up, and every request spends **API units** from
your plan (at least 50 per request; a weekly run of a mid-size site spends thousands to tens of thousands).

1. Ahrefs → **Account settings** → **API keys** → create a key (you must be an owner or admin of the Ahrefs
   workspace). Copy it.
2. Vercel variable `AHREFS_API_KEY`, redeploy.
3. In `content-engineer.config.json`: `"ahrefs": { "enabled": true, "mode": "api", "target": "example.com" }`
   (your domain). Keep `"mode": "api"`.

## Optional: Otterly.AI (AI search visibility, AI agent visits)

Otterly.AI tracks how AI assistants (ChatGPT, Perplexity, Claude…) see your brand and which AI agents visit your
pages. The project reads your Otterly report with your own Otterly sign-in; no key to copy.

1. In `content-engineer.config.json`: `"otterly": { "enabled": true, "report_id": "<id>" }`. The report ID is the
   brand report's ID in Otterly (in the report page's address). Commit.
2. Open `https://<your app>/connect/otterly` (sign in with your admin key) → **Sign in to Otterly.AI** → sign in and
   allow access. The page then says **Connected**.
3. The sign-in may last a limited time (the page says how long); come back to this page and connect again before it
   runs out.

Otterly counts each request against your plan's monthly limit.

## Optional: Bing

1. [Bing Webmaster Tools](https://www.bing.com/webmasters) → your site → **Settings** (top right) → **API Access** →
   **API Key** → **Generate API Key**. Copy it.
2. Vercel variable `BING_API_KEY`, redeploy. In the settings file: `"bing": { "enabled": true, "site": "https://www.example.com/" }`.

## Optional: the Slack bot

A bot that answers questions about your data in Slack ("how is /blog/x/ doing?", "which pages lost traffic?"), with
charts, and posts when a week is in. It uses Claude through Vercel AI Gateway, billed to your Vercel team; no AI key
to set (your Vercel team needs a payment method). The plugin is a paid FocusReactive package: ask FocusReactive to
give your GitHub account access first (the token from step 2 must belong to that account).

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

## Optional: mcp-pro (more answers for AI assistants and the bot)

Paid plugin with ready conclusions: what to fix first, why pages dropped, AI citation dips. Ask FocusReactive to
give your GitHub account access first (the token from step 2 must belong to that account).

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

## Optional: your data in Claude, Cursor and other AI assistants

Add an MCP server (a "connector") in your assistant with the address `https://<your app>/api/mcp` and the header
`Authorization: Bearer <CE_API_KEY>`. If the assistant accepts only an address, use
`https://<your app>/api/mcp/k/<CE_API_KEY>`. Then ask it about your site's data.

## Optional: past weeks

The dashboard compares weeks, so history helps (the decay monitor needs 13 weeks). Past weeks are started with a
command in a terminal (macOS: the Terminal app), with your app's address and your admin key:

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

## Updates

New versions arrive by themselves as a pull request in your repository. Set it up once:

1. GitHub repository → **Settings** → **Secrets and variables** → **Dependabot** → **New repository secret**: name
   `GH_PKG_TOKEN`, value: the token from step 2.
2. **Settings** → **General** → **Pull Requests** → tick **Allow auto-merge** (available on private repositories
   with a paid GitHub plan; without it small updates merge at once).

Small fixes then install themselves; bigger changes wait for you to merge them. What happens in detail:
[docs/REFERENCE.md › Update](docs/REFERENCE.md#update).

## If something doesn't work

| You see | Fix |
|---|---|
| Vercel build: `401` / `404` from `npm.pkg.github.com` | Step 2: the token, its `read:packages`, SSO; for the Slack bot or mcp-pro, your access to them |
| `/api/health`: last run `failed`, "No Google key" | Step 5.3, then redeploy |
| Run error `has no access to sc-domain:…` | Step 5.2 (Search Console access), or the property name in step 6 (www, http, trailing `/`) |
| `/dashboard/`: "No dashboard yet" | No run has finished yet: step 7 |
| A source's columns are blank, "not collected" | Its key or connection is missing for that week; the dashboard says which |
| Slack: Request URL not verified | `SLACK_SIGNING_SECRET` set and redeployed? Then **Retry** |

Still stuck: [docs/REFERENCE.md](docs/REFERENCE.md#problems) has more, or ask FocusReactive.
