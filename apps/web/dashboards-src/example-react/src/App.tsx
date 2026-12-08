// An example of a project's own dashboard in React with shadcn/ui and the main dashboard's theme. Copy this folder
// (dashboards-src/<name>/) to start another one; `npm run build` builds it into dashboards/<name>/, served at /d/<name>/.
import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api, type Pages, type Site, type Weekly } from "./api";

const fmt = (v: number | null | undefined, digits = 0) => (v == null ? "–" : v.toLocaleString("en", { maximumFractionDigits: digits }));
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function Change({ pct }: { pct?: number | null }) {
  if (pct == null) return null;
  return <span className={pct >= 0 ? "text-good" : "text-bad"}>{pct >= 0 ? "▲" : "▼"} {fmt(Math.abs(pct) * 100, 1)}%</span>;
}

// One measure per chart (as in the main dashboard): clicks and visitors differ by an order of magnitude.
// --chart-1… are the dashboard's own series colours (theme.css).
const CHARTS: { key: string; title: string; config: ChartConfig }[] = [
  { key: "search_clicks", title: "Search clicks", config: { search_clicks: { label: "Search clicks", color: "var(--chart-1)" } } },
  { key: "visitors", title: "Visitors", config: { visitors: { label: "Visitors", color: "var(--chart-2)" } } },
];

function WeeklyChart({ weeks, k, config }: { weeks: Weekly["weeks"]; k: string; config: ChartConfig }) {
  return (
    <ChartContainer config={config} className="aspect-auto h-56 w-full">
      <LineChart data={weeks} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="as_of" tickFormatter={day} tickLine={false} axisLine={false} minTickGap={24} />
        <YAxis tickFormatter={(v: number) => fmt(v)} tickLine={false} axisLine={false} width={44} />
        <ChartTooltip content={<ChartTooltipContent labelFormatter={(v) => day(String(v))}
          className="[&_.font-mono]:font-sans [&_.justify-between]:gap-4" />} />
        <Line dataKey={k} stroke={`var(--color-${k})`} strokeWidth={2} dot={false} isAnimationActive={false} />
      </LineChart>
    </ChartContainer>
  );
}

export function App() {
  const [site, setSite] = useState<Site>();
  const [weekly, setWeekly] = useState<Weekly>();
  const [pages, setPages] = useState<Pages>();
  const [error, setError] = useState("");
  const [range, setRange] = useState("26");

  useEffect(() => {
    const load = () =>
      Promise.all([api<Site>("site"), api<Weekly>("site/weekly"), api<Pages>("pages?limit=10&sort=gsc_clicks")])
        .then(([s, w, p]) => { setSite(s); setWeekly(w); setPages(p); setError(""); })
        .catch((e: Error) => { if (e.message !== "signed out") setError(e.message); });
    void load();
    // a new run's numbers when the tab comes back
    const onShow = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, []);

  const weeks = (weekly?.weeks ?? []).slice(-Number(range));

  return (
    <main className="mx-auto max-w-6xl space-y-4 p-6">
      <header className="flex items-baseline justify-between">
        <h1 className="text-xl font-semibold">Weekly overview</h1>
        <span className="text-sm text-muted-foreground">{site ? `data as of ${day(site.as_of)}` : "loading…"}</span>
      </header>
      {error && <p className="text-sm text-bad">{error}</p>}

      <section className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
        {(site?.kpis ?? []).slice(0, 6).map((k) => (
          <Card key={k.id} size="sm" title={k.description}>
            <CardHeader>
              <CardDescription>{k.label}</CardDescription>
              <div className="text-2xl font-semibold tabular-nums">{fmt(k.value, (k.value ?? 0) < 100 ? 1 : 0)}</div>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground"><Change pct={k.change_pct} /> {k.compared_with}</CardContent>
          </Card>
        ))}
      </section>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <CardTitle>28 days, by week</CardTitle>
          <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={range} onValueChange={(v) => v && setRange(v)} aria-label="Range">
            <ToggleGroupItem value="13">3M</ToggleGroupItem>
            <ToggleGroupItem value="26">6M</ToggleGroupItem>
            <ToggleGroupItem value="52">1Y</ToggleGroupItem>
          </ToggleGroup>
        </CardHeader>
        <CardContent>
          <div className="grid gap-6 md:grid-cols-2">
            {CHARTS.map((c) => (
              <figure key={c.key} className="space-y-1">
                <figcaption className="text-sm font-medium">{c.title}</figcaption>
                <WeeklyChart weeks={weeks} k={c.key} config={c.config} />
              </figure>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Pages with the most search clicks (28 days)</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Page</TableHead>
                <TableHead className="text-right">Clicks</TableHead>
                <TableHead className="text-right">Change</TableHead>
                <TableHead className="text-right">Impressions</TableHead>
                <TableHead className="text-right">Position</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(pages?.rows ?? []).map((p) => (
                <TableRow key={p.key}>
                  <TableCell className="max-w-md truncate">
                    <a href={p.url} target="_blank" rel="noopener" title={p.key} className="text-brand hover:underline">{p.title ?? p.key}</a>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{fmt(p.metrics.gsc_clicks?.value)}</TableCell>
                  <TableCell className="text-right tabular-nums"><Change pct={p.metrics.gsc_clicks?.change_pct} /></TableCell>
                  <TableCell className="text-right tabular-nums">{fmt(p.metrics.gsc_impr?.value)}</TableCell>
                  <TableCell className="text-right tabular-nums">{fmt(p.metrics.gsc_pos?.value, 1)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </main>
  );
}
