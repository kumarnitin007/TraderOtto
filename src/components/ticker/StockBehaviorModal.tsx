"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, Maximize2, X } from "lucide-react";
import { apiUrl } from "@/lib/apiUrl";
import {
  buildDteEnvelopes,
  buildEarningsCycles,
  buildVolatilityRegime,
  type DailyBar,
  type EarningsCycle,
  type HistoricalEarning,
} from "@/lib/stockBehavior";

type BehaviorPayload = {
  symbol: string;
  bars: DailyBar[];
  earnings: HistoricalEarning[];
  source: "yahoo" | "alpaca" | "unavailable";
};

const sessionCache = new Map<string, BehaviorPayload>();

const CYCLE_PALETTE = [
  "#6366f1",
  "#0ea5e9",
  "#a855f7",
  "#ec4899",
  "#f59e0b",
  "#14b8a6",
  "#64748b",
];

function fmtSignedPct(v: number | null, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const sign = v > 0 ? "+" : "";
  return `${sign}${v.toFixed(digits)}%`;
}

function fmtPrice(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `$${v.toFixed(2)}`;
}

export function StockBehaviorLauncher({
  symbol,
  spotPrice,
}: {
  symbol: string;
  spotPrice: number | null;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <section className="mt-5">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-otto-divider bg-otto-surface px-4 py-3 text-left transition-colors hover:bg-otto-surface-raise"
        >
          <span className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-otto-green-soft text-otto-green">
              <Activity size={18} />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-extrabold text-otto-text">
                Earnings cycles &amp; DTE behavior
              </span>
              <span className="block truncate text-[12px] text-otto-text-dim">
                Overlap past earnings cycles, 7–45d move envelopes &amp; volatility regime
              </span>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 rounded-full bg-otto-text px-3 py-1.5 text-[11.5px] font-bold text-otto-bg">
            <Maximize2 size={12} />
            Open
          </span>
        </button>
      </section>

      {open && (
        <StockBehaviorModal
          symbol={symbol}
          spotPrice={spotPrice}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function StockBehaviorModal({
  symbol,
  spotPrice,
  onClose,
}: {
  symbol: string;
  spotPrice: number | null;
  onClose: () => void;
}) {
  const upper = symbol.toUpperCase();
  const [data, setData] = useState<BehaviorPayload | null>(() => sessionCache.get(upper) ?? null);
  const [loading, setLoading] = useState(!sessionCache.has(upper));
  const [error, setError] = useState("");
  const [hiddenCycles, setHiddenCycles] = useState<Set<string>>(() => new Set());
  const [hoveredCycle, setHoveredCycle] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (sessionCache.has(upper)) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    fetch(apiUrl(`/api/ticker/${encodeURIComponent(upper)}?behavior=1`), { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Request failed (${res.status})`);
        return (await res.json()) as BehaviorPayload;
      })
      .then((payload) => {
        if (cancelled) return;
        sessionCache.set(upper, payload);
        setData(payload);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Could not load stock behavior data.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [upper]);

  const cyclesAnalysis = useMemo(
    () => (data ? buildEarningsCycles(data.bars, data.earnings, 8) : null),
    [data]
  );
  const envelopes = useMemo(() => (data ? buildDteEnvelopes(data.bars) : []), [data]);
  const vol = useMemo(() => (data ? buildVolatilityRegime(data.bars) : null), [data]);

  const latestClose = data?.bars.at(-1)?.close ?? spotPrice;

  function toggleCycle(id: string) {
    setHiddenCycles((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-otto-bg text-otto-text"
      role="dialog"
      aria-modal="true"
      aria-label={`${upper} stock behavior analysis`}
    >
      {/* Sticky top bar */}
      <div className="sticky top-0 z-10 border-b border-otto-divider bg-otto-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-4 py-3.5 desk:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <h1 className="text-[22px] font-extrabold tracking-[-0.4px]">{upper}</h1>
            {latestClose != null && (
              <span className="text-[16px] font-bold text-otto-text-dim">
                {fmtPrice(latestClose)}
              </span>
            )}
            {vol && vol.regime !== "Unavailable" && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  vol.regime === "Elevated"
                    ? "bg-otto-amber-soft text-otto-amber"
                    : vol.regime === "Compressed"
                      ? "bg-otto-green-soft text-otto-green"
                      : "bg-otto-surface text-otto-text-dim"
                }`}
              >
                {vol.regime} vol · HV20 {vol.hv20?.toFixed(0)}%
              </span>
            )}
            {data?.source && data.source !== "unavailable" && (
              <span className="hidden rounded-full bg-otto-surface px-2.5 py-0.5 text-[11px] font-semibold text-otto-text-faint desk:inline">
                {data.source === "yahoo" ? "Yahoo Finance · 2Y" : "Alpaca · 2Y"}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close analysis"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-otto-surface text-otto-text-dim hover:text-otto-text"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-[1200px] px-4 py-6 desk:px-8">
        {loading ? (
          <div className="rounded-2xl bg-otto-surface px-6 py-16 text-center text-sm text-otto-text-dim">
            Loading 2 years of daily price history and earnings dates for {upper}…
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-otto-red/30 bg-otto-red-soft px-5 py-4 text-sm text-otto-red">
            {error}
          </div>
        ) : !data || data.bars.length === 0 ? (
          <div className="rounded-2xl bg-otto-surface px-6 py-12 text-center text-sm text-otto-text-dim">
            No historical price data available for {upper}.
          </div>
        ) : (
          <div className="space-y-6">
            {/* 4 KPI Summary Cards */}
            <div className="grid grid-cols-2 gap-3 desk:grid-cols-4">
              <KpiCard
                label="Avg earnings gap"
                value={
                  cyclesAnalysis?.avgAbsGapPct != null
                    ? `±${cyclesAnalysis.avgAbsGapPct.toFixed(1)}%`
                    : "—"
                }
                hint={
                  cyclesAnalysis?.avgSignedGapPct != null
                    ? `Signed avg ${fmtSignedPct(cyclesAnalysis.avgSignedGapPct)} on Day +1`
                    : "No earnings dates found"
                }
              />
              <KpiCard
                label="Post-earnings drift (10d)"
                value={fmtSignedPct(cyclesAnalysis?.medianDrift10dPct ?? null)}
                hint="Median move Day +1 → Day +10"
                tone={
                  cyclesAnalysis?.medianDrift10dPct == null
                    ? "default"
                    : cyclesAnalysis.medianDrift10dPct > 0.5
                      ? "green"
                      : cyclesAnalysis.medianDrift10dPct < -0.5
                        ? "red"
                        : "default"
                }
              />
              <KpiCard
                label="Pre-earnings run-up"
                value={fmtSignedPct(cyclesAnalysis?.medianPreRunupPct ?? null)}
                hint="Median last 10 trading days before next"
              />
              <KpiCard
                label="Volatility regime"
                value={vol?.hv20 != null ? `${vol.hv20.toFixed(1)}%` : "—"}
                hint={
                  vol?.hv60 != null && vol.hv20Percentile != null
                    ? `HV60 ${vol.hv60.toFixed(1)}% · ${vol.hv20Percentile}th pctile`
                    : "20-day annualized HV"
                }
              />
            </div>

            {/* Section 1: Earnings-to-Earnings Cycle Overlay */}
            <section className="rounded-2xl bg-otto-surface p-4 desk:p-6">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-[16px] font-extrabold tracking-[-0.2px]">
                    Earnings-to-earnings price overlay
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-otto-text-dim">
                    Every cycle normalized to 0% at the pre-earnings close (Day 0). Compare the
                    current cycle against past quarters and the median path.
                  </p>
                </div>
                {cyclesAnalysis && cyclesAnalysis.cycles.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {cyclesAnalysis.cycles.map((cycle, idx) => {
                      const color = cycle.isCurrent
                        ? "rgb(var(--otto-green))"
                        : CYCLE_PALETTE[idx % CYCLE_PALETTE.length];
                      const hidden = hiddenCycles.has(cycle.id);
                      return (
                        <button
                          key={cycle.id}
                          type="button"
                          onClick={() => toggleCycle(cycle.id)}
                          onMouseEnter={() => setHoveredCycle(cycle.id)}
                          onMouseLeave={() => setHoveredCycle(null)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold transition-opacity ${
                            hidden ? "bg-otto-bg/50 text-otto-text-faint opacity-50" : "bg-otto-bg text-otto-text"
                          }`}
                        >
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: color }}
                          />
                          {cycle.isCurrent ? `${cycle.label} (Current)` : cycle.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {cyclesAnalysis && cyclesAnalysis.cycles.length > 0 ? (
                <EarningsOverlayChart
                  cycles={cyclesAnalysis.cycles}
                  medianPath={cyclesAnalysis.medianPath}
                  hiddenCycles={hiddenCycles}
                  hoveredCycle={hoveredCycle}
                />
              ) : (
                <p className="py-10 text-center text-sm text-otto-text-dim">
                  Not enough historical earnings dates were returned for {upper} to build an overlay.
                </p>
              )}
            </section>

            {/* Section 2: Rolling DTE Move Envelope (7d / 14d / 30d / 45d) */}
            {envelopes.length > 0 && (
              <section className="rounded-2xl bg-otto-surface p-4 desk:p-6">
                <div className="mb-4">
                  <h2 className="text-[16px] font-extrabold tracking-[-0.2px]">
                    Rolling DTE move envelope (last 2 years)
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-otto-text-dim">
                    Historical 80% and 90% return bands across every rolling 7d, 14d, 30d, and 45d
                    window — useful for framing short put and short call strikes.
                  </p>
                </div>

                <div className="grid gap-3 desk:grid-cols-2">
                  {envelopes.map((env) => {
                    const maxAbs = Math.max(
                      Math.abs(env.p10Pct),
                      Math.abs(env.p90Pct),
                      5
                    );
                    const toPctPos = (v: number) => 50 + (v / (maxAbs * 1.15)) * 48;
                    return (
                      <div
                        key={env.calendarDays}
                        className="rounded-2xl bg-otto-bg px-4 py-3.5"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[15px] font-extrabold">
                            {env.calendarDays} DTE
                            <span className="ml-1.5 text-[11.5px] font-semibold text-otto-text-faint">
                              ({env.tradingDays} trading days · {env.sampleCount} windows)
                            </span>
                          </span>
                          <span className="text-[12px] font-bold text-otto-text-dim">
                            Median {fmtSignedPct(env.medianPct)}
                          </span>
                        </div>

                        {/* Horizontal range bar */}
                        <div className="relative mt-3 h-7">
                          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-otto-divider" />
                          {/* 90% band (p10..p90) */}
                          <div
                            className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full bg-otto-green/25"
                            style={{
                              left: `${Math.max(0, toPctPos(env.p10Pct))}%`,
                              width: `${Math.max(2, toPctPos(env.p90Pct) - toPctPos(env.p10Pct))}%`,
                            }}
                          />
                          {/* 80% band (p20..p80) */}
                          <div
                            className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full bg-otto-green/60"
                            style={{
                              left: `${Math.max(0, toPctPos(env.p20Pct))}%`,
                              width: `${Math.max(2, toPctPos(env.p80Pct) - toPctPos(env.p20Pct))}%`,
                            }}
                          />
                          {/* Zero line */}
                          <div className="absolute inset-y-0 left-1/2 w-px bg-otto-text-faint" />
                        </div>

                        <div className="mt-1 flex items-center justify-between text-[11.5px] font-semibold">
                          <span className="text-otto-red">
                            10th: {fmtSignedPct(env.p10Pct)} ({fmtPrice(env.put90Level)})
                          </span>
                          <span className="text-otto-green">
                            90th: {fmtSignedPct(env.p90Pct)} ({fmtPrice(env.call90Level)})
                          </span>
                        </div>
                        <p className="mt-1.5 text-[11px] text-otto-text-faint">
                          90% worst intra-window dip: {fmtSignedPct(env.p90MaxDropPct)}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Section 3: Earnings Cycles Breakdown Table */}
            {cyclesAnalysis && cyclesAnalysis.cycles.length > 0 && (
              <section className="rounded-2xl bg-otto-surface p-4 desk:p-6">
                <h2 className="mb-3 text-[16px] font-extrabold tracking-[-0.2px]">
                  Recent earnings cycles
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-otto-divider text-[11px] font-semibold uppercase tracking-[0.06em] text-otto-text-faint">
                        <th className="pb-2 pr-3">Cycle</th>
                        <th className="pb-2 pr-3">Earnings date</th>
                        <th className="pb-2 pr-3 text-right">Day +1 gap</th>
                        <th className="pb-2 pr-3 text-right">10d drift</th>
                        <th className="pb-2 pr-3 text-right">Cycle high / low</th>
                        <th className="pb-2 text-right">EPS surprise</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...cyclesAnalysis.cycles].reverse().map((c) => (
                        <tr
                          key={c.id}
                          className="border-b border-otto-divider/60 last:border-b-0"
                        >
                          <td className="py-2.5 pr-3 font-bold">
                            {c.label}
                            {c.isCurrent && (
                              <span className="ml-1.5 rounded-full bg-otto-green-soft px-2 py-0.5 text-[10px] font-bold text-otto-green">
                                Current
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-otto-text-dim">{c.earningsDate}</td>
                          <td
                            className={`py-2.5 pr-3 text-right font-bold ${
                              c.gapPct == null
                                ? "text-otto-text-dim"
                                : c.gapPct >= 0
                                  ? "text-otto-green"
                                  : "text-otto-red"
                            }`}
                          >
                            {fmtSignedPct(c.gapPct)}
                          </td>
                          <td
                            className={`py-2.5 pr-3 text-right font-semibold ${
                              c.drift10dPct == null
                                ? "text-otto-text-dim"
                                : c.drift10dPct >= 0
                                  ? "text-otto-green"
                                  : "text-otto-red"
                            }`}
                          >
                            {fmtSignedPct(c.drift10dPct)}
                          </td>
                          <td className="py-2.5 pr-3 text-right text-otto-text-dim">
                            <span className="text-otto-green">{fmtSignedPct(c.maxUpPct)}</span>
                            {" / "}
                            <span className="text-otto-red">{fmtSignedPct(c.maxDownPct)}</span>
                          </td>
                          <td className="py-2.5 text-right text-otto-text-dim">
                            {fmtSignedPct(c.surprisePct)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function EarningsOverlayChart({
  cycles,
  medianPath,
  hiddenCycles,
  hoveredCycle,
}: {
  cycles: EarningsCycle[];
  medianPath: { day: number; pct: number }[];
  hiddenCycles: Set<string>;
  hoveredCycle: string | null;
}) {
  const width = 960;
  const height = 320;
  const padL = 52;
  const padR = 24;
  const padT = 18;
  const padB = 34;

  const visibleCycles = cycles.filter((c) => !hiddenCycles.has(c.id));
  const allPoints = [
    ...visibleCycles.flatMap((c) => c.points),
    ...medianPath,
  ];
  const maxDay = Math.max(
    10,
    ...allPoints.map((p) => p.day)
  );
  const pctValues = allPoints.map((p) => p.pct);
  const rawMin = Math.min(-5, ...pctValues);
  const rawMax = Math.max(5, ...pctValues);
  const pad = Math.max((rawMax - rawMin) * 0.12, 2);
  const minY = rawMin - pad;
  const maxY = rawMax + pad;
  const spanY = Math.max(maxY - minY, 1);

  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const x = (day: number) => padL + (day / maxDay) * innerW;
  const y = (pct: number) => padT + ((maxY - pct) / spanY) * innerH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => maxY - r * spanY);
  const xTicks = [0, 10, 20, 30, 40, 50, 60].filter((d) => d <= maxDay);

  const toPath = (pts: { day: number; pct: number }[]) =>
    pts
      .map((p, idx) => `${idx === 0 ? "M" : "L"} ${x(p.day).toFixed(1)} ${y(p.pct).toFixed(1)}`)
      .join(" ");

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-[260px] w-full desk:h-[320px]">
        {/* Horizontal grid lines */}
        {yTicks.map((tick, idx) => (
          <g key={idx}>
            <line
              x1={padL}
              x2={width - padR}
              y1={y(tick)}
              y2={y(tick)}
              stroke="currentColor"
              className="text-otto-divider"
              strokeWidth={1}
              strokeDasharray="3 4"
            />
            <text
              x={padL - 8}
              y={y(tick) + 4}
              textAnchor="end"
              className="fill-otto-text-faint text-[11px] font-semibold"
            >
              {tick > 0 ? `+${tick.toFixed(0)}%` : `${tick.toFixed(0)}%`}
            </text>
          </g>
        ))}

        {/* Zero baseline */}
        <line
          x1={padL}
          x2={width - padR}
          y1={y(0)}
          y2={y(0)}
          stroke="currentColor"
          className="text-otto-text-faint"
          strokeWidth={1.25}
        />

        {/* X axis ticks */}
        {xTicks.map((day) => (
          <text
            key={day}
            x={x(day)}
            y={height - 10}
            textAnchor="middle"
            className="fill-otto-text-faint text-[11px] font-semibold"
          >
            {day === 0 ? "Earn (0)" : `+${day}d`}
          </text>
        ))}

        {/* Past cycles */}
        {cycles.map((cycle, idx) => {
          if (cycle.isCurrent || hiddenCycles.has(cycle.id)) return null;
          const color = CYCLE_PALETTE[idx % CYCLE_PALETTE.length];
          const isHovered = hoveredCycle === cycle.id;
          const dimmed = hoveredCycle != null && !isHovered;
          return (
            <path
              key={cycle.id}
              d={toPath(cycle.points)}
              fill="none"
              stroke={color}
              strokeWidth={isHovered ? 3 : 1.75}
              strokeOpacity={dimmed ? 0.18 : isHovered ? 1 : 0.55}
              strokeLinejoin="round"
            />
          );
        })}

        {/* Median path */}
        {medianPath.length > 1 && (
          <path
            d={toPath(medianPath)}
            fill="none"
            stroke="currentColor"
            className="text-otto-text"
            strokeWidth={2.5}
            strokeDasharray="6 4"
            strokeLinejoin="round"
          />
        )}

        {/* Current active cycle */}
        {cycles
          .filter((c) => c.isCurrent && !hiddenCycles.has(c.id))
          .map((current) => {
            const last = current.points[current.points.length - 1];
            return (
              <g key={current.id}>
                <path
                  d={toPath(current.points)}
                  fill="none"
                  stroke="rgb(var(--otto-green))"
                  strokeWidth={3.25}
                  strokeLinejoin="round"
                />
                {last && (
                  <circle
                    cx={x(last.day)}
                    cy={y(last.pct)}
                    r={5}
                    fill="rgb(var(--otto-green))"
                    stroke="rgb(var(--otto-bg))"
                    strokeWidth={2}
                  />
                )}
              </g>
            );
          })}
      </svg>

      <div className="mt-2 flex flex-wrap items-center gap-4 text-[11.5px] font-semibold text-otto-text-dim">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded bg-otto-green" /> Current cycle
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 border-t-2 border-dashed border-otto-text" /> Median of past cycles
        </span>
        <span className="text-otto-text-faint">Click any quarter pill above to toggle it</span>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string;
  hint: string;
  tone?: "default" | "green" | "red";
}) {
  const color =
    tone === "green"
      ? "text-otto-green"
      : tone === "red"
        ? "text-otto-red"
        : "text-otto-text";
  return (
    <div className="rounded-2xl bg-otto-surface px-4 py-3.5">
      <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
        {label}
      </p>
      <p className={`mt-1 text-[22px] font-extrabold tracking-[-0.3px] ${color}`}>{value}</p>
      <p className="mt-0.5 text-[11.5px] text-otto-text-dim">{hint}</p>
    </div>
  );
}
