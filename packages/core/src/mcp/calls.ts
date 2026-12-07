/**
 * Answer the core's planned calls on a server. The Python core prints
 *   CALL <week>:<id> server=<name> tool=<tool> [OPTIONAL] args=<json>
 * and takes each answer as a file `snapshots/<week>/raw/inbox/<id>.txt` (what `content-engineer submit` writes).
 */
export interface PlannedCall { ref: string; week: string; id: string; server: string; tool: string; optional: boolean; args: Record<string, unknown> }

const LINE = /^CALL (\d{4}-\d{2}-\d{2}):(\S+) server=(\S+) tool=(\S+)( OPTIONAL)? args=(\{.*\})\s*$/;

export function parseCalls(stdout: string): PlannedCall[] {
  const out: PlannedCall[] = [];
  for (const line of stdout.split("\n")) {
    const m = LINE.exec(line.trim());
    if (m) out.push({ ref: `${m[1]}:${m[2]}`, week: m[1]!, id: m[2]!, server: m[3]!, tool: m[4]!, optional: !!m[5], args: JSON.parse(m[6]!) });
  }
  return out;
}

/** Which connected service answers a call: server names differ between accounts (Otterly, claude_ai_Otterly, …). */
export const serviceOf = (server: string, services: string[]) =>
  services.find((s) => server.toLowerCase().replace(/[^a-z0-9]/g, "").includes(s)) ?? null;

export const inboxPath = (c: PlannedCall) => `snapshots/${c.week}/raw/inbox/${c.id}.txt`;
