"use client";

import { useState } from "react";
import {
  AllocationBar,
  CARD,
  CurrencyChips,
  DepositLadderCard,
  EYEBROW,
  FallbackRateNote,
  MixRow,
  RangeChips,
  SectionCard,
  TrendChart,
  inRange,
  rangeStart,
  shareOf,
  signedMoney,
  type RangeId,
} from "@/components/banks/BanksCards";
import { balanceChanges, bucketChanges, dailySeries, worthMilestone, type HoldingBucket } from "@/lib/banksHistory";
import {
  ACCOUNT_KIND_LABEL,
  DEPOSIT_TREATMENT,
  bankFocus,
  displayCurrency,
  duplicateHoldingIds,
  money,
  moneyWhole,
  netWorth,
  totalsRate,
  usesMultipleCurrencies,
} from "@/lib/banks";
import { fmtDate } from "@/lib/pnl";
import type { BanksPreferences } from "@/lib/banksPreferences";
import type { BankAccount, BankDeposit, BankSnapshot } from "@/types/bank";

const BLUE = "bg-[#3d6ea8]";

export function BanksActivity({
  accounts,
  deposits,
  snapshots,
  prefs,
  loading,
  readonly,
  onOpenDeposit,
  onOpenAccount,
  onMarkMatured,
  onUpdateDeposit,
}: {
  accounts: BankAccount[];
  deposits: BankDeposit[];
  snapshots: BankSnapshot[];
  prefs: BanksPreferences;
  loading: boolean;
  readonly: boolean;
  onOpenDeposit: (id: string) => void;
  onOpenAccount: (id: string) => void;
  onMarkMatured: (id: string) => void;
  onUpdateDeposit: (id: string) => void;
}) {
  const focus = bankFocus(deposits);
  const byId = new Map(deposits.map((item) => [item.id, item]));
  const changes = balanceChanges(snapshots, accounts, deposits);
  const empty = accounts.length === 0 && deposits.length === 0;
  const { rate } = totalsRate(accounts, deposits, prefs.inrPerUsd);
  const shown = displayCurrency(accounts, deposits, prefs.home);
  const milestone = worthMilestone(dailySeries(snapshots, accounts, deposits, shown, rate));
  const duplicates = duplicateHoldingIds(accounts, deposits);
  const duplicateRows = [
    ...accounts
      .filter((item) => duplicates.has(item.id))
      .map((item) => ({
        key: item.id,
        title: item.nickname || item.institution,
        detail: `${ACCOUNT_KIND_LABEL[item.kind]} · ${item.currency}`,
        amount: money(item.balance, item.currency),
        open: () => onOpenAccount(item.id),
      })),
    ...deposits
      .filter((item) => duplicates.has(item.id))
      .map((item) => ({
        key: item.id,
        title: item.nickname || item.institution,
        detail: `${DEPOSIT_TREATMENT[item.kind].label} · ${item.currency}`,
        amount: money(item.principal, item.currency),
        open: () => onOpenDeposit(item.id),
      })),
  ].sort((left, right) => left.title.localeCompare(right.title));
  return (
    <section>
      <h1 className="text-[26px] font-extrabold tracking-[-0.4px]">Activity</h1>
      <div className="mt-4 grid items-start gap-3 desk:grid-cols-2">
        <div className="space-y-3">
          <SectionCard title="Coming up" aside={focus.length ? `${focus.length}` : undefined}>
            {focus.length === 0 && (
              <p className="text-[13px] text-otto-text-dim">
                {loading || empty
                  ? loading
                    ? "Loading accounts…"
                    : "Maturity and interest dates show up here."
                  : "Nothing matures in the next 45 days, and no interest is due in the next 3 weeks."}
              </p>
            )}
            <div className="divide-y divide-otto-divider">
              {focus.map((item) => {
                const deposit = byId.get(item.depositId);
                const matured = item.id.endsWith(":maturity") && item.days < 0 && deposit && !deposit.closed;
                return (
                  <div key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                    <button type="button" onClick={() => onOpenDeposit(item.depositId)} className="flex w-full items-center gap-3 text-left">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-extrabold">{item.title}</span>
                        <span className="block text-[11.5px] text-otto-text-dim">{item.detail}</span>
                      </span>
                      {deposit && <span className="shrink-0 text-[14px] font-bold tabular-nums">{money(deposit.principal, deposit.currency)}</span>}
                    </button>
                    {matured && (
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          disabled={readonly}
                          onClick={() => onMarkMatured(item.depositId)}
                          className="rounded-full bg-otto-text px-3 py-1.5 text-[12px] font-bold text-otto-bg disabled:opacity-40"
                        >
                          Mark matured
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateDeposit(item.depositId)}
                          className="rounded-full border border-otto-divider px-3 py-1.5 text-[12px] font-bold text-otto-text-dim"
                        >
                          Update
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </SectionCard>
          {duplicateRows.length > 0 && (
            <SectionCard title="Possible duplicates" aside={`${duplicateRows.length}`}>
              <p className="mb-2 text-[12px] leading-snug text-otto-text-dim">
                Same name, type and currency. Open one to edit or remove it.
              </p>
              <div className="divide-y divide-otto-divider">
                {duplicateRows.map((row) => (
                  <button key={row.key} type="button" onClick={row.open} className="flex w-full items-center gap-3 py-2.5 text-left first:pt-0 last:pb-0">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-extrabold">{row.title}</span>
                      <span className="block text-[11.5px] text-otto-text-dim">{row.detail}</span>
                    </span>
                    <span className="shrink-0 text-[14px] font-bold tabular-nums">{row.amount}</span>
                  </button>
                ))}
              </div>
            </SectionCard>
          )}
        </div>
        <div className="space-y-3">
          <MilestoneCard milestone={milestone} currency={shown} />
          <SectionCard title="Balance changes" aside={changes.length ? `${changes.length}` : undefined}>
            {changes.length === 0 && (
              <p className="text-[13px] text-otto-text-dim">Each saved balance is kept from now on. A change shows here after the amount moves.</p>
            )}
            <div className="divide-y divide-otto-divider">
              {changes.map((item) => {
                const delta = item.after - item.before;
                const good = item.liability ? delta <= 0 : delta >= 0;
                return (
                  <div key={`${item.holdingKind}-${item.holdingId}`} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-[14px] font-extrabold">{item.title}</span>
                      <span className={`shrink-0 text-[14px] font-bold tabular-nums ${good ? "text-otto-green" : "text-otto-red"}`}>
                        {delta > 0 ? "+" : ""}
                        {money(delta, item.currency)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-otto-text-dim">
                      {item.currency} · {money(item.before, item.currency)} to {money(item.after, item.currency)} · {fmtDate(item.recordedOn)}
                    </p>
                  </div>
                );
              })}
            </div>
          </SectionCard>
        </div>
      </div>
    </section>
  );
}

export function BanksPerformance({
  accounts,
  deposits,
  snapshots,
  prefs,
  historyNote,
  onPrefs,
  onOpenSettings,
}: {
  accounts: BankAccount[];
  deposits: BankDeposit[];
  snapshots: BankSnapshot[];
  prefs: BanksPreferences;
  historyNote: string;
  onPrefs: (next: BanksPreferences) => void;
  onOpenSettings?: () => void;
}) {
  const [range, setRange] = useState<RangeId>("1M");
  const multi = usesMultipleCurrencies(accounts, deposits);
  const { rate, fallback } = totalsRate(accounts, deposits, prefs.inrPerUsd);
  const shown = displayCurrency(accounts, deposits, prefs.home);
  const worth = netWorth(accounts, deposits, shown, rate);
  const series = dailySeries(snapshots, accounts, deposits, shown, rate);
  const from = rangeStart(range);
  const points = inRange(series, from);
  const first = points[0];
  const last = points[points.length - 1];
  const change = first && last && points.length > 1 ? last.total - first.total : null;
  const changePct = change != null && first.total !== 0 ? (change / Math.abs(first.total)) * 100 : null;
  const split = bucketChanges(snapshots, accounts, deposits, shown, rate, from ?? first?.date ?? null);
  const tradingPoints = inRange(dailySeries(snapshots, accounts, deposits, shown, rate, "investments"), from);
  const tradingPct = split && split.start.investments > 0 ? (split.investments / split.start.investments) * 100 : null;
  const milestone = worthMilestone(series);
  const assets = worth.cash + worth.deposits + worth.investments;
  const debtRatio = assets > 0 ? (worth.liabilities / assets) * 100 : null;
  const slices = [
    { label: "Cash", amount: worth.cash, dot: "bg-otto-green" },
    { label: "Deposits", amount: worth.deposits, dot: "bg-otto-amber" },
    { label: "Trading", amount: worth.investments, dot: BLUE },
  ].filter((part) => part.amount > 0);
  const changes = split
    ? (
        [
          { key: "investments", label: "Trading", bar: BLUE },
          { key: "cash", label: "Cash", bar: "bg-otto-green" },
          { key: "deposits", label: "Deposits", bar: "bg-otto-amber" },
          { key: "liabilities", label: "Cards and loans", bar: "bg-otto-red" },
        ] as { key: HoldingBucket; label: string; bar: string }[]
      )
        .map((row) => ({ ...row, amount: split[row.key] }))
        .filter((row) => Math.round(row.amount) !== 0)
        .sort((left, right) => Math.abs(right.amount) - Math.abs(left.amount))
    : [];
  const largest = Math.max(1, ...changes.map((row) => Math.abs(row.amount)));
  const chips = multi && <CurrencyChips value={shown} onChange={(home) => onPrefs({ ...prefs, home })} />;
  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[26px] font-extrabold tracking-[-0.4px]">Performance</h1>
        <div className="hidden desk:block">{chips}</div>
      </div>
      {multi && <div className="mt-3 desk:hidden">{chips}</div>}
      {historyNote && <p className="mt-3 rounded-xl bg-otto-amber-soft px-3.5 py-3 text-[12px] text-otto-amber">{historyNote}</p>}
      <div className="mt-4 grid items-stretch gap-3 desk:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className={`${CARD} px-5 py-5`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className={EYEBROW}>Total balance</div>
              <div className="mt-1 text-[34px] font-black leading-none tracking-[-0.6px]">
                {worth.total == null ? "—" : moneyWhole(worth.total, shown)}
              </div>
            </div>
            {series.length > 1 && <RangeChips range={range} onChange={setRange} />}
          </div>
          {change != null && first ? (
            <span
              className={`mt-3 inline-block rounded-full px-2.5 py-1 text-[12px] font-bold ${
                change < 0 ? "bg-otto-red-soft text-otto-red" : "bg-otto-green-soft text-otto-green"
              }`}
            >
              {signedMoney(change, shown)}
              {changePct != null ? ` (${changePct > 0 ? "+" : ""}${changePct.toFixed(1)}%)` : ""} since {fmtDate(first.date)}
            </span>
          ) : (
            <p className="mt-3 text-[12px] text-otto-text-dim">Chart starts after your next update</p>
          )}
          {points.length > 1 ? <TrendChart points={points} currency={shown} height={150} /> : <ChartWaiting />}
          <FallbackRateNote show={fallback} onOpen={onOpenSettings} />
        </div>
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className={`${CARD} px-4 py-4`}>
              <div className={EYEBROW}>Trading change</div>
              <div
                className={`mt-1 text-[26px] font-black leading-none ${
                  tradingPct == null ? "" : tradingPct < 0 ? "text-otto-red" : "text-otto-green"
                }`}
              >
                {tradingPct == null ? "—" : `${tradingPct > 0 ? "+" : ""}${tradingPct.toFixed(1)}%`}
              </div>
              {tradingPoints.length > 1 ? (
                <Sparkline points={tradingPoints.map((point) => point.total)} />
              ) : (
                <p className="mt-2 text-[11px] text-otto-text-dim">Needs two saved balances.</p>
              )}
              <p className="mt-1 text-[10.5px] leading-snug text-otto-text-faint">Includes money moved in or out.</p>
            </div>
            <div className={`${CARD} px-4 py-4`}>
              <div className={EYEBROW}>Debt ratio</div>
              <div className={`mt-1 text-[26px] font-black leading-none ${debtRatio ? "text-otto-red" : ""}`}>
                {debtRatio == null ? "—" : `${Math.round(debtRatio)}%`}
              </div>
              <p className="mt-2 text-[12px] text-otto-text-dim">of assets</p>
            </div>
          </div>
          <MilestoneCard milestone={milestone} currency={shown} />
        </div>
      </div>
      <div className="mt-3 grid items-start gap-3 desk:grid-cols-2">
        {points.length > 1 && (
          <SectionCard title="What changed">
            <p className="-mt-2 mb-3 text-[12px] text-otto-text-dim">
              {change != null && first ? `Split of the ${signedMoney(change, shown)} since ${fmtDate(first.date)}` : "This range"}
            </p>
            {changes.length === 0 && <p className="text-[13px] text-otto-text-dim">No balances moved in this range.</p>}
            <div className="space-y-3">
              {changes.map((row) => (
                <div key={row.key}>
                  <div className="flex items-baseline justify-between gap-3 text-[14px]">
                    <span className="font-bold">{row.label}</span>
                    <span className={`font-bold tabular-nums ${row.amount < 0 ? "text-otto-red" : "text-otto-green"}`}>
                      {signedMoney(row.amount, shown)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-otto-bg">
                    <span className={`block h-full rounded-full ${row.bar}`} style={{ width: `${(Math.abs(row.amount) / largest) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>
        )}
        <SectionCard title="Where it sits">
          <AllocationBar slices={slices} total={assets} />
          <div className="mt-3 space-y-2.5">
            {slices.map((part) => (
              <MixRow key={part.label} dot={part.dot} label={part.label} amount={moneyWhole(part.amount, shown)} share={shareOf(part.amount, assets)} />
            ))}
            {worth.liabilities > 0 && (
              <MixRow dot="bg-otto-red" label="Cards and loans" amount={moneyWhole(-worth.liabilities, shown)} negative />
            )}
            {assets <= 0 && worth.liabilities <= 0 && <p className="text-[13px] text-otto-text-dim">Balances by type show up here.</p>}
          </div>
        </SectionCard>
        {assets > 0 && (
          <SectionCard title="Assets vs. debt">
            <AllocationBar slices={slices} total={assets} />
            <div className="mt-2 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="text-otto-text-dim">Assets {moneyWhole(assets, shown)}</span>
              <span className="font-bold text-otto-red">Debt {moneyWhole(worth.liabilities, shown)}</span>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-otto-bg">
              <span className="block h-full rounded-full bg-otto-red" style={{ width: `${Math.min(100, debtRatio ?? 0)}%` }} />
            </div>
            <p className="mt-2 text-[12px] text-otto-text-dim">
              {worth.liabilities > 0 ? `Debt is ${Math.round(debtRatio ?? 0)}% of assets` : "No cards or loans recorded"}
            </p>
          </SectionCard>
        )}
        <DepositLadderCard deposits={deposits} currency={shown} rate={rate} totalDeposits={worth.deposits} />
      </div>
    </section>
  );
}

function compactMoney(amount: number, currency: BankAccount["currency"]) {
  if (currency === "INR") return moneyWhole(amount, currency);
  return `$${new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(amount)}`;
}

function MilestoneCard({ milestone, currency }: { milestone: ReturnType<typeof worthMilestone>; currency: BankAccount["currency"] }) {
  const streak = milestone.weeksUp >= 2 ? `${milestone.weeksUp} weeks up` : "";
  if (!milestone.newHigh && !streak) return null;
  const title = milestone.newHigh
    ? milestone.crossed
      ? `New high · Crossed ${compactMoney(milestone.crossed, currency)}`
      : "New high"
    : "On a winning streak";
  return (
    <div className={`${CARD} flex items-center justify-between gap-3 px-4 py-4`}>
      <span className="text-[15px] font-extrabold">{title}</span>
      {streak && <span className="shrink-0 rounded-full bg-otto-green px-3 py-1 text-[12px] font-bold text-black">{streak}</span>}
    </div>
  );
}

function ChartWaiting() {
  return (
    <div className="mt-4 flex items-center gap-2" aria-hidden>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-otto-green" />
      <span className="h-px flex-1 border-t border-dashed border-otto-divider" />
    </div>
  );
}

function Sparkline({ points }: { points: number[] }) {
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const step = 120 / (points.length - 1);
  const d = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${(index * step).toFixed(1)} ${(36 - 4 - ((point - min) / span) * 28).toFixed(1)}`)
    .join(" ");
  return (
    <svg viewBox="0 0 120 36" className="mt-2 h-9 w-full" aria-hidden>
      <path d={d} fill="none" stroke="#3d6ea8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

