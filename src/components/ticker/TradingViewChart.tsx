"use client";

import { useMemo, useState } from "react";
import { buildTechnicalSeries, type DailyBar } from "@/lib/stockBehavior";
import { tradePnl } from "@/lib/pnl";
import type { Trade } from "@/types/trade";

type RangeKey = "1M" | "3M" | "6M" | "1Y" | "2Y" | "5Y";
const RANGES: { key: RangeKey; bars: number }[] = [
  { key: "1M", bars: 22 },
  { key: "3M", bars: 63 },
  { key: "6M", bars: 126 },
  { key: "1Y", bars: 252 },
  { key: "2Y", bars: 504 },
  { key: "5Y", bars: 1260 },
];

const TV_UP = "#26a69a";
const TV_DOWN = "#ef5350";

function fmtVol(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
  return String(Math.round(v));
}

export function TradingViewChart({
  symbol,
  bars,
  spyBars,
  trades = [],
}: {
  symbol: string;
  bars: DailyBar[];
  spyBars?: DailyBar[];
  trades?: Trade[];
}) {
  const [range, setRange] = useState<RangeKey>("6M");
  const [mode, setMode] = useState<"candles" | "area">("candles");
  const [showSma20, setShowSma20] = useState(true);
  const [showSma50, setShowSma50] = useState(true);
  const [showSma200, setShowSma200] = useState(false);
  const [showBb, setShowBb] = useState(false);
  const [showRsi, setShowRsi] = useState(true);
  const [compareSpy, setCompareSpy] = useState(false);
  const [showTrades, setShowTrades] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const techAll = useMemo(() => buildTechnicalSeries(bars), [bars]);
  const barCount = RANGES.find((r) => r.key === range)?.bars ?? 126;
  const visible = useMemo(() => techAll.slice(-barCount), [techAll, barCount]);

  const spyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of spyBars ?? []) map.set(b.t, b.close);
    return map;
  }, [spyBars]);

  const tickerTrades = useMemo(
    () =>
      trades.filter(
        (t) => t.ticker.toUpperCase() === symbol.toUpperCase()
      ),
    [trades, symbol]
  );

  // Build normalized % series when comparing vs SPY
  const spySeries = useMemo(() => {
    if (!compareSpy || visible.length === 0 || spyMap.size === 0) return null;
    const baseTicker = visible[0].close;
    let baseSpy: number | null = null;
    for (const b of visible) {
      const s = spyMap.get(b.t);
      if (s != null && s > 0) {
        baseSpy = s;
        break;
      }
    }
    if (!baseTicker || !baseSpy) return null;
    return visible.map((b) => {
      const s = spyMap.get(b.t);
      return {
        tickerPct: ((b.close - baseTicker) / baseTicker) * 100,
        spyPct: s != null ? ((s - baseSpy!) / baseSpy!) * 100 : null,
      };
    });
  }, [compareSpy, visible, spyMap]);

  if (visible.length === 0) {
    return (
      <div className="rounded-2xl bg-otto-surface p-8 text-center text-sm text-otto-text-dim">
        No chart bars available for {symbol}.
      </div>
    );
  }

  const activeIdx = hoverIdx != null && hoverIdx >= 0 && hoverIdx < visible.length
    ? hoverIdx
    : visible.length - 1;
  const activeBar = visible[activeIdx];
  const prevBar = activeIdx > 0 ? visible[activeIdx - 1] : null;
  const dayChg = prevBar ? activeBar.close - prevBar.close : activeBar.close - activeBar.open;
  const dayChgPct = prevBar && prevBar.close > 0 ? (dayChg / prevBar.close) * 100 : 0;

  // Chart geometry
  const width = 1040;
  const mainH = 360;
  const volH = 56;
  const rsiH = showRsi ? 96 : 0;
  const padL = 12;
  const padR = 68;
  const padT = 16;
  const padB = 26;
  const totalH = mainH + (rsiH > 0 ? rsiH + 14 : 0);

  const innerW = width - padL - padR;
  const pricePlotH = mainH - padT - padB - volH;
  const volTop = padT + pricePlotH + 6;

  const x = (i: number) =>
    padL + (visible.length === 1 ? innerW / 2 : (i / (visible.length - 1)) * innerW);
  const candleW = Math.max(2, Math.min(11, (innerW / visible.length) * 0.68));

  // Y scale
  let minY: number;
  let maxY: number;
  if (spySeries) {
    const vals = [
      ...spySeries.map((p) => p.tickerPct),
      ...spySeries.map((p) => p.spyPct).filter((v): v is number => v != null),
    ];
    minY = Math.min(...vals);
    maxY = Math.max(...vals);
  } else {
    const vals: number[] = [];
    for (const b of visible) {
      vals.push(b.high, b.low);
      if (showSma20 && b.sma20 != null) vals.push(b.sma20);
      if (showSma50 && b.sma50 != null) vals.push(b.sma50);
      if (showSma200 && b.sma200 != null) vals.push(b.sma200);
      if (showBb && b.bbUpper != null) vals.push(b.bbUpper);
      if (showBb && b.bbLower != null) vals.push(b.bbLower);
    }
    minY = Math.min(...vals);
    maxY = Math.max(...vals);
  }
  const padY = Math.max((maxY - minY) * 0.08, spySeries ? 1 : 0.5);
  minY -= padY;
  maxY += padY;
  const spanY = Math.max(maxY - minY, 0.01);
  const y = (val: number) => padT + ((maxY - val) / spanY) * pricePlotH;

  const maxVol = Math.max(
    1,
    ...visible.map((b) => (typeof b.volume === "number" ? b.volume : 0))
  );

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((r) => maxY - r * spanY);
  const xTickStep = Math.max(1, Math.floor(visible.length / 7));
  const xTicks: number[] = [];
  for (let i = 0; i < visible.length; i += xTickStep) xTicks.push(i);

  const linePath = (getter: (i: number) => number | null) => {
    let d = "";
    for (let i = 0; i < visible.length; i++) {
      const v = getter(i);
      if (v == null) continue;
      d += `${d ? " L" : "M"} ${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    }
    return d;
  };

  // Bollinger band polygon
  const bbPolygon = (() => {
    if (!showBb || spySeries) return "";
    const top: string[] = [];
    const bot: string[] = [];
    for (let i = 0; i < visible.length; i++) {
      const u = visible[i].bbUpper;
      const l = visible[i].bbLower;
      if (u != null && l != null) {
        top.push(`${x(i).toFixed(1)},${y(u).toFixed(1)}`);
        bot.unshift(`${x(i).toFixed(1)},${y(l).toFixed(1)}`);
      }
    }
    return top.length > 1 ? [...top, ...bot].join(" ") : "";
  })();

  // Trade markers aligned to visible bars
  const dateToIdx = new Map<string, number>();
  visible.forEach((b, i) => dateToIdx.set(b.t, i));
  const findNearestBarIdx = (iso: string) => {
    if (dateToIdx.has(iso)) return dateToIdx.get(iso)!;
    if (iso < visible[0].t || iso > visible[visible.length - 1].t) return -1;
    let best = -1;
    for (let i = 0; i < visible.length; i++) {
      if (visible[i].t <= iso) best = i;
      else break;
    }
    return best;
  };

  const tradePins = useMemo(() => {
    if (!showTrades || spySeries) return [];
    const pins: { idx: number; trade: Trade; win: boolean | null; label: string }[] = [];
    for (const t of tickerTrades) {
      const idx = findNearestBarIdx(t.openDate);
      if (idx < 0) continue;
      const pnl = t.status === "closed" ? tradePnl(t) : null;
      pins.push({
        idx,
        trade: t,
        win: pnl == null ? null : pnl >= 0,
        label: `${t.strategy} ${t.shortStrike ?? ""}${t.longStrike ? `/${t.longStrike}` : ""} (${t.openDate})`,
      });
    }
    return pins;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showTrades, spySeries, tickerTrades, visible]);

  // Open trade short strike lines
  const openStrikes = useMemo(() => {
    if (!showTrades || spySeries) return [];
    return tickerTrades
      .filter((t) => t.status === "open" && t.shortStrike != null)
      .map((t) => ({
        id: t.id,
        price: t.shortStrike!,
        label: `${t.strategy.slice(0, 3).toUpperCase()} $${t.shortStrike}`,
      }))
      .filter((s) => s.price >= minY && s.price <= maxY);
  }, [showTrades, spySeries, tickerTrades, minY, maxY]);

  // RSI pane coordinates
  const rsiTop = mainH + 14;
  const rsiPlotH = Math.max(1, rsiH - 18);
  const yRsi = (val: number) => rsiTop + ((100 - val) / 100) * rsiPlotH;

  function handlePointerMove(e: React.MouseEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(padL, Math.min(width - padR, relX));
    const ratio = (clamped - padL) / innerW;
    const idx = Math.round(ratio * (visible.length - 1));
    setHoverIdx(Math.max(0, Math.min(visible.length - 1, idx)));
  }

  const lastValue = spySeries
    ? spySeries[spySeries.length - 1].tickerPct
    : visible[visible.length - 1].close;

  return (
    <div className="overflow-hidden rounded-2xl border border-otto-divider bg-otto-surface">
      {/* TradingView-style Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-otto-divider px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={`rounded-lg px-2.5 py-1 text-[11.5px] font-bold transition-colors ${
                range === r.key
                  ? "bg-otto-text text-otto-bg"
                  : "text-otto-text-dim hover:bg-otto-bg"
              }`}
            >
              {r.key}
            </button>
          ))}
          <span className="mx-1.5 h-4 w-px bg-otto-divider" />
          <button
            type="button"
            onClick={() => setMode(mode === "candles" ? "area" : "candles")}
            className="rounded-lg bg-otto-bg px-2.5 py-1 text-[11.5px] font-bold text-otto-text"
          >
            {mode === "candles" ? "Candles" : "Area"}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <ToggleChip active={showSma20} onClick={() => setShowSma20((v) => !v)} color="#26a69a" label="SMA 20" />
          <ToggleChip active={showSma50} onClick={() => setShowSma50((v) => !v)} color="#f59e0b" label="SMA 50" />
          <ToggleChip active={showSma200} onClick={() => setShowSma200((v) => !v)} color="#a855f7" label="SMA 200" />
          <ToggleChip active={showBb} onClick={() => setShowBb((v) => !v)} color="#38bdf8" label="BB" />
          <ToggleChip active={showRsi} onClick={() => setShowRsi((v) => !v)} color="#818cf8" label="RSI" />
          {spyBars && spyBars.length > 0 && symbol.toUpperCase() !== "SPY" && (
            <ToggleChip
              active={compareSpy}
              onClick={() => setCompareSpy((v) => !v)}
              color="#60a5fa"
              label="vs SPY %"
            />
          )}
          {tickerTrades.length > 0 && (
            <ToggleChip
              active={showTrades}
              onClick={() => setShowTrades((v) => !v)}
              color="rgb(var(--otto-green))"
              label={`My Trades (${tickerTrades.length})`}
            />
          )}
        </div>
      </div>

      {/* Live OHLCV Crosshair Readout Bar */}
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 border-b border-otto-divider/60 bg-otto-bg/40 px-3.5 py-2 text-[11.5px] font-semibold">
        <span className="font-extrabold text-otto-text">{activeBar.t}</span>
        {spySeries ? (
          <>
            <span className="text-otto-green">
              {symbol.toUpperCase()}:{" "}
              {spySeries[activeIdx].tickerPct >= 0 ? "+" : ""}
              {spySeries[activeIdx].tickerPct.toFixed(2)}%
            </span>
            {spySeries[activeIdx].spyPct != null && (
              <span className="text-[#60a5fa]">
                SPY: {spySeries[activeIdx].spyPct! >= 0 ? "+" : ""}
                {spySeries[activeIdx].spyPct!.toFixed(2)}%
              </span>
            )}
          </>
        ) : (
          <>
            <span className="text-otto-text-dim">
              O <b className="text-otto-text">{activeBar.open.toFixed(2)}</b>
            </span>
            <span className="text-otto-text-dim">
              H <b className="text-otto-text">{activeBar.high.toFixed(2)}</b>
            </span>
            <span className="text-otto-text-dim">
              L <b className="text-otto-text">{activeBar.low.toFixed(2)}</b>
            </span>
            <span className="text-otto-text-dim">
              C <b className="text-otto-text">{activeBar.close.toFixed(2)}</b>
            </span>
            <span className={dayChg >= 0 ? "text-[#26a69a]" : "text-[#ef5350]"}>
              {dayChg >= 0 ? "+" : ""}
              {dayChg.toFixed(2)} ({dayChgPct >= 0 ? "+" : ""}
              {dayChgPct.toFixed(2)}%)
            </span>
            <span className="text-otto-text-dim">
              Vol <b className="text-otto-text">{fmtVol(activeBar.volume)}</b>
            </span>
          </>
        )}
        {activeBar.rsi14 != null && (
          <span className="text-otto-text-dim">
            RSI(14) <b className="text-otto-text">{activeBar.rsi14.toFixed(1)}</b>
          </span>
        )}
      </div>

      {/* Main Chart SVG */}
      <div className="px-1 py-2">
        <svg
          viewBox={`0 0 ${width} ${totalH}`}
          className="w-full select-none"
          style={{ height: showRsi ? "430px" : "340px" }}
          onMouseMove={handlePointerMove}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Horizontal grid + right price axis */}
          {yTicks.map((tick, idx) => (
            <g key={idx}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y(tick)}
                y2={y(tick)}
                stroke="currentColor"
                className="text-otto-divider"
                strokeWidth={0.8}
                strokeDasharray="3 4"
              />
              <text
                x={width - padR + 8}
                y={y(tick) + 4}
                className="fill-otto-text-faint text-[11px] font-semibold"
              >
                {spySeries ? `${tick >= 0 ? "+" : ""}${tick.toFixed(0)}%` : tick.toFixed(2)}
              </text>
            </g>
          ))}

          {/* X-axis dates */}
          {xTicks.map((i) => (
            <text
              key={i}
              x={x(i)}
              y={mainH - 6}
              textAnchor="middle"
              className="fill-otto-text-faint text-[10.5px] font-semibold"
            >
              {visible[i].t.slice(5)}
            </text>
          ))}

          {/* Volume histogram */}
          {!spySeries &&
            visible.map((b, i) => {
              const vol = typeof b.volume === "number" ? b.volume : 0;
              if (vol <= 0) return null;
              const h = (vol / maxVol) * (volH - 6);
              const up = b.close >= b.open;
              return (
                <rect
                  key={`v-${b.t}`}
                  x={x(i) - candleW / 2}
                  y={volTop + (volH - 6) - h}
                  width={candleW}
                  height={Math.max(1, h)}
                  fill={up ? TV_UP : TV_DOWN}
                  fillOpacity={0.28}
                />
              );
            })}

          {/* Bollinger Band channel */}
          {bbPolygon && (
            <polygon points={bbPolygon} fill="#38bdf8" fillOpacity={0.09} />
          )}

          {/* Open trade strike reference lines */}
          {openStrikes.map((s) => (
            <g key={s.id}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y(s.price)}
                y2={y(s.price)}
                stroke="rgb(var(--otto-amber))"
                strokeWidth={1}
                strokeDasharray="4 4"
                strokeOpacity={0.85}
              />
              <text
                x={padL + 4}
                y={y(s.price) - 4}
                className="fill-otto-amber text-[10px] font-bold"
              >
                {s.label}
              </text>
            </g>
          ))}

          {/* Price series: SPY comparison OR Candles OR Area */}
          {spySeries ? (
            <>
              <line
                x1={padL}
                x2={width - padR}
                y1={y(0)}
                y2={y(0)}
                stroke="currentColor"
                className="text-otto-text-faint"
                strokeWidth={1}
              />
              <path
                d={linePath((i) => spySeries[i].spyPct)}
                fill="none"
                stroke="#60a5fa"
                strokeWidth={2}
                strokeDasharray="5 3"
              />
              <path
                d={linePath((i) => spySeries[i].tickerPct)}
                fill="none"
                stroke={TV_UP}
                strokeWidth={2.5}
              />
            </>
          ) : mode === "candles" ? (
            visible.map((b, i) => {
              const up = b.close >= b.open;
              const color = up ? TV_UP : TV_DOWN;
              const top = y(Math.max(b.open, b.close));
              const bot = y(Math.min(b.open, b.close));
              const cx = x(i);
              return (
                <g key={b.t}>
                  <line
                    x1={cx}
                    x2={cx}
                    y1={y(b.high)}
                    y2={y(b.low)}
                    stroke={color}
                    strokeWidth={1.1}
                  />
                  <rect
                    x={cx - candleW / 2}
                    y={top}
                    width={candleW}
                    height={Math.max(1.5, bot - top)}
                    fill={color}
                    rx={0.5}
                  />
                </g>
              );
            })
          ) : (
            <path
              d={linePath((i) => visible[i].close)}
              fill="none"
              stroke={TV_UP}
              strokeWidth={2.2}
            />
          )}

          {/* Moving averages */}
          {!spySeries && showSma20 && (
            <path d={linePath((i) => visible[i].sma20)} fill="none" stroke="#26a69a" strokeWidth={1.4} />
          )}
          {!spySeries && showSma50 && (
            <path d={linePath((i) => visible[i].sma50)} fill="none" stroke="#f59e0b" strokeWidth={1.5} />
          )}
          {!spySeries && showSma200 && (
            <path d={linePath((i) => visible[i].sma200)} fill="none" stroke="#a855f7" strokeWidth={1.6} />
          )}

          {/* Journal Trade Pins */}
          {tradePins.map((pin) => {
            const cx = x(pin.idx);
            const cy = y(visible[pin.idx].low) + 10;
            const fill =
              pin.win === true ? TV_UP : pin.win === false ? TV_DOWN : "#f59e0b";
            return (
              <g key={pin.trade.id}>
                <title>{pin.label}</title>
                <circle
                  cx={cx}
                  cy={Math.min(padT + pricePlotH - 4, cy)}
                  r={4.5}
                  fill={fill}
                  stroke="rgb(var(--otto-bg))"
                  strokeWidth={1.5}
                />
              </g>
            );
          })}

          {/* Current price pill on right axis */}
          <g>
            <rect
              x={width - padR + 2}
              y={y(lastValue) - 9}
              width={padR - 4}
              height={18}
              rx={4}
              fill={TV_UP}
            />
            <text
              x={width - padR + 6}
              y={y(lastValue) + 4}
              fill="#ffffff"
              className="text-[10.5px] font-bold"
            >
              {spySeries
                ? `${lastValue >= 0 ? "+" : ""}${lastValue.toFixed(1)}%`
                : lastValue.toFixed(2)}
            </text>
          </g>

          {/* Interactive Crosshair */}
          {hoverIdx != null && (
            <g pointerEvents="none">
              <line
                x1={x(activeIdx)}
                x2={x(activeIdx)}
                y1={padT}
                y2={totalH - 6}
                stroke="currentColor"
                className="text-otto-text-faint"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <line
                x1={padL}
                x2={width - padR}
                y1={y(spySeries ? spySeries[activeIdx].tickerPct : activeBar.close)}
                y2={y(spySeries ? spySeries[activeIdx].tickerPct : activeBar.close)}
                stroke="currentColor"
                className="text-otto-text-faint"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            </g>
          )}

          {/* RSI(14) Sub-pane */}
          {showRsi && (
            <g>
              <line
                x1={padL}
                x2={width - padR}
                y1={rsiTop}
                y2={rsiTop}
                stroke="currentColor"
                className="text-otto-divider"
                strokeWidth={1}
              />
              <text
                x={padL + 4}
                y={rsiTop + 12}
                className="fill-otto-text-faint text-[10px] font-bold"
              >
                RSI(14)
              </text>
              {[70, 30].map((level) => (
                <g key={level}>
                  <line
                    x1={padL}
                    x2={width - padR}
                    y1={yRsi(level)}
                    y2={yRsi(level)}
                    stroke="currentColor"
                    className="text-otto-divider"
                    strokeWidth={0.8}
                    strokeDasharray="3 3"
                  />
                  <text
                    x={width - padR + 8}
                    y={yRsi(level) + 3}
                    className="fill-otto-text-faint text-[10px] font-semibold"
                  >
                    {level}
                  </text>
                </g>
              ))}
              <path
                d={(() => {
                  let d = "";
                  for (let i = 0; i < visible.length; i++) {
                    const r = visible[i].rsi14;
                    if (r == null) continue;
                    d += `${d ? " L" : "M"} ${x(i).toFixed(1)} ${yRsi(r).toFixed(1)}`;
                  }
                  return d;
                })()}
                fill="none"
                stroke="#818cf8"
                strokeWidth={1.6}
              />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}

function ToggleChip({
  active,
  onClick,
  color,
  label,
}: {
  active: boolean;
  onClick: () => void;
  color: string;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold transition-opacity ${
        active ? "bg-otto-bg text-otto-text" : "bg-otto-bg/40 text-otto-text-faint opacity-55"
      }`}
    >
      <span className="h-2 w-2 rounded-full" style={{ background: color }} />
      {label}
    </button>
  );
}
