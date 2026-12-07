import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { afterAll } from "vitest";
import type { SandboxLike } from "../src/index.js";

const run = promisify(execFile);
const dirs: string[] = [];
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }); });

/** A sandbox that is a temp folder on this machine (same calls as @vercel/sandbox). */
export async function localSandbox(): Promise<SandboxLike & { root: string }> {
  const root = await mkdtemp(join(tmpdir(), "ce-sb-")); dirs.push(root);
  const abs = (p: string) => (isAbsolute(p) ? join(root, p) : join(root, p));
  return {
    root,
    async writeFiles(files) { for (const f of files) { await mkdir(dirname(abs(f.path)), { recursive: true }); await writeFile(abs(f.path), f.content); } },
    async readFileToBuffer({ path }) { try { return new Uint8Array(await readFile(abs(path))); } catch { return null; } },
    async runCommand({ cmd, args = [], env }) {
      try {
        const r = await run(cmd, args, { cwd: root, env: { ...process.env, ...env }, maxBuffer: 1 << 26 });
        return { exitCode: 0, stdout: async () => r.stdout, stderr: async () => r.stderr };
      } catch (e) {
        const x = e as { code: number; stdout: string; stderr: string };
        return { exitCode: x.code ?? 1, stdout: async () => x.stdout ?? "", stderr: async () => x.stderr ?? "" };
      }
    },
  };
}

