"use client";

import { useEffect, useMemo, useState } from "react";
import { Radar, X } from "lucide-react";
import { StockBehaviorModal } from "@/components/ticker/StockBehaviorModal";
import {
  buildBenchmarkComparison,
  buildDrawdownRhythm,
  buildDteEnvelopes,
  buildTechnicalSeries,
  buildVolatilityRegime,
  type DailyBar,
} from "@/lib/stockBehavior";
import { fetchStockBehavior } from "@/lib/stockBehaviorClient";
import type { WatchGroup } from "@/types/watchGroup";

type ScanRow = {
  ticker: string;
  spot: number | null;
  earningsDate: string | null;
  hv20: number | null;
  hvPctile: number | null;
  regime: string;
  fromHighPct: number | null;
  vsSma50Pct: number | null;
  put90_30d: number | null;
  p10_30d: number | null;
  beta: number | null;
};

type SortKey = "ticker" | "hvPctile" | "fromHighPct" | "beta";

export function WatchlistScannerButton({ group }: { group: WatchGroup }) {
  const [open, setOpen] = useState(false);
  if (group.trackers.length === 0) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-full bg-otto-surface px-3 py-1.5 text-[12px] font-bold text-otto-text-dim transition-colors hover:bg-otto-surface-raise hover:text-otto-text"
      >
        <Radar size={14} />
        <span>Scanner</span>
      </button>
      {open && <WatchlistScannerModal group={group} onClose={() => setOpen(false)} />}
    </>
  );
}

