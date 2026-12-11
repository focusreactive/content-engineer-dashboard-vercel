/**
 * The core commands a server may run: a fixed registry. A caller (cron, REST API, Slack) picks a job and its options;
 * the options are checked here and turned into an argument list. No free-form commands.
 */
export type Job =
  /** The due week (what the weekly schedule runs). */
  | { kind: "week" }
  /** Given weeks (Sundays), e.g. history. `noCalls`: no Ahrefs/Otterly calls (free). `force`: fetch stored weeks again. */
  | { kind: "backfill"; weeks: string[]; noCalls?: boolean; force?: boolean }
  /** The decay monitor; the newest week by default. */
  | { kind: "analyze"; asOf?: string }
  /** Ahrefs recheck; `monthly` adds the paid monthly check. */
  | { kind: "recheck"; monthly?: boolean }
  /** Rebuild given weeks from their stored raw data, then the read model and the dashboard (after `content-engineer-push`). */
  | { kind: "build"; weeks: string[] }
  /** AI search visibility from Otterly; `budget` caps the calls, `backfill` goes back to each prompt's creation. */
  | { kind: "ai-search"; budget?: number; backfill?: boolean }
  /**
   * Google AI Overviews / AI Mode impressions and clicks (Search Console API, free) for stored weeks, then their
   * rebuild: the given weeks, or every stored week that lacks them (data since 2026-05-18).
   */
  | { kind: "gsc-ai"; weeks?: string[] }
  /**
   * Give up on given weeks' open calls (e.g. a connector's quota is used up): they stay blank, the week's data
   * health says "not collected" with `reason`; then the weeks are rebuilt. `source`: only that source's calls.
   */
  | { kind: "skip"; weeks: string[]; source?: string; reason?: string }
  /**
   * The site's history in portions, newest week first: one run fetches the missing weeks among the last `weeks`
   * (default 52) for about `budget` seconds (default 90), then the server starts the next run, until none are
   * left; a last run (`finish`) rebuilds the history once. The stored weeks are the progress. Google/Bing only unless
   * `calls` (Ahrefs/Otterly calls, which cost units: no unit limit per run then).
   */
  | { kind: "history"; weeks?: number; budget?: number; calls?: boolean; finish?: boolean };

export type JobKind = Job["kind"];
export const JOB_KINDS: JobKind[] = ["week", "backfill", "analyze", "recheck", "ai-search", "build", "gsc-ai", "skip", "history"];
export const MAX_BACKFILL_WEEKS = 26;
/** Search Console keeps 16 months. */
export const MAX_HISTORY_WEEKS = 69;
export const HISTORY_WEEKS = 52;
/** Seconds of fetching per history run; a run also starts a sandbox, installs the core and copies the workspace. */
export const HISTORY_BUDGET_S = 90;

export interface JobPlan {
  /** The first command. */
  first: string[];
  /** The command that stores answered calls, for jobs that plan calls; null = the job plans none. */
  collect: string[] | null;
}

export class BadJob extends Error {}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isSunday = (d: string) => DATE.test(d) && new Date(`${d}T00:00:00Z`).getUTCDay() === 0;

