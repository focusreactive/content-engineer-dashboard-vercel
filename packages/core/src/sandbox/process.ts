/**
 * A run "sandbox" that is a fresh temp folder on this machine, with commands run as child processes: the host for
 * Docker and any Node server (`CE_HOST=node`). Same calls as @vercel/sandbox, so the runner does not change.
 *
 * It isolates files, not the network: the run reaches whatever the container reaches (Vercel's allow-list does not
 * apply). uv's cache (~/.cache/uv) is shared between runs, so installing the core after the first run takes seconds.
 */
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { RunnerSandbox } from "../runner/run.js";

export async function processSandbox(o: { timeoutMs: number; parent?: string }): Promise<RunnerSandbox & { root: string }> {
  const parent = o.parent ?? tmpdir();
  await mkdir(parent, { recursive: true });
  const root = await mkdtemp(join(parent, "ce-run-"));
  // paths are relative to the run folder; absolute ones are kept inside it too
  const abs = (p: string) => join(root, p.replace(/^\/+/, ""));
  const deadline = Date.now() + o.timeoutMs;
  return {
    root,
    async writeFiles(files) {
      for (const f of files) {
        await mkdir(dirname(abs(f.path)), { recursive: true });
        await writeFile(abs(f.path), f.content);
      }
    },
    async readFileToBuffer({ path }) {
      try {
        return new Uint8Array(await readFile(abs(path)));
      } catch {
        return null;
      }
    },
    runCommand({ cmd, args = [], env, cwd }) {
      const command = cmd.includes("/") && !cmd.startsWith("/") ? join(root, cmd) : cmd;
      return new Promise((resolve) => {
        execFile(
          command, args,
          { cwd: cwd ? abs(cwd) : root, env: { ...process.env, ...env }, maxBuffer: 1 << 28, timeout: Math.max(1_000, deadline - Date.now()) },
          (err, stdout, stderr) => {
            const code = err ? (typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : 1) : 0;
            resolve({ exitCode: code, stdout: async () => String(stdout ?? ""), stderr: async () => String(stderr ?? "") || (err && code === 1 && !stdout ? err.message : "") });
          },
        );
      });
    },
    async stop() {
      await rm(root, { recursive: true, force: true });
    },
  };
}
