import type { Store } from "./types.js";

/** Copy files from one store to another (e.g. a local workspace folder into Vercel Blob). Returns the count. */
export async function copyStore(from: Store, to: Store, filter: (path: string) => boolean = () => true,
  opts: { concurrency?: number; onFile?: (path: string) => void } = {}): Promise<{ files: number; bytes: number }> {
  const entries = (await from.list("")).filter((e) => filter(e.path));
  let i = 0, bytes = 0;
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 16, entries.length) }, async () => {
    while (i < entries.length) {
      const e = entries[i++]!;
      const data = await from.get(e.path);
      if (data) { await to.put(e.path, data); bytes += data.length; opts.onFile?.(e.path); }
    }
  }));
  return { files: entries.length, bytes };
}
