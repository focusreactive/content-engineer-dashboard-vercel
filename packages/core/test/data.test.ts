import { mkdtempSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { DataApi, DataError, MemoryStore, imageOf, PUBLISHED_MANIFEST, pluginFolders, toCsv, workspacePlugin, writeJson } from "../src/index.js";

const FIX = join(import.meta.dirname, "fixtures", "demo");
const dirs: string[] = [];
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }); });

async function files(dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await files(p)));
    else out.push(p);
  }
  return out;
}

/** The demo read model in a store, published as a run would publish it. */
async function demoStore() {
  const store = new MemoryStore();
  const manifest: Record<string, string> = {};
  for (const f of await files(join(FIX, "mcp"))) {
    const body = await readFile(f);
    const p = `.mcp/${relative(join(FIX, "mcp"), f)}`;
    await store.put(p, body);
    manifest[p] = createHash("sha256").update(body).digest("hex");
  }
  await store.put("config.json", await readFile(join(FIX, "config.json")));
  await writeJson(store, PUBLISHED_MANIFEST, manifest);
  return { store, manifest };
}

const api = async (store: MemoryStore) => {
  const dir = await mkdtemp(join(tmpdir(), "ce-data-")); dirs.push(dir);
  return new DataApi(store, { dir, checkEveryMs: 0 });
};

describe("plugin data functions", () => {
  it("adds a plugin's functions and extensions (the core's register(api)), with its settings", async () => {
    const { store } = await demoStore();
    const cfg = JSON.parse(String(await readFile(join(FIX, "config.json"))));
    await store.put("config.json", JSON.stringify({ ...cfg, plugins: { "demo-extra": { note: "hi" } } }));
    const plugin = workspacePlugin("./fixtures/plugin-demo", {}, import.meta.dirname);
    expect(plugin).toMatchObject({ id: "demo-extra", version: "1.0.0" });
    const dir = await mkdtemp(join(tmpdir(), "ce-data-")); dirs.push(dir, `${dir}-plugins`);
    const d = new DataApi(store, { dir, checkEveryMs: 0, plugins: pluginFolders([plugin, { id: "routes-only" }]) });
    const site = (await d.call("get_site_overview", {})) as { pages: number; note: string };
    expect(site.note).toBe("plugin says hi");
    expect(await d.call("count_pages", { plus: 2 })).toMatchObject({ pages: site.pages + 2 });
    expect((await d.toolByPath("extra/count"))?.name).toBe("count_pages");
    expect((await d.tools()).find((t) => t.name === "get_site_overview")?.description).toMatch(/With a plugin note\.$/);
    expect(d.loaded).toEqual([{ id: "demo-extra", version: "1.0.0", error: undefined }]);
  });

  it("recognises a function's picture (charts)", () => {
    const png = new Uint8Array([137, 80, 78, 71]);
    expect(imageOf({ image: { png, title: "T" }, data: [1] })).toEqual({ png, title: "T", data: [1] });
    expect(imageOf({ image: { png: "x" } })).toBeNull();
    expect(imageOf(null)).toBeNull();
  });

  it("a plugin folder must have a plugin.json with an id", () => {
    expect(() => workspacePlugin("./fixtures/demo", {}, import.meta.dirname)).toThrow(/no plugin.json/);
    expect(workspacePlugin("./fixtures/plugin-demo", {}, import.meta.dirname).keys).toBeUndefined();
    const dir = mkdtempSync(join(tmpdir(), "ce-keys-"));
    writeFileSync(join(dir, "plugin.json"), JSON.stringify({ id: "pay", keys: ["PAYLOAD_API_KEY"] }));
    const p = workspacePlugin(dir);
    expect(p.keys).toEqual(["PAYLOAD_API_KEY"]);
    expect(pluginFolders([p])[0]!.keys).toEqual(["PAYLOAD_API_KEY"]);
    writeFileSync(join(dir, "plugin.json"), JSON.stringify({ id: "pay", keys: ["payload key"] }));
    expect(() => workspacePlugin(dir)).toThrow(/env variable names/);
  });
});

