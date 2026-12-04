import { describe, expect, it } from "vitest";
import type { BrokerAccount, BrokerPortfolio, BrokerPosition } from "@/lib/brokerPortfolio";
import { strategyAbbr } from "@/lib/brokerPortfolio";
import { applyLivePrices, priceDiffers, quotableSymbols } from "@/lib/brokerPrices";
import { SYNC_MIN_INTERVAL_MS, formatCountdown, nextSyncAtMs } from "@/lib/brokerSync";
import {
  buildHoldings,
  groupByTicker,
  normalizeBrokerSort,
  sortHoldings,
  sortTickerGroups,
} from "@/lib/brokerGroups";

const NOW = new Date("2026-12-01T12:00:00");

function stock(symbol: string, units: number, price: number, costBasis: number | null, kind = "stock"): BrokerPosition {
  return {
    kind,
    symbol,
    description: null,
    optionType: null,
    strike: null,
    expiration: null,
    units,
    price,
    costBasis,
    marketValue: units * price,
    pnl: costBasis == null ? null : (price - costBasis) * units,
    currency: "USD",
  };
}

function option(symbol: string, expiration: string, strike: number, units: number, price = 1, costBasis = 2): BrokerPosition {
  return {
    kind: "option",
    symbol,
    description: null,
    optionType: "PUT",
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

function account(netValue: number, positions: BrokerPosition[]): BrokerAccount {
  return {
    id: "a1",
    broker: "Robinhood",
    name: "Individual",
    masked: "****1111",
    type: "",
    netValue,
    currency: "USD",
    lastSync: null,
    positions,
    skipped: false,
  };
}

describe("applyLivePrices", () => {
  const base = account(11_000, [stock("AAPL", 10, 100, 80), option("AAPL", "2026-12-18", 90, -1), stock("SPAXX", 500, 1, 1, "stock")]);

  it("leaves positions exactly as synced until quotes have had a chance to arrive", () => {
    expect(applyLivePrices([base], {}, false, "2026-12-01T15:00:00Z")).toEqual([base]);
  });

  it("reprices shares from the quote, keeps average cost, and moves net value by the difference", () => {
    const [priced] = applyLivePrices([base], { AAPL: { price: 110, ts: "2026-12-01T16:00:00Z" } }, true, "2026-12-01T15:00:00Z");
    const shares = priced.positions[0];
    expect(shares.price).toBe(110);
    expect(shares.marketValue).toBe(1100);
    expect(shares.pnl).toBe(300);
    expect(shares.priceSource).toBe("alpaca");
    expect(shares.brokerPrice).toBe(100);
    expect(shares.priceStale).toBe(false);
    expect(priced.netValue).toBe(11_100);
  });

  it("never touches option marks", () => {
    const [priced] = applyLivePrices([base], { AAPL: { price: 110 } }, true, null);
    expect(priced.positions[1]).toEqual(base.positions[1]);
  });

  it("marks a share stale when there is no quote, and keeps the broker price", () => {
    const [priced] = applyLivePrices([base], {}, true, "2026-12-01T15:00:00Z");
    expect(priced.positions[0]).toMatchObject({ price: 100, priceSource: "broker", priceStale: true });
    expect(priced.netValue).toBe(11_000);
  });

  it("carries the server's stale flag through", () => {
    const [priced] = applyLivePrices([base], { AAPL: { price: 105, stale: true } }, true, null);
    expect(priced.positions[0].priceStale).toBe(true);
  });

  it("keeps the broker's gain/loss when it reported no cost basis", () => {
    const noCost = account(1000, [stock("XYZ", 10, 100, null)]);
    const [priced] = applyLivePrices([noCost], { XYZ: { price: 120 } }, true, null);
    expect(priced.positions[0].pnl).toBeNull();
    expect(priced.positions[0].marketValue).toBe(1200);
  });

  it("flows into the holdings that the screen sums", () => {
    const [priced] = applyLivePrices([base], { AAPL: { price: 110 } }, true, null);
    const holdings = buildHoldings([priced], [], NOW);
    const aapl = groupByTicker(holdings).find((g) => g.ticker === "AAPL");
    expect(aapl?.stocks[0].value).toBe(1100);
  });
});

describe("quotableSymbols and priceDiffers", () => {
  it("lists listed shares only", () => {
    const a = account(0, [stock("AAPL", 1, 1, 1), stock("VOO", 1, 1, 1, "etf"), stock("FXAIX", 1, 1, 1, "mutualfund"), option("AAPL", "2026-12-18", 90, -1)]);
    expect(quotableSymbols([a])).toEqual(["AAPL", "VOO"]);
  });

  it("only calls out differences beyond rounding", () => {
    const [near] = applyLivePrices([account(0, [stock("AAPL", 1, 100, 1)])], { AAPL: { price: 100.2 } }, true, null);
    const [far] = applyLivePrices([account(0, [stock("AAPL", 1, 100, 1)])], { AAPL: { price: 103 } }, true, null);
    expect(priceDiffers(near.positions[0])).toBe(false);
    expect(priceDiffers(far.positions[0])).toBe(true);
  });
});

describe("sync timing", () => {
  const fetchedAt = "2026-12-01T15:00:00.000Z";

  it("allows the next pull ten minutes after the last one", () => {
    expect(nextSyncAtMs({ fetchedAt })).toBe(Date.parse(fetchedAt) + SYNC_MIN_INTERVAL_MS);
  });

  it("prefers the server's time, and a just-linked brokerage unlocks it", () => {
    const portfolio: Pick<BrokerPortfolio, "fetchedAt" | "nextSyncAt" | "syncUnlocked"> = {
      fetchedAt,
      nextSyncAt: "2026-12-01T15:03:00.000Z",
    };
    expect(nextSyncAtMs(portfolio)).toBe(Date.parse("2026-12-01T15:03:00.000Z"));
    expect(nextSyncAtMs({ ...portfolio, syncUnlocked: true })).toBe(0);
    expect(nextSyncAtMs(null)).toBe(0);
  });

  it("formats the countdown", () => {
    expect(formatCountdown(45_000)).toBe("45s");
    expect(formatCountdown(61_000)).toBe("1:01");
    expect(formatCountdown(599_100)).toBe("10:00");
  });
});

describe("sorting", () => {
  const holdings = () =>
    buildHoldings(
      [
        account(0, [
          stock("MSFT", 10, 300, 400), // value 3000, pnl -1000
          stock("AAPL", 10, 100, 80), // value 1000, pnl +200
          stock("TSLA", 1, 200, 150), // value 200, pnl +50
          option("NVDA", "2026-12-04", 90, -1, 1.5, 1), // expires in 3 days
        ]),
      ],
      [],
      NOW
    );

  const order = (sort: Parameters<typeof sortTickerGroups>[1]) =>
    sortTickerGroups(groupByTicker(holdings()), sort).map((g) => g.ticker);

  it("attention first puts the expiring option on top", () => {
    expect(order("attention")[0]).toBe("NVDA");
  });

  it("sorts by ticker, amount, worst and best", () => {
    expect(order("ticker")).toEqual(["AAPL", "MSFT", "NVDA", "TSLA"]);
    expect(order("amount")[0]).toBe("MSFT");
    expect(order("worst")[0]).toBe("MSFT");
    expect(order("best")[0]).toBe("AAPL");
  });

  it("sorts by expiry with shares last", () => {
    const sorted = order("expiry");
    expect(sorted[0]).toBe("NVDA");
    expect(sorted.slice(1).sort()).toEqual(["AAPL", "MSFT", "TSLA"]);
  });

  it("sorts single holdings the same way and falls back to attention for unknown values", () => {
    expect(sortHoldings(holdings(), "ticker").map((h) => h.ticker)).toEqual(["AAPL", "MSFT", "NVDA", "TSLA"]);
    expect(normalizeBrokerSort("nonsense")).toBe("attention");
    expect(normalizeBrokerSort("best")).toBe("best");
  });
});

describe("strategyAbbr", () => {
  it("uses the traders' short names and passes unknown labels through", () => {
    expect(strategyAbbr("Put Credit Spread")).toBe("PCS");
    expect(strategyAbbr("Iron Condor")).toBe("IC");
    expect(strategyAbbr("Something New")).toBe("Something New");
  });
});
