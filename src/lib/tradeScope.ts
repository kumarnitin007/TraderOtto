import type { Trade } from "@/types/trade";
import { hasLongLeg } from "@/types/trade";

/**
 * Which kind of trade the Trader screens show.
 * - spreads: verticals and iron condors (two or more legs)
 * - options: single-leg or naked option trades (CSP, long call/put, strangle)
 * - stocks: share-backed trades (covered calls)
 */
export type TradeScope = "all" | "spreads" | "options" | "stocks";

export const TRADE_SCOPES: TradeScope[] = ["spreads", "options", "stocks", "all"];

/** Reads a saved scope, mapping the old "credit_spreads" value to "spreads". */
export function normalizeTradeScope(value: unknown): TradeScope {
  if (value === "credit_spreads") return "spreads";
  return value === "spreads" || value === "options" || value === "stocks"
    ? value
    : "all";
}

export function isCoreCreditSpread(trade: Pick<Trade, "strategy">) {
  return (
    trade.strategy === "Put Credit Spread" ||
    trade.strategy === "Call Credit Spread"
  );
}

export function isStockTrade(trade: Pick<Trade, "strategy">) {
  return trade.strategy === "Covered Call";
}

export function isSpreadTrade(trade: Pick<Trade, "strategy">) {
  return hasLongLeg(trade.strategy);
}

export function isOptionTrade(trade: Pick<Trade, "strategy">) {
  return !isSpreadTrade(trade) && !isStockTrade(trade);
}

export function tradesInScope(trades: Trade[], scope: TradeScope) {
  switch (scope) {
    case "spreads":
      return trades.filter(isSpreadTrade);
    case "options":
      return trades.filter(isOptionTrade);
    case "stocks":
      return trades.filter(isStockTrade);
    default:
      return trades;
  }
}
