import type { Strategy, Trade } from "@/types/trade";
import { sameTradeStructure } from "@/lib/tradeDuplicate";
import type { AiTradeDraft } from "@/lib/aiTradeDraft";

/** One holding as returned by the broker connection (SnapTrade, normalized). */
export type BrokerPosition = {
  kind: string;
  symbol: string;
  description: string | null;
  optionType: "CALL" | "PUT" | string | null;
  strike: number | null;
  expiration: string | null;
  units: number;
  price: number | null;
  costBasis: number | null;
  marketValue: number | null;
  pnl: number | null;
  currency: string;
  /**
   * Set in the browser (never saved) when a stock price was refreshed from the shared quote cache.
   * "broker" means the broker's own last price from the most recent sync is being shown.
   */
  priceSource?: "alpaca" | "broker";
  /** When the shown price was current: the quote time for "alpaca", the sync time for "broker". */
  priceAsOf?: string | null;
  /** True when the price shown is older than it should be (cached quote, or no quote at all). */
  priceStale?: boolean;
  /** The broker's own last price from the sync, kept when an Alpaca price replaced it. */
  brokerPrice?: number | null;
};

export type BrokerAccount = {
  id: string;
  broker: string;
  name: string;
  masked: string;
  type: string;
  netValue: number;
  currency: string;
  lastSync: string | null;
  positions: BrokerPosition[];
  skipped: boolean;
  /** Set by the server when this account's positions failed to load. */
  error?: string;
};

export type BrokerPortfolio = {
  fetchedAt: string;
  accounts: BrokerAccount[];
  /** True when the server returned the saved copy because the last pull was under 10 minutes ago. */
  throttled?: boolean;
  /** Earliest time the next pull is allowed (the server's rule, so the button can count down). */
  nextSyncAt?: string;
  /** Set when a brokerage was just linked, so the next sync may run immediately. */
  syncUnlocked?: boolean;
};

/** A spread, condor, or single option built from one or more broker option legs. */
export type BrokerStructure = {
  id: string;
  accountId: string;
  ticker: string;
  /** Matches the journal's strategy names; null when it can't be journaled (e.g. naked call). */
  strategy: Strategy | null;
  label: string;
  expiry: string;
  contracts: number;
  legs: BrokerPosition[];
  shortStrike: number | null;
  longStrike: number | null;
  callShortStrike: number | null;
  callLongStrike: number | null;
  debit: boolean;
  /** Net premium per share at open (always positive). */
  openPremium: number | null;
  /** Net premium per share right now (always positive). */
  markPremium: number | null;
  marketValue: number;
  pnl: number;
  maxProfit: number | null;
  maxLoss: number | null;
  /** Share of max profit already made on credit structures (0-1, can be negative). */
  captured: number | null;
  dte: number;
};

type OptionLeg = BrokerPosition & {
  expiration: string;
  strike: number;
  optionType: "CALL" | "PUT";
};

const STOCK_LIKE = new Set(["stock", "etf", "adr", "reit", "cef"]);

function isOptionLeg(p: BrokerPosition): p is OptionLeg {
  return (
    p.kind === "option" &&
    Boolean(p.expiration) &&
    p.strike != null &&
    (p.optionType === "CALL" || p.optionType === "PUT")
  );
}

export function daysUntil(expiry: string, now = new Date()): number {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const end = new Date(`${expiry}T00:00:00`).getTime();
  return Math.round((end - start) / 86_400_000);
}

function verticalStrategy(right: "CALL" | "PUT", shortStrike: number, longStrike: number): Strategy | null {
  if (shortStrike === longStrike) return null;
  if (right === "PUT") return shortStrike > longStrike ? "Put Credit Spread" : "Put Debit Spread";
  return shortStrike < longStrike ? "Call Credit Spread" : "Call Debit Spread";
}

const sum = (values: Array<number | null>) => values.reduce<number>((total, v) => total + (v ?? 0), 0);

type Draft = Omit<BrokerStructure, "id" | "accountId" | "dte" | "marketValue" | "pnl" | "captured">;

function finish(account: BrokerAccount, draft: Draft, now: Date): BrokerStructure {
  const pnl = sum(draft.legs.map((leg) => leg.pnl));
  const marketValue = sum(draft.legs.map((leg) => leg.marketValue));
  const captured =
    !draft.debit && draft.maxProfit != null && draft.maxProfit > 0 ? pnl / draft.maxProfit : null;
  const strikeKey = [draft.shortStrike, draft.longStrike, draft.callShortStrike, draft.callLongStrike].join("/");
  return {
    ...draft,
    id: `${account.id}|${draft.ticker}|${draft.expiry}|${draft.label}|${strikeKey}`,
    accountId: account.id,
    marketValue,
    pnl,
    captured,
    dte: daysUntil(draft.expiry, now),
  };
}

