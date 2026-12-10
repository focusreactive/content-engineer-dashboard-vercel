/**
 * This project's server plugins. Add a plugin's package (`pnpm add …`) and list it here, e.g.
 *
 *   import slack from "@focusreactive/content-engineer-dashboard-slack/server";
 *   export const plugins: ServerPlugin[] = [slack()];
 *
 * A plugin of this project only can live in a folder of this repo (`./plugins/<id>`) and be imported the same way.
 *
 * The core's own plugins (a folder with plugin.json: Python collection / analysis, `mcp` data functions) are listed
 * with `workspacePlugin`; each run gets the folder, and the data functions load its `mcp` module:
 *
 *   workspacePlugin("@focusreactive/content-engineer-dashboard-mcp-pro")   // a package
 *   workspacePlugin("./plugins/our-cms")                        // a folder of this repo
 *
 * Their files are read at run time, so a package must be in `PACKAGES` of nitro.config.ts (copied whole into the
 * server); `./plugins` is already copied.
 */
import type { ServerPlugin } from "@focusreactive/content-engineer-dashboard-core";

export const plugins: ServerPlugin[] = [];
