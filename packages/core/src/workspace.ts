/**
 * The workspace: config, keys and all data of one site, kept in a Store (Vercel Blob, a folder, …).
 * Layout is the same as the local version's workspace folder.
 */
import { ISO3 } from "./countries.js";
import { loadConfig, pyRegex, validate, type Config } from "./config.js";
import { Secrets } from "./secrets.js";
import { readJson, writeJson, type Store } from "./store/index.js";

export const CONFIG_PATH = "config.json";
const EXT = /\.[a-z0-9]{2,5}$/i;

export class NoWorkspace extends Error {}

export class Workspace {
  readonly site: string;
  readonly host: string;
  readonly markets: string[];
  readonly marketsIso3: Set<string>;
  private readonly types: [string, RegExp][];
  private readonly brandRx: RegExp | null;

  constructor(readonly store: Store, readonly cfg: Config, readonly secrets: Secrets) {
    this.site = cfg.site.replace(/\/+$/, "");
    this.host = hostOf(this.site);
    this.types = cfg.page_types.map(([n, rx]) => [n, pyRegex(rx)]);
    this.brandRx = cfg.brand_regex ? pyRegex(cfg.brand_regex, "i") : null;
    this.markets = [...cfg.markets.countries];
    this.marketsIso3 = new Set(this.markets.map((c) => ISO3[c]!.toLowerCase()));
  }

  /** Open the workspace in a store. Throws NoWorkspace when setup has not been done (no config.json). */
  static async open(store: Store, secretKey: string, env: Record<string, string | undefined> = process.env): Promise<Workspace> {
    const raw = await readJson(store, CONFIG_PATH);
    if (raw === null) throw new NoWorkspace("No workspace yet (config.json missing): finish setup first.");
    return new Workspace(store, loadConfig(raw), await Secrets.open(store, secretKey, env));
  }

  /** Validate and save a config (the settings page). Returns the problems; saves nothing if there are any. */
  static async saveConfig(store: Store, user: unknown): Promise<string[]> {
    const problems = validate(loadConfig(user));
    if (!problems.length) await writeJson(store, CONFIG_PATH, user);
    return problems;
  }

  secret(name: string): string | undefined {
    return this.secrets.get(name);
  }
  src<T = Record<string, unknown>>(id: string): T {
    return (this.cfg.sources[id] ?? {}) as T;
  }
  enabled(id: string): boolean {
    return !!this.cfg.sources[id]?.enabled;
  }
  isBrand(query: string): boolean {
    return !!this.brandRx?.test(query);
  }

  /** Normalize any URL/path from any source to a path key: "/blog/x/". null for other hosts. */
  urlKey(u: string | null | undefined): string | null {
    if (!u) return null;
    u = u.trim();
    if (u.startsWith("(")) return null; // GA "(not set)", "(other)"
    let path: string;
    const m = /^(?:https?:)?\/\/([^/?#]*)([^?#]*)/i.exec(u);
    if (m) {
      // split like Python's urlsplit: the path stays exactly as written (no re-encoding)
      if (hostPart(m[1]!) !== this.host) return null;
      path = m[2]!;
    } else {
      path = u.split("?", 1)[0]!.split("#", 1)[0]!;
    }
    if (!path.startsWith("/")) path = "/" + path;
    path = path.replace(/\/{2,}/g, "/");
    if (!path.endsWith("/") && !EXT.test(path)) path += "/";
    return path.toLowerCase();
  }

  section(path: string): string {
    for (const [name, rx] of this.types) if (rx.test(path)) return name;
    return "other";
  }

  excluded(key: string): boolean {
    return this.cfg.exclude_paths.some((p) => (key ?? "").startsWith(p));
  }

  snapDir(asOf: string): string {
    return `snapshots/${asOf}`;
  }
}

function hostOf(url: string): string {
  const m = /^(?:[a-z][a-z0-9+.-]*:)?\/\/([^/?#]*)/i.exec(url);
  return m ? hostPart(m[1]!) : "";
}

/** "user@WWW.Example.com:443" -> "example.com" */
function hostPart(netloc: string): string {
  return netloc.replace(/^.*@/, "").replace(/:\d*$/, "").toLowerCase().replace(/^www\./, "");
}
