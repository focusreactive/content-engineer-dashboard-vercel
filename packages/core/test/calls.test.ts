import { describe, expect, it } from "vitest";
import { McpClient, SERVICES, ahrefsApiAnswerer, ahrefsApiPath, inboxPath, isAhrefsCall, parseCalls, runAnsweringCalls, serviceOf } from "../src/index.js";
import { hostAnswerer } from "../src/vercel.js";

// A real line printed by the Python core (calls.print_pending).
const OUT = `PENDING 3 calls. For each CALL line, call the MCP tool …
CALL 2026-11-29:otterly-up-1 server=otterly tool=list_user_analytics_pages args={"reportId":"01K","from":"2026-11-16","to":"2026-11-29","limit":100,"offset":0}
CALL 2026-11-29:ahrefs-kw-US server=ahrefs tool=site-explorer-organic-keywords OPTIONAL args={"target":"example.com","country":"us","select":"keyword,volume"}
  last error: nothing
CALL 2026-11-29:otterly-up-2 server=claude_ai_Otterly tool=list_user_analytics_pages args={"reportId":"01K","offset":100}`;

describe("planned calls", () => {
  it("parses CALL lines", () => {
    const c = parseCalls(OUT);
    expect(c.map((x) => x.ref)).toEqual(["2026-11-29:otterly-up-1", "2026-11-29:ahrefs-kw-US", "2026-11-29:otterly-up-2"]);
    expect(c[0]!.args).toEqual({ reportId: "01K", from: "2026-11-16", to: "2026-11-29", limit: 100, offset: 0 });
    expect(c[1]!.optional).toBe(true);
    expect(serviceOf(c[2]!.server, ["otterly", "ahrefs"])).toBe("otterly");
  });

  it("knows the three kinds of refs and their inboxes", () => {
    const c = parseCalls([
      `CALL recheck:2026-11-22:ahrefs-kw-US server=ahrefs tool=site-explorer-organic-keywords args={"target":"example.com"}`,
      `CALL catalog:report:01K server=Otterly tool=get_brand_report args={"reportId":"01K"}`,
      `CALL 2026-11-29:gsc-q server=x tool=y args={}`,
    ].join("\n"));
    expect(c.map((x) => [x.kind, inboxPath(x)])).toEqual([
      ["recheck", "data/ahrefs_recheck/pending/inbox/2026-11-22/ahrefs-kw-US.txt"],
      ["ai-search", "ai_search/state/inbox/catalog_report_01K.txt"],
      ["week", "snapshots/2026-11-29/raw/inbox/gsc-q.txt"],
    ]);
  });

  it("answers what it can, collects, stops on the calls it cannot answer", async () => {
    const execs: string[][] = [];
    const written: string[] = [];
    let round = 0;
    const r = await runAnsweringCalls({
      first: ["run", "--as-of", "2026-11-29"],
      async exec(args) {
        execs.push(args); round++;
        if (round === 1) return { exitCode: 2, stdout: OUT };
        // after collect: Otterly asked for one more page; Ahrefs still open
        if (round === 2) return { exitCode: 2, stdout: OUT.split("\n").filter((l) => l.includes("ahrefs")).join("\n") +
          `\nCALL 2026-11-29:otterly-up-3 server=otterly tool=list_user_analytics_pages args={"offset":200}` };
        return { exitCode: 2, stdout: OUT.split("\n").filter((l) => l.includes("ahrefs")).join("\n") };
      },
      async answer(c) { return serviceOf(c.server, ["otterly"]) ? `{"rows":[],"for":"${c.id}"}` : null; },
      async writeFiles(files) { written.push(...files.map((f) => f.path)); },
    });
    expect(execs).toEqual([["run", "--as-of", "2026-11-29"], ["collect"], ["collect"]]);
    expect(written).toEqual(["snapshots/2026-11-29/raw/inbox/otterly-up-1.txt", "snapshots/2026-11-29/raw/inbox/otterly-up-2.txt",
      "snapshots/2026-11-29/raw/inbox/otterly-up-3.txt"]);
    expect(r.complete).toBe(false);
    expect(r.unanswerable.map((c) => c.id)).toEqual(["ahrefs-kw-US"]);
  });

  it("never asks a call twice: a call still open after its answer has failed", async () => {
    let n = 0;
    const r = await runAnsweringCalls({ first: ["run"], exec: async () => ({ exitCode: 2, stdout: OUT }),
      answer: async (c) => { n++; return serviceOf(c.server, ["otterly"]) ? "MCP error: limit reached" : null; }, writeFiles: async () => {} });
    expect(n).toBe(3 + 1); // round 1: 2 Otterly + 1 Ahrefs (cannot); round 2: only Ahrefs is asked again
    expect(r.failed.map((c) => c.id)).toEqual(["otterly-up-1", "otterly-up-2"]);
    expect(r.unanswerable.map((c) => c.id)).toEqual(["ahrefs-kw-US"]);
    expect(r.rounds.length).toBe(2);
  });

  it("answers calls together and keeps their order", async () => {
    let now = 0, most = 0, round = 0;
    const r = await runAnsweringCalls({ first: ["run"], exec: async () => (++round === 1 ? { exitCode: 2, stdout: OUT } : { exitCode: 0, stdout: "" }),
      answer: async (c) => { most = Math.max(most, ++now); await new Promise((ok) => setTimeout(ok, c.id === "otterly-up-1" ? 30 : 5)); now--; return "{}"; }, writeFiles: async () => {} });
    expect(most).toBe(3);
    expect(r.rounds[0]!.answered).toEqual(["2026-11-29:otterly-up-1", "2026-11-29:ahrefs-kw-US", "2026-11-29:otterly-up-2"]);
  });

  it("is complete when the core exits 0", async () => {
    const r = await runAnsweringCalls({ first: ["run"], exec: async () => ({ exitCode: 0, stdout: "COMPLETE" }),
      answer: async () => null, writeFiles: async () => {} });
    expect(r.complete).toBe(true);
  });
});

