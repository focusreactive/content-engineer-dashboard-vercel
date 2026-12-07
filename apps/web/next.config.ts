import { withWorkflow } from "workflow/next";

export default withWorkflow({
  // not bundled: the core reads its Python archive next to its own files (node_modules/@content-engineer/core/python)
  serverExternalPackages: ["@content-engineer/core"],
  // read at run time from the core package: the Python archive (runs) and the data functions (API, MCP)
  outputFileTracingIncludes: { "/**": ["./node_modules/@content-engineer/core/python/**", "./node_modules/@content-engineer/core/vendor/**"] },
});
