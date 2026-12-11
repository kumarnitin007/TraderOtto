"use client";

import { useRef } from "react";
import { ArrowDown, ArrowUp, Check, GripVertical, Plus, Upload } from "lucide-react";
import {
  ReadingsAreaChart,
  ReadingsRangeBar,
  ReadingsSparkline,
} from "@/components/readings/ReadingsCharts";
import {
  computeSeriesStats,
  describeRangeDistance,
  formatRangeLabel,
  formatReadingValue,
} from "@/lib/readingsEngine";
import type {
  ReadingChartRange,
  ReadingEntry,
  ReadingSeries,
} from "@/types/readings";

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

export function ReadingsOverview({
  series,
  readingsBySeries,
  chartRange,
  onChangeChartRange,
  reorderMode,
  onToggleReorder,
  onMoveSeries,
  onSelectSeries,
  onOpenAdd,
  onOpenTemplates,
  onImportCsv,
}: {
  series: ReadingSeries[];
  readingsBySeries: Map<string, ReadingEntry[]>;
  chartRange: ReadingChartRange;
  onChangeChartRange: (r: ReadingChartRange) => void;
  reorderMode: boolean;
  onToggleReorder: () => void;
  onMoveSeries: (index: number, direction: -1 | 1) => void;
  onSelectSeries: (id: string) => void;
  onOpenAdd: (seriesId?: string) => void;
  onOpenTemplates: () => void;
  onImportCsv: (file: File) => void;
}) {
  const emptyFileRef = useRef<HTMLInputElement | null>(null);
  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  if (series.length === 0) {
    return (
      <div className="space-y-5">
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Readings</h1>
            <p className="text-xs text-[var(--rd-muted)]">{todayLabel}</p>
          </div>
        </header>
        <div className="rounded-[24px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-6 text-center">
          <p className="text-base font-semibold text-[var(--rd-text)]">
            No series yet
          </p>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-[var(--rd-muted)]">
            Pick a ready-made template or create your own numeric series. Ranges are
            always editable and stay on your account.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={onOpenTemplates}
              className="min-h-[44px] rounded-full bg-[var(--rd-accent)] px-5 text-sm font-semibold text-[var(--rd-on-accent)]"
            >
              Browse templates
            </button>
            <input
              ref={emptyFileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportCsv(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => emptyFileRef.current?.click()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--rd-border-strong)] bg-[var(--rd-dock)] px-5 text-sm font-semibold text-[var(--rd-text)]"
            >
              <Upload size={15} /> Import CSV
            </button>
          </div>
        </div>
      </div>
    );
  }

  const hero = series[0];
  const heroReadings = readingsBySeries.get(hero.id) ?? [];
  const heroStats = computeSeriesStats(hero, heroReadings);
  const rest = series.slice(1);

  const inRangeCount = series.filter((s) => {
    const r = readingsBySeries.get(s.id) ?? [];
    const st = computeSeriesStats(s, r);
    return st.status === "in_range";
  }).length;

  const staleSeries = series.find((s) => {
    const r = readingsBySeries.get(s.id) ?? [];
    return computeSeriesStats(s, r).isStale;
  });

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h1 className="text-2xl font-bold tracking-tight">Readings</h1>
          <span className="text-xs text-[var(--rd-muted)]">
            {inRangeCount} of {series.length} in range · {todayLabel}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {series.length > 1 && (
            <button
              type="button"
              onClick={onToggleReorder}
              className={`min-h-[38px] rounded-full border px-3.5 text-xs font-semibold ${
                reorderMode
                  ? "border-[var(--rd-accent)] bg-[var(--rd-accent-tint)] text-[var(--rd-accent)]"
                  : "border-[var(--rd-border-strong)] bg-[var(--rd-card)] text-[var(--rd-soft)]"
              }`}
            >
              {reorderMode ? (
                <span className="inline-flex items-center gap-1">
                  <Check size={14} /> Done
                </span>
              ) : (
                "Edit order"
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenAdd(hero.id)}
            className="hidden min-h-[40px] items-center gap-1.5 rounded-full bg-[var(--rd-accent)] px-4 text-xs font-semibold text-[var(--rd-on-accent)] lg:inline-flex"
          >
            <Plus size={15} strokeWidth={2.5} /> Add reading
          </button>
        </div>
      </header>

      {/* Desktop 2-column top section; mobile stacks hero then 2-col tile grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Hero card */}
        <div
          onClick={() => !reorderMode && onSelectSeries(hero.id)}
          role={reorderMode ? undefined : "button"}
          tabIndex={reorderMode ? undefined : 0}
          onKeyDown={(e) => {
            if (!reorderMode && (e.key === "Enter" || e.key === " ")) {
              e.preventDefault();
              onSelectSeries(hero.id);
            }
          }}
          className="cursor-pointer rounded-[24px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-5 transition-colors hover:border-[var(--rd-border-strong)] lg:col-span-8"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[var(--rd-muted)]">
                {hero.name}
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="rd-num text-4xl text-[var(--rd-text)] lg:text-5xl">
                  {heroStats.latest ? formatReadingValue(hero, heroStats.latest) : "—"}
                </span>
                {hero.unit && (
                  <span className="text-sm text-[var(--rd-muted)]">{hero.unit}</span>
                )}
              </div>
            </div>

            <div className="flex flex-col items-end gap-2">
              {heroStats.latest && (
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    heroStats.status === "in_range"
                      ? "bg-[var(--rd-accent-tint)] text-[var(--rd-accent)]"
                      : heroStats.status === "above_range" ||
                          heroStats.status === "below_range"
                        ? "bg-[var(--rd-warn-tint)] text-[var(--rd-warn)]"
                        : "bg-[var(--rd-dock)] text-[var(--rd-muted)]"
                  }`}
                >
                  {describeRangeDistance(hero, heroStats.latest)}
                </span>
              )}
              <div
                className="hidden items-center gap-1 lg:flex"
                onClick={(e) => e.stopPropagation()}
              >
                {(["1y", "5y", "all"] as ReadingChartRange[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onChangeChartRange(r)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                      chartRange === r
                        ? "bg-[var(--rd-accent)] text-[var(--rd-on-accent)]"
                        : "text-[var(--rd-muted)] hover:text-[var(--rd-text)]"
                    }`}
                  >
                    {r === "all" ? "All" : r}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-4 lg:hidden">
            <ReadingsSparkline series={hero} readings={heroReadings} height={64} />
          </div>
          <div className="mt-4 hidden lg:block">
            <ReadingsAreaChart
              series={hero}
              readings={heroReadings}
              range={chartRange}
              height={210}
            />
          </div>
        </div>

        {/* Desktop right summary rail */}
        <div className="hidden flex-col gap-3 lg:col-span-4 lg:flex">
          <div className="rounded-[22px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-4">
            <div className="text-[11px] font-medium text-[var(--rd-muted)]">
              Steady stretch
            </div>
            <div className="rd-num mt-1 text-xl text-[var(--rd-text)]">
              {heroStats.streakInRange > 0
                ? `${heroStats.streakInRange} in range`
                : "No active streak"}
            </div>
            <div className="mt-1 text-xs text-[var(--rd-muted)]">
              {heroStats.streakInRange > 0 && formatRangeLabel(hero)
                ? `${heroStats.streakInRange} readings in a row inside ${formatRangeLabel(hero)} ${hero.unit}`.trim()
                : "Log readings inside your range to build a streak."}
            </div>
          </div>

          {staleSeries && (
            <button
              type="button"
              onClick={() => onOpenAdd(staleSeries.id)}
              className="rounded-[22px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-4 text-left hover:border-[var(--rd-border-strong)]"
            >
              <div className="text-[11px] font-medium text-[var(--rd-muted)]">
                Needs a reading
              </div>
              <div className="mt-1 text-base font-semibold text-[var(--rd-text)]">
                {staleSeries.name}
              </div>
              <div className="mt-0.5 text-xs text-[var(--rd-muted)]">
                {(() => {
                  const st = computeSeriesStats(
                    staleSeries,
                    readingsBySeries.get(staleSeries.id) ?? []
                  );
                  return st.latest
                    ? `Last read ${formatShortDate(st.latest.recordedAt)}`
                    : "No readings yet";
                })()}
              </div>
            </button>
          )}

          <div className="rounded-[22px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-4">
            <div className="text-[11px] font-medium text-[var(--rd-muted)]">Setup</div>
            <div className="mt-1.5 space-y-1 text-xs text-[var(--rd-soft)]">
              <div>
                Range: {formatRangeLabel(hero) ?? "Not set"}{" "}
                {hero.aiOverrides ? "(personalized)" : ""}
              </div>
              <div>Priority: {hero.pinLevel}</div>
              {hero.reminder && hero.reminder.cadence !== "none" && (
                <div>
                  Reminder: {hero.reminder.cadence} {hero.reminder.time}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 2-column grid of tiles (5 cols on desktop) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {rest.map((s, idx) => {
          const sReadings = readingsBySeries.get(s.id) ?? [];
          const st = computeSeriesStats(s, sReadings);
          const rangeLabel = formatRangeLabel(s);
          const caption = st.isStale && st.latest
            ? `Last read ${formatShortDate(st.latest.recordedAt)}`
            : st.latest
              ? st.status === "in_range" && rangeLabel
                ? `In range ${rangeLabel}`
                : describeRangeDistance(s, st.latest)
              : rangeLabel
                ? `Starting range ${rangeLabel}`
                : "No readings yet";

          const actualIndex = idx + 1;
          return (
            <div
              key={s.id}
              onClick={() => !reorderMode && onSelectSeries(s.id)}
              role={reorderMode ? undefined : "button"}
              tabIndex={reorderMode ? undefined : 0}
              onKeyDown={(e) => {
                if (!reorderMode && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onSelectSeries(s.id);
                }
              }}
              className="flex cursor-pointer flex-col justify-between rounded-[22px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-4 transition-colors hover:border-[var(--rd-border-strong)]"
            >
              <div>
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-medium text-[var(--rd-muted)]">
                    {s.name}
                  </span>
                  {reorderMode && (
                    <span className="flex items-center gap-0.5 text-[var(--rd-muted)]">
                      <GripVertical size={13} />
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex items-baseline gap-1">
                  <span className="rd-num text-2xl text-[var(--rd-text)]">
                    {st.latest ? formatReadingValue(s, st.latest) : "—"}
                  </span>
                  {s.unit && (
                    <span className="text-[11px] text-[var(--rd-muted)]">{s.unit}</span>
                  )}
                </div>
              </div>

              <div className="mt-3 space-y-2">
                <ReadingsRangeBar series={s} latest={st.latest} isStale={st.isStale} />
                <div className="truncate text-[11px] text-[var(--rd-muted)]">
                  {caption}
                </div>
                {reorderMode && (
                  <div className="flex items-center gap-1 pt-1">
                    <button
                      type="button"
                      aria-label={`Move ${s.name} up`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMoveSeries(actualIndex, -1);
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--rd-border-strong)] bg-[var(--rd-dock)] text-[var(--rd-text)]"
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${s.name} down`}
                      disabled={actualIndex >= series.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onMoveSeries(actualIndex, 1);
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--rd-border-strong)] bg-[var(--rd-dock)] text-[var(--rd-text)] disabled:opacity-40"
                    >
                      <ArrowDown size={14} />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Dashed + Add reading tile */}
        <button
          type="button"
          onClick={() => onOpenAdd()}
          className="flex min-h-[126px] flex-col items-center justify-center gap-1.5 rounded-[22px] border border-dashed border-[var(--rd-border-strong)] bg-transparent p-4 text-xs font-semibold text-[var(--rd-muted)] transition-colors hover:border-[var(--rd-accent)] hover:text-[var(--rd-accent)]"
        >
          <Plus size={18} />
          <span>Add reading</span>
        </button>
      </div>
    </div>
  );
}
