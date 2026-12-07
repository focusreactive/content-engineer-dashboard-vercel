import { readJson, type Store } from "./store/index.js";

export class Busy extends Error {
  constructor(readonly holder: { owner: string; at: string; until: string }) {
    super(`Another run is in progress (${holder.owner}, started ${holder.at}).`);
  }
}

/**
 * Run `fn` while holding a lock file in the store, so two runs never change the workspace at the same time.
 * A lock older than its `ttlMs` (a crashed run) is taken over.
 */
export async function withLock<T>(store: Store, name: string, owner: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const path = `locks/${name}.json`;
  const now = Date.now();
  const mine = { owner, at: new Date(now).toISOString(), until: new Date(now + ttlMs).toISOString() };
  if (!(await store.putNew(path, JSON.stringify(mine)))) {
    const held = await readJson<typeof mine>(store, path);
    if (held && Date.parse(held.until) > now) throw new Busy(held);
    await store.delete(path); // stale: its run is long gone
    if (!(await store.putNew(path, JSON.stringify(mine)))) {
      throw new Busy((await readJson<typeof mine>(store, path)) ?? mine);
    }
  }
  try {
    return await fn();
  } finally {
    await store.delete(path);
  }
}