/** Checks an untrusted job (JSON from an API call or Slack) and returns it typed. Throws `BadJob`. */
export function parseJob(input: unknown): Job {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const bool = (k: string) => {
    if (o[k] === undefined) return undefined;
    if (typeof o[k] !== "boolean") throw new BadJob(`${k}: true or false`);
    return o[k] as boolean;
  };
  switch (o.kind) {
    case "week":
      return { kind: "week" };
    case "backfill": {
      const weeks = o.weeks;
      if (!Array.isArray(weeks) || !weeks.length || weeks.length > MAX_BACKFILL_WEEKS)
        throw new BadJob(`weeks: 1 to ${MAX_BACKFILL_WEEKS} dates`);
      for (const w of weeks) if (typeof w !== "string" || !isSunday(w)) throw new BadJob(`weeks: ${String(w)} is not a Sunday (YYYY-MM-DD)`);
      return { kind: "backfill", weeks: [...new Set(weeks as string[])].sort(), noCalls: bool("noCalls"), force: bool("force") };
    }
    case "build": {
      const weeks = o.weeks;
      if (!Array.isArray(weeks) || !weeks.length || weeks.length > MAX_BACKFILL_WEEKS)
        throw new BadJob(`weeks: 1 to ${MAX_BACKFILL_WEEKS} dates`);
      for (const w of weeks) if (typeof w !== "string" || !isSunday(w)) throw new BadJob(`weeks: ${String(w)} is not a Sunday (YYYY-MM-DD)`);
      return { kind: "build", weeks: [...new Set(weeks as string[])].sort() };
    }
    case "skip": {
      const weeks = o.weeks;
      if (!Array.isArray(weeks) || !weeks.length || weeks.length > MAX_BACKFILL_WEEKS)
        throw new BadJob(`weeks: 1 to ${MAX_BACKFILL_WEEKS} dates`);
      for (const w of weeks) if (typeof w !== "string" || !isSunday(w)) throw new BadJob(`weeks: ${String(w)} is not a Sunday (YYYY-MM-DD)`);
      if (o.source !== undefined && (typeof o.source !== "string" || !/^[a-z][a-z0-9_-]{0,40}$/.test(o.source)))
        throw new BadJob("source: a source id such as otterly");
      if (o.reason !== undefined && (typeof o.reason !== "string" || !o.reason.trim() || o.reason.length > 200 || /[\x00-\x1f]/.test(o.reason)))
        throw new BadJob("reason: one line of text, up to 200 characters");
      return {
        kind: "skip", weeks: [...new Set(weeks as string[])].sort(),
        ...(o.source ? { source: o.source as string } : {}), ...(o.reason ? { reason: (o.reason as string).trim() } : {}),
      };
    }
    case "gsc-ai": {
      if (o.weeks === undefined) return { kind: "gsc-ai" };
      const weeks = o.weeks;
      if (!Array.isArray(weeks) || !weeks.length || weeks.length > MAX_BACKFILL_WEEKS)
        throw new BadJob(`weeks: 1 to ${MAX_BACKFILL_WEEKS} dates, or none for every week that lacks the data`);
      for (const w of weeks) if (typeof w !== "string" || !isSunday(w)) throw new BadJob(`weeks: ${String(w)} is not a Sunday (YYYY-MM-DD)`);
      return { kind: "gsc-ai", weeks: [...new Set(weeks as string[])].sort() };
    }
    case "history": {
      const int = (k: string, lo: number, hi: number) => {
        if (o[k] === undefined) return undefined;
        if (!(Number.isInteger(o[k]) && (o[k] as number) >= lo && (o[k] as number) <= hi)) throw new BadJob(`${k}: a whole number from ${lo} to ${hi}`);
        return o[k] as number;
      };
      const job: Job = { kind: "history", weeks: int("weeks", 1, MAX_HISTORY_WEEKS), budget: int("budget", 10, 600), calls: bool("calls"), finish: bool("finish") };
      return Object.fromEntries(Object.entries(job).filter(([, v]) => v !== undefined)) as Job;
    }
    case "analyze":
      if (o.asOf !== undefined && !(typeof o.asOf === "string" && isSunday(o.asOf))) throw new BadJob("asOf: a Sunday (YYYY-MM-DD)");
      return { kind: "analyze", asOf: o.asOf as string | undefined };
    case "recheck":
      return { kind: "recheck", monthly: bool("monthly") };
    case "ai-search":
      if (o.budget !== undefined && !(Number.isInteger(o.budget) && (o.budget as number) > 0 && (o.budget as number) <= 5000))
        throw new BadJob("budget: a whole number from 1 to 5000");
      return { kind: "ai-search", budget: o.budget as number | undefined, backfill: bool("backfill") };
    default:
      throw new BadJob(`kind: one of ${JOB_KINDS.join(", ")}`);
  }
}

export function planJob(job: Job): JobPlan {
  switch (job.kind) {
    case "week":
      return { first: ["run"], collect: ["collect"] };
    case "backfill":
      return {
        first: ["run", "--as-of", ...job.weeks, ...(job.force ? ["--force", "--keep-calls"] : []), ...(job.noCalls ? ["--no-calls"] : [])],
        collect: job.noCalls ? null : ["collect"],
      };
    case "analyze":
      return { first: ["analyze", ...(job.asOf ? ["--as-of", job.asOf] : [])], collect: null };
    case "build":
      return { first: ["build", ...job.weeks], collect: null };
    case "skip":
      return { first: ["skip", ...job.weeks, ...(job.source ? ["--source", job.source] : []), ...(job.reason ? ["--reason", job.reason] : [])], collect: null };
    case "gsc-ai":
      // fetches through the API and rebuilds the weeks it filled
      return { first: ["ai-reports", "fetch", "gsc", ...(job.weeks ? ["--as-of", ...job.weeks] : [])], collect: null };
    case "recheck":
      // `recheck` again stores the answers and writes the result
      return { first: ["recheck", ...(job.monthly ? ["--monthly", "--yes"] : [])], collect: ["recheck"] };
    case "history":
      if (job.finish) return { first: ["history", "--weeks", String(job.weeks ?? HISTORY_WEEKS), "--finish"], collect: null };
      return {
        first: ["history", "--weeks", String(job.weeks ?? HISTORY_WEEKS), "--budget", String(job.budget ?? HISTORY_BUDGET_S), ...(job.calls ? ["--yes"] : ["--no-calls"])],
        collect: job.calls ? ["collect"] : null,
      };
    case "ai-search":
      return {
        first: ["ai-search", "plan", ...(job.budget ? ["--budget", String(job.budget)] : []), ...(job.backfill ? ["--backfill"] : [])],
        collect: ["ai-search", "collect"],
      };
  }
}

export const describeJob = (job: Job) => [job.kind, ...planJob(job).first.slice(1)].join(" ");
