# Upgrade notes

One file per **breaking** release of `@focusreactive/content-engineer-dashboard-core`: `<version>.md` (e.g. `0.4.0.md`). A release is breaking
when a project's own code may stop working after the update:

- the server plugin interface changes (`ServerPlugin`, `PluginContext`, `PLUGIN_API`), or an export plugins use is
  renamed, removed or changes its meaning;
- the data functions change a name, an input or the shape of an answer (REST paths, MCP tools, `DataApi`);
- the Python core moves to a version whose plugin API (`plugin.json` `core` range, `register(api)`) breaks plugin
  folders;
- an env variable, route or `config.json` setting a project relies on is renamed or removed.

A release that only adds things needs no note. `npx content-engineer-upgrade --from <old version>` prints the notes
after `<old version>` up to the installed one; the skill `content-engineer-upgrade` (`skills/`) applies them to a
project's own plugins.

## Format

```markdown
---
version: 0.4.0
summary: One line: what breaks.
plugin_api: 2            # only when PLUGIN_API changes
python_core: ">=0.3,<0.4" # only when plugin folders need a new `core` range
---

## Who is affected

How to tell from a project's files, as checks an agent can run: e.g. "plugins that call `ctx.data.call(` with …",
`grep -rn "afterRun(run, ctx)" plugins/`. Say who is NOT affected too.

## What changed

The change and why, in a few lines.

## Steps

Numbered, each with the code before and after. Only edits to the project's own files (`plugins.ts`, `plugins/`,
`server.ts`, `nitro.config.ts`, `vercel.json`, `Dockerfile`, env); a plugin from a package is updated by bumping that package.

## Check

Commands that prove the update worked (typecheck, the plugin's tests, a request to a route), and what they print.
When `plugin_api` changes, include the server start (the skill's step 5.3): only it catches a plugin package still on
the old API, which a `grep` of the project's own files cannot see.
Quote glob patterns in commands (`--include='*.ts'`): zsh, the macOS shell, aborts on unquoted ones. Each must pass on correctly updated code and fail on old code: a `grep` for the old form must not also match the new
one (`afterRun(run,` — not `afterRun(run`, which matches `afterRun(runId`).
```

The sections are checked by `test/upgrades.test.ts`, so a release cannot ship a note an agent cannot follow.
