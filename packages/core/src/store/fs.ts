import { mkdir, readFile, readdir, rm, stat, writeFile, rename } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { cleanPath, type Store, type StoreEntry } from "./types.js";

/** A folder on disk: development, tests, and the local version's workspace. */
export class FsStore implements Store {
  constructor(readonly root: string) {}

  private abs(path: string) {
    return join(this.root, ...cleanPath(path).split("/"));
  }
  async get(path: string) {
    try {
      return new Uint8Array(await readFile(this.abs(path)));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT" || (e as NodeJS.ErrnoException).code === "EISDIR") return null;
      throw e;
    }
  }
  async put(path: string, data: Uint8Array | string) {
    const file = this.abs(path);
    await mkdir(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`; // write then rename: readers never see half a file
    await writeFile(tmp, data);
    await rename(tmp, file);
  }
  async putNew(path: string, data: Uint8Array | string) {
    const file = this.abs(path);
    await mkdir(dirname(file), { recursive: true });
    try {
      await writeFile(file, data, { flag: "wx" });
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw e;
    }
  }
  async list(prefix = ""): Promise<StoreEntry[]> {
    const out: StoreEntry[] = [];
    const walk = async (dir: string) => {
      let names;
      try {
        names = await readdir(dir, { withFileTypes: true });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
        throw e;
      }
      for (const d of names) {
        const full = join(dir, d.name);
        if (d.isDirectory()) await walk(full);
        else if (d.isFile() && !d.name.endsWith(".tmp")) {
          const path = relative(this.root, full).split(sep).join("/");
          if (path.startsWith(prefix)) {
            const s = await stat(full);
            out.push({ path, size: s.size, updatedAt: s.mtime });
          }
        }
      }
    };
    // start from the deepest folder the prefix names, not the whole root
    const dirPart = prefix.includes("/") ? prefix.slice(0, prefix.lastIndexOf("/")) : "";
    await walk(dirPart ? this.abs(dirPart) : this.root);
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }
  async delete(paths: string | string[]) {
    for (const p of [paths].flat()) await rm(this.abs(p), { force: true });
  }
}
