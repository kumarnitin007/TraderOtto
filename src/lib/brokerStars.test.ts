import { describe, expect, it } from "vitest";
import type { Trade } from "@/types/trade";
import type { BrokerAccount, BrokerPosition } from "@/lib/brokerPortfolio";
import { buildHoldings, filterHoldings, groupByTicker } from "@/lib/brokerGroups";
import { normalizeBrokerStars, toggleHoldingStars } from "@/lib/brokerStars";

const NOW = new Date("2026-12-01T12:00:00");

function put(strike: number, units: number): BrokerPosition {
  return {
    kind: "option",
    symbol: "AMZN",
    description: null,
    optionType: "PUT",
    strike,
    expiration: "2026-12-18",
    units,
    price: 1,
    costBasis: 2,
    marketValue: units * 100,
    pnl: -units * 100,
    currency: "USD",
  };
}

const shares: BrokerPosition = {
  kind: "stock",
  symbol: "VZ",
  description: null,
  optionType: null,
  strike: null,
  expiration: null,
  units: 10,
  price: 47,
  costBasis: 50,
  marketValue: 470,
  pnl: -30,
  currency: "USD",
};

const brokerAccount: BrokerAccount = {
  id: "a1",
  broker: "Robinhood",
  name: "Individual",
  masked: "****4230",
  type: "",
  netValue: 1000,
  currency: "USD",
  lastSync: null,
  positions: [put(250, -1), put(230, 1), shares],
  skipped: false,
};

function journaledTrade(tracked: boolean): Trade {
  return {
    id: "t1",
    ticker: "AMZN",
    strategy: "Put Credit Spread",
    contracts: 1,
    expiry: "2026-12-18",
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
    premiumOpen: 1,
    premiumClose: null,
    closeDate: null,
    closeReason: null,
    status: "open",
    notes: "",
    tracked,
  } as unknown as Trade;
}

describe("broker holding stars", () => {
  it("keeps only unique, non-empty string ids", () => {
    expect(normalizeBrokerStars(["a", "a", "", 3, "b"])).toEqual(["a", "b"]);
    expect(normalizeBrokerStars("nope")).toEqual([]);
  });

  it("stars a holding that isn't in the journal by its id", () => {
    const holdings = buildHoldings([brokerAccount], [], NOW);
    const stock = holdings.find((h) => h.kind === "stock")!;
    const change = toggleHoldingStars([stock], []);
    expect(change.stars).toEqual([stock.id]);
    expect(change.track).toEqual([]);

    const starred = buildHoldings([brokerAccount], [], NOW, new Set(change.stars));
    expect(starred.find((h) => h.id === stock.id)?.starred).toBe(true);
    expect(filterHoldings(starred, "tracked")).toHaveLength(1);
  });

  it("uses the journal trade's Tracked flag for a journaled option trade", () => {
    const holdings = buildHoldings([brokerAccount], [journaledTrade(false)], NOW);
    const spread = holdings.find((h) => h.kind === "structure")!;
    expect(toggleHoldingStars([spread], [])).toEqual({ stars: [], track: [{ id: "t1", tracked: true }] });

    const tracked = buildHoldings([brokerAccount], [journaledTrade(true)], NOW);
    const trackedSpread = tracked.find((h) => h.kind === "structure")!;
    expect(trackedSpread.starred).toBe(true);
    expect(toggleHoldingStars([trackedSpread], [])).toEqual({ stars: [], track: [{ id: "t1", tracked: false }] });
  });

  it("clears both a local star and the journal flag when unstarring", () => {
    const holdings = buildHoldings([brokerAccount], [journaledTrade(true)], NOW);
    const spread = holdings.find((h) => h.kind === "structure")!;
    const change = toggleHoldingStars([spread], [spread.id, "other"]);
    expect(change.stars).toEqual(["other"]);
    expect(change.track).toEqual([{ id: "t1", tracked: false }]);
  });

  it("stars everything on a ticker row unless it is already all starred", () => {
    const holdings = buildHoldings([brokerAccount], [], NOW);
    const amzn = groupByTicker(holdings).find((g) => g.ticker === "AMZN")!;
    expect(amzn.starred).toBe(false);

    const on = toggleHoldingStars(amzn.holdings, []);
    expect(on.stars).toEqual(amzn.holdings.map((h) => h.id));

    const after = groupByTicker(buildHoldings([brokerAccount], [], NOW, new Set(on.stars))).find((g) => g.ticker === "AMZN")!;
    expect(after.starred).toBe(true);
    expect(toggleHoldingStars(after.holdings, on.stars).stars).toEqual([]);
  });
});
