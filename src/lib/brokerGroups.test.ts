import { describe, expect, it } from "vitest";
import type { Trade } from "@/types/trade";
import type { BrokerAccount, BrokerPosition } from "@/lib/brokerPortfolio";
import {
  buildHoldings,
  expiryBuckets,
  exposureByAccount,
  filterHoldings,
  groupByAccount,
  groupByExpiry,
  groupByTicker,
  isCashLike,
} from "@/lib/brokerGroups";

const NOW = new Date("2026-12-01T12:00:00");

function option(
  symbol: string,
  expiration: string,
  optionType: "CALL" | "PUT",
  strike: number,
  units: number,
  costBasis = 2,
  price = 1
): BrokerPosition {
  return {
    kind: "option",
    symbol,
    description: null,
    optionType,
    strike,
    expiration,
    units,
    price,
    costBasis,
    marketValue: units * price * 100,
    pnl: (price - costBasis) * units * 100,
    currency: "USD",
  };
}

function stock(symbol: string, units: number, price: number, costBasis: number, kind = "stock", description: string | null = null): BrokerPosition {
  return {
    kind,
    symbol,
    description,
    optionType: null,
    strike: null,
    expiration: null,
    units,
    price,
    costBasis,
    marketValue: units * price,
    pnl: (price - costBasis) * units,
    currency: "USD",
  };
}

function account(id: string, broker: string, masked: string, netValue: number, positions: BrokerPosition[]): BrokerAccount {
  return { id, broker, name: "Individual", masked, type: "", netValue, currency: "USD", lastSync: null, positions, skipped: false };
}

function trade(overrides: Partial<Trade> = {}): Trade {
  return {
    id: "t1",
    ticker: "AMZN",
    strategy: "Put Credit Spread",
    contracts: 1,
    expiry: "2026-12-04",
    openDate: "2026-11-20",
    shortStrike: 250,
    longStrike: 230,
    callShortStrike: null,
    callLongStrike: null,
    stockPriceOpen: 0,
    iv: 0,
    delta: 0,
    sigma: 0,
    theta: 0,
    premiumOpen: 1.9,
    status: "open",
    closeDate: null,
    stockPriceClose: null,
    premiumClose: null,
    notes: "",
    createdAt: "",
    updatedAt: "",
    ...overrides,
  };
}

const fidelity = account("f", "Fidelity", "****6748", 19_000, [stock("VZ", 10.158, 47.25, 50.21)]);
const robinhood = account("r", "Robinhood", "****8760", 9_000, [
  stock("VZ", 70, 46.81, 43.43),
  stock("GOOGL", 4.505, 295, 270),
  option("GOOG", "2026-12-18", "PUT", 265, -1, 2.2, 0.5),
  option("GOOG", "2026-12-18", "PUT", 245, 1, 0.8, 0.2),
  option("AMZN", "2026-12-04", "PUT", 250, -1, 1.9, 0.6),
  option("AMZN", "2026-12-04", "PUT", 230, 1, 0.5, 0.2),
]);

describe("groupByTicker", () => {
  const groups = groupByTicker(buildHoldings([fidelity, robinhood], [], NOW));
  const vz = groups.find((g) => g.ticker === "VZ")!;

  it("combines one ticker across accounts with units-weighted average cost", () => {
    expect(vz.accountCount).toBe(2);
    expect(vz.holdings).toHaveLength(2);
    expect(vz.shares).toBeCloseTo(80.158, 3);
    const expected = (10.158 * 50.21 + 70 * 43.43) / 80.158;
    expect(vz.avgCost).toBeCloseTo(expected, 6);
    expect(vz.value).toBeCloseTo(10.158 * 47.25 + 70 * 46.81, 6);
  });

  it("keeps shares and option structures of one ticker apart but in the same row", () => {
    const goog = groups.find((g) => g.ticker === "GOOGL")!;
    expect(goog.stocks).toHaveLength(1);
    expect(goog.structures).toHaveLength(0);
    const googOptions = groups.find((g) => g.ticker === "GOOG")!;
    expect(googOptions.structures).toHaveLength(1);
  });

  it("puts rows that need attention first, soonest expiry first", () => {
    expect(groups[0].ticker).toBe("AMZN");
    expect(groups[0].attention).toBe(true);
    expect(groups.find((g) => g.ticker === "VZ")!.attention).toBe(false);
  });

  it("marks a ticker as journaled only when every structure is in the journal", () => {
    const journaled = groupByTicker(buildHoldings([robinhood], [trade()], NOW));
    expect(journaled.find((g) => g.ticker === "AMZN")!.journaled).toBe(true);
    expect(journaled.find((g) => g.ticker === "GOOG")!.journaled).toBe(false);
  });
});

