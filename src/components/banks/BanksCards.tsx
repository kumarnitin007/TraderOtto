"use client";

import { useState, type ReactNode } from "react";
import { dailySeries, type HoldingHistoryEntry, type WorthPoint } from "@/lib/banksHistory";
import { Plus } from "lucide-react";
import { FALLBACK_INR_PER_USD, money, moneyWhole, toHome } from "@/lib/banks";
import { fmtDate, todayISO } from "@/lib/pnl";
import type { BankCurrency, BankDeposit, BankAccount, BankSnapshot } from "@/types/bank";

export const CARD = "rounded-2xl bg-otto-surface";
export const EYEBROW = "text-[10px] font-bold uppercase tracking-[0.08em] text-otto-text-faint";

export type RangeId = "1W" | "1M" | "3M" | "All";
export const RANGES: RangeId[] = ["1W", "1M", "3M", "All"];

export function rangeStart(range: RangeId): string | null {
  if (range === "All") return null;
  const days = range === "1W" ? 7 : range === "1M" ? 30 : 90;
  const date = new Date();
  date.setDate(date.getDate() - days);
  return todayISO(date);
}

/** Points inside the range, starting with the balance carried in from before it and ending today. */
export function inRange(series: WorthPoint[], from: string | null, today = todayISO()): WorthPoint[] {
  let points = series;
  if (from) {
    const inside = series.filter((point) => point.date >= from);
    const carried = series.filter((point) => point.date < from).at(-1);
    points = carried ? [{ date: from, total: carried.total }, ...inside] : inside;
  }
  const last = points[points.length - 1];
  if (last && last.date < today) points = [...points, { date: today, total: last.total }];
  return points;
}

export function signedMoney(amount: number, currency: BankCurrency) {
  return `${amount > 0 ? "+" : ""}${moneyWhole(amount, currency)}`;
}

