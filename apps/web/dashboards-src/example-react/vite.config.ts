// One dashboard of this project, built with Vite into dashboards/example-react/ (served at /d/example-react/ behind
// the sign-in). `npm run build` builds every folder of dashboards-src/ before the server. While writing it:
// `npm run dev` (the server, port 3000) and `npx vite --config dashboards-src/example-react/vite.config.ts`.
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const name = path.basename(import.meta.dirname);

export default defineConfig({
  root: import.meta.dirname,
  base: "./", // relative asset paths: the page lives at /d/<name>/
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  build: { outDir: path.resolve(import.meta.dirname, "../../dashboards", name), emptyOutDir: true },
  // in `vite` dev mode the data functions come from the local server (`npm run dev`); sign in there first
  server: { proxy: { "/api": "http://localhost:3000", "/login": "http://localhost:3000" } },
});
