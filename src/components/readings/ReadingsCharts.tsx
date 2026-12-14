"use client";

import { useId } from "react";
import { isReadingInRange, formatReadingValue } from "@/lib/readingsEngine";
import type { ReadingChartRange, ReadingEntry, ReadingSeries } from "@/types/readings";

export function filterReadingsByRange(
  readings: ReadingEntry[],
  range: ReadingChartRange,
  now: Date = new Date()
): ReadingEntry[] {
  if (range === "all") return readings;
  const years = range === "1y" ? 1 : 5;
  const cutoff = new Date(now);
  cutoff.setFullYear(cutoff.getFullYear() - years);
  const cutoffMs = cutoff.getTime();
  return readings.filter((r) => {
    const ms = Date.parse(r.recordedAt);
    return Number.isFinite(ms) && ms >= cutoffMs;
  });
}

function chronological(readings: ReadingEntry[]): ReadingEntry[] {
  return [...readings].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
}

function computeYDomain(
  values: number[],
  bandMin: number | null,
  bandMax: number | null
): { min: number; max: number } {
  const nums = [...values];
  if (bandMin != null) nums.push(bandMin);
  if (bandMax != null) nums.push(bandMax);
  if (nums.length === 0) return { min: 0, max: 100 };
  let lo = Math.min(...nums);
  let hi = Math.max(...nums);
  if (lo === hi) {
    const pad = Math.max(1, Math.abs(lo) * 0.1);
    lo -= pad;
    hi += pad;
  } else {
    const pad = (hi - lo) * 0.15;
    lo -= pad;
    hi += pad;
  }
  return { min: lo, max: hi };
}

function formatAxisDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return String(d.getFullYear());
}

