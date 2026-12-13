type Point = { month: string; value: number };

function monthLabel(month: string, style: "short" | "long") {
  const [year, value] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, value - 1, 1));
  return new Intl.DateTimeFormat("en", style === "short" ? { month: "short", timeZone: "UTC" } : { month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}

/**
 * Single-series monthly bar chart. One hue (the title names the series, so no
 * legend), thin bars with a rounded data end on a shared baseline, a per-bar
 * tooltip on hover and keyboard focus, and the same numbers as a table.
 */
export default function MonthlyBarChart({ title, description, unit, points }: {
  title: string;
  description: string;
  unit: string;
  points: Point[];
}) {
  const max = Math.max(1, ...points.map((point) => point.value));
  const total = points.reduce((sum, point) => sum + point.value, 0);
  const peak = points.reduce<Point | null>((best, point) => (!best || point.value > best.value ? point : best), null);
  // Label every month when there is room, otherwise every third one.
  const labelEvery = points.length > 12 ? 3 : 1;
  const ticks = [max, Math.round(max / 2), 0].filter((value, index, all) => all.indexOf(value) === index);

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-900">{title}</h2>
          <p className="mt-1 text-sm text-slate-500">{description}</p>
        </div>
        <p className="text-right">
          <span className="block text-2xl font-bold tabular-nums text-slate-900">{total.toLocaleString()}</span>
          <span className="text-xs text-slate-500">{unit} in {points.length} months</span>
        </p>
      </div>

      <div className="mt-6 flex gap-2" aria-hidden="true">
        <div className="flex h-44 flex-col justify-between pb-0 text-right text-[11px] tabular-nums text-slate-400">
          {ticks.map((tick) => <span key={tick} className="-translate-y-1/2 leading-none">{tick.toLocaleString()}</span>)}
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-44">
            <div className="absolute inset-x-0 top-0 border-t border-dashed border-slate-100" />
            <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-slate-100" />
          </div>
          <div className="relative flex h-44 items-end gap-[2px] border-b border-slate-300">
            {points.map((point) => {
              const height = point.value ? Math.max(3, (point.value / max) * 100) : 0;
              return (
                <div key={point.month} tabIndex={0} aria-label={`${monthLabel(point.month, "long")}: ${point.value} ${unit}`}
                  className="group relative flex h-full min-w-0 flex-1 items-end justify-center rounded-t outline-none hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:ring-2 focus-visible:ring-teal-600">
                  <div className="w-full max-w-7 rounded-t-[4px] bg-teal-600 group-hover:bg-teal-700 group-focus-visible:bg-teal-700" style={{ height: `${height}%` }} />
                  <div role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg group-hover:block group-focus-visible:block">
                    <span className="block text-slate-300">{monthLabel(point.month, "long")}</span>
                    <strong className="tabular-nums">{point.value.toLocaleString()}</strong> {unit}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex gap-[2px]">
            {points.map((point, index) => (
              <span key={point.month} className="min-w-0 flex-1 text-center text-[11px] text-slate-500">
                {(points.length - 1 - index) % labelEvery === 0 ? monthLabel(point.month, "short") : ""}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">{peak && peak.value > 0 ? `Peak: ${monthLabel(peak.month, "long")} (${peak.value.toLocaleString()})` : `No ${unit} in this period.`}</p>
        <details className="text-xs text-slate-600">
          <summary className="cursor-pointer font-semibold text-teal-800">View as table</summary>
          <table className="mt-2 w-full min-w-48 text-left">
            <caption className="sr-only">{title} per month</caption>
            <thead><tr><th scope="col" className="py-1 pr-4 font-semibold">Month</th><th scope="col" className="py-1 text-right font-semibold">{unit}</th></tr></thead>
            <tbody>{points.map((point) => <tr key={point.month} className="border-t border-slate-100"><td className="py-1 pr-4">{monthLabel(point.month, "long")}</td><td className="py-1 text-right tabular-nums">{point.value.toLocaleString()}</td></tr>)}</tbody>
          </table>
        </details>
      </div>
    </article>
  );
}
