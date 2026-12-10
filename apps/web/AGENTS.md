# Notes for AI agents

This repository is one website's content-engineer project: weekly analytics for the site's pages, deployed on Vercel.
The program itself comes from npm packages (`@focusreactive/content-engineer-dashboard-*` on GitHub Packages); this
repository holds only the site's settings and the thin server entry.

- **First-time setup** (the person asked you to set the project up, or `content-engineer.config.json` does not exist
  yet): follow [docs/AGENT-SETUP.md](docs/AGENT-SETUP.md) step by step.
- **Settings** live in `content-engineer.config.json` (see `content-engineer.config.example.json` and the README's
  settings table). Change them there, commit and push: Vercel deploys the push.
- **Keys** are Vercel environment variables, never files in this repository. Never print a key and never ask the
  person to paste one into the chat; put it into Vercel with `node scripts/agent-setup.mjs ask <name>` (the person
  pastes it into a file) and `node scripts/agent-setup.mjs env <VAR> <name> --scope <team>`, then redeploy. Rules for that are in docs/AGENT-SETUP.md ("Rules").
- **Running things** (a week, past weeks, a re-check): `POST <app>/api/runs` with the admin key; see docs/REFERENCE.md ("Use") and the README
  ("Optional: past weeks").
- **Don't edit** `package-lock.json` by hand or the packages' code; updates come through Dependabot pull requests.
- The person may know nothing about GitHub, Vercel or terminals: explain plainly, one step at a time, and ask before
  anything that costs money or changes their computer's settings.
