---
name: content-engineer-upgrade
description: Update a content-engineer server project (Vercel or Docker) to a new @focusreactive/content-engineer-dashboard-core version and fix the project's own plugins for its breaking changes. Use for a Renovate/Dependabot pull request that bumps @focusreactive/content-engineer-dashboard-core, "update the core", "the build broke after the update", or a start error "plugin … is written for plugin API …".
---

# Upgrade @focusreactive/content-engineer-dashboard-core in a server project

The project is a small repo: `package.json` (core and plugin packages), `plugins.ts` (the plugin list), the project's
own plugins (usually `plugins/`), `server.ts`, `nitro.config.ts`, `vercel.json`, `Dockerfile`. Only the project's own
files change here; the data (Blob store, or the Docker volume) is never touched by an upgrade.

Package manager: the one whose lock file is in the repo (`package-lock.json`: npm, `pnpm-lock.yaml`: pnpm). Below,
`npm install` / `npm run …` stand for either.

## 1. Versions

- New version: `node -p "require('@focusreactive/content-engineer-dashboard-core/package.json').version"` after `npm install` (cannot run
  it, e.g. offline: go on with what is installed and say so in the hand-over).
- Old version: the one before the bump: the update pull request's or commit's title (Renovate / Dependabot write
  "x.y.z → a.b.c"), the diff of `package.json` and the lock file (`git diff origin/main -- package.json`; no remote,
  or the bump already on the main branch: `git log -p -- package.json`). None of these: ask; never guess a version.
- `npm install` can also fail because a plugin **package** declares the old core in its `peerDependencies` (npm then
  looks for that version and prints `ERESOLVE` or `E404 … content-engineer-dashboard-core@^<old>`). That is not a problem of
  this project's code: it is the package blocker of step 4. Go on with what is installed; on a fresh clone with no
  `node_modules`, install with `npm install --legacy-peer-deps` (for checking only: do not commit a lock file
  changed by it).

## 2. What broke

`npx content-engineer-upgrade --from <old>` (offline or no `node_modules/.bin`:
`node node_modules/@focusreactive/content-engineer-dashboard-core/bin/content-engineer-upgrade.mjs --from <old>`) prints every breaking
release's note between the two versions, oldest first, and the installed core's PLUGIN_API.

- `NO BREAKING CHANGES`: go to step 5.
- `MISMATCH …` (exit 3): the installed core does not match its own notes: **stop** (below).

## 3. Find the project's own plugins

- `plugins.ts`: every entry. An import from a **package** (`@acme/…`, `@focusreactive/…`) is not yours. A note's
  checks cover only the project's own files, so read the package's code in `node_modules/<package>/` too (its `api`
  and what the note changes) to know whether it is affected. If a note affects it, bump that package to a version made for the new core; never edit `node_modules`. Which version fits:
  its `peerDependencies` on `@focusreactive/content-engineer-dashboard-core` and its `api` (read
  `node_modules/<package>/`), its changelog / README, and the registry (`npm view <package> versions` and
  `npm view <package>@<version> peerDependencies`; offline: say so).
- Imports from a folder of this repo (`./plugins/<id>`) are the project's own **server plugins**: these are what you
  fix, and they carry `api`.
- `workspacePlugin("./plugins/<id>")` folders (with `plugin.json`) are **core plugins** for the Python core: they have
  no `api`. Their `core` range is a range of **Python core** versions (not of this npm package): the Python core in
  the package is `node -p "require('./node_modules/@focusreactive/content-engineer-dashboard-core/python/core.json').version"`. A note with
  `python_core:` says when that range must change; otherwise leave them alone.

## 4. Apply the notes, one release at a time

For each note in order: run its **Who is affected** checks on the project's own plugins. Affected: do its **Steps**
exactly; keep the plugin's own behaviour. Not affected: say so and move on.

When a note sets `plugin_api: N`: set `api: N` on **every** own server plugin, also those the note does not affect
(no code change, only the number): a plugin with another number is stopped at start on purpose.

**Stop** when what you find does not fit the notes: a plugin does something a note did not foresee, or the
installed core contradicts a note. Check the latter before editing: what a note's Steps rely on must be in the
installed core's types (`node_modules/@focusreactive/content-engineer-dashboard-core/dist/**/*.d.ts`, following the re-exports from
`index.d.ts`: the signatures and exports the Steps use). Stopping means: no edits, no branch, no commit; go to step 6 and hand over what you found, what you would
ask, and a recommendation (hold the update, or revert the bump if it already landed on the main branch). Reverting
is the person's decision.

A plugin **package** a note affects, with no version for the new core: change nothing in it, and do not remove it
from `plugins.ts` (the person's decision). This is a **blocker, not a stop**: still fix the project's own plugins and
commit them (step 6), so the work is ready, and recommend holding the update (do not merge) until the package has
a version for the new core, or removing the package. The server refuses to start while it is listed, so checks
that need a start or a build fail for that reason alone: report them as "blocked by <package>", not as failures of
your changes. Say in the hand-over that every install from the lock file fails for the same reason (`npm ci` in CI,
the Dockerfile, the Vercel build), so the branch cannot be deployed until then.

## 5. Check

1. `npm install`, `npm run typecheck` (or `npx tsc --noEmit`), the project's tests, `npm run build`. All must pass
   (except what a package blocker blocks, step 4). A check that cannot run here (no network, no toolchain) is not a
   pass: list it as "not run" in the hand-over; a project without tests: say so.
2. Each note's **Check** section.
3. The server starts with every plugin (this is where a plugin, own or from a package, on another `api` shows up):
   after `npm run build`, run it on this computer without touching any real data:

   ```sh
   CE_HOST=node CE_SCHEDULE=off CE_DATA_DIR="$(mktemp -d)" PORT=3999 node .output/server/index.mjs
   ```

   (A plain `npm run build` on this computer builds for Node, whatever the project deploys to.) It must print
   `Listening`; stop it then. `plugin <id> is written for plugin API …` names a plugin still to update. The start
   stops at the first such plugin: with a package blocker, check your own plugins by starting a temporary copy of
   the project (`git worktree add` or a copy in `mktemp -d`) without the package in its `plugins.ts`; never change
   the real `plugins.ts` for this.
   A build can leave files the project ignores (`.output`, `.nitro`, `.swc`): never commit them.
4. By where it runs (a project can have both): Vercel (`vercel.json`): deploy a preview and request `GET /api/v1` with the API key: the list must include the plugins'
   functions. Do not start runs from a preview: it uses the same store as production. Docker (`Dockerfile`):
   `docker compose build` must pass (it needs a `.env`; copy `.env.example` for the build); do not restart the running container (that is the deploy, the person's step).

## 6. Hand over

After a stop: no commit, only the hand-over below. Otherwise commit on the update pull request's branch; the bump
is on the main branch (no pull request): create `core-<new>-upgrade` and commit there. Message:
`core <old> → <new>: <what changed in our plugins>`; a blocker goes in the message's body (`Blocked by <package>:
…`). Tell the person, per note: affected or not, what changed in which file, each check with its result, and any
plugin package that still needs a newer version, with your recommendation (merge, or hold until …). Merge stays
theirs.
