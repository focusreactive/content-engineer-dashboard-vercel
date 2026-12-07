/**
 * Workspace config (config.json in the store): defaults, deep merge, validation with readable errors.
 * Same file format as the local version, so a workspace moves between them unchanged.
 * Only the site URL and the Search Console property are required to start; every other source is switched on
 * under `sources.<id>.enabled`.
 */
import { ISO3 } from "./countries.js";

export type Mode = "agent" | "api";

export interface Config {
  schema_version: number;
  site: string;
  sitemap: string;
  exclude_paths: string[];
  gsc_lag_days: number;
  brand_regex: string;
  page_types: [string, string][];
  markets: { name: string; countries: string[] };
  keywords_min: { clicks: number; impressions: number };
  sources: {
    gsc: { enabled: boolean; property: string; url_inspection: boolean; inspection_workers: number };
    ga4: { enabled: boolean; property: string; hostnames: string[] };
    bing: { enabled: boolean; site: string };
    page: { enabled: boolean };
    ahrefs: {
      enabled: boolean; mode: Mode; target: string; target_mode: string; countries: string[]; compare_days: number;
      rank_tracker: { project_id: number | null; device: string }; backlinks_every_weeks: number; row_cap: number;
      keyword_metrics: { refresh_days: number }; max_units_per_run: number | null;
    };
    otterly: {
      enabled: boolean; mode: Mode; report_id: string; user_agents: string[]; page_limit: number;
      window_days: number; logs_from: string;
    };
    [id: string]: { enabled?: boolean; [k: string]: unknown };
  };
  ai_search: {
    enabled: boolean; workspace_id: string; reports: unknown[]; brand: string; brand_domain: string;
    topics: unknown[]; max_share_of_remaining: number;
  };
  ai_reports: { gsc: boolean; bing: boolean; schedule: boolean };
  analysis: {
    auto: boolean; lint: boolean;
    decay: {
      commercial_regex: string; section_weights: Record<string, number>; section_merge: Record<string, string>;
      ai_from: string; internal_referrers: string;
    };
    dashboard_url: string; report_url: string;
  };
  plugins: Record<string, unknown>;
  schedule: { weekday: string; time: string };
  versions: { keep: number };
  [k: string]: unknown;
}

export const DEFAULTS: Config = {
  schema_version: 1,
  site: "", // https://example.com (no trailing slash)
  sitemap: "", // default: <site>/sitemap.xml
  exclude_paths: [], // URL path prefixes left out of every output
  gsc_lag_days: 3, // a week is due once its Sunday is this many days old
  brand_regex: "", // queries matching it count as brand (case-insensitive); empty = none
  page_types: [["home", "^/$"], ["blog", "^/blog/"]], // ordered [type, path regex]; first match wins; else "other"
  markets: { name: "", countries: [] }, // target markets, ISO 3166 alpha-2
  keywords_min: { clicks: 1, impressions: 50 },
  sources: {
    gsc: { enabled: true, property: "", url_inspection: true, inspection_workers: 40 },
    ga4: { enabled: false, property: "", hostnames: [] },
    bing: { enabled: false, site: "" },
    page: { enabled: true },
    ahrefs: {
      enabled: false, mode: "api", target: "", target_mode: "domain", countries: ["US", "GB"], compare_days: 28,
      rank_tracker: { project_id: null, device: "desktop" }, backlinks_every_weeks: 4, row_cap: 250,
      keyword_metrics: { refresh_days: 28 }, max_units_per_run: null,
    },
    otterly: {
      enabled: false, mode: "api", report_id: "", user_agents: ["ChatGPT-User", "Claude-User", "Perplexity-User"],
      page_limit: 100, window_days: 14, logs_from: "",
    },
  },
  ai_search: { enabled: false, workspace_id: "", reports: [], brand: "", brand_domain: "", topics: [], max_share_of_remaining: 0.5 },
  ai_reports: { gsc: false, bing: false, schedule: true },
  analysis: {
    auto: true, lint: true,
    decay: { commercial_regex: "", section_weights: {}, section_merge: {}, ai_from: "", internal_referrers: "" },
    dashboard_url: "", report_url: "",
  },
  plugins: {},
  schedule: { weekday: "wednesday", time: "09:00" },
  versions: { keep: 5 },
};

export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
export const MODES: readonly Mode[] = ["agent", "api"];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Deep merge: objects merge key by key, everything else (arrays included) is replaced. Inputs are not changed. */
export function merge<T>(base: T, over: unknown): T {
  const out = structuredClone(base) as Record<string, unknown>;
  if (!isObj(over)) return out as T;
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(out[k]) ? merge(out[k], v) : structuredClone(v);
  return out as T;
}

