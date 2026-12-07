/**
 * This project's server plugins. Add a plugin's package (`pnpm add …`) and list it here, e.g.
 *
 *   import slack from "@focusreactive/content-engineer-slack/server";
 *   export const plugins: ServerPlugin[] = [slack()];
 *
 * A plugin of this project only can live in a folder of this repo (`./plugins/<id>`) and be imported the same way.
 */
import type { ServerPlugin } from "@content-engineer/core";

export const plugins: ServerPlugin[] = [];
