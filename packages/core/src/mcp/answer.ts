import { inboxPath, parseCalls, type PlannedCall } from "./calls.js";

/** Planned calls answered at the same time. */
const PARALLEL = 4;

export interface RunRound { args: string[]; exitCode: number | null; answered: string[]; open: string[] }
export interface AnsweredRun {
  exitCode: number | null; complete: boolean; rounds: RunRound[]; stdout: string;
  /** Calls this server cannot answer (service not connected). */
  unanswerable: PlannedCall[];
  /** Calls answered once and asked again: the service returned an error (quota, sign-in, bad arguments). */
  failed: PlannedCall[];
}

/**
 * Run a core command; while it exits 2 (waiting for planned calls), answer the calls this server can answer,
 * hand the answers over as inbox files, and run `collect`. Stops when the core is done (exit 0), on an error,
 * or when no open call can be answered here (they stay planned, as in the local version).
 */
export async function runAnsweringCalls(o: {
  exec(args: string[]): Promise<{ exitCode: number | null; stdout: string }>;
  first: string[];
  /** The answer text for a call, or null when this server cannot answer it (service not connected). */
  answer(call: PlannedCall): Promise<string | null>;
  writeFiles(files: { path: string; content: string }[]): Promise<void>;
  /** The command that stores answered calls (default `collect`; AI search: `ai-search collect`). */
  collect?: string[];
  maxRounds?: number;
}): Promise<AnsweredRun> {
  const rounds: RunRound[] = [];
  const asked = new Set<string>();
  let args = o.first;
  for (let i = 0; i < (o.maxRounds ?? 20); i++) {
    const r = await o.exec(args);
    const calls = r.exitCode === 2 ? parseCalls(r.stdout) : [];
    const round: RunRound = { args, exitCode: r.exitCode, answered: [], open: calls.map((c) => c.ref) };
    rounds.push(round);
    if (r.exitCode !== 2) return { exitCode: r.exitCode, complete: r.exitCode === 0, rounds, unanswerable: [], failed: [], stdout: r.stdout };
    const files: { path: string; content: string }[] = [];
    const cannot: PlannedCall[] = [], failed: PlannedCall[] = [];
    // a service may take ten seconds per answer: a few at a time, the results in the order of the calls
    const todo = calls.filter((c) => !asked.has(c.ref));
    failed.push(...calls.filter((c) => asked.has(c.ref))); // answered before and still open: the answer was an error
    const texts = new Array<string | null>(todo.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(PARALLEL, todo.length) }, async () => {
      while (next < todo.length) { const n = next++; texts[n] = await o.answer(todo[n]!); }
    }));
    todo.forEach((c, n) => {
      const text = texts[n] ?? null;
      if (text === null) { cannot.push(c); return; }
      asked.add(c.ref);
      files.push({ path: inboxPath(c), content: text });
      round.answered.push(c.ref);
    });
    if (!files.length) return { exitCode: 2, complete: false, rounds, unanswerable: cannot, failed, stdout: r.stdout };
    await o.writeFiles(files);
    args = o.collect ?? ["collect"];
  }
  return { exitCode: 2, complete: false, rounds, unanswerable: [], failed: [], stdout: "" };
}
