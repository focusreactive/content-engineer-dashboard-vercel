import { describe, expect, it } from "vitest";
import { CoreCommandError, installPythonCore, pythonCore, pythonCoreManifest, runCore, type SandboxLike } from "../src/index.js";

function fakeSandbox(exit = (_cmd: string) => 0) {
  const calls: { cmd: string; args: string[]; env?: Record<string, string> }[] = [];
  const files: string[] = [];
  const sb: SandboxLike = {
    async writeFiles(fs) { files.push(...fs.map((f) => f.path)); },
    async readFileToBuffer() { return null; },
    async runCommand({ cmd, args = [], env }) {
      calls.push({ cmd, args, env });
      const code = exit(cmd);
      return { exitCode: code, stdout: async () => "out", stderr: async () => (code ? "boom" : "") };
    },
  };
  return { sb, calls, files };
}

describe("the packed Python core", () => {
  it("ships an archive that matches its manifest", async () => {
    const m = await pythonCoreManifest();
    expect(m.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(m.commit).toMatch(/^[0-9a-f]{40}$/);
    const { archive } = await pythonCore();
    expect(archive.length).toBe(m.bytes);
  });

  it("installs it with a pinned uv and the lock file, then runs commands without a shell", async () => {
    const { sb, calls, files } = fakeSandbox();
    const r = await installPythonCore(sb);
    expect(files).toEqual(["core.tar.gz"]);
    expect(calls[0]!.cmd).toBe("bash");
    expect(calls[0]!.args[1]).toContain("astral.sh/uv/0.13.10/install.sh");
    expect(calls[0]!.args[1]).toContain("sync --quiet --frozen --no-dev");
    expect(r.manifest.commit).toMatch(/^[0-9a-f]{40}$/);
    await runCore(sb, "ws", ["analyze", "--as-of", "2026-11-29; rm -rf /"]);
    expect(calls[1]).toMatchObject({ cmd: "core/.venv/bin/content-engineer", args: ["--workspace", "ws", "analyze", "--as-of", "2026-11-29; rm -rf /"] });
  });

  it("fails loudly when the install fails, returns other exit codes", async () => {
    const { sb } = fakeSandbox((cmd) => (cmd === "bash" ? 1 : 2));
    await expect(installPythonCore(sb)).rejects.toBeInstanceOf(CoreCommandError);
    expect((await runCore(sb, "ws", ["run"])).exitCode).toBe(2);
  });
});
