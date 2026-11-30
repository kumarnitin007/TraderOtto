"use client";

import { useScreenOption } from "@/hooks/useScreenOption";
import type { TradeScope } from "@/lib/tradeScope";

const OPTIONS: { value: TradeScope; label: string }[] = [
  { value: "spreads", label: "Spreads" },
  { value: "options", label: "Options" },
  { value: "stocks", label: "Stocks" },
  { value: "all", label: "All" },
];

export function TradeScopeToggle({
  className = "",
}: {
  className?: string;
  /** Kept for existing call sites; the labels are the same at every size. */
  compact?: boolean;
}) {
  const [scope, setScope] = useScreenOption("tradeScope");
  return (
    <div
      className={`inline-flex rounded-full border border-otto-divider p-0.5 ${className}`}
      aria-label="Trade type"
    >
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => setScope(option.value)}
          className={`rounded-full px-3 py-1.5 text-[11px] font-semibold ${
            scope === option.value
              ? "bg-otto-text text-otto-bg"
              : "text-otto-text-dim"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
