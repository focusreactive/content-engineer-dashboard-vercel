/**
 * Build and deploy settings. Nitro builds the Fastify server (server.ts) for Vercel and compiles the workflows
 * (`"use workflow"` / `"use step"`, module workflow/nitro), as in https://workflow-sdk.dev/docs/getting-started/fastify.
 */
import { cp, lstat, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { defineNitroConfig } from "nitro/config";

/** Packages whose files are read at run time, copied whole: the core (Python archive, data functions) and any
 * core plugin package listed with `workspacePlugin` in plugins.ts, e.g. "@focusreactive/content-engineer-mcp-pro*". */
const PACKAGES = ["@focusreactive/content-engineer-core*"];
/** This project's files read at run time: copied next to the server, in every function of the build. */
const PROJECT_FILES = ["content-engineer.config.json", "dashboards", "plugins"];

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
  vercel: { entryFormat: "node", functions: { maxDuration: 800 } },
  routes: { "/**": { handler: "./server.ts", format: "node" } },
  traceDeps: PACKAGES,
  hooks: {
    // at the end of the build ("close"), after the Vercel preset has written every function folder
    compiled(nitro) {
      nitro.hooks.hookOnce("close", async () => {
        for (const dir of await functionDirs(nitro.options.output.serverDir)) {
          for (const f of PROJECT_FILES) if (existsSync(f)) await cp(f, join(dir, f), { recursive: true });
        }
      });
    },
  },
});
