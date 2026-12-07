import { withWorkflow } from "workflow/next";

export default withWorkflow({
  // the dashboard is served at /dashboard/ and loads ./data/… relative to it: keep the trailing slash
  skipTrailingSlashRedirect: true,
  // not bundled: the core reads its Python archive next to its own files (node_modules/@focusreactive/content-engineer-core/python)
  serverExternalPackages: ["@focusreactive/content-engineer-core"],
  // read at run time: the core's Python archive (runs) and data functions (API, MCP); core plugin folders
  // (plugins.ts: `workspacePlugin`); add a plugin package's folder here, e.g. "./node_modules/@acme/ce-plugin/**"
  outputFileTracingIncludes: {
    "/**": ["./node_modules/@focusreactive/content-engineer-core/python/**", "./node_modules/@focusreactive/content-engineer-core/vendor/**", "./plugins/**", "./dashboards/**", "./dashboards/*/.access", "./content-engineer.config.json"],
  },
});
