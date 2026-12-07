import { describe, expect, it } from "vitest";
import { afterRun, checkPlugins, pluginRoute, type PluginContext, type RunRecord, type ServerPlugin } from "../src/index.js";

const ctx = {} as PluginContext;
const run = { id: "r", status: "done" } as RunRecord;

describe("server plugins", () => {
  it("routes /api/plugins/<id>/<route>/… to the plugin", async () => {
    const seen: string[][] = [];
    const p: ServerPlugin = { id: "slack", routes: { events: async (_r, _c, rest) => { seen.push(rest); return new Response("ok"); } } };
    const m = checkPlugins([p]);
    expect(await (await pluginRoute(m, new Request("http://x"), ["slack", "events", "a"], ctx)).text()).toBe("ok");
    expect(seen).toEqual([["a"]]);
    expect((await pluginRoute(m, new Request("http://x"), ["slack", "nope"], ctx)).status).toBe(404);
    expect((await pluginRoute(m, new Request("http://x"), ["other", "events"], ctx)).status).toBe(404);
  });

  it("rejects bad or repeated ids", () => {
    expect(() => checkPlugins([{ id: "Slack!" }])).toThrow();
    expect(() => checkPlugins([{ id: "a" }, { id: "a" }])).toThrow();
  });

  it("runs every afterRun, a failing one does not stop the others", async () => {
    const calls: string[] = [];
    const r = await afterRun([
      { id: "a", afterRun: async () => { calls.push("a"); throw new Error("slack down"); } },
      { id: "b" },
      { id: "c", afterRun: async (x) => { calls.push(`c:${x.status}`); } },
    ], run, ctx);
    expect(calls).toEqual(["a", "c:done"]);
    expect(r).toEqual([{ id: "a", error: "slack down" }, { id: "c" }]);
  });
});
