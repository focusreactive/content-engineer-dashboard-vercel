import { cleanPath, type Store, type StoreEntry } from "./types.js";

/** In-memory store for tests. */
export class MemoryStore implements Store {
  private files = new Map<string, { data: Uint8Array; updatedAt: Date }>();

  async get(path: string) {
    const f = this.files.get(cleanPath(path));
    return f ? f.data.slice() : null;
  }
  async put(path: string, data: Uint8Array | string) {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data.slice();
    this.files.set(cleanPath(path), { data: bytes, updatedAt: new Date() });
  }
  async list(prefix = ""): Promise<StoreEntry[]> {
    return [...this.files]
      .filter(([p]) => p.startsWith(prefix))
      .map(([path, f]) => ({ path, size: f.data.length, updatedAt: f.updatedAt }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }
  async putNew(path: string, data: Uint8Array | string) {
    if (this.files.has(cleanPath(path))) return false;
    await this.put(path, data);
    return true;
  }
  async delete(paths: string | string[]) {
    for (const p of [paths].flat()) this.files.delete(cleanPath(p));
  }
}