describe("MCP client", () => {
  it("initializes once, keeps the session, returns text parts; 401 means connect again", async () => {
    const seen: { method: string; session: string | null; auth: string | null }[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      const h = new Headers(init.headers); const body = JSON.parse(String(init.body));
      seen.push({ method: body.method, session: h.get("mcp-session-id"), auth: h.get("authorization") });
      if (body.method === "initialize") return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result: {} }), { headers: { "mcp-session-id": "s1", "content-type": "application/json" } });
      if (body.method === "notifications/initialized") return new Response("", { status: 202 });
      return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: body.id, result: { content: [{ type: "text", text: "{\"a\":1}" }] } })}\n\n`,
        { headers: { "content-type": "text/event-stream" } });
    }) as unknown as typeof fetch;
    const c = new McpClient("https://mcp.example/mcp", "tok", f);
    expect(await c.callTool("t", {})).toEqual(['{"a":1}']);
    expect(await c.callTool("t", {})).toEqual(['{"a":1}']);
    expect(seen.map((s) => s.method)).toEqual(["initialize", "notifications/initialized", "tools/call", "tools/call"]);
    expect(seen[2]!.session).toBe("s1");
    expect(seen[0]!.auth).toBe("Bearer tok");
    const gone = new McpClient("https://mcp.example/mcp", "old", (async () => new Response("", { status: 401 })) as unknown as typeof fetch);
    await expect(gone.callTool("t", {})).rejects.toThrow(/connect the service again/);
  });

  it("marks an error sent as plain text, asks once more only when it may pass by itself", async () => {
    const client = (answers: object[]) => {
      const n = { calls: 0 };
      const f = (async (_u: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        const result = body.method === "tools/call" ? answers[Math.min(n.calls++, answers.length - 1)] : {};
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }), { headers: { "content-type": "application/json" } });
      }) as unknown as typeof fetch;
      return { n, c: new McpClient("https://mcp.example/mcp", "tok", f, 0) };
    };
    const text = (t: string, isError?: boolean) => ({ content: [{ type: "text", text: t }], ...(isError ? { isError } : {}) });
    const passes = client([text("Internal error"), text('{"items":[]}')]);
    expect(await passes.c.callTool("t", {})).toEqual(['{"items":[]}']);
    const stays = client([text("Internal error", true)]);
    expect(await stays.c.callTool("t", {})).toEqual(["MCP error: Internal error"]);
    expect(stays.n.calls).toBe(2);
    const quota = client([text("Monthly limit reached", true)]);
    expect(await quota.c.callTool("t", {})).toEqual(["MCP error: Monthly limit reached"]);
    expect(quota.n.calls).toBe(1);
  });
});

describe("Ahrefs through the API (never its MCP on a server)", () => {
  const call = parseCalls(OUT)[1]!; // server=ahrefs tool=site-explorer-organic-keywords
  const otterly = parseCalls(OUT)[0]!;

  it("maps the tool to the API path and sends the key; errors hide the key", async () => {
    expect(ahrefsApiPath("rank-tracker-competitors-stats")).toBe("rank-tracker/competitors-stats");
    expect(ahrefsApiPath("doc")).toBeNull();
    const seen: { url: string; auth: string | null }[] = [];
    const ok = (async (u: string, init: RequestInit) => {
      seen.push({ url: u, auth: new Headers(init.headers).get("authorization") });
      return new Response('{"keywords":[]}');
    }) as unknown as typeof fetch;
    expect(await ahrefsApiAnswerer("key-123", ok)(call)).toBe('{"keywords":[]}');
    expect(seen[0]!.url).toBe("https://api.ahrefs.com/v3/site-explorer/organic-keywords?target=example.com&country=us&select=keyword%2Cvolume");
    expect(seen[0]!.auth).toBe("Bearer key-123");
    const bad = (async () => new Response("bad key key-123", { status: 403 })) as unknown as typeof fetch;
    const err = await ahrefsApiAnswerer("key-123", bad)(call);
    expect(err).toMatch(/^Error: Ahrefs API site-explorer\/organic-keywords: HTTP 403/);
    expect(err).not.toContain("key-123");
  });

  it("the host sends Ahrefs calls to the API, never to an MCP sign-in", async () => {
    expect(SERVICES).not.toHaveProperty("ahrefs");
    expect(hostAnswerer(null, {})).toBeUndefined();
    const noKey = hostAnswerer({ get: async () => ({ accessToken: "t" }) } as never, {})!;
    expect(await noKey(call)).toBeNull(); // no AHREFS_API_KEY: stays open, even with sign-ins
    expect(isAhrefsCall(call)).toBe(true);
    expect(isAhrefsCall(otterly)).toBe(false);
  });
});
