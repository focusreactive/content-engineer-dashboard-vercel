# Setting up a content-engineer project on Vercel: instructions for the AI agent

You are an AI agent (Claude Code, Cursor, Codex, …) with a terminal on the person's computer. The person asked you
to set up content-engineer for their website on Vercel. Assume they have never used a terminal, GitHub, Vercel or API
keys. Do every step you can yourself; ask them only for what needs them: signing in, clicks in a web page, choices.

Settings and the optional parts are described in docs/REFERENCE.md; use its words when you explain things.

## Rules

- **Keys never go through the chat.** Never ask the person to paste a key, token, password or key file into the chat,
  and never print one (no `cat`, `echo`, `type` or `--value <key>` on a command line). A key the person must give
  you goes into a file in the setup folder: `node scripts/agent-setup.mjs ask <name>` makes the empty file and opens
  it in a text editor (it also prints the file's path: if no editor window appears, tell the person to open that
  file themselves); tell them to paste, save, close and say "done"; then `check <name>`. The helper's other
  commands take keys from these files and never print them. (Before step 2 no key is needed.)
- **The setup folder** `~/.content-engineer-setup/` (only the person can read it) holds the keys during setup. It is
  never inside the repository. Step 12 deletes it.
- **Progress notes.** After each step, update `~/.content-engineer-setup/progress.md` with what is done and the
  non-secret answers (team, project name, project folder, app address, site, Search Console property, GA4 ID, what
  is still to do). If the person says you started already, read it first and continue from there; check what it says
  is done (`vercel env ls`, `git log`) rather than trusting it blindly.
- **Speak English** to the person, whatever language they write in, one step at a time, in plain words: what this step is for, what you did, what
  they must do now, with the exact link and the names of the buttons. Wait for them; don't rush past a step they
  have not confirmed.
