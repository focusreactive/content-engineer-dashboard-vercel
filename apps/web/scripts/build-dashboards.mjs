// Builds every dashboard of this project that has a build: dashboards-src/<name>/vite.config.* -> dashboards/<name>/
// (served at /d/<name>/). Run by `npm run build` before the server. Plain HTML dashboards in dashboards/ need nothing.
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";

const SRC = "dashboards-src";
if (existsSync(SRC)) {
  for (const name of readdirSync(SRC).sort()) {
    const config = ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"].map((f) => join(SRC, name, f)).find(existsSync);
    if (!config) continue;
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) throw new Error(`${SRC}/${name}: a dashboard name is lower-case letters, digits and dashes`);
    await build({ configFile: config, logLevel: "warn" });
    // the build output is not source: keep it out of git (dot files are not served)
    writeFileSync(join("dashboards", name, ".gitignore"), "*\n");
    console.log(`dashboard ${name}: ${SRC}/${name} -> dashboards/${name}`);
  }
}