describe("filterHoldings", () => {
  const holdings = buildHoldings([fidelity, robinhood], [trade()], NOW);

  it("filters by kind, attention and journal status", () => {
    expect(filterHoldings(holdings, "options")).toHaveLength(2);
    expect(filterHoldings(holdings, "stocks")).toHaveLength(3);
    expect(filterHoldings(holdings, "attention").map((h) => h.ticker)).toEqual(["AMZN"]);
    expect(filterHoldings(holdings, "unjournaled").map((h) => h.ticker)).toEqual(["GOOG"]);
  });
});

describe("groupByAccount and groupByExpiry", () => {
  const holdings = buildHoldings([fidelity, robinhood], [], NOW);

  it("lists accounts largest first and can include empty ones", () => {
    const empty = account("e", "Robinhood", "****0000", 5, []);
    const groups = groupByAccount(holdings, [robinhood, fidelity, empty], true);
    expect(groups.map((g) => g.account.id)).toEqual(["f", "r", "e"]);
    expect(groupByAccount(holdings, [robinhood, fidelity, empty], false)).toHaveLength(2);
  });

  it("groups option structures by expiry, soonest first", () => {
    const groups = groupByExpiry(holdings);
    expect(groups.map((g) => g.expiry)).toEqual(["2026-12-04", "2026-12-18"]);
    expect(groups[0].dte).toBe(3);
  });
});

describe("side panel summaries", () => {
  it("rolls expiries beyond the limit into Later", () => {
    const legs = ["2026-12-04", "2026-12-11", "2026-12-18", "2026-12-31"].flatMap((expiry, index) => [
      option("S" + index, expiry, "PUT", 100, -1),
      option("S" + index, expiry, "PUT", 90, 1),
    ]);
    const groups = groupByExpiry(buildHoldings([account("a", "Robinhood", "****1", 1000, legs)], [], NOW));
    const buckets = expiryBuckets(groups, 3);
    expect(buckets.map((b) => b.count)).toEqual([1, 1, 1, 1]);
    expect(buckets[3]).toMatchObject({ expiry: null, label: "Later" });
  });

  it("shows the two biggest accounts and combines the rest", () => {
    const accounts = [
      account("a", "Robinhood", "****4230", 60, []),
      account("b", "Fidelity", "****6748", 30, []),
      account("c", "Robinhood", "****8760", 6, []),
      account("d", "Robinhood", "****4079", 4, []),
    ];
    const segments = exposureByAccount(accounts);
    expect(segments.map((s) => s.label)).toEqual(["Robinhood ·4230", "Fidelity ·6748", "Robinhood ·8760 and others"]);
    expect(segments.reduce((total, s) => total + s.share, 0)).toBeCloseTo(1, 6);
    expect(segments[2].share).toBeCloseTo(0.1, 6);
  });
});

describe("isCashLike", () => {
  it("recognizes sweep funds", () => {
    expect(isCashLike(stock("SPAXX", 6058, 1, 1, "mutualfund"))).toBe(true);
    expect(isCashLike(stock("XYZ", 1, 1, 1, "mutualfund", "Government Money Market Fund"))).toBe(true);
    expect(isCashLike(stock("AAPL", 1, 1, 1))).toBe(false);
  });
});
