"use client";

import { createContext, useContext, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck, Trash2 } from "lucide-react";
import { PaceBadge } from "@/components/positions/PaceBadge";
import { QuickQuoteButton } from "@/components/ui/QuickQuoteButton";
import { RealizedPnlPreview } from "@/components/ui/RealizedPnlPreview";
import type { OptionMark } from "@/hooks/useOptionMarks";
import type { StructureHolding } from "@/lib/brokerGroups";
import type { StructureInsight } from "@/lib/brokerJournal";
import { AI_TRADE_DRAFT_KEY } from "@/lib/aiTradeDraft";
import { fmtDate, fmtMoney, markPnl, todayISO } from "@/lib/pnl";
import { DEFAULT_POSITION_RISK_THRESHOLDS } from "@/lib/premiumPace";
import { assignmentCapital } from "@/lib/roi";
import type { PositionRiskThresholds } from "@/types/notification";
import type { ClosePayload, CloseReason, Trade } from "@/types/trade";

/**
 * What the Brokers screen borrows from the journal: the same risk score, pace, earnings and close/delete
 * actions the Positions screen has. Rows read it from here so their props stay as they were.
 */
export type BrokerJournalValue = {
  insights: Map<string, StructureInsight>;
  thresholds: PositionRiskThresholds;
  closeTrade?: (id: string, payload: ClosePayload) => Promise<unknown>;
  deleteTrade?: (id: string) => Promise<void>;
  /** Opens the ticker drawer for this position. */
  openTicker: (trade: Trade, mark: OptionMark | null) => void;
};

export const BrokerJournalContext = createContext<BrokerJournalValue | null>(null);

function riskTone(score: number) {
  return score >= 70 ? "text-otto-red" : score >= 45 ? "text-otto-amber" : "text-otto-text-faint";
}

/** "R-72" colored by how risky the position is. */
export function RiskScore({ score }: { score: number }) {
  return (
    <span
      className={`shrink-0 whitespace-nowrap text-[11px] font-semibold ${riskTone(score)}`}
      title="Risk Analyzer score: strike distance, time left, earnings and concentration."
    >
      R-{score}
    </span>
  );
}

/** Pace, risk score and earnings for one option structure, shown next to its name. */
export function InsightChips({ id }: { id: string }) {
  const insight = useContext(BrokerJournalContext)?.insights.get(id);
  if (!insight) return null;
  return (
    <>
      {insight.pace && <PaceBadge signal={insight.pace} />}
      <RiskScore score={insight.report.score} />
      {insight.crossesEarnings && insight.earningsDate && (
        <span
          className="shrink-0 whitespace-nowrap rounded-full bg-otto-amber-soft px-1.5 py-0.5 text-[10px] font-semibold text-otto-amber"
          title={`Earnings ${fmtDate(insight.earningsDate)}${
            insight.earningsTiming ? ` · ${insight.earningsTiming}` : ""
          }. This position is still open through that date.`}
        >
          Earnings<span className="hidden desk:inline"> {fmtDate(insight.earningsDate)}</span>
        </span>
      )}
    </>
  );
}

function paceAccent(tier: string) {
  if (tier === "critical" || tier === "underwater") return "rgb(var(--otto-red))";
  if (tier === "watch" || tier === "exceptional") return "rgb(var(--otto-amber))";
  return "rgb(var(--otto-green))";
}

function Readout({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div>
      <div className="mb-[3px] text-[10.5px] text-otto-text-faint">{label}</div>
      <div className="text-[13px] font-semibold" style={accent ? { color: accent } : undefined}>
        {value}
      </div>
    </div>
  );
}

function distanceText(distance: number) {
  return Math.abs(distance) < 0.05
    ? "at strike"
    : `${Math.abs(distance).toFixed(1)}% ${distance >= 0 ? "OTM" : "ITM"}`;
}

function distanceAccent(distance: number, thresholds: PositionRiskThresholds) {
  return distance <= thresholds.criticalStrikeDistancePct
    ? "rgb(var(--otto-red))"
    : distance <= thresholds.watchStrikeDistancePct
      ? "rgb(var(--otto-amber))"
      : "rgb(var(--otto-green))";
}

const factorTone = {
  high: "text-otto-red",
  medium: "text-otto-amber",
  low: "text-otto-text-dim",
  good: "text-otto-green",
} as const;

