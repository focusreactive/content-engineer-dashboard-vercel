/**
 * The Python core inside this npm package. `scripts/pack-python.mjs` packs one commit of content-engineer-dashboard
 * into `python/core.tar.gz` and records it in `python/core.json`, so one npm version always runs one Python version.
 *
 * In a sandbox: `installPythonCore` writes the archive, installs a pinned uv and the locked dependencies
 * (`uv sync --frozen`); `runCore` runs a `content-engineer` command with an argument list (no shell).
 *
 * Next.js on Vercel: the archive is read at run time, so add it to the function's files:
 * `outputFileTracingIncludes: { "/api/**": ["./node_modules/@content-engineer/core/python/**"] }`.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { SandboxLike } from "../sandbox/sync.js";

export interface PythonCoreManifest {
  /** `version` of the core's pyproject.toml. */
  version: string;
  /** The tag or commit it was packed from, and the resolved commit. */
  ref: string;
  /** `git describe` of the commit: the tag, or the tag + commits after it. */
  describe: string;
  commit: string;
  sha256: string;
  bytes: number;
  paths: string[];
}

/** uv version installed in the sandbox (pinned: the lock file format and resolver are uv's). */
export const UV_VERSION = "0.13.10";

const fileUrl = (name: string) => new URL(`../../python/${name}`, import.meta.url);

export async function pythonCoreManifest(): Promise<PythonCoreManifest> {
  return JSON.parse(await readFile(fileUrl("core.json"), "utf8")) as PythonCoreManifest;
}

/** The archive, checked against the manifest. */
export async function pythonCore(): Promise<{ manifest: PythonCoreManifest; archive: Uint8Array }> {
  const [manifest, archive] = await Promise.all([pythonCoreManifest(), readFile(fileUrl("core.tar.gz"))]);
  const sha = createHash("sha256").update(archive).digest("hex");
  if (sha !== manifest.sha256) throw new Error(`python/core.tar.gz does not match core.json (${sha} ≠ ${manifest.sha256})`);
  return { manifest, archive: new Uint8Array(archive) };
}

export interface CoreResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export class CoreCommandError extends Error {
  constructor(readonly step: string, readonly result: CoreResult) {
    super(`${step} failed (exit ${result.exitCode}): ${(result.stderr || result.stdout).slice(-600)}`);
  }
}

async function exec(sb: SandboxLike, cmd: string, args: string[], env?: Record<string, string>): Promise<CoreResult> {
  const r = await sb.runCommand({ cmd, args, ...(env ? { env } : {}) });
  return { exitCode: r.exitCode ?? -1, stdout: await r.stdout(), stderr: await r.stderr() };
}

/** uv lives here after the installer (no PATH change needed). */
const UV = "$HOME/.local/bin/uv";

/**
 * Puts the packed core into `dir` in the sandbox and installs it. Throws `CoreCommandError` when a step fails.
 * Network: astral.sh + github.com (uv), pypi.org + files.pythonhosted.org (packages).
 */
export async function installPythonCore(sb: SandboxLike, opts: { dir?: string; core?: { manifest: PythonCoreManifest; archive: Uint8Array } } = {}) {
  const dir = opts.dir ?? "core";
  const { manifest, archive } = opts.core ?? (await pythonCore());
  const started = Date.now();
  await sb.writeFiles([{ path: `${dir}.tar.gz`, content: archive }]);
  const script = [
    "set -e",
    `mkdir -p ${dir} && tar -xzf ${dir}.tar.gz -C ${dir}`,
    `[ -x ${UV} ] || curl -LsSf https://astral.sh/uv/${UV_VERSION}/install.sh | sh -s -- -q`,
    `cd ${dir} && ${UV} sync --quiet --frozen --no-dev`,
  ].join("\n");
  const r = await exec(sb, "bash", ["-c", script], { UV_NO_MODIFY_PATH: "1" });
  if (r.exitCode !== 0) throw new CoreCommandError("install", r);
  return { manifest, ms: Date.now() - started };
}

/**
 * Runs `content-engineer --workspace <workspace> <args…>` with the installed core. Exit 2 means "waiting for
 * planned calls" (see `runAnsweringCalls`), so it is returned, not thrown.
 */
export async function runCore(sb: SandboxLike, workspace: string, args: string[], opts: { dir?: string; env?: Record<string, string> } = {}) {
  const dir = opts.dir ?? "core";
  return exec(sb, `${dir}/.venv/bin/content-engineer`, ["--workspace", workspace, ...args], opts.env);
}
