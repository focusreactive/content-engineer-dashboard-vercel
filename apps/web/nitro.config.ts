/**
 * Build and deploy settings. Nitro builds the Fastify server (server.ts) for Vercel and compiles the workflows
 * (`"use workflow"` / `"use step"`, module workflow/nitro), as in https://workflow-sdk.dev/docs/getting-started/fastify.
 */
import { cp } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { defineNitroConfig } from "nitro/config";

/** Packages whose files are read at run time, copied whole: the core (Python archive, data functions) and any
 * core plugin package listed with `workspacePlugin` in plugins.ts, e.g. "@focusreactive/content-engineer-mcp-pro*". */
const PACKAGES = ["@focusreactive/content-engineer-core*"];
/** This project's files read at run time: copied next to the server. */
const PROJECT_FILES = ["content-engineer.config.json", "dashboards", "plugins"];

export default defineNitroConfig({
  modules: ["workflow/nitro"],
  vercel: { entryFormat: "node", functions: { maxDuration: 800 } },
  routes: { "/**": { handler: "./server.ts", format: "node" } },
  traceDeps: PACKAGES,
  hooks: {
    async compiled(nitro) {
      for (const f of PROJECT_FILES) {
        if (existsSync(f)) await cp(f, join(nitro.options.output.serverDir, f), { recursive: true });
      }
    },
  },
});