export function ReadingsAreaChart({
  series,
  readings,
  range = "all",
  height = 200,
  showAxis = true,
}: {
  series: ReadingSeries;
  readings: ReadingEntry[];
  range?: ReadingChartRange;
  height?: number;
  showAxis?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const filtered = chronological(filterReadingsByRange(readings, range));
  const width = 420;
  const padTop = 14;
  const padBottom = showAxis ? 26 : 10;
  const padX = 12;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;

  const latest = filtered[filtered.length - 1] ?? null;
  const ariaLabel = latest
    ? `${series.name} chart (${range}), ${filtered.length} readings, latest ${formatReadingValue(series, latest)} ${series.unit}`.trim()
    : `${series.name} chart with no readings yet`;

  if (filtered.length === 0) {
    return (
      <div
        role="img"
        aria-label={ariaLabel}
        style={{ height }}
        className="flex items-center justify-center rounded-2xl border border-dashed border-[var(--rd-border)] text-xs text-[var(--rd-muted)]"
      >
        No readings in this range yet
      </div>
    );
  }

  const values = filtered.map((r) => r.value);
  const { min, max } = computeYDomain(values, series.bandMin, series.bandMax);
  const toY = (v: number) => padTop + ((max - v) / (max - min)) * plotH;
  const toX = (i: number) =>
    filtered.length === 1
      ? padX + plotW / 2
      : padX + (i / (filtered.length - 1)) * plotW;

  const points = filtered.map((r, i) => ({
    x: toX(i),
    y: toY(r.value),
    entry: r,
    status: isReadingInRange(series, r),
  }));

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
      : "";

  const bandTopY = series.bandMax != null ? toY(series.bandMax) : null;
  const bandBotY = series.bandMin != null ? toY(series.bandMin) : null;

  const firstLabel = formatAxisDate(filtered[0].recordedAt);
  const midLabel =
    filtered.length >= 3
      ? formatAxisDate(filtered[Math.floor(filtered.length / 2)].recordedAt)
      : "";
  const lastLabel = formatAxisDate(filtered[filtered.length - 1].recordedAt);

  return (
    <svg
      role="img"
      aria-label={ariaLabel}
      viewBox={`0 0 ${width} ${height}`}
      className="w-full overflow-visible"
      style={{ height }}
    >
      <defs>
        <linearGradient id={`rd-area-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--rd-accent)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--rd-accent)" stopOpacity="0.0" />
        </linearGradient>
        <filter id={`rd-glow-${uid}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {bandTopY != null && bandBotY != null && (
        <g>
          <rect
            x={padX}
            y={Math.min(bandTopY, bandBotY)}
            width={plotW}
            height={Math.max(2, Math.abs(bandBotY - bandTopY))}
            fill="var(--rd-range-fill)"
            rx={4}
          />
          <line
            x1={padX}
            y1={bandTopY}
            x2={padX + plotW}
            y2={bandTopY}
            stroke="var(--rd-accent)"
            strokeOpacity="0.35"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          <line
            x1={padX}
            y1={bandBotY}
            x2={padX + plotW}
            y2={bandBotY}
            stroke="var(--rd-accent)"
            strokeOpacity="0.35"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          <text
            x={padX + plotW - 4}
            y={bandTopY - 4}
            textAnchor="end"
            fill="var(--rd-muted)"
            fontSize="9.5"
          >
            {series.bandMax}
          </text>
          <text
            x={padX + plotW - 4}
            y={bandBotY + 11}
            textAnchor="end"
            fill="var(--rd-muted)"
            fontSize="9.5"
          >
            {series.bandMin}
          </text>
        </g>
      )}

      {areaPath && <path d={areaPath} fill={`url(#rd-area-${uid})`} />}

      {points.length > 1 && (
        <path
          d={linePath}
          fill="none"
          stroke="var(--rd-accent)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {points.map((p, i) => {
        const isLast = i === points.length - 1;
        const outOfRange = p.status === "above_range" || p.status === "below_range";
        const fill = outOfRange ? "var(--rd-warn)" : "var(--rd-accent)";
        return (
          <circle
            key={p.entry.id}
            cx={p.x}
            cy={p.y}
            r={isLast ? 4.5 : outOfRange ? 3.5 : 2.5}
            fill={fill}
            filter={isLast ? `url(#rd-glow-${uid})` : undefined}
          />
        );
      })}

      {showAxis && (
        <g fill="var(--rd-muted)" fontSize="10">
          <text x={padX} y={height - 6} textAnchor="start">
            {firstLabel}
          </text>
          {midLabel && midLabel !== firstLabel && midLabel !== lastLabel && (
            <text x={padX + plotW / 2} y={height - 6} textAnchor="middle">
              {midLabel}
            </text>
          )}
          {lastLabel !== firstLabel && (
            <text x={padX + plotW} y={height - 6} textAnchor="end">
              {lastLabel}
            </text>
          )}
        </g>
      )}
    </svg>
  );
}

export function ReadingsSparkline({
  series,
  readings,
  range = "all",
  height = 56,
}: {
  series: ReadingSeries;
  readings: ReadingEntry[];
  range?: ReadingChartRange;
  height?: number;
}) {
  return (
    <ReadingsAreaChart
      series={series}
      readings={readings}
      range={range}
      height={height}
      showAxis={false}
    />
  );
}

export function ReadingsRangeBar({
  series,
  latest,
  isStale = false,
}: {
  series: Pick<ReadingSeries, "name" | "unit" | "kind" | "decimals" | "bandMin" | "bandMax" | "bandMin2" | "bandMax2">;
  latest: Pick<ReadingEntry, "value" | "value2"> | null;
  isStale?: boolean;
}) {
  const min = series.bandMin;
  const max = series.bandMax;
  const hasBand = min != null && max != null && max > min;

  // Map range to [25%, 75%] of track so values outside range still sit visibly on the track
  let dotPct = 50;
  if (latest && hasBand) {
    const span = max - min;
    const trackMin = min - span * 0.5;
    const trackMax = max + span * 0.5;
    const raw = ((latest.value - trackMin) / (trackMax - trackMin)) * 100;
    dotPct = Math.max(6, Math.min(94, raw));
  }

  const status = latest ? isReadingInRange(series, latest) : "no_range";
  const dotColor = isStale
    ? "var(--rd-muted)"
    : status === "above_range" || status === "below_range"
      ? "var(--rd-warn)"
      : "var(--rd-accent)";

  const ariaLabel = latest
    ? `${series.name} range bar: latest ${formatReadingValue(series, latest)} ${series.unit}, ${
        isStale
          ? "stale"
          : status === "in_range"
            ? "in range"
            : status === "above_range"
              ? "above range"
              : status === "below_range"
                ? "below range"
                : "no range set"
      }`
    : `${series.name} range bar: no readings yet`;

  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className="relative h-2 w-full rounded-full bg-[var(--rd-border)]"
    >
      {hasBand && (
        <div
          className="absolute top-0 h-2 rounded-full bg-[var(--rd-accent-tint)]"
          style={{ left: "25%", width: "50%" }}
        />
      )}
      {latest && (
        <span
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--rd-card)]"
          style={{ left: `${dotPct}%`, backgroundColor: dotColor }}
        />
      )}
    </div>
  );
}
