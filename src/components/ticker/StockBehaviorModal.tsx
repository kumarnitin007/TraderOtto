"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Activity, ExternalLink, Maximize2, Search, X } from "lucide-react";
import { TradingViewChart } from "@/components/ticker/TradingViewChart";
import { useTrades } from "@/hooks/useTrades";
import { apiUrl } from "@/lib/apiUrl";
import { fmtDate, fmtMoney, tradePnl } from "@/lib/pnl";
import type { TickerDetails } from "@/types/tickerDetails";
import {
  buildBenchmarkComparison,
  buildDrawdownRhythm,
  buildDteEnvelopes,
  buildEarningsCycles,
  buildMonthlySeasonality,
  buildOvernightVsIntraday,
  buildVolatilityRegime,
  type BenchmarkComparison,
  type EarningsCycle,
} from "@/lib/stockBehavior";
import {
  fetchStockBehavior,
  peekStockBehavior,
  type BehaviorPayload,
} from "@/lib/stockBehaviorClient";

type StudioTab = "chart" | "earnings" | "risk" | "seasonality" | "overview";

const TABS: { id: StudioTab; label: string }[] = [
  { id: "chart", label: "Chart (TradingView)" },
  { id: "earnings", label: "Earnings Cycles" },
  { id: "risk", label: "DTE, Drawdowns & SPY" },
  { id: "seasonality", label: "Seasonality & Gaps" },
  { id: "overview", label: "Overview & News" },
];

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
  details,
}: {
  symbol: string;
  spotPrice: number | null;
  details?: TickerDetails | null;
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
                Pro Chart, Earnings Cycles &amp; SPY Analysis
              </span>
              <span className="block truncate text-[12px] text-otto-text-dim">
                TradingView chart, earnings overlay, 7–45d envelopes, drawdowns &amp; seasonality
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
          initialDetails={details}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function StockBehaviorModal({
  symbol,
  spotPrice,
  initialTab = "chart",
  initialDetails = null,
  onClose,
}: {
  symbol: string;
  spotPrice: number | null;
  initialTab?: StudioTab;
  initialDetails?: TickerDetails | null;
  onClose: () => void;
}) {
  const [activeSymbol, setActiveSymbol] = useState(() => symbol.toUpperCase());
  const [symbolInput, setSymbolInput] = useState(() => symbol.toUpperCase());
  const upper = activeSymbol;
  const { trades } = useTrades();
  const [tab, setTab] = useState<StudioTab>(initialTab);
  const [data, setData] = useState<BehaviorPayload | null>(() => peekStockBehavior(upper));
  const [spyData, setSpyData] = useState<BehaviorPayload | null>(() => peekStockBehavior("SPY"));
  const [details, setDetails] = useState<TickerDetails | null>(
    initialDetails && initialDetails.symbol.toUpperCase() === upper ? initialDetails : null
  );
  const [loading, setLoading] = useState(!peekStockBehavior(upper));
  const [error, setError] = useState("");
  const [cycleWindow, setCycleWindow] = useState<8 | 20 | 40>(20);
  const [hiddenCycles, setHiddenCycles] = useState<Set<string>>(() => new Set());
  const [hoveredCycle, setHoveredCycle] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (initialDetails && initialDetails.symbol.toUpperCase() === upper) {
      setDetails(initialDetails);
      return;
    }
    let cancelled = false;
    setDetails(null);
    fetch(apiUrl(`/api/ticker/${encodeURIComponent(upper)}`), { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!cancelled && payload) setDetails(payload as TickerDetails);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [upper, initialDetails]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    const cached = peekStockBehavior(upper);
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
      setError("");
      fetchStockBehavior(upper)
        .then((payload) => {
          if (!cancelled) setData(payload);
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : "Could not load stock behavior data.");
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    if (upper !== "SPY" && !peekStockBehavior("SPY")) {
      fetchStockBehavior("SPY")
        .then((spy) => {
          if (!cancelled) setSpyData(spy);
        })
        .catch(() => undefined);
    } else if (upper === "SPY" && cached) {
      setSpyData(cached);
    }

    return () => {
      cancelled = true;
    };
  }, [upper]);

  const tickerTrades = useMemo(
    () =>
      trades
        .filter((t) => t.ticker.toUpperCase() === upper)
        .sort((a, b) => b.openDate.localeCompare(a.openDate)),
    [trades, upper]
  );

  const cyclesAnalysis = useMemo(
    () => (data ? buildEarningsCycles(data.bars, data.earnings, cycleWindow) : null),
    [data, cycleWindow]
  );
  const envelopes = useMemo(() => (data ? buildDteEnvelopes(data.bars.slice(-504)) : []), [data]);
  const vol = useMemo(() => (data ? buildVolatilityRegime(data.bars.slice(-504)) : null), [data]);
  const drawdown = useMemo(() => (data ? buildDrawdownRhythm(data.bars, 504) : null), [data]);
  const seasonality = useMemo(() => (data ? buildMonthlySeasonality(data.bars) : []), [data]);
  const overnight = useMemo(() => (data ? buildOvernightVsIntraday(data.bars, 252) : null), [data]);
  const spyComparison = useMemo(
    () =>
      data && spyData && upper !== "SPY"
        ? buildBenchmarkComparison(data.bars, spyData.bars, 252, "SPY")
        : null,
    [data, spyData, upper]
  );

  const latestClose = data?.bars.at(-1)?.close ?? spotPrice;

  function toggleCycle(id: string) {
    setHiddenCycles((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function switchSymbol(raw: string) {
    const clean = raw.trim().toUpperCase().replace(/[^A-Z.-]/g, "");
    if (!clean || clean === upper) return;
    setActiveSymbol(clean);
    setSymbolInput(clean);
    setHiddenCycles(new Set());
  }

  const content = (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-otto-bg text-otto-text"
      role="dialog"
      aria-modal="true"
      aria-label={`${upper} stock behavior studio`}
    >
      {/* Sticky Top Header + Studio Tabs */}
      <div className="sticky top-0 z-20 border-b border-otto-divider bg-otto-bg/95 backdrop-blur">
        <div className="mx-auto max-w-[1280px] px-4 pt-3 desk:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  switchSymbol(symbolInput);
                }}
                className="flex items-center gap-1.5 rounded-full border border-otto-divider bg-otto-surface px-3 py-1"
              >
                <Search size={13} className="shrink-0 text-otto-text-faint" />
                <input
                  value={symbolInput}
                  onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
                  aria-label="Switch ticker symbol"
                  placeholder="Ticker"
                  className="w-[74px] border-0 bg-transparent p-0 text-[15px] font-extrabold tracking-[-0.2px] uppercase focus:border-0"
                />
              </form>
              {latestClose != null && (
                <span className="text-[18px] font-extrabold text-otto-text">
                  {fmtPrice(latestClose)}
                </span>
              )}
              {details?.change != null && details.changePct != null && (
                <span
                  className={`text-[13px] font-bold ${
                    details.change >= 0 ? "text-otto-green" : "text-otto-red"
                  }`}
                >
                  {details.change >= 0 ? "+" : ""}
                  {details.change.toFixed(2)} ({details.changePct >= 0 ? "+" : ""}
                  {details.changePct.toFixed(2)}%)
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
              {spyComparison?.beta != null && (
                <span className="hidden rounded-full bg-otto-surface px-2.5 py-0.5 text-[11px] font-bold text-otto-text-dim desk:inline">
                  β vs SPY {spyComparison.beta.toFixed(2)}
                </span>
              )}
              {data?.source && data.source !== "unavailable" && (
                <span className="hidden rounded-full bg-otto-surface px-2.5 py-0.5 text-[11px] font-semibold text-otto-text-faint desk:inline">
                  {data.source === "yahoo" ? "Yahoo Finance · 5Y" : "Alpaca · 2Y"}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close analysis"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-otto-surface text-otto-text-dim hover:text-otto-text"
            >
              <X size={18} />
            </button>
          </div>

          <div className="mt-2.5 flex gap-1 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12px] font-bold transition-colors ${
                  tab === t.id
                    ? "bg-otto-text text-otto-bg"
                    : "bg-otto-surface text-otto-text-dim hover:text-otto-text"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1280px] px-4 py-5 desk:px-8">
        {loading ? (
          <div className="rounded-2xl bg-otto-surface px-6 py-16 text-center text-sm text-otto-text-dim">
            Loading 5 years of daily price history, SPY benchmark, and earnings dates for {upper}…
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-otto-red/30 bg-otto-red-soft px-5 py-4 text-sm text-otto-red">
            {error}
          </div>
        ) : !data || data.bars.length === 0 ? (
          <div className="rounded-2xl bg-otto-surface px-6 py-12 text-center text-sm text-otto-text-dim">
            No historical price data available for {upper}.
          </div>
        ) : tab === "chart" ? (
          <div className="space-y-5">
            <TradingViewChart
              symbol={upper}
              bars={data.bars}
              spyBars={spyData?.bars}
              trades={tickerTrades}
            />

            {/* Your Journal Trades on this ticker */}
            <section className="rounded-2xl bg-otto-surface p-4 desk:p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-extrabold">Your journal trades on {upper}</h2>
                  <p className="text-[12px] text-otto-text-dim">
                    Green/red pins on the chart above mark your entries. Open short strikes appear as amber lines.
                  </p>
                </div>
                <span className="rounded-full bg-otto-bg px-3 py-1 text-[11.5px] font-bold text-otto-text-dim">
                  {tickerTrades.length} trade{tickerTrades.length === 1 ? "" : "s"}
                </span>
              </div>
              {tickerTrades.length === 0 ? (
                <p className="text-[13px] text-otto-text-dim">No journal trades logged for {upper} yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-[12.5px]">
                    <thead>
                      <tr className="border-b border-otto-divider text-[10.5px] font-semibold uppercase tracking-[0.06em] text-otto-text-faint">
                        <th className="pb-2 pr-3">Open</th>
                        <th className="pb-2 pr-3">Strategy</th>
                        <th className="pb-2 pr-3">Strikes / Expiry</th>
                        <th className="pb-2 pr-3 text-right">Qty</th>
                        <th className="pb-2 pr-3">Status</th>
                        <th className="pb-2 text-right">Realized P&amp;L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tickerTrades.slice(0, 15).map((t) => {
                        const pnl = t.status === "closed" ? tradePnl(t) : null;
                        return (
                          <tr key={t.id} className="border-b border-otto-divider/60 last:border-b-0">
                            <td className="py-2 pr-3 font-semibold">{t.openDate}</td>
                            <td className="py-2 pr-3 font-bold">{t.strategy}</td>
                            <td className="py-2 pr-3 text-otto-text-dim">
                              {t.shortStrike ?? "—"}
                              {t.longStrike ? `/${t.longStrike}` : ""} · exp {t.expiry}
                            </td>
                            <td className="py-2 pr-3 text-right">{t.contracts}</td>
                            <td className="py-2 pr-3">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                                  t.status === "open"
                                    ? "bg-otto-amber-soft text-otto-amber"
                                    : "bg-otto-bg text-otto-text-dim"
                                }`}
                              >
                                {t.status}
                              </span>
                            </td>
                            <td
                              className={`py-2 text-right font-bold ${
                                pnl == null
                                  ? "text-otto-text-faint"
                                  : pnl >= 0
                                    ? "text-otto-green"
                                    : "text-otto-red"
                              }`}
                            >
                              {pnl == null ? "—" : fmtMoney(pnl)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        ) : tab === "earnings" ? (
          <div className="space-y-5">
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

            <section className="rounded-2xl bg-otto-surface p-4 desk:p-6">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-[16px] font-extrabold tracking-[-0.2px]">
                    Earnings-to-earnings price overlay
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-otto-text-dim">
                    Every cycle normalized to 0% at pre-earnings close (Day 0). Compare the current
                    cycle against past quarters and the median path.
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-full bg-otto-bg p-1">
                  {(
                    [
                      { count: 8 as const, label: "2Y (8Q)" },
                      { count: 20 as const, label: "5Y (20Q)" },
                      { count: 40 as const, label: "10Y (40Q)" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.count}
                      type="button"
                      onClick={() => {
                        setCycleWindow(opt.count);
                        setHiddenCycles(new Set());
                      }}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors ${
                        cycleWindow === opt.count
                          ? "bg-otto-text text-otto-bg"
                          : "text-otto-text-dim hover:text-otto-text"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {cyclesAnalysis && cyclesAnalysis.cycles.length > 0 && (
                  <div className="flex w-full flex-wrap items-center gap-1.5">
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
                          <span className="h-2 w-2 rounded-full" style={{ background: color }} />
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
                  Not enough historical earnings dates were returned for {upper}.
                </p>
              )}
            </section>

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
                        <tr key={c.id} className="border-b border-otto-divider/60 last:border-b-0">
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
        ) : tab === "risk" ? (
          <div className="space-y-5">
            {/* SPY Relative Strength & Beta */}
            {spyComparison && spyComparison.points.length > 0 && (
              <section className="rounded-2xl bg-otto-surface p-4 desk:p-6">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[16px] font-extrabold tracking-[-0.2px]">
                      {upper} vs SPY · 1-year relative performance
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-otto-text-dim">
                      Normalized return comparison, beta sensitivity, and daily return correlation.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[12px] font-bold">
                    <span className="rounded-full bg-otto-bg px-3 py-1">
                      {upper}:{" "}
                      <span className={(spyComparison.tickerReturnPct ?? 0) >= 0 ? "text-otto-green" : "text-otto-red"}>
                        {fmtSignedPct(spyComparison.tickerReturnPct)}
                      </span>
                    </span>
                    <span className="rounded-full bg-otto-bg px-3 py-1">
                      SPY:{" "}
                      <span className="text-[#60a5fa]">{fmtSignedPct(spyComparison.benchReturnPct)}</span>
                    </span>
                    <span className="rounded-full bg-otto-bg px-3 py-1">
                      Alpha: {fmtSignedPct(spyComparison.alphaPct)}
                    </span>
                    {spyComparison.beta != null && (
                      <span className="rounded-full bg-otto-bg px-3 py-1">
                        Beta: {spyComparison.beta.toFixed(2)}
                      </span>
                    )}
                    {spyComparison.correlation != null && (
                      <span className="rounded-full bg-otto-bg px-3 py-1">
                        Corr: {spyComparison.correlation.toFixed(2)}
                      </span>
                    )}
                  </div>
                </div>
                <SpyComparisonChart symbol={upper} comparison={spyComparison} />
              </section>
            )}

            {/* Drawdown & Recovery Rhythm */}
            {drawdown && (
              <section className="rounded-2xl bg-otto-surface p-4 desk:p-6">
                <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h2 className="text-[16px] font-extrabold tracking-[-0.2px]">
                      Drawdown &amp; recovery rhythm (last 2 years)
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-otto-text-dim">
                      How often {upper} dips 5%+, 10%+, or 15%+ from peak, and how many trading days it usually takes to recover.
                    </p>
                  </div>
                  {drawdown.currentFrom52wHighPct != null && (
                    <span className="rounded-full bg-otto-bg px-3 py-1 text-[12px] font-bold">
                      From 52w high:{" "}
                      <span className={drawdown.currentFrom52wHighPct <= -10 ? "text-otto-red" : "text-otto-text"}>
                        {fmtSignedPct(drawdown.currentFrom52wHighPct)}
                      </span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3">
                  {drawdown.buckets.map((b) => (
                    <div key={b.thresholdPct} className="rounded-2xl bg-otto-bg px-4 py-3">
                      <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
                        {b.thresholdPct}%+ pullbacks
                      </p>
                      <p className="mt-1 text-[22px] font-extrabold">{b.count}</p>
                      <p className="mt-0.5 text-[12px] text-otto-text-dim">
                        {b.medianRecoveryDays != null
                          ? `Median recovery: ${Math.round(b.medianRecoveryDays)} trading days`
                          : b.count > 0
                            ? "Recovery in progress"
                            : "None in last 2 years"}
                      </p>
                    </div>
                  ))}
                </div>

                {drawdown.episodes.length > 0 && (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[500px] text-left text-[12.5px]">
                      <thead>
                        <tr className="border-b border-otto-divider text-[10.5px] font-semibold uppercase tracking-[0.06em] text-otto-text-faint">
                          <th className="pb-2 pr-3">Peak date</th>
                          <th className="pb-2 pr-3">Trough date</th>
                          <th className="pb-2 pr-3 text-right">Max depth</th>
                          <th className="pb-2 pr-3 text-right">Days to trough</th>
                          <th className="pb-2 text-right">Recovery</th>
                        </tr>
                      </thead>
                      <tbody>
                        {drawdown.episodes.slice(0, 8).map((ep) => (
                          <tr key={ep.peakDate} className="border-b border-otto-divider/60 last:border-b-0">
                            <td className="py-2 pr-3 font-semibold">{ep.peakDate}</td>
                            <td className="py-2 pr-3 text-otto-text-dim">{ep.troughDate}</td>
                            <td className="py-2 pr-3 text-right font-bold text-otto-red">
                              {fmtSignedPct(ep.depthPct)}
                            </td>
                            <td className="py-2 pr-3 text-right text-otto-text-dim">{ep.daysToTrough}d</td>
                            <td className="py-2 text-right font-semibold">
                              {ep.daysToRecover != null ? (
                                `${ep.daysToRecover}d (${ep.recoveryDate})`
                              ) : (
                                <span className="text-otto-amber">Ongoing</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* Rolling DTE Envelopes */}
            {envelopes.length > 0 && (
              <section className="rounded-2xl bg-otto-surface p-4 desk:p-6">
                <div className="mb-4">
                  <h2 className="text-[16px] font-extrabold tracking-[-0.2px]">
                    Rolling DTE move envelope (last 2 years)
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-otto-text-dim">
                    Historical 80% and 90% return bands across rolling 7d, 14d, 30d, and 45d windows — useful for framing short strikes.
                  </p>
                </div>

                <div className="grid gap-3 desk:grid-cols-2">
                  {envelopes.map((env) => {
                    const maxAbs = Math.max(Math.abs(env.p10Pct), Math.abs(env.p90Pct), 5);
                    const toPctPos = (v: number) => 50 + (v / (maxAbs * 1.15)) * 48;
                    return (
                      <div key={env.calendarDays} className="rounded-2xl bg-otto-bg px-4 py-3.5">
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
                        <div className="relative mt-3 h-7">
                          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-otto-divider" />
                          <div
                            className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full bg-otto-green/25"
                            style={{
                              left: `${Math.max(0, toPctPos(env.p10Pct))}%`,
                              width: `${Math.max(2, toPctPos(env.p90Pct) - toPctPos(env.p10Pct))}%`,
                            }}
                          />
                          <div
                            className="absolute top-1/2 h-2.5 -translate-y-1/2 rounded-full bg-otto-green/60"
                            style={{
                              left: `${Math.max(0, toPctPos(env.p20Pct))}%`,
                              width: `${Math.max(2, toPctPos(env.p80Pct) - toPctPos(env.p20Pct))}%`,
                            }}
                          />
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
          </div>
          /* Seasonality & Overnight vs Intraday OR Overview & News */
        ) : tab === "overview" ? (
          <div className="grid gap-5 desk:grid-cols-[1.2fr_1fr] desk:items-start">
            <div className="space-y-5">
              {details?.company && (
                <section className="flex items-center gap-3.5 rounded-2xl bg-otto-surface p-4">
                  {details.company.logo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={details.company.logo}
                      alt=""
                      className="h-12 w-12 rounded-xl bg-white object-contain p-1.5"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-[17px] font-extrabold">{details.company.name}</h2>
                    <p className="text-[12.5px] text-otto-text-dim">
                      {[details.company.industry, details.company.exchange].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  {details.company.website && (
                    <a
                      href={details.company.website}
                      target="_blank"
                      rel="noreferrer"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-otto-bg text-otto-text-dim hover:text-otto-text"
                    >
                      <ExternalLink size={15} />
                    </a>
                  )}
                </section>
              )}

              {details?.fundamentals && (
                <section className="rounded-2xl bg-otto-surface p-4 desk:p-5">
                  <h2 className="mb-3 text-[15px] font-extrabold">Fundamentals</h2>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <KpiCard
                      label="Market cap"
                      value={
                        details.fundamentals.marketCap != null
                          ? `$${(details.fundamentals.marketCap / 1e3).toFixed(1)}B`
                          : "—"
                      }
                      hint="Valuation"
                    />
                    <KpiCard
                      label="P/E"
                      value={details.fundamentals.pe != null ? details.fundamentals.pe.toFixed(1) : "—"}
                      hint="Trailing"
                    />
                    <KpiCard
                      label="52w high"
                      value={fmtPrice(details.fundamentals.high52)}
                      hint="Year peak"
                    />
                    <KpiCard
                      label="52w low"
                      value={fmtPrice(details.fundamentals.low52)}
                      hint="Year trough"
                    />
                  </div>
                </section>
              )}

              {details?.earnings && (
                <section className="rounded-2xl bg-otto-surface p-4 desk:p-5">
                  <h2 className="mb-2 text-[15px] font-extrabold">Next earnings</h2>
                  <p className="text-[14px] font-bold">
                    {fmtDate(details.earnings.date)} · {details.earnings.timing}
                  </p>
                  {details.earnings.fiscalQuarter && (
                    <p className="mt-0.5 text-[12.5px] text-otto-text-dim">
                      {details.earnings.fiscalQuarter}
                      {details.earnings.epsForecast != null
                        ? ` · EPS est ${details.earnings.epsForecast}`
                        : ""}
                    </p>
                  )}
                </section>
              )}
            </div>

            <div className="space-y-5">
              {details?.analyst && (
                <section className="rounded-2xl bg-otto-surface p-4 desk:p-5">
                  <h2 className="mb-3 text-[15px] font-extrabold">Analyst ratings</h2>
                  <div className="grid grid-cols-5 gap-2 text-center">
                    {[
                      ["Strong buy", details.analyst.strongBuy, "text-otto-green"],
                      ["Buy", details.analyst.buy, "text-otto-green"],
                      ["Hold", details.analyst.hold, "text-otto-text"],
                      ["Sell", details.analyst.sell, "text-otto-red"],
                      ["Strong sell", details.analyst.strongSell, "text-otto-red"],
                    ].map(([label, val, tone]) => (
                      <div key={String(label)} className="rounded-xl bg-otto-bg p-2.5">
                        <div className={`text-[18px] font-extrabold ${tone}`}>{val}</div>
                        <div className="mt-0.5 text-[10px] font-semibold text-otto-text-faint">
                          {label}
                        </div>
                      </div>
                    ))}
                  </div>
                  {details.analyst.targetMean != null && (
                    <p className="mt-3 text-[12.5px] text-otto-text-dim">
                      Mean target <strong className="text-otto-text">{fmtPrice(details.analyst.targetMean)}</strong>
                    </p>
                  )}
                </section>
              )}

              <section className="rounded-2xl bg-otto-surface p-4 desk:p-5">
                <h2 className="mb-3 text-[15px] font-extrabold">Latest news</h2>
                {details?.news?.length ? (
                  <div className="space-y-3">
                    {details.news.slice(0, 6).map((article) => (
                      <a
                        key={article.id}
                        href={article.url ?? "#"}
                        target="_blank"
                        rel="noreferrer"
                        className="block border-b border-otto-divider pb-3 last:border-b-0 last:pb-0 hover:opacity-80"
                      >
                        <div className="text-[13.5px] font-bold leading-snug">{article.headline}</div>
                        <div className="mt-1 text-[11px] text-otto-text-faint">
                          {article.source}
                          {article.createdAt ? ` · ${article.createdAt.slice(0, 10)}` : ""}
                        </div>
                      </a>
                    ))}
                  </div>
                ) : (
                  <p className="text-[13px] text-otto-text-dim">No recent news loaded for {upper}.</p>
                )}
              </section>
            </div>
          </div>
        ) : (
          /* Seasonality & Overnight vs Intraday */
          <div className="space-y-5">
            <section className="rounded-2xl bg-otto-surface p-4 desk:p-6">
              <div className="mb-4">
                <h2 className="text-[16px] font-extrabold tracking-[-0.2px]">
                  Monthly seasonality (up to 5 years)
                </h2>
                <p className="mt-0.5 text-[12.5px] text-otto-text-dim">
                  Average monthly return and percentage of positive years for each calendar month.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 desk:grid-cols-6">
                {seasonality.map((m) => {
                  const pos = (m.avgReturnPct ?? 0) >= 0;
                  const barPct = Math.min(100, Math.abs(m.avgReturnPct ?? 0) * 10);
                  return (
                    <div key={m.month} className="rounded-2xl bg-otto-bg p-3">
                      <div className="flex items-baseline justify-between">
                        <span className="text-[13px] font-extrabold">{m.label}</span>
                        <span className="text-[10.5px] font-semibold text-otto-text-faint">
                          {m.winRatePct != null ? `${m.winRatePct}% win` : "—"}
                        </span>
                      </div>
                      <p
                        className={`mt-1.5 text-[18px] font-extrabold ${
                          m.avgReturnPct == null
                            ? "text-otto-text-dim"
                            : pos
                              ? "text-otto-green"
                              : "text-otto-red"
                        }`}
                      >
                        {fmtSignedPct(m.avgReturnPct)}
                      </p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-otto-divider">
                        <span
                          className={`block h-full rounded-full ${pos ? "bg-otto-green" : "bg-otto-red"}`}
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {overnight && overnight.sampleDays > 0 && (
              <section className="rounded-2xl bg-otto-surface p-4 desk:p-6">
                <div className="mb-4">
                  <h2 className="text-[16px] font-extrabold tracking-[-0.2px]">
                    Overnight gap vs. intraday move (last 1 year)
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-otto-text-dim">
                    Shows whether {upper} tends to jump overnight (gap risk for short options) or
                    move smoothly during regular market hours.
                  </p>
                </div>
                <div className="grid gap-3 desk:grid-cols-3">
                  <KpiCard
                    label="Avg overnight gap"
                    value={
                      overnight.avgAbsOvernightPct != null
                        ? `±${overnight.avgAbsOvernightPct.toFixed(2)}%`
                        : "—"
                    }
                    hint={`1Y cumulative overnight: ${fmtSignedPct(overnight.cumOvernightPct)}`}
                  />
                  <KpiCard
                    label="Avg intraday move"
                    value={
                      overnight.avgAbsIntradayPct != null
                        ? `±${overnight.avgAbsIntradayPct.toFixed(2)}%`
                        : "—"
                    }
                    hint={`1Y cumulative intraday: ${fmtSignedPct(overnight.cumIntradayPct)}`}
                  />
                  <KpiCard
                    label="Overnight volatility share"
                    value={
                      overnight.overnightVolSharePct != null
                        ? `${overnight.overnightVolSharePct}%`
                        : "—"
                    }
                    hint={
                      overnight.overnightVolSharePct != null && overnight.overnightVolSharePct >= 45
                        ? "High overnight gap share — watch short-DTE gap risk"
                        : "Mostly moves during regular market hours"
                    }
                  />
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );

  if (!mounted) return null;
  return createPortal(content, document.body);
}

function SpyComparisonChart({
  symbol,
  comparison,
}: {
  symbol: string;
  comparison: BenchmarkComparison;
}) {
  const width = 960;
  const height = 240;
  const padL = 52;
  const padR = 24;
  const padT = 16;
  const padB = 30;
  const pts = comparison.points;
  const vals = pts.flatMap((p) => [p.tickerPct, p.benchPct]);
  const rawMin = Math.min(0, ...vals);
  const rawMax = Math.max(0, ...vals);
  const pad = Math.max((rawMax - rawMin) * 0.1, 2);
  const minY = rawMin - pad;
  const maxY = rawMax + pad;
  const spanY = Math.max(maxY - minY, 1);
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const x = (i: number) => padL + (i / Math.max(1, pts.length - 1)) * innerW;
  const y = (v: number) => padT + ((maxY - v) / spanY) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => maxY - r * spanY);

  const tickerPath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(p.tickerPct).toFixed(1)}`)
    .join(" ");
  const spyPath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(p.benchPct).toFixed(1)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-[220px] w-full desk:h-[250px]">
      {ticks.map((t, i) => (
        <g key={i}>
          <line
            x1={padL}
            x2={width - padR}
            y1={y(t)}
            y2={y(t)}
            stroke="currentColor"
            className="text-otto-divider"
            strokeDasharray="3 4"
          />
          <text
            x={padL - 8}
            y={y(t) + 4}
            textAnchor="end"
            className="fill-otto-text-faint text-[11px] font-semibold"
          >
            {t > 0 ? `+${t.toFixed(0)}%` : `${t.toFixed(0)}%`}
          </text>
        </g>
      ))}
      <line
        x1={padL}
        x2={width - padR}
        y1={y(0)}
        y2={y(0)}
        stroke="currentColor"
        className="text-otto-text-faint"
      />
      <path d={spyPath} fill="none" stroke="#60a5fa" strokeWidth={2} strokeDasharray="5 3" />
      <path d={tickerPath} fill="none" stroke="rgb(var(--otto-green))" strokeWidth={2.5} />
      <text x={padL + 8} y={padT + 14} className="fill-otto-green text-[11px] font-bold">
        {symbol}
      </text>
      <text x={padL + 64} y={padT + 14} fill="#60a5fa" className="text-[11px] font-bold">
        SPY
      </text>
    </svg>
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
  const allPoints = [...visibleCycles.flatMap((c) => c.points), ...medianPath];
  const maxDay = Math.max(10, ...allPoints.map((p) => p.day));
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

        <line
          x1={padL}
          x2={width - padR}
          y1={y(0)}
          y2={y(0)}
          stroke="currentColor"
          className="text-otto-text-faint"
          strokeWidth={1.25}
        />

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