/** Risk, pace and journal actions for one option structure, shown inside its expanded detail. */
export function JournalPanel({ holding }: { holding: StructureHolding }) {
  const ctx = useContext(BrokerJournalContext);
  const router = useRouter();
  const [closing, setClosing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const insight = ctx?.insights.get(holding.id);
  if (!ctx || !insight) return null;

  const { trade, journaled, report, pace, focus, spot, mark, markSource } = insight;
  const thresholds = ctx.thresholds ?? DEFAULT_POSITION_RISK_THRESHOLDS;
  const liveMark = journaled && markSource === "live" && mark ? markPnl(trade, mark.mark) : null;
  const assignmentCash = assignmentCapital(trade);
  const drivers = report.factors.filter((factor) => factor.points > 0).sort((a, b) => b.points - a.points).slice(0, 3);

  async function remove() {
    if (!ctx?.deleteTrade) return;
    setError("");
    try {
      await ctx.deleteTrade(trade.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't delete this trade.");
    }
  }

  return (
    <div className="mt-3.5 border-t border-otto-divider px-0 pt-3">
      {pace && (
        <div className="mb-3">
          <div className="mb-[3px] text-[10.5px] text-otto-text-faint">Status</div>
          <div className="text-[13px] font-semibold" style={{ color: paceAccent(pace.tier) }}>
            {pace.label}
            <span className="ml-2 font-normal text-otto-text-dim">{pace.detail}</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 desk:grid-cols-4">
        <Readout
          label="Risk score"
          value={`R-${report.score} · ${report.level}`}
          accent={
            report.score >= 70
              ? "rgb(var(--otto-red))"
              : report.score >= 45
                ? "rgb(var(--otto-amber))"
                : undefined
          }
        />
        <Readout
          label="To short strike"
          value={focus.distancePct == null ? "no stock price" : distanceText(focus.distancePct)}
          accent={focus.distancePct == null ? undefined : distanceAccent(focus.distancePct, thresholds)}
        />
        <Readout label="Stock price" value={spot == null ? "—" : `$${spot.toFixed(2)}`} />
        <Readout
          label="Earnings"
          value={
            insight.earningsDate
              ? `${fmtDate(insight.earningsDate)}${insight.crossesEarnings ? " · before expiry" : " · after expiry"}`
              : "none known"
          }
          accent={insight.crossesEarnings ? "rgb(var(--otto-amber))" : undefined}
        />
        {liveMark != null && mark && (
          <>
            <Readout label="Live spread" value={`$${mark.mark.toFixed(2)}`} />
            <Readout
              label="Live P/L"
              value={`${liveMark >= 0 ? "+" : ""}${fmtMoney(liveMark)}`}
              accent={liveMark >= 0 ? "rgb(var(--otto-green))" : "rgb(var(--otto-red))"}
            />
          </>
        )}
        {journaled && <Readout label="Opened" value={fmtDate(trade.openDate)} />}
        {assignmentCash != null && (
          <Readout label="Assignment cash" value={fmtMoney(assignmentCash)} accent="rgb(var(--otto-amber))" />
        )}
      </div>

      {drivers.length > 0 && (
        <ul className="mt-3 space-y-1">
          {drivers.map((factor) => (
            <li key={factor.id} className="text-[12px] leading-snug">
              <span className={`font-semibold ${factorTone[factor.level]}`}>{factor.label}</span>
              <span className="text-otto-text-faint"> · {factor.detail}</span>
            </li>
          ))}
        </ul>
      )}

      {!journaled && (
        <p className="mt-3 text-[11.5px] leading-relaxed text-otto-text-faint">
          Not in your journal, so there is no open date to judge pace or time used. Add it to the journal to get both.
        </p>
      )}

      {!closing && (
        <div className="mt-3.5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => ctx.openTicker(trade, mark)}
            className="rounded-full border border-otto-divider bg-transparent px-4 py-2 text-[12.5px] font-semibold text-otto-text"
          >
            {holding.structure.ticker} details
          </button>
          {journaled && (
            <button
              type="button"
              onClick={() => router.push(`/risk-analyzer?trade=${encodeURIComponent(trade.id)}`)}
              className="inline-flex items-center gap-1.5 rounded-full border border-otto-divider bg-transparent px-4 py-2 text-[12.5px] font-semibold text-otto-text"
            >
              <ShieldCheck size={14} />
              Risk analyzer
            </button>
          )}
          {journaled && ctx.closeTrade && (
            <button
              type="button"
              onClick={() => setClosing(true)}
              className="rounded-full border border-otto-divider bg-transparent px-4 py-2 text-[12.5px] font-semibold text-otto-text"
            >
              Close in journal
            </button>
          )}
          {journaled && ctx.deleteTrade && (
            <button
              type="button"
              onClick={() => (confirmDelete ? void remove() : setConfirmDelete(true))}
              className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-[12.5px] font-semibold ${
                confirmDelete
                  ? "border-otto-red bg-otto-red-soft text-otto-red"
                  : "border-otto-divider bg-transparent text-otto-text-dim"
              }`}
            >
              <Trash2 size={13} />
              {confirmDelete ? "Tap to confirm" : "Delete from journal"}
            </button>
          )}
        </div>
      )}

      {error && <p className="mt-2 text-[12px] text-otto-red">{error}</p>}

      {journaled && closing && ctx.closeTrade && (
        <CloseForm
          trade={trade}
          spot={spot}
          mark={mark}
          onCancel={() => setClosing(false)}
          onConfirm={async (payload) => {
            await ctx.closeTrade?.(trade.id, payload);
            setClosing(false);
          }}
        />
      )}
    </div>
  );
}

/** The same close form Positions uses, starting from the live spread and stock price. */
function CloseForm({
  trade,
  spot,
  mark,
  onCancel,
  onConfirm,
}: {
  trade: Trade;
  spot: number | null;
  mark: OptionMark | null;
  onCancel: () => void;
  onConfirm: (payload: ClosePayload) => Promise<void>;
}) {
  const router = useRouter();
  const [closeDate, setCloseDate] = useState(todayISO());
  const [stockPriceClose, setStockPriceClose] = useState(spot ? spot.toFixed(2) : "");
  const [premiumClose, setPremiumClose] = useState(mark ? mark.mark.toFixed(2) : "");
  const [commissionClose, setCommissionClose] = useState("");
  const [closeReason, setCloseReason] = useState<CloseReason>("closed");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await onConfirm({
        closeDate,
        stockPriceClose: parseFloat(stockPriceClose) || 0,
        premiumClose: parseFloat(premiumClose) || 0,
        commissionClose: parseFloat(commissionClose) || 0,
        closeReason,
      });
      if (closeReason === "rolled") {
        window.sessionStorage.setItem(
          AI_TRADE_DRAFT_KEY,
          JSON.stringify({
            ticker: trade.ticker,
            strategy: trade.strategy,
            rolledFromTradeId: trade.id,
            notes: `Rolled from ${trade.ticker} exp ${trade.expiry}`,
          })
        );
        router.push("/log?draft=ai");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't close this trade.");
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 flex flex-col gap-3">
      <p className="text-[11.5px] leading-relaxed text-otto-text-faint">
        This records the close in your journal. It doesn&apos;t place an order with your broker.
      </p>
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-otto-text-dim">Close date</label>
          <input type="date" value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-otto-text-dim">Stock price</label>
          <div className="flex min-w-0 items-end gap-1.5">
            <input
              type="number"
              value={stockPriceClose}
              onChange={(e) => setStockPriceClose(e.target.value)}
              placeholder="0.00"
              className="min-w-0"
            />
            <QuickQuoteButton ticker={trade.ticker} onFill={(p) => setStockPriceClose(p)} />
          </div>
        </div>
      </div>
      <div>
        <label className="mb-1.5 block text-xs font-medium text-otto-text-dim">
          Premium paid to close ($ / contract)
        </label>
        <input
          type="number"
          step="0.01"
          value={premiumClose}
          onChange={(e) => setPremiumClose(e.target.value)}
          placeholder="0.62"
        />
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-otto-text-dim">Close reason</label>
          <select value={closeReason} onChange={(e) => setCloseReason(e.target.value as CloseReason)}>
            <option value="closed">Closed</option>
            <option value="expired">Expired</option>
            <option value="assigned">Assigned</option>
            <option value="rolled">Rolled</option>
          </select>
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-medium text-otto-text-dim">Closing fees ($ total)</label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={commissionClose}
            onChange={(e) => setCommissionClose(e.target.value)}
            placeholder="0.00"
          />
        </div>
      </div>
      <RealizedPnlPreview
        premiumOpen={trade.premiumOpen}
        premiumClose={premiumClose}
        contracts={trade.contracts}
        strategy={trade.strategy}
        commissionOpen={trade.commissionOpen}
        commissionClose={commissionClose}
      />
      {error && <p className="text-[12px] text-otto-red">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 rounded-full border border-otto-divider bg-transparent py-[11px] text-[13.5px] text-otto-text-dim"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void submit()}
          className="flex-[2] rounded-full border-none bg-otto-green py-[11px] text-[13.5px] font-bold text-black disabled:opacity-60"
        >
          {closeReason === "rolled" ? "Close & draft roll" : "Confirm close"}
        </button>
      </div>
    </div>
  );
}
