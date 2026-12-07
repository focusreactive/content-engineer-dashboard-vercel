/**
 * The Python core inside this npm package. `scripts/pack-python.mjs` packs one commit of content-engineer-dashboard
 * into `python/core.tar.gz` and records it in `python/core.json`, so one npm version always runs one Python version.
 *
 * In a sandbox: `installPythonCore` writes the archive, installs a pinned uv and the locked dependencies
 * (`uv sync --frozen`); `runCore` runs a `content-engineer` command with an argument list (no shell).
 *
 * Next.js on Vercel: the archive is read at run time from the package folder in node_modules (found from the app's
 * folder, `packageDir`), so it must be in the function's files:
 * `outputFileTracingIncludes: { "/**": ["./node_modules/@focusreactive/content-engineer-core/python/**"] }`.
 * Let Next.js bundle the package itself (no `serverExternalPackages`): loaded unbundled, @vercel/sandbox's
 * dependency @vercel/drives require()s an ES module (@workflow/serde), which the function's Node refuses.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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
  /** The bundled data functions (`vendor/data.mjs`) of the same commit. */
  data?: { file: string; sha256: string; bytes: number };
}

/** uv version installed in the sandbox (pinned: the lock file format and resolver are uv's). */
export const UV_VERSION = "0.13.10";

/**
 * The installed package's folder (with `python/` and `vendor/`). Bundlers (Next.js, the Workflow step builder) move
 * this module, so `import.meta.url` is not trusted first: `CE_PACKAGE_DIR`, then the installed package seen from the
 * working folder (a Vercel function runs in its own folder with the traced node_modules), then next to this module.
 */
export function packageDir(env: Record<string, string | undefined> = process.env): string {
  const ok = (d: string) => existsSync(join(d, "python", "core.json")) && existsSync(join(d, "python", "core.tar.gz"));
  const tries: (() => string)[] = [
    () => env.CE_PACKAGE_DIR ?? "",
    () => dirname(createRequire(join(process.cwd(), "_.js")).resolve("@focusreactive/content-engineer-core/package.json")),
    () => join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  ];
  for (const t of tries) {
    try {
      const d = t();
      if (d && ok(d)) return d;
    } catch {
      // not there: next place
    }
  }
  throw new Error("The packed core is missing (python/core.tar.gz of @focusreactive/content-engineer-core): see `packageDir`.");
}

const file = (name: string) => join(packageDir(), "python", name);

export async function pythonCoreManifest(): Promise<PythonCoreManifest> {
  return JSON.parse(await readFile(file("core.json"), "utf8")) as PythonCoreManifest;
}

/** The archive, checked against the manifest. */
export async function pythonCore(): Promise<{ manifest: PythonCoreManifest; archive: Uint8Array }> {
  const [manifest, archive] = await Promise.all([pythonCoreManifest(), readFile(file("core.tar.gz"))]);
  const sha = createHash("sha256").update(archive).digest("hex");
  if (sha !== manifest.sha256) throw new Error(`python/core.tar.gz does not match core.json (${archive.length} bytes, sha256 ${sha.slice(0, 12)}…; expected ${manifest.bytes} bytes, ${manifest.sha256.slice(0, 12)}…)`);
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
