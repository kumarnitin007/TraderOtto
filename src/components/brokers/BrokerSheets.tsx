"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import { BROKER_SORTS, type BrokerSort } from "@/lib/brokerGroups";

/** A bottom sheet on phones, a centered dialog on desktop. Closes on the backdrop or Escape. */
function Sheet({
  title,
  onClose,
  children,
  footer,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center desk:items-center desk:p-4">
      <button type="button" aria-label={`Close ${title}`} onClick={onClose} className="absolute inset-0 bg-black/65" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 flex max-h-[85dvh] w-full max-w-[460px] flex-col rounded-t-3xl border border-otto-divider bg-otto-bg pb-[env(safe-area-inset-bottom)] shadow-2xl desk:rounded-3xl"
      >
        <div className="flex items-center justify-between px-4 pb-1 pt-3">
          <h2 className="text-[16px] font-extrabold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-otto-text-dim"
          >
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto px-4 pb-3">{children}</div>
        {footer && <div className="border-t border-otto-divider px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/** Row order. The choice is remembered, so this only changes it. */
export function SortSheet({
  value,
  onChange,
  onClose,
}: {
  value: BrokerSort;
  onChange: (next: BrokerSort) => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Sort by" onClose={onClose}>
      <div role="radiogroup" aria-label="Sort by">
        {BROKER_SORTS.map((option) => {
          const selected = option.id === value;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => {
                onChange(option.id);
                onClose();
              }}
              className="flex min-h-[52px] w-full items-center justify-between gap-3 border-b border-otto-divider bg-transparent py-2 text-left last:border-b-0"
            >
              <span>
                <span className={`block text-[14px] ${selected ? "font-bold" : "font-medium"}`}>{option.label}</span>
                <span className="block text-[11.5px] text-otto-text-faint">{option.hint}</span>
              </span>
              {selected && <Check size={18} className="shrink-0 text-otto-green" />}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}

type GroupId = "ticker" | "account" | "expiry";

const GROUP_OPTIONS: { id: GroupId; label: string }[] = [
  { id: "ticker", label: "Ticker" },
  { id: "account", label: "Account" },
  { id: "expiry", label: "Expiry" },
];

/** Group by and Account. Changes apply as you tap, so "Show N positions" just closes the sheet. */
export function FiltersSheet({
  group,
  onGroup,
  accounts,
  accountId,
  onAccount,
  onReset,
  count,
  onClose,
}: {
  group: GroupId;
  onGroup: (next: GroupId) => void;
  accounts: { id: string; label: string }[];
  accountId: string;
  onAccount: (id: string) => void;
  onReset: () => void;
  count: number;
  onClose: () => void;
}) {
  const choice = (selected: boolean) =>
    `min-h-[44px] rounded-full border px-4 text-[13px] font-semibold ${
      selected ? "border-otto-text bg-otto-text text-otto-bg" : "border-otto-divider text-otto-text-dim"
    }`;
  return (
    <Sheet
      title="Filters"
      onClose={onClose}
      footer={
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onReset}
            className="min-h-[44px] rounded-full px-4 text-[13px] font-semibold text-otto-text-dim"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] flex-1 rounded-full bg-otto-green px-4 text-[14px] font-bold text-black"
          >
            Show {count} {count === 1 ? "position" : "positions"}
          </button>
        </div>
      }
    >
      <div className="pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.4px] text-otto-text-faint">Group by</div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Group by">
        {GROUP_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={group === option.id}
            onClick={() => onGroup(option.id)}
            className={choice(group === option.id)}
          >
            {option.label}
          </button>
        ))}
      </div>

      {accounts.length > 1 && (
        <>
          <div className="pb-1 pt-4 text-[11px] font-semibold uppercase tracking-[0.4px] text-otto-text-faint">
            Account
          </div>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Account">
            {[{ id: "all", label: "All accounts" }, ...accounts].map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={accountId === option.id}
                onClick={() => onAccount(option.id)}
                className={choice(accountId === option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>
        </>
      )}
    </Sheet>
  );
}

/** One row that holds both review lists; each pill opens its own list below. */
export function AttentionBar({
  review,
  notAtBroker,
  reviewPanel,
  gapsPanel,
}: {
  review: number;
  notAtBroker: number;
  reviewPanel: ReactNode;
  gapsPanel: ReactNode;
}) {
  const [open, setOpen] = useState<"review" | "gaps" | null>(null);
  const toggle = (which: "review" | "gaps") => setOpen((current) => (current === which ? null : which));
  const pill = (active: boolean) =>
    `flex min-h-[44px] items-center whitespace-nowrap rounded-full bg-transparent px-1.5 text-[12.5px] font-bold ${
      active ? "text-otto-text underline underline-offset-4" : "text-otto-amber"
    }`;
  return (
    <div className="mb-2 rounded-2xl border border-otto-amber/30 bg-otto-amber-soft">
      <div className="flex min-h-[44px] items-center gap-1 overflow-hidden px-3">
        <span className="shrink-0 whitespace-nowrap text-[12px] font-semibold text-otto-text-dim">Needs attention</span>
        {review > 0 && (
          <span className="flex items-center desk:hidden">
            <span className="text-otto-text-faint">·</span>
            <button type="button" aria-expanded={open === "review"} onClick={() => toggle("review")} className={pill(open === "review")}>
              Review {review}
            </button>
          </span>
        )}
        {notAtBroker > 0 && (
          <span className="flex items-center">
            <span className="text-otto-text-faint">·</span>
            <button type="button" aria-expanded={open === "gaps"} onClick={() => toggle("gaps")} className={pill(open === "gaps")}>
              Not at broker {notAtBroker}
            </button>
          </span>
        )}
      </div>
      {open === "review" && <div className="px-3 pb-3 desk:hidden">{reviewPanel}</div>}
      {open === "gaps" && <div className="px-3 pb-3">{gapsPanel}</div>}
    </div>
  );
}
