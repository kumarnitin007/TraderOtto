import type { Trade } from "@/types/trade";
import {
  buildStructures,
  journalMatch,
  stockLines,
  type BrokerAccount,
  type BrokerPosition,
  type BrokerStructure,
} from "@/lib/brokerPortfolio";

// ---------------------------------------------------------------------------
// Holdings: one flat list of everything the brokers hold (option structures and non-option positions).
// ---------------------------------------------------------------------------

type HoldingBase = {
  id: string;
  /** Underlying symbol for options, the symbol itself for everything else. */
  ticker: string;
  account: BrokerAccount;
  /** Market value now. Negative for options you sold (what it would cost to close). */
  value: number;
  pnl: number;
  /** Starred here, or (for a journaled option trade) marked Tracked on Positions. */
  starred: boolean;
};

export type StructureHolding = HoldingBase & {
  kind: "structure";
  structure: BrokerStructure;
  /** The open journal trade that already records this structure, if any. */
  match: Trade | null;
};

export type StockHolding = HoldingBase & {
  kind: "stock";
  position: BrokerPosition;
  /** A money-market or sweep fund rather than something you trade. */
  cash: boolean;
};

export type Holding = StructureHolding | StockHolding;

export type HoldingScope = "all" | "options" | "stocks" | "attention" | "unjournaled" | "tracked";

const CASH_SYMBOLS = new Set(["SPAXX", "FDRXX", "FZFXX", "FCASH", "VMFXX", "SWVXX", "SPRXX", "FDLXX", "QACDS"]);
const SHARE_KINDS = new Set(["stock", "etf", "adr", "reit", "cef"]);

export function isCashLike(position: BrokerPosition): boolean {
  return (
    CASH_SYMBOLS.has(position.symbol.toUpperCase()) ||
    position.kind === "cash" ||
    /money market|cash sweep|core position/i.test(position.description ?? "")
  );
}

/** Expiring within a week, already expired, or already losing half of its max loss. */
export function needsAttention(s: BrokerStructure): boolean {
  return s.dte <= 7 || (s.maxLoss != null && s.pnl <= -0.5 * s.maxLoss);
}

/** "Robinhood ·4230" */
export function accountLabel(account: Pick<BrokerAccount, "broker" | "masked">): string {
  return `${account.broker} ${account.masked.replace("****", "·")}`.trim();
}

export function buildHoldings(
  accounts: BrokerAccount[],
  trades: Trade[],
  now = new Date(),
  stars: ReadonlySet<string> = new Set()
): Holding[] {
  const holdings: Holding[] = [];
  for (const account of accounts) {
    for (const structure of buildStructures(account, now)) {
      const match = journalMatch(structure, trades);
      holdings.push({
        kind: "structure",
        id: structure.id,
        ticker: structure.ticker,
        account,
        structure,
        match,
        value: structure.marketValue,
        pnl: structure.pnl,
        starred: stars.has(structure.id) || match?.tracked === true,
      });
    }
    for (const position of stockLines(account)) {
      const id = `${account.id}|${position.symbol}`;
      holdings.push({
        kind: "stock",
        id,
        ticker: position.symbol,
        account,
        position,
        cash: isCashLike(position),
        value: position.marketValue ?? 0,
        pnl: position.pnl ?? 0,
        starred: stars.has(id),
      });
    }
  }
  return holdings;
}

export function isUnjournaled(h: Holding): h is StructureHolding {
  return h.kind === "structure" && !h.match && h.structure.strategy != null;
}

export function filterHoldings(holdings: Holding[], scope: HoldingScope): Holding[] {
  switch (scope) {
    case "options":
      return holdings.filter((h) => h.kind === "structure");
    case "stocks":
      return holdings.filter((h) => h.kind === "stock");
    case "attention":
      return holdings.filter((h) => h.kind === "structure" && needsAttention(h.structure));
    case "unjournaled":
      return holdings.filter(isUnjournaled);
    case "tracked":
      return holdings.filter((h) => h.starred);
    default:
      return holdings;
  }
}

const sum = (values: number[]) => values.reduce((total, v) => total + v, 0);

// ---------------------------------------------------------------------------
// By ticker: every holding of one symbol, across accounts, combined into one row.
// ---------------------------------------------------------------------------

