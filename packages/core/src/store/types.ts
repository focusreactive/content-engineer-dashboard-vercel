/** One file in a store. Paths are relative, "/"-separated, without a leading slash: "snapshots/2026-11-29/pages.csv". */
export interface StoreEntry {
  path: string;
  size: number;
  updatedAt: Date;
}

/**
 * Where a workspace keeps its files (config, weekly snapshots, history, reports).
 * The same layout as the local version's workspace folder, so data moves between them as plain files.
 */
export interface Store {
  /** File contents, or null when there is no such file. */
  get(path: string): Promise<Uint8Array | null>;
  /** Create or replace a file. */
  put(path: string, data: Uint8Array | string, opts?: { contentType?: string }): Promise<void>;
  /** Every file whose path starts with `prefix` ("" = all), sorted by path. */
  list(prefix?: string): Promise<StoreEntry[]>;
  /** Remove files; missing ones are ignored. */
  delete(paths: string | string[]): Promise<void>;
  /** Create a file only if it does not exist yet (for locks). true = created, false = it already existed. */
  putNew(path: string, data: Uint8Array | string): Promise<boolean>;
}

export function cleanPath(path: string): string {
  const p = path.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!p || p.split("/").some((s) => s === "" || s === "." || s === "..")) throw new Error(`bad store path: "${path}"`);
  return p;
}

export function contentTypeOf(path: string): string {
  if (path.endsWith(".gz")) return "application/gzip";
  if (path.endsWith(".json")) return "application/json";
  if (path.endsWith(".csv")) return "text/csv; charset=utf-8";
  if (path.endsWith(".html")) return "text/html; charset=utf-8";
  if (path.endsWith(".md") || path.endsWith(".txt")) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}
