import { del, get, list, put } from "@vercel/blob";
import { cleanPath, contentTypeOf, type Store, type StoreEntry } from "./types.js";

export interface BlobStoreOptions {
  /** Read-write token; default: the BLOB_READ_WRITE_TOKEN env var Vercel sets for a connected store. */
  token?: string;
  /** Folder inside the Blob store, so one store can hold more than one workspace. Default: none. */
  prefix?: string;
}

/** Vercel Blob (private access). The store the Vercel template uses. */
export class BlobStore implements Store {
  private readonly token: string | undefined;
  private readonly prefix: string;

  constructor(opts: BlobStoreOptions = {}) {
    this.token = opts.token;
    this.prefix = opts.prefix ? cleanPath(opts.prefix) + "/" : "";
  }
  private key(path: string) {
    return this.prefix + cleanPath(path);
  }
  async get(path: string) {
    const r = await get(this.key(path), { access: "private", useCache: false, token: this.token });
    if (!r) return null;
    return new Uint8Array(await new Response(r.stream).arrayBuffer());
  }
  async put(path: string, data: Uint8Array | string, opts: { contentType?: string } = {}) {
    const body = typeof data === "string" ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    await put(this.key(path), body, {
      access: "private", allowOverwrite: true, addRandomSuffix: false,
      contentType: opts.contentType ?? contentTypeOf(path), token: this.token,
    });
  }
  async putNew(path: string, data: Uint8Array | string) {
    const body = typeof data === "string" ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    try {
      await put(this.key(path), body, {
        access: "private", allowOverwrite: false, addRandomSuffix: false, contentType: contentTypeOf(path), token: this.token,
      });
      return true;
    } catch (e) {
      // the SDK reports an existing pathname as an error; anything else is a real failure
      if (/already exists/i.test((e as Error).message)) return false;
      throw e;
    }
  }
  async list(prefix = ""): Promise<StoreEntry[]> {
    const out: StoreEntry[] = [];
    let cursor: string | undefined;
    do {
      const r = await list({ prefix: this.prefix + prefix, cursor, limit: 1000, token: this.token });
      for (const b of r.blobs)
        out.push({ path: b.pathname.slice(this.prefix.length), size: b.size, updatedAt: new Date(b.uploadedAt) });
      cursor = r.hasMore ? r.cursor : undefined;
    } while (cursor);
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }
  async delete(paths: string | string[]) {
    const keys = [paths].flat().map((p) => this.key(p));
    for (let i = 0; i < keys.length; i += 1000) await del(keys.slice(i, i + 1000), { token: this.token });
  }
}
