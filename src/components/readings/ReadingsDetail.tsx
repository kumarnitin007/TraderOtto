"use client";

import { ChevronLeft, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { ReadingsAreaChart } from "@/components/readings/ReadingsCharts";
import {
  computeSeriesStats,
  describeRangeDistance,
  formatReadingNumber,
  formatReadingValue,
  selectMessage,
} from "@/lib/readingsEngine";
import type {
  ReadingChartRange,
  ReadingEntry,
  ReadingMessageTemplate,
  ReadingSeries,
  ReadingSeriesMessage,
} from "@/types/readings";

export function ReadingsDetail({
  series,
  readings,
  templateMessages,
  userMessages,
  chartRange,
  onChangeChartRange,
  onBack,
  onEditSeries,
  onAddReading,
  onDeleteReading,
  onResetToTemplate,
  onDeleteSeries,
}: {
  series: ReadingSeries;
  readings: ReadingEntry[];
  templateMessages: ReadingMessageTemplate[];
  userMessages: ReadingSeriesMessage[];
  chartRange: ReadingChartRange;
  onChangeChartRange: (r: ReadingChartRange) => void;
  onBack: () => void;
  onEditSeries: () => void;
  onAddReading: () => void;
  onDeleteReading: (id: string) => void;
  onResetToTemplate: () => void;
  onDeleteSeries: () => void;
}) {
  const stats = computeSeriesStats(series, readings);
  const message = selectMessage(series, readings, templateMessages, userMessages, {
    random: () => 0,
  });

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to readings"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--rd-border)] bg-[var(--rd-card)] text-[var(--rd-text)]"
        >
          <ChevronLeft size={20} />
        </button>
        <h2 className="truncate text-base font-semibold">{series.name}</h2>
        <button
          type="button"
          onClick={onEditSeries}
          className="flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--rd-border)] bg-[var(--rd-card)] px-4 text-xs font-semibold text-[var(--rd-text)]"
        >
          <Pencil size={13} /> Edit
        </button>
      </header>

      <div>
        <div className="text-xs text-[var(--rd-muted)]">
          {stats.latest
            ? `Latest · ${new Date(stats.latest.recordedAt).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}`
            : "No readings yet"}
        </div>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="rd-num text-5xl text-[var(--rd-text)]">
            {stats.latest ? formatReadingValue(series, stats.latest) : "—"}
          </span>
          {series.unit && (
            <span className="text-base text-[var(--rd-muted)]">{series.unit}</span>
          )}
        </div>
        {stats.latest && (
          <div className="mt-2">
            <span
              className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                stats.status === "in_range"
                  ? "bg-[var(--rd-accent-tint)] text-[var(--rd-accent)]"
                  : stats.status === "above_range" || stats.status === "below_range"
                    ? "bg-[var(--rd-warn-tint)] text-[var(--rd-warn)]"
                    : "bg-[var(--rd-dock)] text-[var(--rd-muted)]"
              }`}
            >
              {describeRangeDistance(series, stats.latest)}
            </span>
          </div>
        )}
      </div>

      {/* Chart card */}
      <div className="rounded-[24px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-4">
        <div className="mb-3 flex items-center gap-1.5">
          {(["1y", "5y", "all"] as ReadingChartRange[]).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onChangeChartRange(r)}
              className={`min-h-[32px] rounded-full px-3 text-xs font-semibold ${
                chartRange === r
                  ? "bg-[var(--rd-accent)] text-[var(--rd-on-accent)]"
                  : "text-[var(--rd-muted)] hover:text-[var(--rd-text)]"
              }`}
            >
              {r === "all" ? "All" : r}
            </button>
          ))}
        </div>
        <ReadingsAreaChart
          series={series}
          readings={readings}
          range={chartRange}
          height={210}
        />
      </div>

      {/* Stat tiles */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-[20px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-3.5">
          <div className="text-[11px] text-[var(--rd-muted)]">Since prev</div>
          <div className="rd-num mt-1 text-lg text-[var(--rd-text)]">
            {stats.deltaFromPrev != null
              ? `${stats.deltaFromPrev > 0 ? "+" : ""}${formatReadingNumber(
                  stats.deltaFromPrev,
                  series.decimals
                )} ${series.unit}`.trim()
              : "—"}
          </div>
        </div>
        <div className="rounded-[20px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-3.5">
          <div className="text-[11px] text-[var(--rd-muted)]">Lowest</div>
          <div className="rd-num mt-1 text-lg text-[var(--rd-text)]">
            {stats.lowest != null
              ? formatReadingNumber(stats.lowest, series.decimals)
              : "—"}
          </div>
        </div>
        <div className="rounded-[20px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-3.5">
          <div className="text-[11px] text-[var(--rd-muted)]">Streak</div>
          <div className="rd-num mt-1 text-lg text-[var(--rd-text)]">
            {stats.streakInRange > 0 ? `${stats.streakInRange} in range` : "0"}
          </div>
        </div>
      </div>

      {/* Message card */}
      {message && (
        <div className="rounded-[20px] border border-[var(--rd-border)] bg-[var(--rd-card)] px-4 py-3.5 text-sm text-[var(--rd-soft)]">
          {message.text}
        </div>
      )}

      <button
        type="button"
        onClick={onAddReading}
        className="min-h-[48px] w-full rounded-full bg-[var(--rd-accent)] text-sm font-semibold text-[var(--rd-on-accent)]"
      >
        Add reading
      </button>

      {/* History */}
      {readings.length > 0 && (
        <div className="rounded-[22px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-4">
          <div className="mb-2 text-xs font-semibold text-[var(--rd-muted)]">
            Recent entries
          </div>
          <div className="divide-y divide-[var(--rd-border)]">
            {readings.slice(0, 12).map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div>
                  <span className="rd-num font-semibold text-[var(--rd-text)]">
                    {formatReadingValue(series, r)}
                  </span>{" "}
                  <span className="text-xs text-[var(--rd-muted)]">{series.unit}</span>
                  {r.note && (
                    <div className="text-xs text-[var(--rd-muted)]">{r.note}</div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--rd-muted)]">
                    {new Date(r.recordedAt).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </span>
                  <button
                    type="button"
                    aria-label="Delete reading"
                    onClick={() => onDeleteReading(r.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--rd-muted)] hover:bg-[var(--rd-dock)] hover:text-[var(--rd-warn)]"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Footer actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        {(series.aiOverrides || userMessages.length > 0) && series.templateId && (
          <button
            type="button"
            onClick={onResetToTemplate}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--rd-border-strong)] px-3.5 text-xs font-semibold text-[var(--rd-soft)]"
          >
            <RotateCcw size={13} /> Reset to template
          </button>
        )}
        <button
          type="button"
          onClick={onDeleteSeries}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--rd-border)] px-3.5 text-xs font-semibold text-[var(--rd-warn)]"
        >
          <Trash2 size={13} /> Delete series
        </button>
      </div>
    </div>
  );
}
