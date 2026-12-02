"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { ReviewCallout } from "@/components/brokers/ReviewCallout";
import { TradeRow } from "@/components/positions/TradeRow";
import { useNotifications } from "@/hooks/useNotifications";
import { useTrades } from "@/hooks/useTrades";
import type { JournalGap } from "@/lib/brokerReconcile";
import type { ClosePayload } from "@/types/trade";

function badgeText(gap: JournalGap): string {
  if (gap.kind === "missing") return gap.expired ? "Expired · not at your brokers" : "Not at your brokers";
  return gap.heldContracts > 0
    ? `Brokers hold ${gap.heldContracts} of ${gap.trade.contracts} contracts`
    : "Only some legs at your brokers";
}

/**
 * Open journal trades the last broker sync doesn't back up, each with an indicator and a one-tap
 * route into the same close form the Positions screen uses.
 */
export function JournalGaps({ gaps, savedAgo }: { gaps: JournalGap[]; savedAgo: string }) {
  const { closeTrade, deleteTrade, setTradeTracked } = useTrades();
  const { preferences } = useNotifications();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);

  async function confirmClose(id: string, payload: ClosePayload) {
    await closeTrade(id, payload);
    setClosingId(null);
    setExpanded(null);
  }

  async function remove(id: string) {
    await deleteTrade(id);
    setClosingId(null);
    setExpanded(null);
  }

  return (
    <ReviewCallout label="Not at broker" count={gaps.length} className="mb-3">
      <div>
        <div className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-[0.4px] text-otto-amber">
          <AlertTriangle size={14} />
          In your journal, not at your brokers
        </div>
        <p className="mt-1 text-[12px] leading-relaxed text-otto-text-dim">
          These open trades have no matching position in the sync saved {savedAgo}. They were most likely closed,
          expired or assigned at the broker. Tap Sync now first, then close them here. Trades held at a broker you
          haven&apos;t linked will also appear.
        </p>
      </div>

      <div className="mt-1">
        {gaps.map((gap) => {
          const { trade } = gap;
          return (
            <div key={trade.id}>
              <div className="flex items-center justify-between gap-2 px-1 pt-2">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                    gap.kind === "missing"
                      ? "bg-otto-amber-soft text-otto-amber"
                      : "border border-otto-divider text-otto-text-dim"
                  }`}
                >
                  {badgeText(gap)}
                </span>
                {closingId !== trade.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setExpanded(trade.id);
                      setClosingId(trade.id);
                    }}
                    className="rounded-full border border-otto-divider px-3 py-1 text-[11.5px] font-semibold text-otto-text"
                  >
                    Close…
                  </button>
                )}
              </div>
              <TradeRow
                t={trade}
                open={expanded === trade.id}
                onToggle={() => setExpanded(expanded === trade.id ? null : trade.id)}
                closing={closingId === trade.id}
                onStartClose={() => setClosingId(trade.id)}
                onCancelClose={() => setClosingId(null)}
                onConfirmClose={(payload) => confirmClose(trade.id, payload)}
                onDelete={() => void remove(trade.id)}
                onToggleTracked={() => void setTradeTracked(trade.id, !trade.tracked).catch(() => undefined)}
                onTickerClick={() => undefined}
                riskThresholds={preferences.positionRiskThresholds}
                closeDefaults={
                  gap.expired
                    ? { closeDate: trade.expiry, premiumClose: "0", closeReason: "expired" }
                    : undefined
                }
              />
            </div>
          );
        })}
      </div>
    </ReviewCallout>
  );
}
