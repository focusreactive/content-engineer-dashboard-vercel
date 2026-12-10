# Releasing @focusreactive/content-engineer-dashboard-core

Projects update the core by bumping one npm version (Renovate/Dependabot opens the pull request). Their own plugins
live in their repos and must keep working, or be fixed by their agent with the skill `content-engineer-upgrade`,
which ships in the package. So every release answers one question first: **can a project's own code break?**

## Is it breaking?

Breaking (needs an upgrade note):

- `ServerPlugin`, `PluginContext`, `PluginRoute` or any export plugins import changes shape or meaning;
- a data function (REST path, MCP tool, `DataApi`) changes its name, an input or the shape of its answer;
- the packed Python core moves to a version that breaks core plugin folders (`plugin.json` `core` range,
  `register(api)` of the MCP plugin API);
- an env variable, route, `config.json` setting or `nitro.config.ts` / `server.ts` / `vercel.json` entry a project relies on is
  renamed or removed.

Not breaking: additions (a new function, an optional field, a new route), fixes, a Python core update within the
same plugin API. While the version is 0.x, a breaking release raises the minor version (0.3.4 → 0.4.0), anything else
the patch.

## Cooldown: when projects get a release

Decided 2026-12-09. Dependabot waits before it offers a new version (its default: 3 days for every version; set per
repository in `.github/dependabot.yml`, key `cooldown`, 1–90 days; it never delays security updates).

- **FocusReactive's project** (content-marketing-api): no wait for `@focusreactive/*` (`cooldown: exclude`). It gets
  every release the next morning (Dependabot checks at 05:00 UTC) and is where a bad release shows first.
- **Client projects** (the template, `scripts/export-template.mjs`): patch 1 day (merges itself, so a bad patch seen
  on our project can be replaced before clients get it), minor 3 days (breaking while 0.x; waits for a person anyway;
  time to try the upgrade note on our project), major 7 days. A client gets a patch one to two days after release.

To change it: edit `cooldown` in the template export and in content-marketing-api, then this section.

## Steps

1. **Python core**: tag the release in content-engineer-dashboard first, then
   `pnpm --filter @focusreactive/content-engineer-dashboard-core pack:core ../content-engineer-dashboard <tag>`; a release never ships a core
   packed from an untagged commit.
2. **Breaking only**:
   - write `packages/core/upgrades/<version>.md` (format: `packages/core/upgrades/README.md`): who is affected as
     checks an agent can run, what changed, steps with code before and after, how to check;
   - if the server plugin interface changed, raise `PLUGIN_API` (`packages/core/src/plugins.ts`) and set
     `plugin_api:` in the note;
   - try the note: a project with an own plugin that the change breaks, the bumped core, and an agent that has only
     the skill (`packages/core/skills/content-engineer-upgrade/SKILL.md`) and the note. It must end with a working
     plugin without asking you what you meant. Fix the note until it does.
3. `packages/core/CHANGELOG.md`: move "Unreleased" under the version; a breaking release starts with **Breaking** and
   names its note.
4. Version in `packages/core/package.json`; `pnpm test`, `pnpm typecheck`, `pnpm build`,
   `pnpm --filter @focusreactive/content-engineer-dashboard-core check:release core-v<version>` (tag = version, core packed from
   a tag, changelog section, the note of a breaking release).
5. Deploy to the test project, run a week (or analyze) and call the REST API and the MCP once.
6. Commit, push, tag `core-v<version>` and push the tag: CI (`.github/workflows/release-core.yml`) runs the same
   checks and publishes to GitHub Packages with the workflow's own `GITHUB_TOKEN` (no stored secret). The
   package is linked to this repository and starts private: people and repositories with access to this repository
   can install it. Making it public is a package setting (package admins; the organization must allow public packages).
7. Plugin packages we own (Slack, mcp-pro): if the note affects them, release a version made for the new core at the
   same time and say so in the note's Steps ("bump @focusreactive/content-engineer-dashboard-slack to ≥ 0.5.0").
8. Template: `node scripts/export-template.mjs <clone of focusreactive/content-engineer-dashboard-template> <version>` when
   `apps/web` changed (or for a minor release); commit there. Projects made from it get later versions from Renovate.
