/** Minimal MCP client over Streamable HTTP: initialize once, then tools/call. Returns the result's text parts. */
export class McpError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

export class McpClient {
  private session: string | undefined;
  private ready = false;
  private id = 0;
  constructor(private readonly url: string, private readonly token: string, private readonly f: typeof fetch = fetch) {}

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

  async init() {
    if (this.ready) return;
    const r = await this.rpc({ jsonrpc: "2.0", id: ++this.id, method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "content-engineer", version: "0.1.0" } } });
    if (r?.error) throw new McpError(`initialize: ${r.error.message}`);
    await this.rpc({ jsonrpc: "2.0", method: "notifications/initialized" });
    this.ready = true;
  }

  /** Text parts of the tool result. A tool error comes back as text too (the core decides what an error looks like). */
  async callTool(name: string, args: Record<string, unknown>): Promise<string[]> {
    await this.init();
    const r = await this.rpc({ jsonrpc: "2.0", id: ++this.id, method: "tools/call", params: { name, arguments: args } });
    if (r?.error) return [`MCP error: ${r.error.message}`];
    const parts = (r?.result?.content ?? []) as { type: string; text?: string }[];
    return parts.filter((p) => p.type === "text").map((p) => p.text ?? "");
  }
}