- **Ask before** installing a program, changing a setting of this computer outside the project folder (git's global
  settings, an AI app's MCP settings), or anything that costs money (a paid Vercel plan, Ahrefs units, AI Gateway). Say what
  it costs.
- **Check, don't assume.** After each step run its check. When something fails, read the error, fix what you can,
  explain what the person must fix. Never skip a step silently; at the end say what is left undone.
- **When a page looks different.** Websites (Google Cloud, Search Console, Google Analytics, GitHub, Vercel, Slack)
  change their pages, so a link or a button named here may have moved or been renamed. If the person can't find
  what you describe, or sees something else, ask for a screenshot of the page (pasted into the chat; first make
  sure no key, token or password is visible on it). Check the service's official documentation for the current
  way, and lead them by what is on their screen, not by this text. Tell them at the end which step differed, so
  they can pass it on to FocusReactive.
- **Sign-ins wait.** `gh auth login` and `vercel login` print a one-time code and a link, then wait until the person
  confirms in the browser. Run them in the background (or with a long timeout), show the person the code and the
  link, then check with `gh auth status` / `npx -y vercel whoami`. If your shell can't run them, ask the person to run
  the command themselves (Claude Code: type `!` and the command in the prompt box; other apps: their terminal) and to
  tell you when it says they are signed in.
- **Short commands.** Your app may stop a command after about two minutes. Nothing here needs longer: start a run
  with `run` and check it with `wait` (call it again while it says "still running"); wait for a deployment with
  `vercel inspect … --wait --timeout 90s`, repeated. Keep the ids and addresses in the progress notes.
- **Windows.** The examples are for macOS/Linux shells. In Windows PowerShell: `curl.exe` instead of `curl`; one
  command per line instead of `&&`; `$HOME` for `~`. The `node scripts/agent-setup.mjs …` commands work the same
  everywhere and need no quotes.
- Things that are not secret (the site's address, the service account's email, IDs, team and project names) may be
  shown and written to files.

## 0. Programs and sign-ins

The README shows the person these steps as 1–10 (your step 0 is their step 1, …, your step 9 their step 10): use
their numbers when you talk to them ("step 6 of 10: Google access").

First tell the person in three lines what will happen: they sign in to GitHub, Vercel and Google
in the browser and click a few things there; you do the rest.

Check each program; install what is missing (ask first):

| Program | Check | macOS | Windows |
|---|---|---|---|
| git | `git --version` | `xcode-select --install` (a system window: they click **Install**) | `winget install --id Git.Git -e --accept-source-agreements --accept-package-agreements` |
| Node.js 20+ | `node --version` | `brew install node` if `brew` exists, else the installer from https://nodejs.org | `winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements` |
| GitHub CLI | `gh --version` | `brew install gh`, else https://cli.github.com | `winget install --id GitHub.cli -e --accept-source-agreements --accept-package-agreements` |
| Vercel CLI | `npx -y vercel --version` | comes with Node.js | comes with Node.js |

On Windows, an installer may show a window "Do you want to allow this app to make changes?": tell the person to click
**Yes**. A newly installed program is found only in a new terminal: if the check still fails, ask the person to
restart the AI app, open the same folder and say "continue" (your progress notes tell you where you were).

Sign-ins:

1. **GitHub.** `gh auth status`. Not signed in: `gh auth login --web --hostname github.com --git-protocol https`
   (it shows a code; the person opens https://github.com/login/device, enters it, clicks **Authorize**). No GitHub
   account: they sign up at https://github.com/signup first. Then `gh auth setup-git` (lets git push with this
   sign-in; it changes git's global settings: say so).
2. **Vercel.** `npx -y vercel whoami`. Not signed in: `npx -y vercel login` (it shows a link with a code; the person
   opens it and confirms). No Vercel account: https://vercel.com/signup with **Continue with GitHub**. An account
   made with an email address must be connected to GitHub, or Vercel blocks their pushes: on vercel.com, their picture
   (top right) → **Account Settings** → **Authentication** → connect **GitHub**.

## 1. Access, team and names

1. **The template** is public: `gh api repos/focusreactive/content-engineer-dashboard-template --jq .full_name`
   prints its name (if not, check the internet connection and `gh auth status`). The core package is public too; only
   the paid plugins (Slack bot, mcp-pro, step 11) need access from FocusReactive.
2. **The Vercel team.** `npx -y vercel teams ls --json` lists their teams with the plan. Ask which team the project
   belongs to (its `slug` is `<team>` below); with one team, use it.
3. **Names.** Ask for the website's address (`https://…`) and a name for the project (suggest `content-engineer`, or
   `content-engineer-<site>` when there will be several sites; lowercase letters, digits, dashes). It is `<name>`
   below; the app's address will be about `https://<name>.vercel.app`.

## 2. The person's copy of the project

The project goes into the folder the session was opened in, so that the person finds it there later.

```sh
gh repo create <owner>/<name> --private --template focusreactive/content-engineer-dashboard-template
git clone https://github.com/<owner>/<name>.git .
node scripts/agent-setup.mjs git-author
```

`<owner>`: their GitHub username (`gh api user --jq .login`), or their company's organization if they prefer. If the
folder is not empty (or the session has no folder of its own, e.g. the home folder), clone into a new subfolder
instead (`git clone … <name>`), work there. Either way, tell the person the project folder's full path: they open
the agent there later. If the clone comes out empty, wait ten seconds and clone again (GitHub copies the template
in the background).

From now on every command runs in the project's folder; read its `AGENTS.md`. `git-author` makes the commits you
push come from the person's GitHub account, for this repository only: Vercel blocks a deployment whose commit author
it can't match to a GitHub account.

## 3. A GitHub token for the packages

Vercel installs the program from GitHub Packages when it builds the project, and GitHub asks for a token there even
for public packages; any GitHub account's token works.

1. `node scripts/agent-setup.mjs ask github-token`.
2. Send the person to
   https://github.com/settings/tokens/new?scopes=read:packages&description=content-engineer%20packages
   (the form is filled in: the note, and only the box **read:packages** ticked). They set **Expiration** (a year is
   fine, with a reminder in their calendar to renew it), click **Generate token** at the bottom, copy the token (it
   starts with `ghp_`), paste it into the opened file, save, close.
3. `node scripts/agent-setup.mjs check github-token`, then `node scripts/agent-setup.mjs github-gate github-token`.
   It says what is wrong if anything is. "single sign-on": on https://github.com/settings/tokens, next to the token,
   **Configure SSO** → **Authorize** for focusreactive; then check again.

## 4. The Vercel project

```sh
npx -y vercel project create <name> --scope <team>
npx -y vercel link --yes --project <name> --scope <team>
```

Keys (you make three; the person types none of them):

```sh
node scripts/agent-setup.mjs random admin-key
node scripts/agent-setup.mjs random ce-secret
node scripts/agent-setup.mjs random cron-secret
node scripts/agent-setup.mjs env GH_PKG_TOKEN github-token --scope <team>
node scripts/agent-setup.mjs env CE_API_KEY admin-key --scope <team>
node scripts/agent-setup.mjs env CE_SECRET ce-secret --scope <team>
node scripts/agent-setup.mjs env CRON_SECRET cron-secret --scope <team>
```

`admin-key` is the person's **admin key**: they sign in to the dashboard with it, and programs use it. Run
`node scripts/agent-setup.mjs open admin-key` and ask them to save it in their password manager (or another safe
place) as "content-engineer admin key", then close the file. Don't go on until they confirm.

Storage, private, connected to the project (it adds its own variables, such as `BLOB_STORE_ID`):

```sh
npx -y vercel blob create-store <name> --access private --yes --environment production --scope <team>
```

Connect the repository so every push deploys:

```sh
npx -y vercel git connect --yes --scope <team>
```

"Failed to connect … Make sure … you have access to the repository": Vercel's GitHub app can't see the repository
yet. The person opens https://github.com/apps/vercel/installations/new, picks the account or organization that owns
the repository, chooses **All repositories** or selects this one, clicks **Install** (or **Save**). Then run the
command again.

Check: `npx -y vercel env ls production --scope <team>` lists `GH_PKG_TOKEN`, `CE_API_KEY`, `CE_SECRET`,
`CRON_SECRET`, and `BLOB_STORE_ID` or `BLOB_READ_WRITE_TOKEN`.

## 5. The Google key

The project reads Search Console and Google Analytics as a Google *service account*: a robot user with its own key
file. Ask which Google account owns the site in Search Console; they use it in the browser for this step.

**If `gcloud` is already installed** (`gcloud --version`) and they agree: `gcloud auth login` (browser), then:

```sh
gcloud projects list                         # ask: an existing project, or create one:
gcloud projects create <project-id>          # 6-30 characters: lowercase letters, digits, dashes; unique worldwide
P=<project-id>
gcloud services enable searchconsole.googleapis.com analyticsdata.googleapis.com --project $P
gcloud iam service-accounts create content-engineer --display-name content-engineer --project $P
gcloud iam service-accounts keys create ~/.content-engineer-setup/google-key.json \
  --iam-account content-engineer@$P.iam.gserviceaccount.com --project $P
```

**Otherwise the person does it in the browser** (don't install gcloud just for this). Lead them, one click at a time:

1. https://console.cloud.google.com/projectcreate: **Project name** `content-engineer` → **Create**. Make sure the new
   project is selected in the project menu at the top of the page.
2. https://console.cloud.google.com/apis/library/searchconsole.googleapis.com → **Enable**; then
   https://console.cloud.google.com/apis/library/analyticsdata.googleapis.com → **Enable**.
3. https://console.cloud.google.com/iam-admin/serviceaccounts → **+ Create service account** → name
   `content-engineer` → **Create and continue** → **Done** (no roles needed).
4. Click the new account's email → **Keys** tab → **Add key** → **Create new key** → **JSON** → **Create**. A file
   downloads (named like `content-engineer-123456-abcdef123456.json`).
5. When they say it has downloaded, find it (`ls -t ~/Downloads/*.json | head -3`; on Windows
   `Get-ChildItem $HOME\Downloads\*.json | Sort-Object LastWriteTime -Descending | Select-Object -First 3`), say its
   name back, and move it: `mv <file> ~/.content-engineer-setup/google-key.json` (Windows: `Move-Item <file>
$HOME\.content-engineer-setup\google-key.json`).

"Service account key creation is disabled": a policy of their company's Google organization
(`iam.disableServiceAccountKeyCreation`, on by default for organizations created since May 2024). Their Google Cloud
admin can turn it off for this one project (**Organization policies** → the constraint → **Manage policy** →
**Override parent's policy** → Enforcement **Off**; or `gcloud resource-manager org-policies disable-enforce
iam.disableServiceAccountKeyCreation --project=<project-id>`).

Then:

```sh
node scripts/agent-setup.mjs google-email
node scripts/agent-setup.mjs env GOOGLE_SERVICE_ACCOUNT_JSON google-key --scope <team>
```

The first prints the robot's email (not secret). The person gives it access, signed in as an owner of the site:

- **Search Console:** https://search.google.com/search-console/users → the site in the menu at the top → **Add
  user** → the email → Permission **Full** → **Add**.
- **Google Analytics 4** (if they use it): https://analytics.google.com → **Admin** (gear, bottom left) → under
  *Property*, **Property access management** → **+** → **Add users** → the email → role **Viewer** → **Add**. Then
  in **Property details** copy the **Property ID** (a number) and tell you; it is not secret.

Also ask how the site looks in Search Console's property menu: `example.com` (a *Domain* property) → write
`sc-domain:example.com`; `https://www.example.com/` (a *URL prefix* property) → write it exactly so.

## 6. The site's settings

Write `content-engineer.config.json` from `content-engineer.config.example.json` (docs/REFERENCE.md, "Settings"
explains each field). Fill in what you know and ask for the rest in plain words:

- `site`; `brand_regex`: the brand's names as people type them in Google, lowercase, `|` between variants;
- `markets`: a name and the countries that matter (two-letter codes, e.g. `["US", "GB"]`; ask "which countries are
  your customers in?");
- `page_types`: read the site's sitemap (`curl -sL <site>/sitemap.xml`; Windows `curl.exe -sL …`; follow sitemap indexes; `robots.txt` says
  where it is) and propose groups by address prefix (`["blog", "^/blog/"]`, `["docs", "^/docs/"]`, …); show the
  person the groups with a few example pages each and let them confirm or rename;
- `sources.gsc.property`; `sources.ga4`: `"enabled": true`, `"property": "properties/<the Property ID>"` (e.g.
  `"properties/123456789"`), `"hostnames": ["www.example.com"]`,
  or `"enabled": false` without GA4.

Keep Ahrefs, Otterly and Bing off for now (`"enabled": false`; step 11). Commit and push; the push starts the first
deployment:

```sh
git add content-engineer.config.json
git commit -m "Settings for <site>"
git push
```

## 7. Deploy

`npx -y vercel ls <name> --scope <team>` shows the deployment (its address is `<deployment url>` below). A build
takes a few minutes; wait with `npx -y vercel inspect <deployment url> --wait --timeout 90s --scope <team>` and
repeat while it times out. None started within a minute: `npx -y vercel deploy --prod --yes --no-wait --scope <team>`.

Failed: `npx -y vercel inspect <deployment url> --logs --scope <team>`; look for the first error.
- `401`/`403`/`404` from `npm.pkg.github.com`: the GitHub token (step 3).
- *Blocked*, or "couldn't find a Git account for the commit author": the commit's author is not the person's
  GitHub account, or their Vercel account is not connected to GitHub (step 0). Fix that, run `git-author` again,
  then `git commit --amend --reset-author --no-edit` and `git push --force-with-lease`. (`vercel redeploy
  <deployment url> --approve-commit-author` also unblocks it, but may add a paid team seat: ask first.)

The app's address `<app>`: the first `https://….vercel.app` under **Aliases** in
`npx -y vercel inspect <deployment url> --scope <team>` (Vercel shortens long project names, so it may not be
`https://<name>.vercel.app`). Note it in the progress notes. Check: `curl -s <app>/api/health` (Windows:
`curl.exe -s …`) answers with `"ok":true`.

## 8. The first week

```sh
node scripts/agent-setup.mjs run <app> week
node scripts/agent-setup.mjs wait <app> <run id>
```

`run` starts it and prints the run's id (note it in the progress notes). A week takes 2–10 minutes: call `wait`
again while it says "still running". Then:

- `done`: go on.
- `failed`, the error says the robot has no access (Search Console or Google Analytics): the person adds the robot's
  email as in step 5 (it works a minute later), or the property in the settings is not exactly the one there. Run
  again; no redeploy needed.
- "No Google key": `GOOGLE_SERVICE_ACCOUNT_JSON` is missing.
- Anything else: the `error` and `lastLog` lines say what. A settings problem (`run` answers 400 with `problems`): fix the
  file, push, wait for the deployment, run again.

After any variable change, redeploy (variables reach new deployments only):
`npx -y vercel redeploy <deployment url> --environment production --no-wait --scope <team>`, then wait for the new
deployment as in step 7.

## 9. Signing in, and the dashboard

Ask the person how they (and their colleagues) want to sign in to the dashboard; they can change it later:

- **Admin key** (ready now): the key they saved in step 4. Good for one person.
- **Google accounts**: they and the people they name sign in with Google; the admin key stays for programs (API,
  MCP). About five minutes of clicks in Google Cloud.

**Admin key:** go on below.

**Google accounts:** in the same Google Cloud project as the key of step 5.

1. The person opens https://console.cloud.google.com/auth/overview (top bar: that project). The first time it asks
   to **Get started**: app name (e.g. `Content dashboard`), support email (theirs), **Audience**: **Internal** if
   everyone who will sign in is in their company's Google Workspace, else **External** (never *Personal*); contact
   email; agree; **Create**. External needs no publishing or test users for sign-in with name and email only.
2. https://console.cloud.google.com/auth/clients → **Create client** → **Application type: Web application** → name
   `content-engineer` → **Authorized redirect URIs** → **Add URI** → `<app>/login/google/callback` → **Create**.
   Before they click **Create**: `node scripts/agent-setup.mjs ask google-client-id` and `ask google-client-secret`;
   they copy the **Client ID** and the **Client secret** from the window that opens (the secret is shown only
   there; later: the client → **Add secret**) into the two files, save, close.
3. Ask who may sign in: company domains (`example.com` lets in every account of that domain) and single addresses,
   comma-separated, their own included. Write it to `~/.content-engineer-setup/access.txt` (not secret).
4. ```sh
   node scripts/agent-setup.mjs env GOOGLE_CLIENT_ID google-client-id --scope <team>
   node scripts/agent-setup.mjs env GOOGLE_CLIENT_SECRET google-client-secret --scope <team>
   node scripts/agent-setup.mjs env CE_ACCESS access --plain --scope <team>
   ```
   Redeploy and wait (step 8, "After any variable change").

Then the person opens `<app>/dashboard/` and signs in: with the admin key, or **Sign in with Google** (Google may
take a few minutes to accept a new client; "redirect_uri_mismatch": the URI in step 2 differs from `<app>`, fix it
in the client). Explain in two sentences what they see (every page with its clicks and impressions, the trends; the
decay list once enough weeks are collected). Ask them to tell you if anything looks wrong.

Switching later (in this project's folder, any time): to Google, the steps above; back to the admin key only,
`npx -y vercel env rm GOOGLE_CLIENT_ID production --yes --scope <team>` (and `GOOGLE_CLIENT_SECRET`), redeploy.

## 10. History (recommended)

The dashboard compares weeks, and the decay monitor needs 13. Offer to collect past weeks: Search Console keeps 16
months, and with Google only it's free (with Ahrefs on, every week spends Ahrefs units: ask first).

```sh
node scripts/agent-setup.mjs run <app> history
node scripts/agent-setup.mjs wait <app> <run id>
```

This collects the last 52 weeks (add a number for another count, up to 69), newest first, in short runs: each run
fetches a few weeks and starts the next, until all are stored; a last run rebuilds the history. The dashboard
fills as it goes. `wait` follows the runs; when it says "Still running", call it again with the id it prints. It is
Google (and Bing) only, so free; Ahrefs and Otterly for past weeks are a separate decision (ask first, they spend
units). If a run fails, run `history` again: it goes on from the weeks already stored.

## 11. Optional parts

Offer each in one line, with what it gives and what it costs; do the ones the person wants. After a variable change,
redeploy (step 8). `ask`, `env`, `open` below are `node scripts/agent-setup.mjs …` with `--scope <team>` for `env`.

- **Google sign-in**, if they chose the admin key in step 9 and want it now: step 9.
- **Ahrefs** (keywords, positions, backlinks; paid API units: say so). Key: Ahrefs → **Account settings** → **API
  keys** (the account's owner or admin) → `ask ahrefs-key` → `env AHREFS_API_KEY ahrefs-key`. Settings:
  `"ahrefs": {"enabled": true, "mode": "api", "target": "<domain>"}`.
- **Otterly.AI** (visibility in AI answers). Settings: `"otterly": {"enabled": true, "report_id": "<the brand
  report's ID: the long code in the report's address in Otterly>"}`; push; the person opens `<app>/connect/otterly`,
  signs in with the admin key, clicks **Sign in to Otterly.AI**.
- **Bing.** https://www.bing.com/webmasters → **Settings** → **API access** → **Generate API Key** → `ask bing-key` →
  `env BING_API_KEY bing-key`; settings `"bing": {"enabled": true, "site": "<site>/"}`.
- **Slack bot** (questions about the data in Slack; uses Vercel AI Gateway, billed to the Vercel team, which needs a
  payment method). A paid FocusReactive plugin: the GitHub account of the token in step 3 needs access from
  FocusReactive first (check: the build of the next push finds the package). Add `"@focusreactive/content-engineer-dashboard-slack": "^0.5.3"` to `dependencies` in `package.json`; in
  `plugins.ts`, `import slack from "@focusreactive/content-engineer-dashboard-slack/server";` and add `slack()` to the list;
  push, wait for the deployment. Write the manifest from docs/REFERENCE.md ("The Slack bot") with
  `request_url: <app>/api/plugins/slack/events` to `~/.content-engineer-setup/slack-manifest.yml` and copy it to the
  clipboard (macOS `pbcopy < <file>`; Windows `Get-Content <file> -Raw | Set-Clipboard`). The person:
  https://api.slack.com/apps?new_app=1 → **From a manifest** → the workspace → paste over what is there → **Next** →
  **Create** → **Install to Workspace** → **Allow**. Then **OAuth & Permissions** → **Bot User OAuth Token**
  (`xoxb-…`) → `ask slack-bot-token`; **Basic Information** → **Signing Secret** → **Show** →
  `ask slack-signing-secret`. `env SLACK_BOT_TOKEN slack-bot-token`, `env SLACK_SIGNING_SECRET slack-signing-secret`,
  redeploy, wait. Then in the Slack app's settings: **Event Subscriptions** → next to the Request URL **Retry** →
  **Verified** → **Save Changes** if shown. In a Slack channel: `/invite @content-stats`, then ask it something.
  Weekly notes in a channel: the channel's ID (channel name → bottom of the details window) in
  `"plugins": {"slack": {"notify_channel": "<id>"}}`.
- **mcp-pro** (paid FocusReactive plugin; needs access from FocusReactive, like the Slack bot): as in docs/REFERENCE.md
  section "mcp-pro".
- **The data in the person's AI app** (changes the app's settings: ask). Claude Code:
  `node scripts/agent-setup.mjs mcp-claude <app>` (needs the `claude` command; without it, show the person the
  docs/REFERENCE.md section "Your data in Claude, Cursor and other AI assistants" and help them follow it). Cursor (`~/.cursor/mcp.json`) and Codex (`~/.codex/config.toml`):
  write the entry with the address `<app>/api/mcp` and a placeholder for the key, open the file for the person and
  let them put the admin key in place of the placeholder (`"headers": {"Authorization": "Bearer <admin key>"}`;
  Codex: `http_headers = { "Authorization" = "Bearer <admin key>" }` under `[mcp_servers.content-engineer]`).
- **Automatic updates** (recommended): `node scripts/agent-setup.mjs gh-secret GH_PKG_TOKEN github-token` (the
  token for Dependabot), and `gh api -X PATCH "repos/{owner}/{repo}" -F allow_auto_merge=true` (may fail for
  private repositories on GitHub Free: then the person merges Dependabot's pull requests by hand).

## 12. Finish

1. Ask the person to confirm once more that the admin key is saved. Then `node scripts/agent-setup.mjs cleanup`
   (the keys are in Vercel now; the Google key file was moved out of Downloads into the setup folder, so no copy is
   left behind).
2. Sum up in a few lines: the app's and the dashboard's address; how to sign in (admin key or Google, who may); what is collected and when (every
   Monday 06:00 UTC, automatically); what is on and off; what is left for them (renewing the GitHub token before it
   expires; Otterly's sign-in now and then, if Otterly is on).
3. Tell them: to change anything later, open this project's folder in their AI app and ask; `AGENTS.md` here tells
   the agent how.
