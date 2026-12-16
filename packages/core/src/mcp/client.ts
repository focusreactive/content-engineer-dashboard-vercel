/** Minimal MCP client over Streamable HTTP: initialize once, then tools/call. Returns the result's text parts. */
export class McpError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

/** Errors that may pass by themselves (not a quota, a sign-in or bad arguments). */
const PASSING = /internal (server )?error|timed? ?out|temporar/i;

export class McpClient {
  private session: string | undefined;
  private ready = false;
  private id = 0;
  constructor(private readonly url: string, private readonly token: string, private readonly f: typeof fetch = fetch, private readonly retryMs = 2_000) {}

  private async rpc(body: object) {
    const r = await this.f(this.url, { method: "POST", headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json",
      accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...(this.session ? { "mcp-session-id": this.session } : {}) },
      body: JSON.stringify(body) });
    if (r.status === 401) throw new McpError("the sign-in is no longer valid (401): connect the service again", 401);
    this.session = r.headers.get("mcp-session-id") ?? this.session;
    const text = await r.text();
    if (!r.ok) throw new McpError(`HTTP ${r.status}: ${text.slice(0, 200)}`, r.status);
    if (!text) return null;
    if (r.headers.get("content-type")?.includes("event-stream")) {
      const msgs = text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).filter(Boolean).map((l) => JSON.parse(l));
      return msgs.find((m) => "result" in m || "error" in m) ?? null;
    }
    return JSON.parse(text);
  }

  private starting?: Promise<void>;
  /** Once, also when the first calls come in together. */
  init(): Promise<void> {
    if (this.ready) return Promise.resolve();
    return (this.starting ??= this.start().finally(() => { this.starting = undefined; }));
  }

  private async start() {
    const r = await this.rpc({ jsonrpc: "2.0", id: ++this.id, method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "content-engineer", version: "0.1.0" } } });
    if (r?.error) throw new McpError(`initialize: ${r.error.message}`);
    await this.rpc({ jsonrpc: "2.0", method: "notifications/initialized" });
    this.ready = true;
  }

  /** Text parts of the tool result. A tool error comes back as text too (the core decides what an error looks like). */
  async callTool(name: string, args: Record<string, unknown>): Promise<string[]> {
    await this.init();
    const first = await this.callOnce(name, args);
    if (!first.error || !PASSING.test(first.texts[0] ?? "")) return first.texts;
    await new Promise((ok) => setTimeout(ok, this.retryMs)); // the service's own hiccup: ask once more
    return (await this.callOnce(name, args)).texts;
  }

  private async callOnce(name: string, args: Record<string, unknown>): Promise<{ texts: string[]; error: boolean }> {
    const r = await this.rpc({ jsonrpc: "2.0", id: ++this.id, method: "tools/call", params: { name, arguments: args } });
    if (r?.error) return { texts: [`MCP error: ${r.error.message}`], error: true };
    const parts = (r?.result?.content ?? []) as { type: string; text?: string }[];
    const texts = parts.filter((p) => p.type === "text").map((p) => p.text ?? "");
    // some services send an error as a plain text result ("Internal error"), with or without isError
    if (r?.result?.isError || /^\s*internal (server )?error\b/i.test(texts[0] ?? "")) return { texts: [`MCP error: ${texts.join(" ") || "no text"}`], error: true };
    return { texts, error: false };
  }
}
