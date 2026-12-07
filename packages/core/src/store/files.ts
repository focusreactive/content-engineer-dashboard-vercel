import { gunzipSync, gzipSync } from "node:zlib";
import type { Store } from "./types.js";

/** Text, JSON and CSV on top of a Store. A path ending in ".gz" is gzip-compressed on write and unpacked on read. */
export async function readText(store: Store, path: string): Promise<string | null> {
  const b = await store.get(path);
  if (!b) return null;
  return new TextDecoder().decode(path.endsWith(".gz") ? gunzipSync(b) : b);
}

export async function writeText(store: Store, path: string, text: string): Promise<void> {
  const bytes = new TextEncoder().encode(text);
  await store.put(path, path.endsWith(".gz") ? gzipSync(bytes) : bytes);
}

export async function readJson<T = unknown>(store: Store, path: string): Promise<T | null> {
  const t = await readText(store, path);
  return t === null ? null : (JSON.parse(t) as T);
}

export async function writeJson(store: Store, path: string, value: unknown): Promise<void> {
  await writeText(store, path, JSON.stringify(value, null, path.endsWith(".gz") ? undefined : 1));
}
