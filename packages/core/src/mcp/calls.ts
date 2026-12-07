/**
 * Answer the core's planned calls on a server. The Python core prints
 *   CALL <ref> server=<name> tool=<tool> [OPTIONAL] args=<json>
 * and takes each answer as a file in an inbox (what `content-engineer submit` writes). Three kinds of refs:
 * - a week's call `<week>:<id>` → `snapshots/<week>/raw/inbox/<id>.txt`;
 * - an Ahrefs recheck `recheck:<week>:<id>` → `data/ahrefs_recheck/pending/inbox/<week>/<id>.txt`;
 * - an AI search (Otterly) call: any other ref, printed by `ai-search` → `ai_search/state/inbox/<id>.txt`.
 */
export type CallKind = "week" | "recheck" | "ai-search";
export interface PlannedCall {
  ref: string; kind: CallKind; week: string; id: string; server: string; tool: string; optional: boolean; args: Record<string, unknown>;
}

const LINE = /^CALL (\S+) server=(\S+) tool=(\S+)( OPTIONAL)? args=(\{.*\})\s*$/;
const WEEK_REF = /^(\d{4}-\d{2}-\d{2}):([A-Za-z0-9_.-]+)$/;
const RECHECK_REF = /^recheck:(\d{4}-\d{2}-\d{2}):([A-Za-z0-9_.-]+)$/;

export function parseCalls(stdout: string): PlannedCall[] {
  const out: PlannedCall[] = [];
  for (const line of stdout.split("\n")) {
    const m = LINE.exec(line.trim());
    if (!m) continue;
    const ref = m[1]!;
    const w = WEEK_REF.exec(ref), r = RECHECK_REF.exec(ref);
    const [kind, week, id]: [CallKind, string, string] = w ? ["week", w[1]!, w[2]!] : r ? ["recheck", r[1]!, r[2]!] : ["ai-search", "", ref];
    out.push({ ref, kind, week, id, server: m[2]!, tool: m[3]!, optional: !!m[4], args: JSON.parse(m[5]!) });
  }
  return out;
}

/** Which connected service answers a call: server names differ between accounts (Otterly, claude_ai_Otterly, …). */
export const serviceOf = (server: string, services: string[]) =>
  services.find((s) => server.toLowerCase().replace(/[^a-z0-9]/g, "").includes(s)) ?? null;

export function inboxPath(c: PlannedCall): string {
  if (c.kind === "week") return `snapshots/${c.week}/raw/inbox/${c.id}.txt`;
  if (c.kind === "recheck") return `data/ahrefs_recheck/pending/inbox/${c.week}/${c.id}.txt`;
  return `ai_search/state/inbox/${c.id.replace(/[^A-Za-z0-9_.-]/g, "_")}.txt`; // as ai_search.Store.inbox
}
