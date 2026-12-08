/**
 * The dashboard on the server: the core builds `site/` in each run (app, data, reports; `content-engineer dashboard
 * build`), the runner publishes it to the store, and this serves it under a path of the app. The same files as the
 * static version, so the numbers are the same.
 *
 * Responses carry the published checksum as ETag, so a browser downloads a file again only after a run changed it.
 * They are not compressed here: Vercel compresses function responses itself (compressing here too sends a body
 * compressed twice). Large files are streamed: a function's buffered response is limited to 4.5 MB, and
 * a large site's data files can be several MB.
 */
import { PUBLISHED_MANIFEST } from "./sandbox/sync.js";
import { readJson, type Store } from "./store/index.js";

const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8", json: "application/json", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg",
  ico: "image/x-icon", woff2: "font/woff2", txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8", wasm: "application/wasm",
};
const STREAM_OVER = 1 << 20;
const CHUNK = 256 * 1024;

let manifest: { at: number; m: Promise<Record<string, string> | null> } | undefined;
function published(store: Store, maxAgeMs: number) {
  if (!manifest || Date.now() - manifest.at >= maxAgeMs) manifest = { at: Date.now(), m: readJson<Record<string, string>>(store, PUBLISHED_MANIFEST) };
  return manifest.m;
}

/**
 * One file of the published dashboard. `path` is relative to the dashboard's root ("" = index.html). Returns 404
 * for anything outside `site/` or not published.
 */
export async function dashboardFile(store: Store, path: string, req: Request, o: { maxAgeMs?: number } = {}): Promise<Response> {
  const trimmed = path.replace(/^\/+/, "");
  const rel = !trimmed || trimmed.endsWith("/") ? `${trimmed}index.html` : trimmed;
  if (rel.split("/").some((s) => s === ".." || s === "." || s === "") || rel.includes("\\")) return new Response("not found", { status: 404 });
  const key = `site/${rel}`;
  const m = await published(store, o.maxAgeMs ?? 30_000);
  if (!m || !Object.keys(m).some((p) => p.startsWith("site/"))) {
    return new Response("No dashboard yet: it is built after the first run that collects data. The last run's status: /api/health; runs and their errors: /api/runs (with the API key).", { status: 503, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  const sum = m[key];
  if (!sum) return new Response("not found", { status: 404 });
  const etag = `"${sum.slice(0, 32)}"`;
  const type = TYPES[key.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";
  const immutable = /^site\/assets\//.test(key); // the app's own files carry a hash in their names
  const headers: Record<string, string> = {
    "content-type": type, etag,
    "cache-control": immutable ? "private, max-age=31536000, immutable" : "private, no-cache",
  };
  if ((req.headers.get("if-none-match") ?? "").split(",").map((s) => s.trim()).includes(etag)) return new Response(null, { status: 304, headers });
  const body = await store.get(key);
  if (!body) return new Response("not found", { status: 404 });
  if (body.length <= STREAM_OVER) return new Response(new Uint8Array(body), { headers });
  let at = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= body.length) return c.close();
      c.enqueue(new Uint8Array(body.subarray(at, at + CHUNK)));
      at += CHUNK;
    },
  });
  return new Response(stream, { headers });
}

/**
 * A project's own dashboard: a folder of static files in the project's repo (`dashboards/<name>/`), deployed with it.
 * Its page reads the data functions (`/api/v1/…`) with the viewer's session, so it shows the latest run's numbers
 * without being rebuilt.
 */
export async function folderFile(dir: string, path: string, req: Request): Promise<Response> {
  const { readFile, stat } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const trimmed = path.replace(/^\/+/, "");
  const rel = !trimmed || trimmed.endsWith("/") ? `${trimmed}index.html` : trimmed;
  if (rel.split("/").some((s) => s === ".." || s === "." || s === "" || s.startsWith(".")) || rel.includes("\\")) return new Response("not found", { status: 404 });
  const file = join(dir, rel);
  const st = await stat(file).catch(() => null);
  if (!st?.isFile()) return new Response("not found", { status: 404 });
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  const headers = { "content-type": TYPES[rel.split(".").pop()!.toLowerCase()] ?? "application/octet-stream", etag, "cache-control": "private, no-cache" };
  if ((req.headers.get("if-none-match") ?? "").split(",").map((s) => s.trim()).includes(etag)) return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(await readFile(file)), { headers });
}
