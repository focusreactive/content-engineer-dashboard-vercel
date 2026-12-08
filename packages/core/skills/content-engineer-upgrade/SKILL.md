---
name: content-engineer-upgrade
description: Update a content-engineer server project (Vercel or Docker) to a new @focusreactive/content-engineer-core version and fix the project's own plugins for its breaking changes. Use for a Renovate/Dependabot pull request that bumps @focusreactive/content-engineer-core, "update the core", "the build broke after the update", or a start error "plugin … is written for plugin API …".
---

# Upgrade @focusreactive/content-engineer-core in a server project

The project is a small repo: `package.json` (core and plugin packages), `plugins.ts` (the plugin list), the project's
own plugins (usually `plugins/`), `server.ts`, `nitro.config.ts`, `vercel.json`, `Dockerfile`. Only the project's own
files change here; the data (Blob store, or the Docker volume) is never touched by an upgrade.

Package manager: the one whose lock file is in the repo (`package-lock.json`: npm, `pnpm-lock.yaml`: pnpm). Below,
`npm install` / `npm run …` stand for either.

## 1. Versions

- New version: `node -p "require('@focusreactive/content-engineer-core/package.json').version"` after `npm install` (cannot run
  it, e.g. offline: go on with what is installed and say so in the hand-over).
- Old version: the one before the bump: the update pull request's or commit's title (Renovate / Dependabot write
  "x.y.z → a.b.c"), the diff of `package.json` and the lock file (`git diff origin/main -- package.json`; no remote:
  `git log -p -- package.json`). None of these: ask; never guess a version.

## 2. What broke

`npx content-engineer-upgrade --from <old>` (offline or no `node_modules/.bin`:
`node node_modules/@focusreactive/content-engineer-core/bin/content-engineer-upgrade.mjs --from <old>`) prints every breaking
release's note between the two versions, oldest first, and the installed core's PLUGIN_API.

- `NO BREAKING CHANGES`: go to step 5.
- `MISMATCH …` (exit 3): the installed core does not match its own notes: **stop** (below).

## 3. Find the project's own plugins

- `plugins.ts`: every entry. An import from a **package** (`@acme/…`, `@focusreactive/…`) is not yours: if a note
  affects it, bump that package to a version made for the new core (its changelog / README says which); never edit
  `node_modules`.
- Imports from a folder of this repo (`./plugins/<id>`) and `workspacePlugin("./plugins/<id>")` folders are the
  project's own: these are what you fix.
- In a plugin folder with `plugin.json`: the `core` range (Python core versions), `mcp` module (`register(api)`).

## 4. Apply the notes, one release at a time

For each note in order: run its **Who is affected** checks on the project's own plugins. Affected: do its **Steps**
exactly; keep the plugin's own behaviour. Not affected: say so and move on.

When a note sets `plugin_api: N`: set `api: N` on **every** own server plugin, also those the note does not affect
(no code change, only the number): a plugin with another number is stopped at start on purpose.

**Stop** when what you find does not fit the notes: a plugin does something a note did not foresee, or the
installed core contradicts a note. Check the latter before editing: what a note's Steps rely on must be in the
installed core's types (`node_modules/@focusreactive/content-engineer-core/dist/**/*.d.ts`, following the re-exports from
`index.d.ts`: the signatures and exports the Steps use). Stopping means: no edits, no branch, no commit; go to step 6 and hand over what you found, what you would
ask, and a recommendation (hold the update, or revert the bump if it already landed on the main branch). Reverting
is the person's decision.

A plugin **package** a note affects, with no version for the new core (nothing in its changelog / README; offline
you cannot check the registry: say so): change nothing in it; report it as a blocker. Removing it from `plugins.ts` until it is updated is
the person's decision.

## 5. Check

1. `npm install`, `npm run typecheck` (or `npx tsc --noEmit`), the project's tests, `npm run build`. All must pass. A
   check that cannot run here (no network, no toolchain) is not a pass: list it as "not run" in the hand-over; a
   project without tests: say so.
2. Each note's **Check** section.
3. Vercel: deploy a preview and request `GET /api/v1` with the API key: the list must include the plugins'
   functions. Do not start runs from a preview: it uses the same store as production. Docker: `docker compose build`
   must pass; do not restart the running container (that is the deploy, the person's step).

## 6. Hand over

After a stop: no commit, only the hand-over below. Otherwise commit on the update pull request's branch. The bump is on the main branch (no pull request): create
`core-<new>-upgrade` and commit there. Message: `core <old> → <new>: <what changed in our plugins>`. Tell the person, per note: affected or
not, what changed in which file, and any plugin package that still needs a newer version. Merge stays theirs.