function verticalDraft(short: OptionLeg, long: OptionLeg, strategy: Strategy): Draft {
  const contracts = Math.abs(short.units);
  const debit = strategy.includes("Debit");
  const width = Math.abs(short.strike - long.strike);
  const open = Math.abs((short.costBasis ?? 0) - (long.costBasis ?? 0));
  const mark = Math.abs((short.price ?? 0) - (long.price ?? 0));
  const premium = open * 100 * contracts;
  return {
    ticker: short.symbol,
    strategy,
    label: strategy,
    expiry: short.expiration,
    contracts,
    legs: [short, long],
    shortStrike: short.strike,
    longStrike: long.strike,
    callShortStrike: null,
    callLongStrike: null,
    debit,
    openPremium: open,
    markPremium: mark,
    maxProfit: debit ? width * 100 * contracts - premium : premium,
    maxLoss: debit ? premium : width * 100 * contracts - premium,
  };
}

function singleDraft(leg: OptionLeg, shares: Map<string, number>): Draft {
  const contracts = Math.abs(leg.units);
  const short = leg.units < 0;
  const put = leg.optionType === "PUT";
  const cost = leg.costBasis ?? 0;
  const premium = cost * 100 * contracts;
  const covered = !put && short && (shares.get(leg.symbol) ?? 0) >= contracts * 100;

  let strategy: Strategy | null;
  let label: string;
  if (short && put) {
    strategy = "Cash-Secured Put";
    label = "Cash-Secured Put";
  } else if (short) {
    strategy = covered ? "Covered Call" : null;
    label = covered ? "Covered Call" : "Short Call";
  } else {
    strategy = put ? "Long Put" : "Long Call";
    label = strategy;
  }

  let maxProfit: number | null = null;
  let maxLoss: number | null = null;
  if (short) {
    maxProfit = premium;
    maxLoss = put ? leg.strike * 100 * contracts - premium : null;
  } else {
    maxLoss = premium;
    maxProfit = put ? leg.strike * 100 * contracts - premium : null;
  }

  return {
    ticker: leg.symbol,
    strategy,
    label,
    expiry: leg.expiration,
    contracts,
    legs: [leg],
    shortStrike: leg.strike,
    longStrike: null,
    callShortStrike: null,
    callLongStrike: null,
    debit: !short,
    openPremium: cost,
    markPremium: leg.price,
    maxProfit,
    maxLoss,
  };
}

/** Folds a put credit spread and a call credit spread on the same expiry into an Iron Condor. */
function condorDraft(put: Draft, call: Draft): Draft {
  const open = (put.openPremium ?? 0) + (call.openPremium ?? 0);
  const mark = (put.markPremium ?? 0) + (call.markPremium ?? 0);
  const contracts = put.contracts;
  const width = Math.max(
    Math.abs((put.shortStrike ?? 0) - (put.longStrike ?? 0)),
    Math.abs((call.shortStrike ?? 0) - (call.longStrike ?? 0))
  );
  return {
    ticker: put.ticker,
    strategy: "Iron Condor",
    label: "Iron Condor",
    expiry: put.expiry,
    contracts,
    legs: [...put.legs, ...call.legs],
    shortStrike: put.shortStrike,
    longStrike: put.longStrike,
    callShortStrike: call.shortStrike,
    callLongStrike: call.longStrike,
    debit: false,
    openPremium: open,
    markPremium: mark,
    maxProfit: open * 100 * contracts,
    maxLoss: (width - open) * 100 * contracts,
  };
}

/**
 * Groups an account's option legs into strategies using the journal's own names.
 * Legs pair only when they share underlying, expiry, side, and contract count, so
 * calendars and uneven spreads stay as single legs instead of being guessed at.
 */
