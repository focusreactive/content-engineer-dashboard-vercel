/**
 * This project's server: Fastify, with every content-engineer route (API, MCP, plugins, dashboards, sign-in, runs)
 * from the package, so updating @focusreactive/content-engineer-dashboard-core updates them all. Add the project's own routes
 * here if it needs any. Nitro (nitro.config.ts) only builds and deploys it, so `"use workflow"` compiles.
 */
import Fastify from "fastify";
import { contentEngineerRoutes } from "@focusreactive/content-engineer-dashboard-core/fastify";
import { ce } from "./content-engineer";

const app = Fastify({ trustProxy: true });
await app.register(contentEngineerRoutes(ce));
await app.ready();

export default (req: unknown, res: unknown) => {
  app.server.emit("request", req, res);
};