export function SectionCard({
  title,
  aside,
  children,
  className = "",
}: {
  title?: string;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`${CARD} px-4 py-4 ${className}`}>
      {(title || aside) && (
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <div className="text-[15px] font-extrabold">{title}</div>
          {aside && <div className="text-[12px] text-otto-text-dim">{aside}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

export function RangeChips({ range, onChange }: { range: RangeId; onChange: (range: RangeId) => void }) {
  return (
    <div className="flex shrink-0 gap-1">
      {RANGES.map((id) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
            range === id ? "bg-otto-text text-otto-bg" : "bg-otto-bg text-otto-text-dim"
          }`}
        >
          {id}
        </button>
      ))}
    </div>
  );
}

function dayNumber(iso: string) {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

const CHART_WIDTH = 300;
const CHART_PAD = 10;

function chartGeometry(values: number[], times: number[], height: number) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const first = times[0];
  const run = times[times.length - 1] - first || 1;
  const coords = values.map((value, index) => ({
    x: ((times[index] - first) / run) * CHART_WIDTH,
    y: values.length === 1 || max === min ? height / 2 : height - CHART_PAD - ((value - min) / span) * (height - CHART_PAD * 2),
  }));
  const line = coords.map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" ");
  const area = `${line} L${CHART_WIDTH} ${height} L0 ${height} Z`;
  return { coords, line, area };
}

/** Balance over time. Points are spaced by date, so a long quiet stretch shows as a long flat line. */
export function TrendChart({
  points,
  currency,
  height = 130,
  label = "Total balance by day",
}: {
  points: WorthPoint[];
  currency: BankCurrency;
  height?: number;
  label?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const { coords, line, area } = chartGeometry(
    points.map((point) => point.total),
    points.map((point) => dayNumber(point.date)),
    height
  );
  const picked = active == null ? null : { point: points[active], at: coords[active] };
  function pick(clientX: number, box: DOMRect) {
    const target = Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * CHART_WIDTH;
    let best = 0;
    coords.forEach((coord, index) => {
      if (Math.abs(coord.x - target) < Math.abs(coords[best].x - target)) best = index;
    });
    setActive(best);
  }
  return (
    <div className="relative mt-4">
      {picked && (
        <div
          className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 whitespace-nowrap rounded-md bg-otto-text px-2 py-1 text-[11px] font-bold text-otto-bg"
          style={{ left: `${Math.min(85, Math.max(15, (picked.at.x / CHART_WIDTH) * 100))}%` }}
        >
          {fmtDate(picked.point.date)} · {moneyWhole(picked.point.total, currency)}
        </div>
      )}
      <div className="relative">
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${height}`}
          preserveAspectRatio="none"
          className="w-full touch-none"
          style={{ height }}
          role="img"
          aria-label={label}
          onPointerMove={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())}
          onPointerDown={(event) => pick(event.clientX, event.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setActive(null)}
        >
          <line x1="0" x2={CHART_WIDTH} y1={height / 3} y2={height / 3} className="stroke-otto-divider" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <line x1="0" x2={CHART_WIDTH} y1={(height * 2) / 3} y2={(height * 2) / 3} className="stroke-otto-divider" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <path d={area} className="fill-otto-green/15" />
          <path
            d={line}
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            className="stroke-otto-green"
          />
          {picked && (
            <line x1={picked.at.x} x2={picked.at.x} y1="0" y2={height} strokeDasharray="3 3" strokeWidth="1" vectorEffect="non-scaling-stroke" className="stroke-otto-text" />
          )}
        </svg>
        {picked && (
          <span
            aria-hidden
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-otto-surface bg-otto-green"
            style={{ left: `${(picked.at.x / CHART_WIDTH) * 100}%`, top: `${(picked.at.y / height) * 100}%` }}
          />
        )}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-otto-text-dim">
        <span>{fmtDate(points[0].date)}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

const ILLUSTRATIVE = [10, 11, 10.5, 12, 12.5, 14, 14.5, 16, 17, 19];

/** A stand-in line shown until there are two saved balances to draw. */
export function IllustrativeChart({ height = 130 }: { height?: number }) {
  const { line, area } = chartGeometry(
    ILLUSTRATIVE,
    ILLUSTRATIVE.map((_, index) => index),
    height
  );
  return (
    <div className="mt-4" aria-hidden>
      <svg viewBox={`0 0 ${CHART_WIDTH} ${height}`} preserveAspectRatio="none" className="w-full opacity-60" style={{ height }}>
        <path d={area} className="fill-otto-green/15" />
        <path d={line} fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" className="stroke-otto-green" />
      </svg>
    </div>
  );
}

/** Net worth over time with range chips, the change since the start of the range, and a hover read-out. */
export function NetWorthTrend({
  snapshots,
  accounts,
  deposits,
  currency,
  rate,
}: {
  snapshots: BankSnapshot[];
  accounts: BankAccount[];
  deposits: BankDeposit[];
  currency: BankCurrency;
  rate: number | null;
}) {
  const [range, setRange] = useState<RangeId>("1M");
  const series = dailySeries(snapshots, accounts, deposits, currency, rate);
  const points = inRange(series, rangeStart(range));
  const first = points[0];
  const last = points[points.length - 1];
  const change = first && last && points.length > 1 ? last.total - first.total : null;
  const changePct = change != null && first.total !== 0 ? (change / Math.abs(first.total)) * 100 : null;
  const enough = points.length > 1;
  const caption =
    series.length < 2
      ? "Illustrative line. Real history appears once balance snapshots build up."
      : enough
        ? ""
        : "Nothing recorded in this range yet.";
  return (
    <SectionCard
      title="Net worth over time"
      aside={<RangeChips range={range} onChange={setRange} />}
    >
      {enough && change != null && (
        <span
          className={`inline-block rounded-full px-2.5 py-1 text-[12px] font-bold ${
            change < 0 ? "bg-otto-red-soft text-otto-red" : "bg-otto-green-soft text-otto-green"
          }`}
        >
          {signedMoney(change, currency)}
          {changePct != null ? ` (${changePct > 0 ? "+" : ""}${changePct.toFixed(1)}%)` : ""} since {fmtDate(first.date)}
        </span>
      )}
      {enough ? <TrendChart points={points} currency={currency} /> : <IllustrativeChart />}
      {caption && <p className="mt-2 text-[11px] text-otto-text-faint">{caption}</p>}
    </SectionCard>
  );
}

export function AllocationBar({ slices, total }: { slices: { amount: number; dot: string }[]; total: number }) {
  if (total <= 0) return null;
  return (
    <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-otto-bg">
      {slices.map((part) => (
        <span key={part.dot} className={part.dot} style={{ width: `${(part.amount / total) * 100}%` }} />
      ))}
    </div>
  );
}

export function MixRow({
  dot,
  label,
  note,
  amount,
  share,
  negative,
}: {
  dot: string;
  label: string;
  note?: string;
  amount: string;
  share?: string;
  negative?: boolean;
}) {
  return (
    <div className="flex items-center gap-2 text-[14px]">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{label}</span>
        {note && <span className="block text-[11px] text-otto-text-dim">{note}</span>}
      </span>
      <span className={`font-bold tabular-nums ${negative ? "text-otto-red" : ""}`}>{amount}</span>
      {share != null && <span className="w-10 text-right text-[12px] text-otto-text-dim">{share}</span>}
    </div>
  );
}

export function shareOf(amount: number, total: number) {
  if (total <= 0) return "0%";
  return `${Math.round((amount / total) * 100)}%`;
}

export function fmtLongDate(iso: string) {
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function DepositLadderCard({
  deposits,
  currency,
  rate,
  totalDeposits,
}: {
  deposits: BankDeposit[];
  currency: BankCurrency;
  rate: number | null;
  totalDeposits: number;
}) {
  const open = deposits.filter((item) => !item.closed);
  let weighted = 0;
  let weight = 0;
  for (const item of open.filter((row) => row.rate != null && row.principal > 0)) {
    const value = toHome(item.principal, item.currency, currency, rate) ?? item.principal;
    weighted += value * (item.rate ?? 0);
    weight += value;
  }
  const today = todayISO();
  const ladder = open
    .filter((item) => item.maturesOn && item.maturesOn >= today)
    .sort((left, right) => (left.maturesOn ?? "").localeCompare(right.maturesOn ?? ""));
  const next = ladder[0]?.maturesOn ?? undefined;
  return (
    <SectionCard title="Deposit ladder" aside={weight > 0 ? `${(weighted / weight).toFixed(2)}% weighted` : "No rates yet"}>
      <div className="h-0.5 rounded-full bg-otto-amber" />
      <div className="mt-3 flex items-start justify-between gap-3">
        <div>
          <div className="text-[17px] font-black">{next ? fmtLongDate(next) : "—"}</div>
          <div className="text-[12px] text-otto-text-dim">Next maturity</div>
        </div>
        <div className="text-right">
          <div className="text-[17px] font-black">{moneyWhole(totalDeposits, currency)}</div>
          <div className="text-[12px] text-otto-text-dim">Total deposits</div>
        </div>
      </div>
      {ladder.length > 1 && (
        <div className="mt-3 space-y-2 border-t border-otto-divider pt-3">
          {ladder.slice(0, 4).map((item) => {
            const converted = toHome(item.principal, item.currency, currency, rate);
            return (
              <div key={item.id} className="flex items-center justify-between gap-3 text-[13px]">
                <span className="w-24 shrink-0 font-bold">{fmtLongDate(item.maturesOn!)}</span>
                <span className="min-w-0 flex-1 truncate text-otto-text-dim">{item.nickname || item.institution}</span>
                <span className="shrink-0 font-bold tabular-nums">
                  {converted == null ? moneyWhole(item.principal, item.currency) : moneyWhole(converted, currency)}
                </span>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-3 border-t border-otto-divider pt-3 text-[12px] leading-snug text-otto-text-dim">
        Weighted across deposits that have a rate. Not a forecast of interest.
      </p>
    </SectionCard>
  );
}

/** Every saved balance for one account or deposit, newest first, with the trend above it. */
export function HoldingHistoryCard({
  entries,
  currency,
  liability = false,
  label,
}: {
  entries: HoldingHistoryEntry[];
  currency: BankCurrency;
  /** For cards and loans a smaller balance is good news. */
  liability?: boolean;
  label: string;
}) {
  const today = todayISO();
  const chartPoints: WorthPoint[] = entries.map((entry) => ({ date: entry.recordedOn, total: entry.amount }));
  const last = chartPoints[chartPoints.length - 1];
  if (last && last.date < today) chartPoints.push({ date: today, total: last.total });
  const recent = [...entries].reverse().slice(0, 12);
  return (
    <SectionCard title="Balance history" className="mt-5" aside={entries.length ? `${entries.length} saved` : undefined}>
      {entries.length === 0 && (
        <p className="text-[13px] text-otto-text-dim">History starts the next time Otto saves this {label}.</p>
      )}
      {entries.length === 1 && (
        <p className="text-[13px] text-otto-text-dim">
          Tracking since {fmtDate(entries[0].recordedOn)} at {money(entries[0].amount, currency)}. Changes show here as the balance moves.
        </p>
      )}
      {entries.length > 1 && (
        <>
          <TrendChart points={chartPoints} currency={currency} height={90} label={`${label} balance over time`} />
          <div className="mt-3 divide-y divide-otto-divider">
            {recent.map((entry, index) => {
              const good = entry.change == null ? true : liability ? entry.change <= 0 : entry.change >= 0;
              return (
                <div key={`${entry.recordedOn}-${index}`} className="flex items-baseline justify-between gap-3 py-2 text-[13px]">
                  <span className="w-16 shrink-0 text-otto-text-dim">{fmtDate(entry.recordedOn)}</span>
                  <span className="min-w-0 flex-1 font-semibold tabular-nums">{money(entry.amount, entry.currency)}</span>
                  {entry.change == null ? (
                    <span className="text-[12px] text-otto-text-faint">First saved</span>
                  ) : (
                    <span className={`font-bold tabular-nums ${good ? "text-otto-green" : "text-otto-red"}`}>
                      {entry.change > 0 ? "+" : ""}
                      {money(entry.change, entry.currency)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </SectionCard>
  );
}

export function AddButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Add" className="flex h-9 w-9 items-center justify-center rounded-full bg-otto-green text-black">
      <Plus size={18} />
    </button>
  );
}

export function FallbackRateNote({ show, onOpen }: { show: boolean; onOpen?: () => void }) {
  if (!show) return null;
  return (
    <p className="mt-2 text-[11px] leading-snug text-otto-text-dim">
      Using 1 USD = {FALLBACK_INR_PER_USD} INR until you save a rate{" "}
      {onOpen ? (
        <button type="button" onClick={onOpen} className="font-bold text-otto-amber">
          in Settings
        </button>
      ) : (
        "in Settings"
      )}
      .
    </p>
  );
}

export function CurrencyChips({ value, onChange }: { value: BankCurrency; onChange: (currency: BankCurrency) => void }) {
  return (
    <div className="flex gap-1.5" role="group" aria-label="Show totals in">
      {(["USD", "INR"] as const).map((currency) => (
        <button
          key={currency}
          type="button"
          onClick={() => onChange(currency)}
          aria-pressed={value === currency}
          className={`rounded-full px-3 py-1.5 text-[12px] font-bold ${
            value === currency ? "bg-otto-text text-otto-bg" : "bg-otto-surface text-otto-text-dim"
          }`}
        >
          {currency}
        </button>
      ))}
    </div>
  );
}