/** Config from the parsed config.json: defaults filled in, derived values set. */
export function loadConfig(user: unknown): Config {
  const cfg = merge(DEFAULTS, user);
  const site = cfg.site.replace(/\/+$/, "");
  if (!cfg.sitemap && site) cfg.sitemap = site + "/sitemap.xml";
  if (!cfg.sources.bing.site && site) cfg.sources.bing.site = site + "/";
  const a = cfg.sources.ahrefs;
  if (!a.target && site) a.target = site.replace(/^https?:\/\/(www\.)?/, "").replace(/^\/+|\/+$/g, "");
  return cfg;
}

/**
 * A config regex (written for Python's `re` in the local version) as a JavaScript RegExp.
 * The inline flag "(?i)" at the start is turned into the "i" flag; other Python-only syntax is an error.
 */
export function pyRegex(rx: string, flags = ""): RegExp {
  let src = rx;
  if (src.startsWith("(?i)")) { src = src.slice(4); if (!flags.includes("i")) flags += "i"; }
  src = src.replace(/\(\?P<(\w+)>/g, "(?<$1>").replace(/\(\?P=(\w+)\)/g, "\\k<$1>");
  return new RegExp(src, flags);
}

/** Human-readable problems; empty list = valid. Messages match the local version. */
export function validate(cfg: Config): string[] {
  const err: string[] = [];
  const need = (cond: unknown, path: string, msg: string) => { if (!cond) err.push(`${path}: ${msg}`); };
  const site = cfg.site ?? "";
  need(/^https?:\/\/[^/\s]+$/.test(site.replace(/\/+$/, "")), "site",
    `must be the site's base URL like https://example.com (got ${JSON.stringify(site)})`);
  need(Array.isArray(cfg.exclude_paths) && cfg.exclude_paths.every((p) => typeof p === "string" && p.startsWith("/")),
    "exclude_paths", "must be a list of paths starting with '/'");
  need(Number.isInteger(cfg.gsc_lag_days) && cfg.gsc_lag_days >= 0 && cfg.gsc_lag_days <= 14, "gsc_lag_days",
    "must be a whole number of days, 0-14");
  const regexes: [string, unknown][] = [["brand_regex", cfg.brand_regex ?? ""],
    ...(cfg.page_types ?? []).map((t, i): [string, unknown] => [`page_types[${i}]`, Array.isArray(t) && t.length === 2 ? t[1] : null])];
  for (const [name, rx] of regexes) {
    if (typeof rx !== "string") { err.push(`${name}: must be [type, regex]`); continue; }
    try { pyRegex(rx); } catch (e) { err.push(`${name}: invalid regular expression (${(e as Error).message})`); }
  }
  const bad = (cfg.markets?.countries ?? []).filter((c) => !(c in ISO3));
  need(!bad.length, "markets.countries", `unknown ISO 3166 alpha-2 codes: ${bad.join(", ")}`);
  const s = cfg.sources;
  need(s.gsc?.enabled, "sources.gsc.enabled", "Search Console is required (it defines the core metrics)");
  need(/^(sc-domain:[^/\s]+|https?:\/\/\S+\/)$/.test(s.gsc?.property ?? ""), "sources.gsc.property",
    "must be like sc-domain:example.com or https://example.com/");
  if (s.ga4?.enabled) {
    need(/^properties\/\d+$/.test(s.ga4.property ?? ""), "sources.ga4.property",
      "must be like properties/123456789 (GA4 Admin > Property details)");
    need(s.ga4.hostnames?.length, "sources.ga4.hostnames",
      "list the live hostnames (e.g. example.com, www.example.com); other hosts are ignored");
  }
  for (const sid of ["ahrefs", "otterly"] as const)
    if (s[sid]?.enabled) need(MODES.includes(s[sid].mode), `sources.${sid}.mode`, `must be one of ${MODES.join(", ")}`);
  if (s.ahrefs?.enabled)
    need(s.ahrefs.countries?.length && s.ahrefs.countries.every((c) => c in ISO3), "sources.ahrefs.countries",
      'list ISO alpha-2 country codes, e.g. ["US", "GB"]');
  if (s.otterly?.enabled) need(s.otterly.report_id, "sources.otterly.report_id", "the Otterly brand report id is required");
  need(WEEKDAYS.includes(cfg.schedule?.weekday), "schedule.weekday", `one of ${WEEKDAYS.join(", ")}`);
  need(/^([01]\d|2[0-3]):[0-5]\d$/.test(cfg.schedule?.time ?? ""), "schedule.time", "HH:MM, 24h");
  need(Number.isInteger(cfg.versions?.keep) && cfg.versions.keep >= 0, "versions.keep",
    "number of previous versions to keep (0 = none)");
  return err;
}
