/** The project's data functions (GET /api/v1 lists them), read with the viewer's dashboard session. */
export async function api<T>(path: string): Promise<T> {
  const r = await fetch(`/api/v1/${path}`, { credentials: "same-origin" });
  if (r.status === 401) {
    location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
    throw new Error("signed out");
  }
  if (!r.ok) throw new Error(`${path}: ${((await r.json().catch(() => ({}))) as { error?: string }).error ?? r.status}`);
  return r.json() as Promise<T>;
}

export type Kpi = { id: string; label: string; value: number | null; change_pct?: number | null; compared_with?: string; description?: string };
export type Site = { as_of: string; kpis: Kpi[] };
export type Week = { as_of: string; search_clicks?: number | null; visitors?: number | null } & Record<string, unknown>;
export type Weekly = { weeks: Week[] };
type Metric = { value: number | null; change_pct?: number | null };
export type PageRow = { key: string; url: string; title?: string; metrics: Record<string, Metric | undefined> };
export type Pages = { rows: PageRow[] };
