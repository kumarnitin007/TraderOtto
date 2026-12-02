import type { Trade } from "@/types/trade";
import { tradeOptionLegs } from "@/lib/optionLegs";
import type { BrokerAccount } from "@/lib/brokerPortfolio";
import { todayISO } from "@/lib/pnl";

/**
 * - `missing`: none of the trade's option legs exist at the brokers (likely closed, expired, or assigned there).
 * - `partial`: some legs exist, or fewer contracts than the journal records (likely partly closed there).
 */
export type JournalGapKind = "missing" | "partial";

export type JournalGap = {
  trade: Trade;
  kind: JournalGapKind;
  /** Full structures (every leg) the brokers still hold, never more than the journal's contract count. */
  heldContracts: number;
  /** The expiry date has passed, so the position can no longer be open anywhere. */
  expired: boolean;
};

const strikeKey = (n: number) => String(Number(n));

/**
 * Open journal trades that the broker positions don't back up. The check is per option leg
 * (underlying, expiry, call/put, strike, long/short), so every strategy works, including
 * strangles and covered calls. Legs are used up as trades claim them, so two journal trades
 * can't both be satisfied by a single broker position.
 *
 * Trades with no recorded strikes can't be checked and are left out.
 */
export function journalGaps(trades: Trade[], accounts: BrokerAccount[], now = new Date()): JournalGap[] {
  // Contracts available per leg across all accounts: `${symbol}|${expiry}|${type}|${strike}|${side}`.
  const pool = new Map<string, number>();
  const add = (key: string, contracts: number) => pool.set(key, (pool.get(key) ?? 0) + contracts);

  for (const account of accounts) {
    for (const position of account.positions) {
      if (position.kind !== "option" || !position.expiration || position.strike == null) continue;
      const type = position.optionType === "CALL" ? "call" : position.optionType === "PUT" ? "put" : null;
      if (!type || position.units === 0) continue;
      const side = position.units < 0 ? "short" : "long";
      add(`${position.symbol.toUpperCase()}|${position.expiration}|${type}|${strikeKey(position.strike)}|${side}`, Math.abs(position.units));
    }
  }

  const today = todayISO(now);
  const gaps: JournalGap[] = [];
  const open = trades
    .filter((trade) => trade.status === "open")
    .sort((a, b) => a.openDate.localeCompare(b.openDate) || a.id.localeCompare(b.id));

  for (const trade of open) {
    const legs = tradeOptionLegs(trade);
    if (!legs || trade.contracts <= 0) continue;

    const keys = legs.map(
      (leg) => `${trade.ticker.toUpperCase()}|${trade.expiry}|${leg.type}|${strikeKey(leg.strike)}|${leg.side}`
    );
    const available = keys.map((key) => pool.get(key) ?? 0);
    const held = Math.min(trade.contracts, ...available);
    const anyLeg = available.some((n) => n > 0);

    // Claim the legs this trade accounts for so another journal trade can't reuse them.
    keys.forEach((key) => pool.set(key, (pool.get(key) ?? 0) - held));

    if (held >= trade.contracts) continue;
    gaps.push({
      trade,
      kind: anyLeg ? "partial" : "missing",
      heldContracts: held,
      expired: trade.expiry < today,
    });
  }

  return gaps.sort(
    (a, b) =>
      Number(b.kind === "missing") - Number(a.kind === "missing") ||
      a.trade.expiry.localeCompare(b.trade.expiry) ||
      a.trade.ticker.localeCompare(b.trade.ticker)
  );
}
