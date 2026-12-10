/**
 * Build and deploy settings. Nitro builds the Fastify server (server.ts) for Vercel and compiles the workflows
 * (`"use workflow"` / `"use step"`, module workflow/nitro), as in https://workflow-sdk.dev/docs/getting-started/fastify.
 */
import { cp, lstat, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { defineNitroConfig } from "nitro/config";

/** Core plugin packages listed with `workspacePlugin` in plugins.ts (read at run time, copied whole), e.g.
 * "@focusreactive/content-engineer-dashboard-mcp-pro*". */
const PLUGIN_PACKAGES: string[] = [];
/** This project's files read at run time: copied next to the server, in every function of the build. */
const PROJECT_FILES = ["content-engineer.config.json", "dashboards", "plugins"];
/** The core's code is bundled (its Sandbox client must be: unbundled, a dependency require()s an ES module);
 * only the files it reads at run time are copied: the Python archive and the data functions. */
const CORE = "@focusreactive/content-engineer-dashboard-core";
const CORE_FILES = ["package.json", "python", "vendor"];
const coreDir = dirname(createRequire(join(process.cwd(), "_.js")).resolve(`${CORE}/package.json`));

/** The server's folder and, on Vercel, every other function folder (`*.func`, e.g. the workflow's own function,
 * which the Vercel preset copies from the server before this hook runs). Symlinked functions share the server's. */
async function functionDirs(dir0: string): Promise<string[]> {
  const serverDir = resolve(dir0); // Nitro gives it with a trailing slash
  const out = [serverDir];
  const walk = async (dir: string): Promise<void> => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (p === serverDir || (await lstat(p)).isSymbolicLink() || !e.isDirectory()) continue;
      if (e.name.endsWith(".func")) out.push(p);
      else await walk(p);
    }
  };
  if (serverDir.endsWith(".func")) await walk(dirname(serverDir));
  return out;
}

export default defineNitroConfig({
  modules: ["workflow/nitro"],
  // Nitro's production bundler, named and installed (package.json) so a build never installs one by itself
  builder: "rolldown",
  vercel: { entryFormat: "node", functions: { maxDuration: 800 } },
  routes: { "/**": { handler: "./server.ts", format: "node" } },
  traceDeps: PLUGIN_PACKAGES,
  hooks: {
    // at the end of the build ("close"), after the Vercel preset has written every function folder
    compiled(nitro) {
      nitro.hooks.hookOnce("close", async () => {
        for (const dir of await functionDirs(nitro.options.output.serverDir)) {
          for (const f of PROJECT_FILES) if (existsSync(f)) await cp(f, join(dir, f), { recursive: true });
          for (const f of CORE_FILES) await cp(join(coreDir, f), join(dir, "node_modules", CORE, f), { recursive: true });
        }
      });
    },
  },
});
