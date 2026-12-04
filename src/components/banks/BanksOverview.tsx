"use client";

import { Check } from "lucide-react";
import {
  AddButton,
  AllocationBar,
  CARD,
  DepositLadderCard,
  EYEBROW,
  FallbackRateNote,
  MixRow,
  NetWorthTrend,
  SectionCard,
  fmtLongDate,
  shareOf,
} from "@/components/banks/BanksCards";
import {
  ACCOUNT_KIND_LABEL,
  accountBucket,
  attentionSummary,
  bankFocus,
  displayCurrency,
  maturingSoon,
  money,
  moneyWhole,
  nativeTotal,
  netWorth,
  toHome,
  totalsRate,
  usesMultipleCurrencies,
} from "@/lib/banks";
import type { PendingBill } from "@/lib/bills";
import { todayISO } from "@/lib/pnl";
import type { BanksPreferences } from "@/lib/banksPreferences";
import type { BankAccount, BankCurrency, BankDeposit, BankSnapshot } from "@/types/bank";

const BLUE = "bg-[#3d6ea8]";

function homeValue(amount: number, currency: BankCurrency, shown: BankCurrency, rate: number | null) {
  return toHome(amount, currency, shown, rate) ?? amount;
}

export function BanksOverview({
  accounts,
  deposits,
  snapshots,
  prefs,
  loading,
  pending,
  billsError,
  onPrefs,
  onAdd,
  onOpenAccount,
  onOpenDeposit,
  onOpenSettings,
  onOpenBills,
  onPayBill,
}: {
  accounts: BankAccount[];
  deposits: BankDeposit[];
  snapshots: BankSnapshot[];
  prefs: BanksPreferences;
  loading: boolean;
  pending: PendingBill[];
  billsError: string;
  onPrefs: (next: BanksPreferences) => void;
  onAdd: () => void;
  onOpenAccount: (id: string) => void;
  onOpenDeposit: (id: string) => void;
  onOpenSettings: () => void;
  onOpenBills: () => void;
  onPayBill: (id: string) => void;
}) {
  const multi = usesMultipleCurrencies(accounts, deposits);
  const { rate, fallback } = totalsRate(accounts, deposits, prefs.inrPerUsd);
  const shown = displayCurrency(accounts, deposits, prefs.home);
  const worth = netWorth(accounts, deposits, shown, rate);
  const assets = worth.cash + worth.deposits + worth.investments;
  const owed = worth.liabilities;
  const empty = accounts.length === 0 && deposits.length === 0;
  const openDeposits = deposits.filter((item) => !item.closed);
  const holdingCount = accounts.length + openDeposits.length;
  const soon = maturingSoon(deposits);
  const soonTotal = soon.reduce((sum, item) => sum + homeValue(item.principal, item.currency, shown, rate), 0);
  const nextMaturity = openDeposits
    .map((item) => item.maturesOn)
    .filter((date): date is string => Boolean(date) && date! >= todayISO())
    .sort()[0];
  const attention = attentionSummary(accounts, deposits);
  const focus = bankFocus(deposits).slice(0, 5);
  const byId = new Map(deposits.map((item) => [item.id, item]));
  const slices = [
    { label: "Cash", amount: worth.cash, dot: "bg-otto-green" },
    { label: "Deposits", amount: worth.deposits, dot: "bg-otto-amber" },
    { label: "Trading", amount: worth.investments, dot: BLUE },
  ].filter((part) => part.amount > 0);
  const top = accounts
    .filter((item) => accountBucket(item.kind) !== "liabilities")
    .map((item) => ({ item, value: homeValue(item.balance, item.currency, shown, rate) }))
    .sort((left, right) => right.value - left.value)
    .slice(0, 4);
  const pendingTotal = pending.reduce((sum, row) => sum + (row.bill.amount ?? 0), 0);
  const barTotal = assets + owed;

  const chips = multi && (
    <div className="flex gap-1.5" role="group" aria-label="Show totals in">
      {(["USD", "INR"] as const).map((currency) => (
        <button
          key={currency}
          type="button"
          onClick={() => onPrefs({ ...prefs, home: currency })}
          aria-pressed={shown === currency}
          className={`rounded-full px-3 py-1.5 text-[12px] font-bold ${
            shown === currency ? "bg-otto-text text-otto-bg" : "bg-otto-surface text-otto-text-dim"
          }`}
        >
          {currency}
        </button>
      ))}
    </div>
  );

  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[26px] font-extrabold tracking-[-0.4px]">Overview</h1>
        <div className="flex items-center gap-2">
          <div className="hidden desk:block">{chips}</div>
          <AddButton onClick={onAdd} />
        </div>
      </div>
      {multi && <div className="mt-3 desk:hidden">{chips}</div>}

      <div className="mt-4 grid items-stretch gap-3 desk:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className={`${CARD} px-5 py-5 ${multi ? "" : "desk:col-span-2"}`}>
          <div className={EYEBROW}>Net worth</div>
          <div className="mt-1 text-[38px] font-black leading-none tracking-[-1px]">
            {worth.total == null ? "—" : moneyWhole(worth.total, shown)}
          </div>
          {multi && !fallback && prefs.inrPerUsd && (
            <p className="mt-1.5 text-[12px] text-otto-text-dim">Combined at 1 USD = {prefs.inrPerUsd} INR</p>
          )}
          <FallbackRateNote show={fallback} onOpen={onOpenSettings} />
          {barTotal > 0 ? (
            <div className="mt-4">
              <div className="flex h-2 overflow-hidden rounded-full bg-otto-bg">
                <span className="block bg-otto-green" style={{ width: `${(assets / barTotal) * 100}%` }} />
                <span className="block bg-otto-red" style={{ width: `${(owed / barTotal) * 100}%` }} />
              </div>
              <div className="mt-2 flex items-start justify-between gap-3">
                <div>
                  <div className="text-[15px] font-extrabold tabular-nums">{moneyWhole(assets, shown)}</div>
                  <div className="text-[11px] text-otto-text-dim">Assets</div>
                </div>
                {owed > 0 && (
                  <div className="text-right">
                    <div className="text-[15px] font-extrabold tabular-nums">{moneyWhole(owed, shown)}</div>
                    <div className="text-[11px] text-otto-text-dim">Liabilities</div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-3 text-[13px] text-otto-text-dim">
              {loading ? "Loading accounts…" : "Add an account or a deposit to see your net worth."}
            </p>
          )}
        </div>
        {multi && (
          <div className="grid grid-cols-2 gap-3 desk:grid-cols-1">
            {(["USD", "INR"] as const).map((currency) => (
              <div key={currency} className={`${CARD} flex flex-col justify-center px-4 py-3`}>
                <div className={EYEBROW}>{currency}</div>
                <div className="mt-1 text-[20px] font-black tabular-nums">
                  {moneyWhole(nativeTotal(accounts, deposits, currency), currency)}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 desk:col-span-2 desk:grid-cols-4">
          <Tile label="Holdings" value={String(holdingCount)} detail="open" />
          <Tile
            label="Deposits"
            value={moneyWhole(worth.deposits, shown)}
            detail={nextMaturity ? `next due ${fmtLongDate(nextMaturity)}` : "none due"}
          />
          <Tile label="Matures soon" value={String(soon.length)} detail={soon.length ? `${moneyWhole(soonTotal, shown)} pending` : "next 45 days"} />
          <Tile label="Needs attention" value={String(attention.count)} detail={attention.detail} alert={attention.count > 0} />
        </div>

        <NetWorthTrend snapshots={snapshots} accounts={accounts} deposits={deposits} currency={shown} rate={rate} />

        <SectionCard title="Coming up">
          {focus.length === 0 && (
            <p className="text-[13px] text-otto-text-dim">
              {loading
                ? "Loading accounts…"
                : empty
                  ? "Maturity and interest dates show up here."
                  : "Nothing matures in the next 45 days, and no interest is due in the next 3 weeks."}
            </p>
          )}
          <div className="divide-y divide-otto-divider">
            {focus.map((item) => {
              const deposit = byId.get(item.depositId);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenDeposit(item.depositId)}
                  className="flex w-full items-center gap-3 py-2.5 text-left first:pt-0 last:pb-0"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-extrabold">{item.title}</span>
                    <span className="block truncate text-[11.5px] text-otto-text-dim">{item.detail}</span>
                  </span>
                  {deposit && (
                    <span className="shrink-0 text-[14px] font-bold tabular-nums">
                      {moneyWhole(homeValue(deposit.principal, deposit.currency, shown, rate), shown)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </SectionCard>

        <SectionCard title="Where it sits">
          {assets > 0 ? (
            <>
              <AllocationBar slices={slices} total={assets} />
              <div className="mt-3 space-y-3">
                {slices.map((part) => (
                  <MixRow
                    key={part.label}
                    dot={part.dot}
                    label={part.label}
                    note={`${shareOf(part.amount, assets)} of assets`}
                    amount={moneyWhole(part.amount, shown)}
                  />
                ))}
                {owed > 0 && (
                  <MixRow
                    dot="bg-otto-red"
                    label="Cards and loans"
                    note={`Debt is ${Math.round((owed / assets) * 100)}% of assets`}
                    amount={moneyWhole(-owed, shown)}
                    negative
                  />
                )}
              </div>
            </>
          ) : (
            <p className="text-[13px] text-otto-text-dim">{loading ? "Loading accounts…" : "Balances by type show up here."}</p>
          )}
        </SectionCard>

        <SectionCard
          title="Pending bills"
          aside={pending.length ? `${pending.length} due · ${moneyWhole(pendingTotal, "USD")}` : undefined}
        >
          {billsError && <p className="mb-2 text-[12px] text-otto-red">{billsError}</p>}
          {pending.length === 0 && !billsError && (
            <p className="text-[13px] text-otto-text-dim">Nothing unpaid this month. Bills are kept in Life.</p>
          )}
          <div className="divide-y divide-otto-divider">
            {pending.slice(0, 5).map(({ bill, label }) => (
              <div key={bill.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-extrabold">{bill.name}</span>
                  <span className="block truncate text-[11.5px] text-otto-text-dim">{label}</span>
                </span>
                <span className="shrink-0 text-[14px] font-bold tabular-nums">
                  {bill.amount == null ? "—" : moneyWhole(bill.amount, "USD")}
                </span>
                <button
                  type="button"
                  onClick={() => onPayBill(bill.id)}
                  aria-label={`Mark ${bill.name} paid`}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-otto-bg text-otto-text-dim hover:text-otto-green"
                >
                  <Check size={14} />
                </button>
              </div>
            ))}
          </div>
          {pending.length > 5 && (
            <button type="button" onClick={onOpenBills} className="mt-3 text-[12px] font-bold text-otto-green">
              See all {pending.length}
            </button>
          )}
        </SectionCard>

        <SectionCard title="Top accounts">
          {top.length === 0 && <p className="text-[13px] text-otto-text-dim">{loading ? "Loading accounts…" : "Your largest balances show up here."}</p>}
          <div className="divide-y divide-otto-divider">
            {top.map(({ item, value }) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpenAccount(item.id)}
                className="flex w-full items-center gap-3 py-2.5 text-left first:pt-0 last:pb-0"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-extrabold">{item.nickname || item.institution}</span>
                  <span className="block truncate text-[11.5px] text-otto-text-dim">{ACCOUNT_KIND_LABEL[item.kind]}</span>
                </span>
                <span className="shrink-0 text-[14px] font-bold tabular-nums">{moneyWhole(value, shown)}</span>
              </button>
            ))}
          </div>
        </SectionCard>

        <DepositLadderCard deposits={deposits} currency={shown} rate={rate} totalDeposits={worth.deposits} />
      </div>
    </section>
  );
}

function Tile({ label, value, detail, alert }: { label: string; value: string; detail: string; alert?: boolean }) {
  return (
    <div className={`${CARD} px-4 py-3`}>
      <div className={EYEBROW}>{label}</div>
      <div className={`mt-1 text-[22px] font-black leading-tight tabular-nums ${alert ? "text-otto-amber" : ""}`}>{value}</div>
      <div className="mt-0.5 text-[11px] leading-snug text-otto-text-dim">{detail}</div>
    </div>
  );
}

export function BanksBills({
  pending,
  paid,
  loading,
  error,
  readonly,
  onPayBill,
  onUndoBill,
}: {
  pending: PendingBill[];
  paid: { id: string; name: string; amount: number | null }[];
  loading: boolean;
  error: string;
  readonly: boolean;
  onPayBill: (id: string) => void;
  onUndoBill: (id: string) => void;
}) {
  const total = pending.reduce((sum, row) => sum + (row.bill.amount ?? 0), 0);
  return (
    <section>
      <h1 className="text-[26px] font-extrabold tracking-[-0.4px]">Bills</h1>
      <p className="mt-1 text-[12.5px] text-otto-text-dim">This month&apos;s bills from Life. Add or edit them there.</p>
      {error && <p className="mt-3 rounded-xl bg-otto-red-soft px-3.5 py-3 text-[12px] text-otto-red">{error}</p>}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Tile label="Due this month" value={moneyWhole(total, "USD")} detail="unpaid" />
        <Tile label="Unpaid" value={String(pending.length)} detail={pending.length === 1 ? "bill" : "bills"} alert={pending.length > 0} />
      </div>
      <p className={`mb-2 mt-5 ${EYEBROW}`}>Pending</p>
      {pending.length === 0 && (
        <p className={`${CARD} px-4 py-5 text-[13px] text-otto-text-dim`}>
          {loading ? "Loading bills…" : "Nothing unpaid this month."}
        </p>
      )}
      <div className="space-y-2">
        {pending.map(({ bill, label, days }) => (
          <div key={bill.id} className={`${CARD} flex items-center gap-3 px-4 py-3`}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-extrabold">{bill.name}</span>
              <span className={`block text-[12px] ${days < 0 ? "text-otto-red" : "text-otto-text-dim"}`}>{label}</span>
            </span>
            <span className="shrink-0 text-[15px] font-bold tabular-nums">{bill.amount == null ? "—" : money(bill.amount, "USD")}</span>
            <button
              type="button"
              disabled={readonly}
              onClick={() => onPayBill(bill.id)}
              aria-label={`Mark ${bill.name} paid`}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-otto-bg text-otto-text-dim hover:text-otto-green disabled:opacity-40"
            >
              <Check size={16} />
            </button>
          </div>
        ))}
      </div>
      {paid.length > 0 && (
        <>
          <p className={`mb-2 mt-5 ${EYEBROW}`}>Paid this month</p>
          <div className="space-y-2">
            {paid.map((bill) => (
              <div key={bill.id} className={`${CARD} flex items-center gap-3 px-4 py-3`}>
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-otto-text-dim">{bill.name}</span>
                <span className="shrink-0 text-[14px] font-bold tabular-nums text-otto-text-dim">
                  {bill.amount == null ? "—" : money(bill.amount, "USD")}
                </span>
                <button
                  type="button"
                  disabled={readonly}
                  onClick={() => onUndoBill(bill.id)}
                  className="shrink-0 rounded-full bg-otto-bg px-2.5 py-1 text-[11px] font-bold text-otto-text-dim disabled:opacity-40"
                >
                  Undo
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

