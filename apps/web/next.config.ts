import { withWorkflow } from "workflow/next";

export default withWorkflow({
  // not bundled: the core reads its Python archive next to its own files (node_modules/@content-engineer/core/python)
  serverExternalPackages: ["@content-engineer/core", "@vercel/sandbox"],
  // the Python core archive inside @content-engineer/core is read at run time by the run step
  outputFileTracingIncludes: { "/**": ["./node_modules/@content-engineer/core/python/**"] },
});
