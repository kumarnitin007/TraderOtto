"use client";

import { useEffect, useMemo, useState } from "react";
import { Grid3X3, X } from "lucide-react";
import { StockBehaviorModal } from "@/components/ticker/StockBehaviorModal";
import { fmtMoney } from "@/lib/pnl";
import {
  buildBenchmarkComparison,
  buildCorrelationMatrix,
  buildVolatilityRegime,
  type DailyBar,
} from "@/lib/stockBehavior";
import { fetchStockBehavior } from "@/lib/stockBehaviorClient";

export type ExposureEntry = {
  ticker: string;
  netValue: number;
};

function cellColor(corr: number | null, isDiag: boolean): string {
  if (isDiag) return "bg-otto-bg text-otto-text-faint";
  if (corr == null) return "bg-otto-bg/50 text-otto-text-faint";
  if (corr >= 0.75) return "bg-otto-red-soft text-otto-red";
  if (corr >= 0.5) return "bg-otto-amber-soft text-otto-amber";
  if (corr <= 0.15) return "bg-otto-green-soft text-otto-green";
  return "bg-otto-bg text-otto-text";
}

export function PortfolioCorrelationButton({
  exposures,
}: {
  exposures: ExposureEntry[];
}) {
  const [open, setOpen] = useState(false);
  if (exposures.length < 2) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-full bg-otto-surface px-3 py-1.5 text-[12px] font-bold text-otto-text-dim transition-colors hover:bg-otto-surface-raise hover:text-otto-text"
      >
        <Grid3X3 size={14} />
        <span>Correlation &amp; SPY stress</span>
      </button>
      {open && (
        <PortfolioCorrelationModal
          exposures={exposures}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function PortfolioCorrelationModal({
  exposures,
  onClose,
}: {
  exposures: ExposureEntry[];
  onClose: () => void;
}) {
  // Cap to top 12 non-cash tickers by absolute exposure for fast loading & readable matrix
  const top = useMemo(
    () =>
      [...exposures]
        .filter((e) => e.ticker && Math.abs(e.netValue) > 0)
        .sort((a, b) => Math.abs(b.netValue) - Math.abs(a.netValue))
        .slice(0, 12),
    [exposures]
  );

  const [series, setSeries] = useState<Record<string, DailyBar[]>>({});
  const [loading, setLoading] = useState(true);
  const [inspectTicker, setInspectTicker] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !inspectTicker) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, inspectTicker]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const symbols = Array.from(new Set([...top.map((e) => e.ticker.toUpperCase()), "SPY"]));
    Promise.all(
      symbols.map(async (sym) => {
        try {
          const payload = await fetchStockBehavior(sym);
          return [sym, payload.bars] as const;
        } catch {
          return [sym, [] as DailyBar[]] as const;
        }
      })
    )
      .then((entries) => {
        if (cancelled) return;
        const map: Record<string, DailyBar[]> = {};
        for (const [sym, bars] of entries) {
          if (bars.length > 0) map[sym] = bars;
        }
        setSeries(map);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [top]);

  const matrixInput = useMemo(() => {
    const out: Record<string, DailyBar[]> = {};
    for (const e of top) {
      const sym = e.ticker.toUpperCase();
      if (series[sym]?.length) out[sym] = series[sym];
    }
    if (series.SPY?.length && !out.SPY) out.SPY = series.SPY;
    return out;
  }, [top, series]);

  const corr = useMemo(() => buildCorrelationMatrix(matrixInput, 126), [matrixInput]);

  const tickerMetrics = useMemo(() => {
    const spyBars = series.SPY ?? [];
    return top
      .map((e) => {
        const sym = e.ticker.toUpperCase();
        const bars = series[sym] ?? [];
        const cmp =
          sym === "SPY"
            ? { beta: 1, correlation: 1, tickerReturnPct: null }
            : buildBenchmarkComparison(bars, spyBars, 126, "SPY");
        const vol = buildVolatilityRegime(bars);
        return {
          ticker: sym,
          netValue: e.netValue,
          beta: cmp.beta,
          spyCorr: cmp.correlation,
          hv20: vol.hv20,
          regime: vol.regime,
        };
      })
      .filter((m) => series[m.ticker]?.length);
  }, [top, series]);

  const stress = useMemo(() => {
    const totalAbs = tickerMetrics.reduce((s, m) => s + Math.abs(m.netValue), 0);
    if (totalAbs <= 0) return null;
    let weightedBeta = 0;
    let betaWeightedImpact5 = 0;
    for (const m of tickerMetrics) {
      const b = m.beta ?? 1;
      weightedBeta += (Math.abs(m.netValue) / totalAbs) * b;
      betaWeightedImpact5 += m.netValue * b * -0.05;
    }
    return {
      weightedBeta,
      impact5: betaWeightedImpact5,
      impact10: betaWeightedImpact5 * 2,
    };
  }, [tickerMetrics]);

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-otto-bg text-otto-text"
      role="dialog"
      aria-modal="true"
      aria-label="Portfolio correlation and SPY stress test"
    >
      <div className="sticky top-0 z-10 border-b border-otto-divider bg-otto-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-4 py-3.5 desk:px-8">
          <div>
            <h1 className="text-[20px] font-extrabold tracking-[-0.3px]">
              Portfolio correlation &amp; SPY stress test
            </h1>
            <p className="text-[12px] text-otto-text-dim">
              6-month daily return correlations across your top {top.length} open tickers vs SPY
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-otto-surface text-otto-text-dim hover:text-otto-text"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-[1200px] px-4 py-5 desk:px-8">
        {loading ? (
          <div className="rounded-2xl bg-otto-surface px-6 py-16 text-center text-sm text-otto-text-dim">
            Fetching 6-month daily returns for {top.length} tickers + SPY…
          </div>
        ) : (
          <div className="space-y-5">
            {stress && (
              <div className="grid grid-cols-2 gap-3 desk:grid-cols-4">
                <div className="rounded-2xl bg-otto-surface px-4 py-3.5">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
                    Avg pairwise corr
                  </p>
                  <p className="mt-1 text-[22px] font-extrabold">
                    {corr.avgPairwiseCorr != null ? corr.avgPairwiseCorr.toFixed(2) : "—"}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-otto-text-dim">
                    {corr.avgPairwiseCorr != null && corr.avgPairwiseCorr > 0.6
                      ? "High clustering — names move together"
                      : "Moderate diversification"}
                  </p>
                </div>
                <div className="rounded-2xl bg-otto-surface px-4 py-3.5">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
                    Exposure-weighted β
                  </p>
                  <p className="mt-1 text-[22px] font-extrabold">{stress.weightedBeta.toFixed(2)}</p>
                  <p className="mt-0.5 text-[11.5px] text-otto-text-dim">Relative to SPY</p>
                </div>
                <div className="rounded-2xl bg-otto-surface px-4 py-3.5">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
                    If SPY drops -5%
                  </p>
                  <p className={`mt-1 text-[22px] font-extrabold ${stress.impact5 < 0 ? "text-otto-red" : "text-otto-green"}`}>
                    {fmtMoney(stress.impact5)}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-otto-text-dim">Beta-estimated net impact</p>
                </div>
                <div className="rounded-2xl bg-otto-surface px-4 py-3.5">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
                    If SPY drops -10%
                  </p>
                  <p className={`mt-1 text-[22px] font-extrabold ${stress.impact10 < 0 ? "text-otto-red" : "text-otto-green"}`}>
                    {fmtMoney(stress.impact10)}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-otto-text-dim">Beta-estimated net impact</p>
                </div>
              </div>
            )}

            {/* Heatmap Matrix */}
            <section className="rounded-2xl bg-otto-surface p-4 desk:p-6">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-[15px] font-extrabold">6-month correlation heatmap</h2>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  <span className="rounded-full bg-otto-red-soft px-2 py-0.5 text-otto-red">≥ 0.75 High</span>
                  <span className="rounded-full bg-otto-amber-soft px-2 py-0.5 text-otto-amber">0.50–0.74 Mod</span>
                  <span className="rounded-full bg-otto-green-soft px-2 py-0.5 text-otto-green">≤ 0.15 Diversifier</span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-1 text-center text-[11.5px]">
                  <thead>
                    <tr>
                      <th className="p-1.5 text-left text-otto-text-faint">Ticker</th>
                      {corr.tickers.map((t) => (
                        <th key={t} className="p-1.5 font-extrabold text-otto-text-dim">
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {corr.tickers.map((rowT, i) => (
                      <tr key={rowT}>
                        <td className="p-1.5 text-left font-extrabold">
                          <button
                            type="button"
                            onClick={() => setInspectTicker(rowT)}
                            className="hover:underline"
                          >
                            {rowT}
                          </button>
                        </td>
                        {corr.tickers.map((colT, j) => {
                          const val = corr.matrix[i][j];
                          return (
                            <td
                              key={colT}
                              className={`rounded-lg px-2 py-2 font-bold ${cellColor(val, i === j)}`}
                            >
                              {i === j ? "—" : val != null ? val.toFixed(2) : "n/a"}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Per-ticker SPY beta & volatility */}
            <section className="rounded-2xl bg-otto-surface p-4 desk:p-6">
              <h2 className="mb-3 text-[15px] font-extrabold">Beta &amp; volatility by ticker</h2>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-otto-divider text-[11px] font-semibold uppercase tracking-[0.06em] text-otto-text-faint">
                      <th className="pb-2 pr-3">Ticker</th>
                      <th className="pb-2 pr-3 text-right">Net value</th>
                      <th className="pb-2 pr-3 text-right">β vs SPY</th>
                      <th className="pb-2 pr-3 text-right">Corr vs SPY</th>
                      <th className="pb-2 text-right">HV20</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tickerMetrics.map((m) => (
                      <tr key={m.ticker} className="border-b border-otto-divider/60 last:border-b-0">
                        <td className="py-2 pr-3 font-extrabold">
                          <button
                            type="button"
                            onClick={() => setInspectTicker(m.ticker)}
                            className="hover:text-otto-green hover:underline"
                          >
                            {m.ticker}
                          </button>
                        </td>
                        <td className="py-2 pr-3 text-right font-semibold">{fmtMoney(m.netValue)}</td>
                        <td className="py-2 pr-3 text-right font-bold">
                          {m.beta != null ? m.beta.toFixed(2) : "—"}
                        </td>
                        <td className="py-2 pr-3 text-right text-otto-text-dim">
                          {m.spyCorr != null ? m.spyCorr.toFixed(2) : "—"}
                        </td>
                        <td className="py-2 text-right text-otto-text-dim">
                          {m.hv20 != null ? `${m.hv20.toFixed(0)}%` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </div>

      {inspectTicker && (
        <StockBehaviorModal
          symbol={inspectTicker}
          spotPrice={null}
          onClose={() => setInspectTicker(null)}
        />
      )}
    </div>
  );
}