export function buildStructures(account: BrokerAccount, now = new Date()): BrokerStructure[] {
  const shares = new Map<string, number>();
  for (const p of account.positions) {
    if (STOCK_LIKE.has(p.kind)) shares.set(p.symbol, (shares.get(p.symbol) ?? 0) + p.units);
  }

  const groups = new Map<string, OptionLeg[]>();
  for (const p of account.positions) {
    if (!isOptionLeg(p)) continue;
    const key = `${p.symbol}|${p.expiration}|${p.optionType}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }

  const verticals: Draft[] = [];
  const singles: Draft[] = [];

  for (const legs of groups.values()) {
    const shorts = legs.filter((leg) => leg.units < 0).sort((a, b) => a.strike - b.strike);
    const longs = legs.filter((leg) => leg.units > 0);
    const used = new Set<OptionLeg>();

    for (const short of shorts) {
      const n = Math.abs(short.units);
      const nearest = longs
        .filter((leg) => !used.has(leg) && leg.units === n && leg.strike !== short.strike)
        .sort((a, b) => Math.abs(a.strike - short.strike) - Math.abs(b.strike - short.strike))[0];
      const strategy = nearest ? verticalStrategy(short.optionType, short.strike, nearest.strike) : null;
      if (nearest && strategy) {
        used.add(nearest);
        verticals.push(verticalDraft(short, nearest, strategy));
      } else {
        singles.push(singleDraft(short, shares));
      }
    }
    for (const long of longs) if (!used.has(long)) singles.push(singleDraft(long, shares));
  }

  // Put credit spread + call credit spread, same expiry and size, short put below short call.
  const merged: Draft[] = [];
  const consumed = new Set<Draft>();
  const puts = verticals.filter((d) => d.strategy === "Put Credit Spread");
  const calls = verticals.filter((d) => d.strategy === "Call Credit Spread");
  for (const put of puts) {
    const call = calls.find(
      (c) =>
        !consumed.has(c) &&
        c.ticker === put.ticker &&
        c.expiry === put.expiry &&
        c.contracts === put.contracts &&
        (put.shortStrike ?? 0) < (c.shortStrike ?? 0)
    );
    if (!call) continue;
    consumed.add(put);
    consumed.add(call);
    merged.push(condorDraft(put, call));
  }

  return [...verticals.filter((d) => !consumed.has(d)), ...merged, ...singles]
    .map((draft) => finish(account, draft, now))
    .sort((a, b) => a.expiry.localeCompare(b.expiry) || a.ticker.localeCompare(b.ticker));
}

/** Stocks, ETFs, funds, bonds, and crypto, largest first. */
export function stockLines(account: BrokerAccount): BrokerPosition[] {
  return account.positions
    .filter((p) => p.kind !== "option")
    .sort((a, b) => (b.marketValue ?? 0) - (a.marketValue ?? 0));
}

/**
 * The open journal trade that already records this structure, if any.
 *
 * Usually one trade records the whole structure. When it was entered as split fills (say 1 + 1 contracts
 * for a 2-contract position), the fills together count as the match, as long as they add up to the
 * broker's contract count. The earliest fill is returned as the representative trade.
 */
export function journalMatch(structure: BrokerStructure, trades: Trade[]): Trade | null {
  if (!structure.strategy) return null;
  const candidate = {
    ticker: structure.ticker,
    strategy: structure.strategy,
    contracts: structure.contracts,
    expiry: structure.expiry,
    shortStrike: structure.shortStrike,
    longStrike: structure.longStrike,
    callShortStrike: structure.callShortStrike,
    callLongStrike: structure.callLongStrike,
  };
  const open = trades.filter((trade) => trade.status === "open");
  const exact = open.find((trade) => sameTradeStructure(trade, candidate));
  if (exact) return exact;

  // Same structure at any size: split fills that add up to the broker's contracts.
  const fills = open
    .filter((trade) => sameTradeStructure(trade, { ...candidate, contracts: trade.contracts }))
    .sort((a, b) => a.openDate.localeCompare(b.openDate) || a.id.localeCompare(b.id));
  const total = fills.reduce((sum, trade) => sum + trade.contracts, 0);
  return fills.length > 1 && total === structure.contracts ? fills[0] : null;
}

const num = (n: number | null) => (n == null ? "" : String(n));

/** Prefill for the Log trade form, in the journal's strike conventions. */
export function draftFromStructure(structure: BrokerStructure, account: BrokerAccount): AiTradeDraft {
  return {
    ticker: structure.ticker,
    strategy: structure.strategy,
    notes: `Imported from ${account.broker} ${account.masked}`.trim(),
    form: {
      expiry: structure.expiry,
      contracts: String(structure.contracts),
      shortStrike: num(structure.shortStrike),
      longStrike: num(structure.longStrike),
      callShort: num(structure.callShortStrike),
      callLong: num(structure.callLongStrike),
      premiumOpen: structure.openPremium == null ? "" : structure.openPremium.toFixed(2),
    },
  };
}

const STRATEGY_ABBR: Record<string, string> = {
  "Put Credit Spread": "PCS",
  "Call Credit Spread": "CCS",
  "Put Debit Spread": "PDS",
  "Call Debit Spread": "CDS",
  "Iron Condor": "IC",
  "Cash-Secured Put": "CSP",
  "Covered Call": "CC",
  "Long Call": "LC",
  "Long Put": "LP",
  "Short Call": "SC",
};

/** "PCS", "IC", "CSP"... the short names traders use for a structure. Unknown labels pass through. */
export function strategyAbbr(label: string): string {
  return STRATEGY_ABBR[label] ?? label;
}

/** Compact strike text, e.g. "560/550P", "460P", "50/45P 60/65C". */
export function strikesLabel(s: BrokerStructure): string {
  const side = (right: "P" | "C", a: number | null, b: number | null) =>
    a == null ? "" : b == null ? `${a}${right}` : `${a}/${b}${right}`;
  if (s.strategy === "Iron Condor") {
    return `${side("P", s.shortStrike, s.longStrike)} ${side("C", s.callShortStrike, s.callLongStrike)}`;
  }
  const right = s.legs[0]?.optionType === "CALL" ? "C" : "P";
  return side(right, s.shortStrike, s.longStrike);
}
