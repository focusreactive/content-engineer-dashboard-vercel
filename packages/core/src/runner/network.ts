/**
 * Where a run's sandbox may connect (`networkPolicy` of `@vercel/sandbox`): installing the core, the data sources the
 * core calls itself, and the client's site (pages, sitemap). Planned calls (Otterly MCP, Ahrefs API) are made by
 * the host, not the sandbox. Plugins that fetch elsewhere add their hosts (`extra`).
 */
export const INSTALL_HOSTS = ["astral.sh", "releases.astral.sh", "*.astral.sh", "github.com", "*.githubusercontent.com", "pypi.org", "files.pythonhosted.org"];
export const SOURCE_HOSTS = ["*.googleapis.com", "ssl.bing.com", "api.ahrefs.com"];

const hostOf = (u: unknown): string | null => {
  if (typeof u !== "string" || !u) return null;
  try {
    return new URL(u.includes("://") ? u : `https://${u}`).hostname.toLowerCase() || null;
  } catch {
    return null;
  }
};

/** The site's hosts from config.json: site, sitemap, Bing site, GA4 hostnames; with and without `www.`. */
export function siteHosts(cfg: Record<string, unknown>): string[] {
  const src = (cfg.sources ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const raw = [cfg.site, cfg.sitemap, src.bing?.site, ...((src.ga4?.hostnames as unknown[]) ?? [])];
  const out = new Set<string>();
  for (const h of raw.map(hostOf)) {
    if (!h) continue;
    out.add(h);
    out.add(h.startsWith("www.") ? h.slice(4) : `www.${h}`);
  }
  return [...out].sort();
}

const HOST = /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export function networkAllowList(cfg: Record<string, unknown>, extra: string[] = []): string[] {
  for (const h of extra) if (!HOST.test(h)) throw new Error(`network: "${h}" is not a host name (*.example.com allowed)`);
  return [...new Set([...INSTALL_HOSTS, ...SOURCE_HOSTS, ...siteHosts(cfg), ...extra])];
}
