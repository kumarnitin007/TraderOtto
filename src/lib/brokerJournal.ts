import type { OptionMark } from "@/hooks/useOptionMarks";
import type { BrokerStructure } from "@/lib/brokerPortfolio";
import type { StructureHolding } from "@/lib/brokerGroups";
import { crossesEarnings } from "@/lib/earningsCache";
import { markPnl, todayISO } from "@/lib/pnl";
import {
  DEFAULT_POSITION_RISK_THRESHOLDS,
  positionAlert,
  type PositionAlert,
} from "@/lib/premiumPace";
import {
  matchesPositionFocus,
  positionFocus,
  type PositionFocus,
  type PositionFocusFilter,
} from "@/lib/positionFocus";
import type { PositionFilterPrefs } from "@/lib/positionFilters";
import { analyzeTradeRisk, type TradeRiskReport } from "@/lib/riskAnalyzer";
import type { PositionRiskThresholds } from "@/types/notification";
import type { Trade } from "@/types/trade";

/**
 * The Positions screen judges every open trade with the same helpers (risk score, pace, focus filters,
 * earnings). Brokers feeds them too, so the two screens read each position the same way.
 *
 * A structure already in the journal is judged as that journal trade, exactly as Positions does. One that
 * isn't gets a stand-in Trade built from the broker's numbers. The stand-in has no open date (brokers don't
 * report one), so it has no pace badge and the "Time" filter can't match it.
 */

export type EarningsFor = { earningsDate?: string | null; earningsTiming?: string | null };

export type InsightInputs = {
  /** Latest stock price by ticker. */
  spots: Record<string, number | undefined>;
  /** Live option marks for journal trades, by trade id. */
  marks: Record<string, OptionMark | undefined>;
  earnings: Record<string, EarningsFor | undefined>;
  thresholds?: PositionRiskThresholds;
  filterPrefs: Pick<PositionFilterPrefs, "riskMin" | "expiringDays">;
};

export type StructureInsight = {
  /** The journal trade, or the stand-in built from the broker's numbers. */
  trade: Trade;
  /** True when `trade` is a real journal trade that can be closed, deleted or tracked. */
  journaled: boolean;
  report: TradeRiskReport;
  /** Null when the open date is unknown (not in the journal) or the mark isn't available. */
  pace: PositionAlert | null;
  focus: PositionFocus;
  spot: number | null;
  /** The spread's current price per share, from the live feed when the journal trade has one. */
  mark: OptionMark | null;
  markSource: "live" | "broker" | null;
  earningsDate: string | null;
  earningsTiming: string | null;
  crossesEarnings: boolean;
};

/** A Trade shaped from a broker structure, for the helpers that only read trades. Null when it isn't a journal strategy. */
export function standInTrade(s: BrokerStructure, today = todayISO()): Trade | null {
  if (!s.strategy || s.openPremium == null) return null;
  return {
    id: `broker:${s.id}`,
    ticker: s.ticker,
    strategy: s.strategy,
    contracts: s.contracts,
    expiry: s.expiry,
    openDate: today,
    shortStrike: s.shortStrike,
    longStrike: s.longStrike,
    callShortStrike: s.callShortStrike,
    callLongStrike: s.callLongStrike,
    stockPriceOpen: 0,
    iv: 0,
    delta: 0,
    sigma: 0,
    theta: 0,
    premiumOpen: s.openPremium,
    status: "open",
    closeDate: null,
    stockPriceClose: null,
    premiumClose: null,
    notes: "",
    createdAt: today,
    updatedAt: today,
  };
}

function perTickerCounts(holdings: StructureHolding[]) {
  const counts = new Map<string, number>();
  for (const holding of holdings) {
    const ticker = holding.structure.ticker.toUpperCase();
    counts.set(ticker, (counts.get(ticker) ?? 0) + 1);
  }
  return counts;
}

/** Insight for every option structure that can be judged, keyed by holding id. */
export function buildInsights(
  holdings: StructureHolding[],
  inputs: InsightInputs,
  today = todayISO()
): Map<string, StructureInsight> {
  const thresholds = inputs.thresholds ?? DEFAULT_POSITION_RISK_THRESHOLDS;
  const counts = perTickerCounts(holdings);
  const out = new Map<string, StructureInsight>();

  for (const holding of holdings) {
    const s = holding.structure;
    const journalTrade = holding.match && holding.match.status === "open" ? holding.match : null;
    const trade = journalTrade ?? standInTrade(s, today);
    if (!trade) continue;

    const ticker = s.ticker.toUpperCase();
    const spot = inputs.spots[ticker] ?? null;
    const live = journalTrade ? (inputs.marks[journalTrade.id] ?? null) : null;
    const brokerMark: OptionMark | null = s.markPremium != null ? { mark: s.markPremium } : null;
    const mark = live ?? brokerMark;
    const earnings = inputs.earnings[ticker];
    const earningsDate = earnings?.earningsDate ?? null;

    const report = analyzeTradeRisk(trade, {
      today,
      spot,
      earningsDate,
      sameTickerOpenTrades: counts.get(ticker) ?? 1,
    });
    const focus = positionFocus(trade, spot ? { price: spot, dir: 0 } : undefined, mark ?? undefined, thresholds, today);
    // The stand-in's own mark reads the broker's P&L for losing/winning, since it has no open date to judge from.
    const pnl = mark ? markPnl(trade, mark.mark) : null;
    if (!journalTrade && pnl == null) {
      focus.pnl = s.pnl;
      focus.losing = s.pnl < 0;
      focus.winning = s.pnl > 0;
      focus.focused = focus.near || focus.time || focus.losing;
    }

    out.set(holding.id, {
      trade,
      journaled: journalTrade != null,
      report,
      pace: journalTrade
        ? positionAlert(journalTrade, mark?.mark, { now: today, spot: spot ?? undefined, thresholds })
        : null,
      focus,
      spot,
      mark,
      markSource: live ? "live" : brokerMark ? "broker" : null,
      earningsDate,
      earningsTiming: earnings?.earningsTiming ?? null,
      crossesEarnings: crossesEarnings(trade.expiry, earningsDate, today),
    });
  }
  return out;
}

/** Whether a structure passes one of Positions' focus filters. Structures without insight never match (except "all"). */
export function matchesInsightFilter(
  insight: StructureInsight | undefined,
  filter: PositionFocusFilter,
  prefs: Pick<PositionFilterPrefs, "riskMin" | "expiringDays">
): boolean {
  if (filter === "all") return true;
  if (!insight) return false;
  return matchesPositionFocus(insight.focus, filter, {
    riskScore: insight.report.score,
    crossesEarnings: insight.crossesEarnings,
    riskMin: prefs.riskMin,
    expiringDays: prefs.expiringDays,
  });
}

/** The highest risk score across a set of holdings, or null when none could be scored. */
export function topRisk(
  holdings: { id: string; kind: string }[],
  insights: Map<string, StructureInsight>
): number | null {
  let best: number | null = null;
  for (const holding of holdings) {
    const score = insights.get(holding.id)?.report.score;
    if (score != null && (best == null || score > best)) best = score;
  }
  return best;
}

/** The ticker symbols whose stock price the insights need (every option underlying on screen). */
export function structureTickers(holdings: StructureHolding[]): string[] {
  return [...new Set(holdings.map((h) => h.structure.ticker.toUpperCase()))].sort();
}
