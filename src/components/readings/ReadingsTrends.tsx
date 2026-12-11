"use client";

import { ReadingsSparkline } from "@/components/readings/ReadingsCharts";
import { computeSeriesStats, formatReadingValue } from "@/lib/readingsEngine";
import type {
  ReadingChartRange,
  ReadingEntry,
  ReadingSeries,
} from "@/types/readings";

export function ReadingsTrends({
  series,
  readingsBySeries,
  chartRange,
  onChangeChartRange,
  onSelectSeries,
}: {
  series: ReadingSeries[];
  readingsBySeries: Map<string, ReadingEntry[]>;
  chartRange: ReadingChartRange;
  onChangeChartRange: (r: ReadingChartRange) => void;
  onSelectSeries: (id: string) => void;
}) {
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Trends</h1>
          <p className="mt-0.5 text-xs text-[var(--rd-muted)]">
            Shaded area is your range for each reading.
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-full border border-[var(--rd-border)] bg-[var(--rd-card)] p-1">
          {(["1y", "5y", "all"] as ReadingChartRange[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onChangeChartRange(r)}
              className={`min-h-[32px] rounded-full px-3 text-xs font-semibold ${
                chartRange === r
                  ? "bg-[var(--rd-accent)] text-[var(--rd-on-accent)]"
                  : "text-[var(--rd-muted)]"
              }`}
            >
              {r === "all" ? "All" : r}
            </button>
          ))}
        </div>
      </header>

      {series.length === 0 ? (
        <div className="rounded-[24px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-6 text-sm text-[var(--rd-muted)]">
          Add a reading series to see trends here.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {series.map((s) => {
            const list = readingsBySeries.get(s.id) ?? [];
            const stats = computeSeriesStats(s, list);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectSeries(s.id)}
                className="flex flex-col justify-between rounded-[22px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-4 text-left transition-colors hover:border-[var(--rd-border-strong)]"
              >
                <div>
                  <div className="truncate text-xs text-[var(--rd-muted)]">
                    {s.name}
                  </div>
                  <div className="mt-1 flex items-baseline gap-1">
                    <span className="rd-num text-xl text-[var(--rd-text)]">
                      {stats.latest ? formatReadingValue(s, stats.latest) : "—"}
                    </span>
                    {s.unit && (
                      <span className="text-[11px] text-[var(--rd-muted)]">
                        {s.unit}
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-3">
                  <ReadingsSparkline
                    series={s}
                    readings={list}
                    range={chartRange}
                    height={64}
                  />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
