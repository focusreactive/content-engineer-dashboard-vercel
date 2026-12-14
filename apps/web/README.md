# Content Engineer Dashboard Project

Weekly analytics for every page of your website, on your own Vercel: a dashboard, a REST API, an MCP server for AI
assistants (Claude, Cursor) and, if you want it, a Slack bot. Data comes from Google Search Console (with Google AI
Overviews), Google Analytics 4 and, optionally, Ahrefs, Otterly.AI and Bing. A content decay monitor shows which pages
are losing traffic and why.

**This page takes you from nothing to a working project.** You don't need to know Vercel, GitHub or API keys: an
AI agent on your computer does the work with you; you only sign in and click a few things.

Already set up? Settings, optional parts, updates and problems: [docs/REFERENCE.md](docs/REFERENCE.md). How the parts fit together:
[the map](https://claude.ai/artifact/2LG7ZtVM8BcPkRkT8EEe6R) (FocusReactive team).

## What you need

| | What it is | Why |
|---|---|---|
| **GitHub account** | Where code lives. | Your project is a small repository in your account. Any GitHub account works; only the paid plugins (Slack bot, mcp-pro) need access from FocusReactive. |
| **Vercel account** | The hosting: runs the server, stores the data, starts the weekly run. | Your project runs in your own Vercel account. |
| **Google account** | The one that owns (or can manage) your site in Search Console and Google Analytics. | To give the project read access to your site's data. |
| *Optional:* Ahrefs, Otterly.AI, Bing Webmaster Tools, Slack | Your accounts there. | More data (keywords, AI visibility, Bing), and the Slack bot. |

**Keys.** Several steps give you a *key*: a long secret text that lets one program use a service in your name. Treat
every key like a password: paste it only where this page says, never into a chat or an email. If one leaks, delete
it where you made it and make a new one.

---

## Set it up with an AI agent

An *AI agent* is an AI app that can work on your computer: run programs, create files, open web pages for you. You
give it one message; it sets everything up, explains each step and asks you only for what needs you.

The setup has 6 steps. You act in 4 of them, the agent does the rest:

| # | Step | Who |
|---|---|---|
| 1 | Sign-ins and a few questions | **You:** sign in to GitHub and Vercel in the browser; tell the agent your site's address, a project name and the Vercel team |
| 2 | A GitHub token | **You:** create it on a page the agent opens and paste it into a file (meanwhile the agent makes your copy of the project) |
| 3 | The Vercel project | Agent; **you** save the admin key in your password manager |
| 4 | Google access | **You:** create a Google key, give it access in Search Console and Google Analytics |
| 5 | Build and start | Agent: your site's settings, the deployment and the first week of data, about 5 minutes |
| 6 | Signing in, and the dashboard | **You:** choose how to sign in (the admin key, or Google accounts: a few more clicks in Google Cloud), then open the dashboard |

After that the agent offers past weeks and the optional parts (Ahrefs, Otterly, Slack); you can skip them.

### 1. Send this message to an AI agent

Open an AI agent on your computer (Claude Code, Cursor, Codex or another one) and send it this message:

```text
Set up Content Engineer Dashboard for my website on Vercel. I'm new to this: explain each step simply, in English,
and wait for me whenever you need me.

Your instructions are here; read them first and follow them step by step:
https://raw.githubusercontent.com/focusreactive/content-engineer-dashboard-template/main/docs/AGENT-SETUP.md
Never ask me to paste a key or password into this chat.
```

The agent makes a folder for the project on your computer and tells you where it is.

### 2. Work through it together

- **The app asks before it runs a program.** Read what it wants to do and allow it. In Claude you can switch the mode
  under the message box to **Auto** so it asks less. In Codex, choose **Full access** in the permissions menu for this
  setup: the default mode blocks the internet access the setup needs.
- **You sign in** to GitHub, Vercel and Google in your browser when the agent shows you a link (sometimes with a
  short code to enter).
- **Keys never go into the chat.** When the agent needs a key from you, it opens an empty file in a text editor: you
  paste the key there, save, close the file and write "done". The agent puts it where it belongs.
- **Some clicks are yours:** in Google Cloud, Search Console and Google Analytics (to give the project read access),
  and in Slack if you add the bot. The agent tells you exactly where.
- **Save your admin key** in your password manager when the agent asks: you sign in to the dashboard with it (unless
  you choose Google sign-in), and programs use it.

The agent asks before anything that costs money. Stopped in the middle? Open the agent in the project's folder, paste
the same message and add: *We started already; continue from where we stopped.* Stuck? Tell the agent what you see.

Later, to change something (a setting, a new data source, the Slack bot), open your project's folder in the AI app
and ask in your own words.