export function WatchlistScannerModal({
  group,
  onClose,
}: {
  group: WatchGroup;
  onClose: () => void;
}) {
  const [series, setSeries] = useState<Record<string, DailyBar[]>>({});
  const [loading, setLoading] = useState(true);
  const [sortBy, setSortBy] = useState<SortKey>("hvPctile");
  const [inspectTicker, setInspectTicker] = useState<{ symbol: string; spot: number | null } | null>(null);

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
    const symbols = Array.from(
      new Set([...group.trackers.map((t) => t.ticker.toUpperCase()), "SPY"])
    );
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
  }, [group]);

  const rows = useMemo<ScanRow[]>(() => {
    const spyBars = series.SPY ?? [];
    const list = group.trackers.map((tracker) => {
      const sym = tracker.ticker.toUpperCase();
      const bars = series[sym] ?? [];
      const spot = bars.at(-1)?.close ?? null;
      const vol = buildVolatilityRegime(bars.slice(-504));
      const dd = buildDrawdownRhythm(bars, 252);
      const tech = buildTechnicalSeries(bars.slice(-80));
      const sma50 = tech.at(-1)?.sma50 ?? null;
      const vsSma50Pct = spot != null && sma50 != null && sma50 > 0 ? ((spot - sma50) / sma50) * 100 : null;
      const env30 = buildDteEnvelopes(bars.slice(-504)).find((e) => e.calendarDays === 30);
      const cmp =
        sym === "SPY"
          ? { beta: 1 }
          : buildBenchmarkComparison(bars, spyBars, 126, "SPY");
      return {
        ticker: sym,
        spot,
        earningsDate: tracker.earningsDate ?? null,
        hv20: vol.hv20,
        hvPctile: vol.hv20Percentile,
        regime: vol.regime,
        fromHighPct: dd.currentFrom52wHighPct,
        vsSma50Pct,
        put90_30d: env30?.put90Level ?? null,
        p10_30d: env30?.p10Pct ?? null,
        beta: cmp.beta,
      };
    });

    return list.sort((a, b) => {
      if (sortBy === "ticker") return a.ticker.localeCompare(b.ticker);
      if (sortBy === "hvPctile") return (b.hvPctile ?? -1) - (a.hvPctile ?? -1);
      if (sortBy === "fromHighPct") return (a.fromHighPct ?? 999) - (b.fromHighPct ?? 999);
      return (b.beta ?? -1) - (a.beta ?? -1);
    });
  }, [group, series, sortBy]);

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-otto-bg text-otto-text"
      role="dialog"
      aria-modal="true"
      aria-label={`${group.name} opportunity scanner`}
    >
      <div className="sticky top-0 z-10 border-b border-otto-divider bg-otto-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-4 px-4 py-3.5 desk:px-8">
          <div>
            <h1 className="text-[20px] font-extrabold tracking-[-0.3px]">
              {group.name} · Opportunity Scanner
            </h1>
            <p className="text-[12px] text-otto-text-dim">
              Compare volatility regime, distance from 52w high &amp; SMA50, 30-DTE 90% put zone, and SPY beta. Click any ticker to open its Pro Chart.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-otto-surface text-otto-text-dim hover:text-otto-text"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-[1200px] px-4 py-5 desk:px-8">
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[11.5px] font-bold">
          <span className="text-otto-text-faint">Sort by:</span>
          {(
            [
              ["hvPctile", "Highest HV%ile"],
              ["fromHighPct", "Deepest pullback"],
              ["beta", "Highest β vs SPY"],
              ["ticker", "Ticker A–Z"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSortBy(id)}
              className={`rounded-full px-3 py-1 ${
                sortBy === id ? "bg-otto-text text-otto-bg" : "bg-otto-surface text-otto-text-dim"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="rounded-2xl bg-otto-surface px-6 py-16 text-center text-sm text-otto-text-dim">
            Scanning {group.trackers.length} tickers against SPY…
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl bg-otto-surface p-3 desk:p-4">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-otto-divider text-[10.5px] font-semibold uppercase tracking-[0.06em] text-otto-text-faint">
                  <th className="pb-2.5 pr-3">Ticker</th>
                  <th className="pb-2.5 pr-3 text-right">Price</th>
                  <th className="pb-2.5 pr-3">Next earnings</th>
                  <th className="pb-2.5 pr-3">Vol regime</th>
                  <th className="pb-2.5 pr-3 text-right">From 52w high</th>
                  <th className="pb-2.5 pr-3 text-right">vs SMA50</th>
                  <th className="pb-2.5 pr-3 text-right">30-DTE 90% Put</th>
                  <th className="pb-2.5 text-right">β vs SPY</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.ticker}
                    onClick={() => setInspectTicker({ symbol: r.ticker, spot: r.spot })}
                    className="cursor-pointer border-b border-otto-divider/60 transition-colors last:border-b-0 hover:bg-otto-bg/60"
                  >
                    <td className="py-3 pr-3 font-extrabold">{r.ticker}</td>
                    <td className="py-3 pr-3 text-right font-semibold">
                      {r.spot != null ? `$${r.spot.toFixed(2)}` : "—"}
                    </td>
                    <td className="py-3 pr-3 text-otto-text-dim">{r.earningsDate ?? "—"}</td>
                    <td className="py-3 pr-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          r.regime === "Elevated"
                            ? "bg-otto-amber-soft text-otto-amber"
                            : r.regime === "Compressed"
                              ? "bg-otto-green-soft text-otto-green"
                              : "bg-otto-bg text-otto-text-dim"
                        }`}
                      >
                        {r.regime}
                        {r.hv20 != null ? ` · ${r.hv20.toFixed(0)}%` : ""}
                      </span>
                    </td>
                    <td
                      className={`py-3 pr-3 text-right font-bold ${
                        (r.fromHighPct ?? 0) <= -15 ? "text-otto-red" : "text-otto-text"
                      }`}
                    >
                      {r.fromHighPct != null ? `${r.fromHighPct.toFixed(1)}%` : "—"}
                    </td>
                    <td
                      className={`py-3 pr-3 text-right font-semibold ${
                        r.vsSma50Pct == null
                          ? "text-otto-text-dim"
                          : r.vsSma50Pct >= 0
                            ? "text-otto-green"
                            : "text-otto-red"
                      }`}
                    >
                      {r.vsSma50Pct != null
                        ? `${r.vsSma50Pct >= 0 ? "+" : ""}${r.vsSma50Pct.toFixed(1)}%`
                        : "—"}
                    </td>
                    <td className="py-3 pr-3 text-right font-bold">
                      {r.put90_30d != null && r.p10_30d != null ? (
                        <>
                          ${r.put90_30d.toFixed(1)}{" "}
                          <span className="text-[11px] font-semibold text-otto-text-faint">
                            ({r.p10_30d.toFixed(1)}%)
                          </span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-3 text-right font-bold">
                      {r.beta != null ? r.beta.toFixed(2) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {inspectTicker && (
        <StockBehaviorModal
          symbol={inspectTicker.symbol}
          spotPrice={inspectTicker.spot}
          onClose={() => setInspectTicker(null)}
        />
      )}
    </div>
  );
}
