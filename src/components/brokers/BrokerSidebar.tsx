"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useAccountName } from "@/hooks/useAccountName";
import { fmtDate } from "@/lib/pnl";
import {
  expiryBuckets,
  exposureByAccount,
  type ExpiryGroup,
  type StructureHolding,
} from "@/lib/brokerGroups";
import type { BrokerAccount } from "@/lib/brokerPortfolio";

const SEGMENT_COLORS = ["bg-otto-text", "bg-otto-green", "bg-otto-amber"];

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-3 rounded-2xl border border-otto-divider px-3.5 py-3">
      <div className="mb-2.5 text-[13px] font-bold">{title}</div>
      {children}
    </div>
  );
}

/** Desktop-only summary column: expiry spread, exposure by account, and trades missing from the journal. */
export function BrokerSidebar({
  expiryGroups,
  accounts,
  unjournaled,
  onReview,
}: {
  expiryGroups: ExpiryGroup[];
  accounts: BrokerAccount[];
  unjournaled: StructureHolding[];
  onReview: () => void;
}) {
  const buckets = expiryBuckets(expiryGroups);
  const maxCount = Math.max(1, ...buckets.map((b) => b.count));
  const accountName = useAccountName();
  const segments = exposureByAccount(accounts, accountName);

  const tickers = [...new Set(unjournaled.map((h) => h.ticker))];
  const names = tickers.slice(0, 4).join(", ");
  const others = unjournaled.length - Math.min(tickers.length, 4);

  return (
    <aside className="hidden desk:block">
      {buckets.length > 0 && (
        <Card title="Options by expiry">
          <div className="space-y-2">
            {buckets.map((bucket) => {
              const tone =
                bucket.dte <= 7 && bucket.expiry
                  ? "bg-otto-amber"
                  : bucket.count === maxCount
                    ? "bg-otto-text"
                    : "bg-otto-text-faint";
              return (
                <div key={bucket.expiry ?? "later"} className="flex items-center gap-2.5 text-[12px]">
                  <span className="w-[46px] shrink-0 text-otto-text-dim">
                    {bucket.expiry ? fmtDate(bucket.expiry) : bucket.label}
                  </span>
                  <div className="h-2 min-w-0 flex-1 rounded-full bg-otto-surface">
                    <div className={`h-2 rounded-full ${tone}`} style={{ width: `${(bucket.count / maxCount) * 100}%` }} />
                  </div>
                  <span className="w-5 shrink-0 text-right font-semibold tabular-nums">{bucket.count}</span>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {segments.length > 0 && (
        <Card title="Exposure by account">
          <div className="flex h-2.5 overflow-hidden rounded-full bg-otto-surface">
            {segments.map((segment, index) => (
              <div
                key={segment.label}
                className={SEGMENT_COLORS[index % SEGMENT_COLORS.length]}
                style={{ width: `${segment.share * 100}%` }}
                title={`${segment.label} · ${Math.round(segment.share * 100)}%`}
              />
            ))}
          </div>
          <ul className="mt-2.5 space-y-1.5">
            {segments.map((segment, index) => (
              <li key={segment.label} className="flex items-center gap-2 text-[12px] text-otto-text-dim">
                <span className={`h-2 w-2 shrink-0 rounded-full ${SEGMENT_COLORS[index % SEGMENT_COLORS.length]}`} />
                <span className="min-w-0 flex-1 truncate">{segment.label}</span>
                <span className="shrink-0 font-semibold tabular-nums text-otto-text">{Math.round(segment.share * 100)}%</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {unjournaled.length > 0 && (
        <ReviewCallout count={unjournaled.length}>
          <p className="text-[12px] leading-relaxed text-otto-text-dim">
            {names}
            {others > 0 && ` and ${others} more`} {unjournaled.length === 1 ? "is" : "are"} open at your broker but not
            logged.
          </p>
          <button
            type="button"
            onClick={onReview}
            className="mt-2.5 rounded-full bg-otto-text px-4 py-2 text-[12.5px] font-semibold text-otto-bg"
          >
            Show in list
          </button>
        </ReviewCallout>
      )}
    </aside>
  );
}

/** Amber "not in journal" notice. Starts as two words ("Review 6"); a tap opens the detail. */
export function ReviewCallout({ count, className, children }: { count: number; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`rounded-2xl border border-otto-amber/30 bg-otto-amber-soft ${className ?? ""}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-2 bg-transparent px-3 py-2 text-left text-[12.5px] font-semibold text-otto-amber"
      >
        Review {count}
        <ChevronDown size={14} className={`shrink-0 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="px-3 pb-3">{children}</div>}
    </div>
  );
}
