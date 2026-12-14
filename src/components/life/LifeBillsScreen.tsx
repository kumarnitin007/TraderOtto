"use client";

import { useState } from "react";
import { Check, Pencil, Plus, Receipt, Trash2 } from "lucide-react";
import { ActionSheet, SheetAction } from "@/components/ui/ActionSheet";
import { useBills } from "@/hooks/useBills";
import {
  BILL_CATEGORY_LABEL,
  BILL_FREQUENCY_LABEL,
  BILL_MONTHS,
  billStatus,
  billWhen,
  billsForList,
  dueThisMonthTotal,
  monthKey,
  pendingBills,
  type BillListFilter,
  type BillSort,
} from "@/lib/bills";
import { fmtMoney } from "@/lib/pnl";
import { LifeStatCard } from "@/components/life/LifeStatCard";
import { BILL_CATEGORIES, BILL_FREQUENCIES, type Bill, type BillCategory, type BillFrequency } from "@/types/bill";

const FILTERS: { id: BillListFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "month", label: "This month" },
  { id: "monthly", label: "Monthly" },
  { id: "yearly", label: "Yearly" },
  { id: "semimonthly", label: "Twice a month" },
  { id: "bimonthly", label: "Every other month" },
];

export function LifeBillsScreen() {
  const { bills, loading, error, readonly, save, remove } = useBills();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Bill | null>(null);
  const [selected, setSelected] = useState<Bill | null>(null);
  const [filter, setFilter] = useState<BillListFilter>("all");
  const [sort, setSort] = useState<BillSort>("due");
  const [notice, setNotice] = useState("");
  const today = new Date();
  const visible = billsForList(bills, filter, sort, today);
  const dueTotal = dueThisMonthTotal(bills, today);
  const unpaidCount = bills.filter((bill) => {
    const status = billStatus(bill, today);
    return status.active && !status.paid;
  }).length;
  const pending = pendingBills(bills, today);
  const lateCount = pending.filter((row) => row.days < 0).length;
  const largest = bills
    .filter((bill) => bill.amount != null)
    .sort((left, right) => (right.amount ?? 0) - (left.amount ?? 0))
    .slice(0, 5);
  const largestMax = largest[0]?.amount ?? 0;

  async function saveBill(input: Parameters<typeof save>[0], id?: string) {
    setNotice("");
    try {
      await save(input, id);
      setAdding(false);
      setEditing(null);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not save this bill.");
    }
  }

  async function togglePaid(bill: Bill) {
    const paid = billStatus(bill, today).paid;
    try {
      await save({ ...bill, paidMonth: paid ? null : monthKey(today) }, bill.id);
      setSelected(null);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not update this bill.");
    }
  }

  const formBill = editing;

  return (
    <section>
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-otto-text-faint">
        This month
      </p>
      <h1 className="text-[26px] font-extrabold tracking-[-0.4px]">Bills</h1>
      <div className="mt-4 grid grid-cols-3 gap-2 desk:hidden">
        <div className="rounded-2xl bg-otto-surface px-3 py-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wide text-otto-text-faint">Due</div>
          <div className="mt-0.5 truncate text-[16px] font-extrabold">{fmtMoney(dueTotal)}</div>
        </div>
        <div className="rounded-2xl bg-otto-surface px-3 py-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wide text-otto-text-faint">Unpaid</div>
          <div className="mt-0.5 text-[16px] font-extrabold">{unpaidCount}</div>
        </div>
        <div className="rounded-2xl bg-otto-surface px-3 py-2.5">
          <div className="text-[10px] font-bold uppercase tracking-wide text-otto-text-faint">Late</div>
          <div className={`mt-0.5 text-[16px] font-extrabold ${lateCount ? "text-otto-red" : ""}`}>
            {lateCount}
          </div>
        </div>
      </div>
      <div className="mt-4 hidden grid-cols-3 gap-3 desk:grid">
        <LifeStatCard label="Due this month" value={fmtMoney(dueTotal)} hint={`${unpaidCount} unpaid`} />
        <LifeStatCard label="Unpaid" value={String(unpaidCount)} hint="Bills still to pay this month" />
        <LifeStatCard
          label="Running late"
          value={String(lateCount)}
          hint={lateCount ? "Past their due day" : "Nothing late"}
          tone={lateCount ? "danger" : "default"}
        />
      </div>
      {error && <p className="mt-3 text-[12px] text-otto-red">{error}</p>}
      {notice && <p className="mt-3 text-[12px] text-otto-red">{notice}</p>}

      <div className="mt-4 flex items-center gap-2">
        <div className="-mx-[18px] flex min-w-0 flex-1 snap-x gap-2 overflow-x-auto px-[18px] pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`shrink-0 snap-start rounded-full px-3 py-1.5 text-[12.5px] font-semibold ${
                filter === item.id ? "bg-otto-text text-otto-bg" : "bg-otto-surface text-otto-text-dim"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <label className="mt-2 flex items-center justify-between text-[12px] font-semibold text-otto-text-dim">
        Sort
        <select
          value={sort}
          onChange={(event) => setSort(event.target.value as BillSort)}
          aria-label="Sort bills"
          className="rounded-full bg-otto-surface px-3 py-1.5 text-[12.5px] font-semibold text-otto-text"
        >
          <option value="due">Due day</option>
          <option value="amount">Amount</option>
          <option value="name">Name</option>
        </select>
      </label>

      <div className="mt-3 space-y-2 desk:hidden">
        {visible.map((bill) => {
          const status = billStatus(bill, today);
          const when = billWhenLabel(bill, today);
          const canMarkPaid = status.active && !status.paid;
          const pillTone = status.paid
            ? "bg-otto-green-soft text-otto-green"
            : !status.active || !bill.dueSet
              ? "bg-otto-bg text-otto-text-dim"
              : status.days < 0
                ? "bg-otto-red-soft text-otto-red"
                : status.days <= 3
                  ? "bg-otto-amber-soft text-otto-amber"
                  : "bg-otto-bg text-otto-text-dim";
          return (
            <div
              key={bill.id}
              className="flex items-center gap-2.5 rounded-2xl bg-otto-surface px-3.5 py-3"
            >
              <button
                type="button"
                onClick={() => setSelected(bill)}
                className="min-w-0 flex-1 text-left"
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[15px] font-extrabold">{bill.name}</span>
                  <span className="shrink-0 text-[14px] font-extrabold">
                    {bill.amount != null ? fmtMoney(bill.amount) : "—"}
                  </span>
                </span>
                <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-otto-text-dim">
                  <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${pillTone}`}>
                    {when}
                  </span>
                  <span>
                    {BILL_CATEGORY_LABEL[bill.category]} · {BILL_FREQUENCY_LABEL[bill.frequency]}
                  </span>
                </span>
              </button>
              {canMarkPaid && (
                <button
                  type="button"
                  disabled={readonly}
                  onClick={() => void togglePaid(bill)}
                  aria-label={`Mark ${bill.name} paid`}
                  className="shrink-0 rounded-full bg-otto-green px-3 py-1.5 text-[11px] font-bold text-black disabled:opacity-40"
                >
                  Paid
                </button>
              )}
            </div>
          );
        })}
        {!loading && visible.length === 0 && (
          <p className="rounded-2xl bg-otto-surface px-4 py-5 text-[13px] text-otto-text-dim">
            {bills.length === 0
              ? "Add a monthly, twice-a-month, every-other-month, or yearly bill."
              : "Nothing matches this filter."}
          </p>
        )}
      </div>

      <div className="mt-4 hidden items-start gap-4 desk:grid desk:grid-cols-[minmax(0,1fr)_300px]">
        <div className="overflow-hidden rounded-2xl bg-otto-surface">
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1.5fr)] items-center gap-3 border-b border-otto-divider px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-otto-text-faint">
            <span>Bill</span>
            <span>Category</span>
            <span>Frequency</span>
            <span>Due</span>
            <span className="text-right">Amount</span>
            <span>Status</span>
          </div>
          {visible.map((bill) => {
            const status = billStatus(bill, today);
            const canMarkPaid = status.active && !status.paid;
            return (
              <div
                key={bill.id}
                className="grid grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,1.5fr)] items-center gap-3 border-b border-otto-divider px-4 py-3 last:border-b-0"
              >
                <button type="button" onClick={() => setSelected(bill)} className="min-w-0 text-left">
                  <span className="block truncate text-[14px] font-bold">{bill.name}</span>
                </button>
                <span className="truncate text-[13px] text-otto-text-dim">{BILL_CATEGORY_LABEL[bill.category]}</span>
                <span className="truncate text-[13px] text-otto-text-dim">{BILL_FREQUENCY_LABEL[bill.frequency]}</span>
                <span className="truncate text-[13px]">{billWhen(bill)}</span>
                <span className="text-right text-[13px] font-bold">
                  {bill.amount != null ? fmtMoney(bill.amount) : "—"}
                </span>
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`truncate text-[12px] font-semibold ${billStatusTone(bill, today)}`}>
                    {billWhenLabel(bill, today)}
                  </span>
                  {canMarkPaid && (
                    <button
                      type="button"
                      disabled={readonly}
                      onClick={() => void togglePaid(bill)}
                      className="shrink-0 rounded-full bg-otto-bg px-2.5 py-1 text-[11px] font-bold text-otto-text-dim disabled:opacity-40"
                    >
                      Mark paid
                    </button>
                  )}
                </span>
              </div>
            );
          })}
          {!loading && visible.length === 0 && (
            <p className="px-4 py-5 text-[13px] text-otto-text-dim">
              {bills.length === 0
                ? "Add a monthly, twice-a-month, every-other-month, or yearly bill."
                : "Nothing matches this filter."}
            </p>
          )}
        </div>

        <div className="space-y-4">
          <div className="rounded-2xl bg-otto-surface p-4">
            <p className="text-[14px] font-extrabold">Needs attention</p>
            {pending.length ? (
              <ul className="mt-3 space-y-3">
                {pending.slice(0, 5).map((row) => (
                  <li key={row.bill.id} className="flex items-center gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-bold">{row.bill.name}</span>
                      <span
                        className={`block truncate text-[12px] font-semibold ${
                          row.days < 0 ? "text-otto-red" : row.days <= 3 ? "text-otto-amber" : "text-otto-text-dim"
                        }`}
                      >
                        {row.label}
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={readonly}
                      onClick={() => void togglePaid(row.bill)}
                      className="shrink-0 rounded-full bg-otto-green px-3 py-1.5 text-[11px] font-bold text-black disabled:opacity-40"
                    >
                      Mark paid
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[13px] text-otto-text-dim">Nothing waiting this month.</p>
            )}
          </div>

          <div className="rounded-2xl bg-otto-surface p-4">
            <p className="text-[14px] font-extrabold">Largest bills</p>
            {largest.length ? (
              <ul className="mt-3 space-y-3">
                {largest.map((bill) => (
                  <li key={bill.id}>
                    <span className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="truncate font-bold">{bill.name}</span>
                      <span className="shrink-0 font-bold">{fmtMoney(bill.amount ?? 0)}</span>
                    </span>
                    <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-otto-divider">
                      <span
                        className="block h-full rounded-full bg-otto-green"
                        style={{ width: `${largestMax ? ((bill.amount ?? 0) / largestMax) * 100 : 0}%` }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-[13px] text-otto-text-dim">Add amounts to see your largest bills.</p>
            )}
          </div>
        </div>
      </div>

      {formBill || adding ? (
        <BillForm
          bill={formBill}
          readonly={readonly}
          onCancel={() => {
            setAdding(false);
            setEditing(null);
          }}
          onSave={(input) => void saveBill(input, formBill?.id)}
        />
      ) : (
        <button type="button" onClick={() => setAdding(true)} className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-full bg-otto-surface py-3 text-[13px] font-bold">
          <Plus size={15} /> Add a bill
        </button>
      )}

      {selected && (
        <ActionSheet
          title={selected.name}
          subtitle={`${BILL_FREQUENCY_LABEL[selected.frequency]} · ${billWhen(selected)}${selected.amount != null ? ` · ${fmtMoney(selected.amount)}` : ""}`}
          icon={Receipt}
          onClose={() => setSelected(null)}
        >
          <SheetAction
            icon={Check}
            label={billStatus(selected, today).paid ? "Mark unpaid" : "Mark paid"}
            onClick={() => void togglePaid(selected)}
          />
          <SheetAction
            icon={Pencil}
            label="Edit"
            onClick={() => {
              setEditing(selected);
              setSelected(null);
              setAdding(false);
            }}
          />
          <SheetAction
            icon={Trash2}
            label="Remove"
            tone="danger"
            onClick={() => {
              void remove(selected.id);
              setSelected(null);
            }}
          />
        </ActionSheet>
      )}
    </section>
  );
}

/** Short status for a bill this month: Paid, Not this month, Overdue, Due today, or Due in N days. */
function billWhenLabel(bill: Bill, today: Date) {
  const status = billStatus(bill, today);
  if (status.paid) return "Paid";
  if (!status.active) return "Not this month";
  if (!bill.dueSet) return "No due day";
  if (status.days < 0) return `${Math.abs(status.days)}d late`;
  if (status.days === 0) return "Due today";
  return `Due in ${status.days}d`;
}

function billStatusTone(bill: Bill, today: Date) {
  const status = billStatus(bill, today);
  if (status.paid) return "text-otto-green";
  if (!status.active || !bill.dueSet) return "text-otto-text-dim";
  if (status.days < 0) return "text-otto-red";
  if (status.days <= 3) return "text-otto-amber";
  return "text-otto-text-dim";
}

function BillForm({
  bill,
  readonly,
  onCancel,
  onSave,
}: {
  bill: Bill | null;
  readonly: boolean;
  onCancel: () => void;
  onSave: (input: {
    name: string;
    amount: number | null;
    dueDay: number;
    dueDay2: number | null;
    dueMonth: number | null;
    dueSet: boolean;
    frequency: BillFrequency;
    category: BillCategory;
    paidMonth: string | null;
  }) => void;
}) {
  const [name, setName] = useState(bill?.name ?? "");
  const [amount, setAmount] = useState(bill?.amount != null ? String(bill.amount) : "");
  const [dueDay, setDueDay] = useState(bill ? String(bill.dueDay) : "1");
  const [dueDay2, setDueDay2] = useState(bill?.dueDay2 ? String(bill.dueDay2) : "15");
  const [dueMonth, setDueMonth] = useState(String(bill?.dueMonth ?? new Date().getMonth() + 1));
  const [category, setCategory] = useState<BillCategory>(bill?.category ?? "other");
  const [frequency, setFrequency] = useState<BillFrequency>(bill?.frequency ?? "monthly");

  return (
    <form
      className="mt-3 space-y-2 rounded-2xl bg-otto-surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim()) return;
        onSave({
          name,
          amount: amount.trim() ? Number(amount) : null,
          dueDay: Number(dueDay) || 1,
          dueDay2: frequency === "semimonthly" ? Number(dueDay2) || null : null,
          dueMonth: frequency === "yearly" || frequency === "bimonthly" ? Number(dueMonth) || null : null,
          dueSet: Boolean(dueDay.trim()),
          frequency,
          category,
          paidMonth: bill?.paidMonth ?? null,
        });
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-extrabold">{bill ? "Edit bill" : "New bill"}</h2>
        <button type="button" onClick={onCancel} className="text-[13px] font-semibold text-otto-text-dim">
          Cancel
        </button>
      </div>
      <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Water, Visa, mortgage…" className="w-full rounded-xl bg-otto-bg px-3 py-2.5 text-[14px]" />
      <select value={frequency} onChange={(event) => setFrequency(event.target.value as BillFrequency)} aria-label="How often" className="w-full rounded-xl bg-otto-bg px-3 py-2.5 text-[14px]">
        {BILL_FREQUENCIES.map((item) => (
          <option key={item} value={item}>{BILL_FREQUENCY_LABEL[item]}</option>
        ))}
      </select>
      <div className={`grid gap-2 ${frequency === "semimonthly" ? "grid-cols-3" : "grid-cols-2"}`}>
        <input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" placeholder="Amount" className="rounded-xl bg-otto-bg px-3 py-2.5 text-[14px]" />
        <input value={dueDay} onChange={(event) => setDueDay(event.target.value)} inputMode="numeric" placeholder="Due day" aria-label="Due day" className="rounded-xl bg-otto-bg px-3 py-2.5 text-[14px]" />
        {frequency === "semimonthly" && (
          <input value={dueDay2} onChange={(event) => setDueDay2(event.target.value)} inputMode="numeric" placeholder="2nd day" aria-label="Second due day" className="rounded-xl bg-otto-bg px-3 py-2.5 text-[14px]" />
        )}
      </div>
      {(frequency === "yearly" || frequency === "bimonthly") && (
        <select value={dueMonth} onChange={(event) => setDueMonth(event.target.value)} aria-label={frequency === "yearly" ? "Due month" : "Starting month"} className="w-full rounded-xl bg-otto-bg px-3 py-2.5 text-[14px]">
          {BILL_MONTHS.map((label, index) => (
            <option key={label} value={String(index + 1)}>{frequency === "yearly" ? label : `${label} and every other month`}</option>
          ))}
        </select>
      )}
      <select value={category} onChange={(event) => setCategory(event.target.value as BillCategory)} className="w-full rounded-xl bg-otto-bg px-3 py-2.5 text-[14px]">
        {BILL_CATEGORIES.map((item) => (
          <option key={item} value={item}>{BILL_CATEGORY_LABEL[item]}</option>
        ))}
      </select>
      <button type="submit" disabled={readonly} className="w-full rounded-full bg-otto-green py-2.5 text-[13px] font-bold text-black disabled:opacity-40">
        Save bill
      </button>
    </form>
  );
}