export type TickerGroup = {
  ticker: string;
  description: string | null;
  holdings: Holding[];
  /** Option structures, soonest expiry first. */
  structures: StructureHolding[];
  stocks: StockHolding[];
  accountCount: number;
  /** Units held across every account (excluding cash funds). */
  shares: number;
  cash: boolean;
  /** Units-weighted average cost per share across accounts. */
  avgCost: number | null;
  value: number;
  pnl: number;
  /** Has option structures and every one of them is already in the journal. */
  journaled: boolean;
  /** At least one holding of this ticker is starred. */
  starred: boolean;
  attention: boolean;
  /** Fewest days to expiry among structures that need attention (Infinity when none). */
  attentionDte: number;
};

export function groupByTicker(holdings: Holding[]): TickerGroup[] {
  const byTicker = new Map<string, Holding[]>();
  for (const holding of holdings) {
    byTicker.set(holding.ticker, [...(byTicker.get(holding.ticker) ?? []), holding]);
  }

  const groups = [...byTicker.entries()].map(([ticker, list]): TickerGroup => {
    const structures = list
      .filter((h): h is StructureHolding => h.kind === "structure")
      .sort((a, b) => a.structure.expiry.localeCompare(b.structure.expiry));
    const stocks = list.filter((h): h is StockHolding => h.kind === "stock");
    const held = stocks.filter((h) => !h.cash);

    const withCost = held.filter((h) => h.position.costBasis != null && h.position.units > 0);
    const costUnits = sum(withCost.map((h) => h.position.units));
    const avgCost =
      costUnits > 0 ? sum(withCost.map((h) => h.position.units * (h.position.costBasis ?? 0))) / costUnits : null;

    const urgent = structures.filter((h) => needsAttention(h.structure));
    const strategies = structures.filter((h) => h.structure.strategy != null);

    return {
      ticker,
      description: stocks[0]?.position.description ?? null,
      holdings: list,
      structures,
      stocks,
      accountCount: new Set(list.map((h) => h.account.id)).size,
      shares: sum(held.map((h) => h.position.units)),
      cash: stocks.length > 0 && stocks.every((h) => h.cash) && structures.length === 0,
      avgCost,
      value: sum(list.map((h) => h.value)),
      pnl: sum(list.map((h) => h.pnl)),
      journaled: strategies.length > 0 && strategies.every((h) => h.match),
      starred: list.some((h) => h.starred),
      attention: urgent.length > 0,
      attentionDte: urgent.length ? Math.min(...urgent.map((h) => h.structure.dte)) : Infinity,
    };
  });

  const size = (g: TickerGroup) => Math.max(...g.holdings.map((h) => Math.abs(h.value)));
  return groups.sort(
    (a, b) =>
      Number(b.attention) - Number(a.attention) ||
      a.attentionDte - b.attentionDte ||
      size(b) - size(a) ||
      a.ticker.localeCompare(b.ticker)
  );
}

// ---------------------------------------------------------------------------
// Sorting
// ---------------------------------------------------------------------------

export type BrokerSort = "attention" | "ticker" | "amount" | "worst" | "best" | "expiry";

export const BROKER_SORTS: { id: BrokerSort; label: string; hint: string }[] = [
  { id: "attention", label: "Attention first", hint: "Expiring soon or losing, then largest" },
  { id: "ticker", label: "Ticker A–Z", hint: "Alphabetical" },
  { id: "amount", label: "Amount", hint: "Largest value first" },
  { id: "worst", label: "Gain/loss, worst first", hint: "Biggest losers on top" },
  { id: "best", label: "Gain/loss, best first", hint: "Biggest winners on top" },
  { id: "expiry", label: "Expiry", hint: "Soonest expiry first, shares last" },
];

export function normalizeBrokerSort(value: unknown): BrokerSort {
  return BROKER_SORTS.some((option) => option.id === value) ? (value as BrokerSort) : "attention";
}

const nextExpiryDte = (g: TickerGroup) => (g.structures.length ? g.structures[0].structure.dte : Infinity);

/** Orders combined ticker rows. "Attention first" is the order `groupByTicker` already returns. */
export function sortTickerGroups(groups: TickerGroup[], sort: BrokerSort): TickerGroup[] {
  if (sort === "attention") return groups;
  const byTicker = (a: TickerGroup, b: TickerGroup) => a.ticker.localeCompare(b.ticker);
  return [...groups].sort((a, b) => {
    switch (sort) {
      case "ticker":
        return byTicker(a, b);
      case "amount":
        return Math.abs(b.value) - Math.abs(a.value) || byTicker(a, b);
      case "worst":
        return a.pnl - b.pnl || byTicker(a, b);
      case "best":
        return b.pnl - a.pnl || byTicker(a, b);
      default:
        return nextExpiryDte(a) - nextExpiryDte(b) || byTicker(a, b);
    }
  });
}

