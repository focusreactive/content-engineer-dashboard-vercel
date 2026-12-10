# @focusreactive/content-engineer-dashboard-core

The core of a content-engineer project: weekly content analytics per page of a site (Search Console, GA4, Bing,
Ahrefs, Otterly), a content decay monitor, a dashboard, a REST API and an MCP server, running on Vercel (or Docker).
The Python core (collection and analysis) is packed inside; on Vercel it runs in a Vercel Sandbox every week.

Start from the project template, not from this package: `focusreactive/content-engineer-dashboard-template` (Deploy with
Vercel). The template installs this package and keeps it up to date with Dependabot.

## Install

The package is on GitHub Packages, which asks for a token on every install. In the project's `.npmrc`:

```
@focusreactive:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GH_PKG_TOKEN}
```

`GH_PKG_TOKEN`: a GitHub personal access token (classic) with `read:packages` (fine-grained tokens do not work with
GitHub Packages). On Vercel, set it as an environment variable.

## Update

Bump the version (Dependabot opens the pull request in projects made from the template). A release that may break a
project's own plugins is a minor release while the version is 0.x and ships upgrade notes:
`npx content-engineer-upgrade --from <old version>` lists them; the skill `content-engineer-upgrade` applies them.
Changes: `CHANGELOG.md`.

## Licence

FSL-1.1-ALv2 (`LICENSE.md`): free to use, not to build a competing product; each version becomes Apache 2.0 two
years after its release.