describe("data functions over the store", () => {
  it("copies the read model and answers with the core's functions", async () => {
    const { store, manifest } = await demoStore();
    const d = await api(store);
    expect(await d.refresh(true)).toEqual({ downloaded: Object.keys(manifest).length, deleted: 0 });
    const site = (await d.call("get_site_overview", {})) as { as_of: string; pages: number };
    expect(site.as_of).toBe("2026-11-22");
    expect(site.pages).toBe(19);
    const tools = await d.tools();
    expect(tools.map((t) => t.path)).toContain("page/history");
    expect(tools.find((t) => t.name === "get_page")!.input).toMatchObject({ type: "object", properties: { page: { type: "string" } } });
    // arguments with a default are optional for callers (OpenAPI, Slack's tools): the input form of the schema
    const page = tools.find((t) => t.name === "get_page")!.input as { required?: string[]; properties: Record<string, { default?: unknown }> };
    expect(page.required).toEqual(["page"]);
    expect(Object.values(page.properties).some((p) => p.default !== undefined)).toBe(true);
  });

  it("calls that arrive together on a fresh instance load the plugins once", async () => {
    const { store } = await demoStore();
    const plugin = workspacePlugin("./fixtures/plugin-demo", {}, import.meta.dirname);
    const dir = await mkdtemp(join(tmpdir(), "ce-data-")); dirs.push(dir, `${dir}-plugins`);
    const d = new DataApi(store, { dir, checkEveryMs: 0, plugins: pluginFolders([plugin]) });
    const all = await Promise.all([d.tools(), d.call("list_snapshots", {}), d.toolByPath("site"), d.tools()]);
    expect(all[0].length).toBe(all[3].length);
    expect(all[2]?.name).toBe("get_site_overview");
  });

  it("downloads only what changed, removes what is gone", async () => {
    const { store, manifest } = await demoStore();
    const d = await api(store);
    await d.refresh(true);
    expect(await d.refresh(true)).toEqual({ downloaded: 0, deleted: 0 });
    const week = Object.keys(manifest).find((p) => p.startsWith(".mcp/pages/"))!;
    const rank = Object.keys(manifest).find((p) => p.startsWith(".mcp/rank/"));
    await store.put(week, "[]");
    const next = { ...manifest, [week]: "changed" };
    if (rank) delete next[rank];
    await writeJson(store, PUBLISHED_MANIFEST, next);
    expect(await d.refresh(true)).toEqual({ downloaded: 1, deleted: rank ? 1 : 0 });
    expect((await readFile(join(d.dir, week.slice(5)), "utf8"))).toBe("[]");
    if (rank) await expect(stat(join(d.dir, rank.slice(5)))).rejects.toThrow();
  });

  it("serves data made again for the same week (index.json unchanged)", async () => {
    const { store, manifest } = await demoStore();
    const d = await api(store);
    const home = async () => JSON.stringify(await d.call("get_page", { page: "/" }));
    expect(await home()).toContain("Demo Co");
    const p = Object.keys(manifest).filter((x) => x.startsWith(".mcp/pages/")).sort().at(-1)!;
    await store.put(p, new TextDecoder().decode((await store.get(p))!).replaceAll("Demo Co", "Made again"));
    await writeJson(store, PUBLISHED_MANIFEST, { ...manifest, [p]: "new" });
    await new Promise((ok) => setTimeout(ok, 20));
    expect(await home()).toContain("Made again");
  });

  it("reports bad arguments, unknown pages and missing data as errors with a status", async () => {
    const { store } = await demoStore();
    const d = await api(store);
    await expect(d.call("get_page", { nope: 1 })).rejects.toMatchObject({ status: 400 });
    await expect(d.call("get_page", { page: "/no/such/page/at/all/" })).rejects.toBeInstanceOf(DataError);
    await expect((await api(new MemoryStore())).call("get_site_overview", {})).rejects.toMatchObject({ status: 503 });
  });

  it("reads arguments from a URL query as the function expects them", async () => {
    const { store } = await demoStore();
    const d = await api(store);
    const t = (await d.toolByPath("/pages/"))!;
    expect(t.name).toBe("list_pages");
    const q = new URLSearchParams("limit=5&format=csv");
    expect(DataApi.argsFromQuery(t, q)).toEqual({ limit: 5 });
    const rows = (await d.call("list_pages", { limit: 5 })) as { rows: Record<string, unknown>[] };
    expect(rows.rows.length).toBe(5);
  });

  it("writes CSV", () => {
    expect(toCsv([{ a: 1, b: "x,y" }, { a: 2, c: [1, 2] }])).toBe('a,b,c\n1,"x,y",\n2,,"[1,2]"\n');
  });
});