/** Orders single holdings the same way (used inside By account and By expiry). */
export function sortHoldings<T extends Holding>(holdings: T[], sort: BrokerSort): T[] {
  if (sort === "attention") return holdings;
  const dte = (h: Holding) => (h.kind === "structure" ? h.structure.dte : Infinity);
  const byTicker = (a: Holding, b: Holding) => a.ticker.localeCompare(b.ticker);
  return [...holdings].sort((a, b) => {
    switch (sort) {
      case "ticker":
        return byTicker(a, b);
      case "amount":
        return Math.abs(b.value) - Math.abs(a.value) || byTicker(a, b);
      case "worst":
        return a.pnl - b.pnl || byTicker(a, b);
      case "best":
        return b.pnl - a.pnl || byTicker(a, b);
      default:
        return dte(a) - dte(b) || byTicker(a, b);
    }
  });
}

// ---------------------------------------------------------------------------
// By account and by expiry
// ---------------------------------------------------------------------------

export type AccountGroup = {
  account: BrokerAccount;
  holdings: Holding[];
  structures: StructureHolding[];
  stocks: StockHolding[];
  /** Value of the listed holdings; the account's net value (which includes cash) is on `account`. */
  value: number;
  pnl: number;
};

export function groupByAccount(holdings: Holding[], accounts: BrokerAccount[], includeEmpty: boolean): AccountGroup[] {
  return accounts
    .map((account): AccountGroup => {
      const list = holdings.filter((h) => h.account.id === account.id);
      return {
        account,
        holdings: list,
        structures: list.filter((h): h is StructureHolding => h.kind === "structure"),
        stocks: list.filter((h): h is StockHolding => h.kind === "stock"),
        value: sum(list.map((h) => h.value)),
        pnl: sum(list.map((h) => h.pnl)),
      };
    })
    .filter((group) => includeEmpty || group.holdings.length > 0)
    .sort((a, b) => b.account.netValue - a.account.netValue);
}

export type ExpiryGroup = {
  expiry: string;
  dte: number;
  structures: StructureHolding[];
  value: number;
  pnl: number;
};

export function groupByExpiry(holdings: Holding[]): ExpiryGroup[] {
  const byExpiry = new Map<string, StructureHolding[]>();
  for (const holding of holdings) {
    if (holding.kind !== "structure") continue;
    byExpiry.set(holding.structure.expiry, [...(byExpiry.get(holding.structure.expiry) ?? []), holding]);
  }
  return [...byExpiry.entries()]
    .map(([expiry, structures]): ExpiryGroup => ({
      expiry,
      dte: structures[0].structure.dte,
      structures: structures.sort((a, b) => a.ticker.localeCompare(b.ticker)),
      value: sum(structures.map((h) => h.value)),
      pnl: sum(structures.map((h) => h.pnl)),
    }))
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
}

// ---------------------------------------------------------------------------
// Side panel summaries
// ---------------------------------------------------------------------------

export type ExpiryBucket = { expiry: string | null; label: string | null; count: number; dte: number };

/** The soonest `max` expiries with their trade counts, plus one "Later" bucket for the rest. */
export function expiryBuckets(groups: ExpiryGroup[], max = 5): ExpiryBucket[] {
  const head = groups.slice(0, max).map((g) => ({
    expiry: g.expiry,
    label: null,
    count: g.structures.length,
    dte: g.dte,
  }));
  const rest = groups.slice(max);
  return rest.length
    ? [...head, { expiry: null, label: "Later", count: sum(rest.map((g) => g.structures.length)), dte: rest[0].dte }]
    : head;
}

export type ExposureSegment = { label: string; value: number; share: number };

/** Net value by account: the two largest, then everything else combined. */
export function exposureByAccount(
  accounts: BrokerAccount[],
  label: (account: BrokerAccount) => string = accountLabel
): ExposureSegment[] {
  const sorted = accounts.filter((a) => a.netValue > 0).sort((a, b) => b.netValue - a.netValue);
  const total = sum(sorted.map((a) => a.netValue));
  if (total <= 0) return [];
  const top = sorted.slice(0, 2).map((a) => ({ label: label(a), value: a.netValue, share: a.netValue / total }));
  const rest = sorted.slice(2);
  if (!rest.length) return top;
  const restValue = sum(rest.map((a) => a.netValue));
  return [
    ...top,
    {
      label: rest.length === 1 ? label(rest[0]) : `${label(rest[0])} and others`,
      value: restValue,
      share: restValue / total,
    },
  ];
}
