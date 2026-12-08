import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { FsStore, getRun, nextWeeklyRun, nodeStoreFromEnv, processSandbox } from "../src/index.js";
import { contentEngineer } from "../src/server/index.js";

const dirs: string[] = [];
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }); });
const temp = async () => { const d = await mkdtemp(join(tmpdir(), "ce-node-")); dirs.push(d); return d; };

describe("Node host", () => {
  it("schedules the week on Monday 06:00 UTC, as vercel.json", () => {
    expect(nextWeeklyRun(new Date("2026-12-08T10:00:00Z")).toISOString()).toBe("2026-12-14T06:00:00.000Z"); // Tuesday
    expect(nextWeeklyRun(new Date("2026-12-14T05:59:00Z")).toISOString()).toBe("2026-12-14T06:00:00.000Z"); // Monday before
    expect(nextWeeklyRun(new Date("2026-12-14T06:00:00Z")).toISOString()).toBe("2026-12-21T06:00:00.000Z"); // that minute
  });

  it("keeps the data in CE_DATA_DIR", async () => {
    const d = await temp();
    const s = nodeStoreFromEnv({ CE_DATA_DIR: d });
    await s.put("config.json", "{}");
    expect(await readFile(join(d, "config.json"), "utf8")).toBe("{}");
  });

  it("runs commands in a temp folder and removes it after", async () => {
    const sb = await processSandbox({ timeoutMs: 30_000, parent: await temp() });
    await sb.writeFiles([{ path: "ws/a.txt", content: new TextEncoder().encode("hi") }]);
    const r = await sb.runCommand({ cmd: "bash", args: ["-c", "cat ws/a.txt; mkdir -p out && echo x > out/b; exit 3"], env: { X: "1" } });
    expect(r.exitCode).toBe(3);
    expect(await r.stdout()).toBe("hi");
    expect(new TextDecoder().decode((await sb.readFileToBuffer({ path: "out/b" }))!)).toBe("x\n");
    expect(await sb.readFileToBuffer({ path: "nope" })).toBeNull();
    await sb.stop();
    expect(existsSync(sb.root)).toBe(false);
  });

  it("starts a run in this process, not through the workflow", async () => {
    const store = new FsStore(await temp());
    let launched = 0;
    const ce = contentEngineer({
      plugins: [], launch: async () => { launched++; }, store, schedule: false,
      env: { CE_HOST: "node", CE_API_KEY: "k".repeat(20), CE_RUN_DIR: await temp() },
    });
    const res = await ce.runs.POST(new Request("http://x/api/runs", { method: "POST", headers: { authorization: `Bearer ${"k".repeat(20)}` }, body: '{"kind":"analyze"}' }));
    const { id } = (await res.json()) as { id: string };
    expect(res.status).toBe(202);
    // no workspace yet: the run fails at once, in this process
    let rec = await getRun(store, id);
    for (let i = 0; i < 50 && rec?.status === "queued"; i++) { await new Promise((r) => setTimeout(r, 20)); rec = await getRun(store, id); }
    for (let i = 0; i < 50 && rec?.status === "running"; i++) { await new Promise((r) => setTimeout(r, 20)); rec = await getRun(store, id); }
    expect(launched).toBe(0);
    expect(rec).toMatchObject({ status: "failed", error: expect.stringContaining("config.json is missing") });
  });
});
