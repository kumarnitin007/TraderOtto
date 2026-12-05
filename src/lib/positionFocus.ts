import type { OptionMark } from "@/hooks/useOptionMarks";
import type { LiveQuote } from "@/hooks/useLiveQuotes";
import { markPnl, todayISO } from "@/lib/pnl";
import type { Trade } from "@/types/trade";
import {
  DEFAULT_POSITION_RISK_THRESHOLDS,
  shortStrikeDistancePct,
} from "@/lib/premiumPace";
import type { PositionRiskThresholds } from "@/types/notification";

export type PositionFocusFilter =
  | "focus"
  | "near"
  | "time"
  | "losing"
  | "all"
  | "itm"
  | "otm"
  | "risk"
  | "winning"
  | "expiring"
  | "earnings";

export type PositionFocus = {
  distancePct: number | null;
  remainingPct: number | null;
  daysToExpiry: number;
  pnl: number | null;
  near: boolean;
  time: boolean;
  losing: boolean;
  winning: boolean;
  /** Stock is through the nearest short strike. Unknown without a live quote. */
  itm: boolean;
  /** Stock is on the safe side of the nearest short strike. Unknown without a live quote. */
  otm: boolean;
  focused: boolean;
};

/** Extra inputs for the filters that depend on more than price and time. */
export type PositionFilterOptions = {
  riskScore?: number | null;
  crossesEarnings?: boolean;
  /** Risk filter matches scores above this. */
  riskMin?: number;
  /** Expiring filter matches trades with at most this many days left. */
  expiringDays?: number;
};

const DAY_MS = 86_400_000;

function utc(date: string) {
  return new Date(`${date}T00:00:00Z`).getTime();
}

export function positionFocus(
  trade: Trade,
  quote?: LiveQuote,
  mark?: OptionMark,
  thresholds: PositionRiskThresholds = DEFAULT_POSITION_RISK_THRESHOLDS,
  today: string = todayISO()
): PositionFocus {
  const spot = quote?.price || null;
  const distancePct = shortStrikeDistancePct(trade, spot);
  const totalMs = Math.max(utc(trade.expiry) - utc(trade.openDate), 1);
  const remainingMs = Math.max(utc(trade.expiry) - utc(today), 0);
  const remainingPct = Math.min(100, (remainingMs / totalMs) * 100);
  const pnl = mark ? markPnl(trade, mark.mark) : null;
  const near =
    distancePct != null && distancePct <= thresholds.watchStrikeDistancePct;
  const time = 100 - remainingPct >= thresholds.watchTimeUsedPct;
  const losing = pnl != null && pnl < 0;

  return {
    distancePct,
    remainingPct,
    daysToExpiry: Math.round(remainingMs / DAY_MS),
    pnl,
    near,
    time,
    losing,
    winning: pnl != null && pnl > 0,
    itm: distancePct != null && distancePct < 0,
    otm: distancePct != null && distancePct >= 0,
    focused: near || time || losing,
  };
}

export function matchesPositionFocus(
  focus: PositionFocus,
  filter: PositionFocusFilter,
  options: PositionFilterOptions = {}
) {
  switch (filter) {
    case "all":
      return true;
    case "near":
      return focus.near;
    case "time":
      return focus.time;
    case "losing":
      return focus.losing;
    case "winning":
      return focus.winning;
    case "itm":
      return focus.itm;
    case "otm":
      return focus.otm;
    case "risk":
      return (
        options.riskScore != null && options.riskScore > (options.riskMin ?? 60)
      );
    case "expiring":
      return focus.daysToExpiry <= (options.expiringDays ?? 7);
    case "earnings":
      return options.crossesEarnings === true;
    default:
      return focus.focused;
  }
}
