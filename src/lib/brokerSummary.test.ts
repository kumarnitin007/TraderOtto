import { describe, expect, it } from "vitest";
import { brokerBook, withLiveSharePrices } from "@/lib/brokerSummary";
import { openPositionsPrompt } from "@/lib/positionsPrompt";
import type { BrokerAccount, BrokerPosition } from "@/lib/brokerPortfolio";
import type { Trade } from "@/types/trade";

function leg(over: Partial<BrokerPosition>): BrokerPosition {
  return {
    kind: "option",
    symbol: "SPY",
    description: null,
    optionType: "PUT",
    strike: 600,
    expiration: "2099-12-18",
    units: -2,
    price: 0.5,
    costBasis: 1.2,
    marketValue: -100,
    pnl: 140,
    currency: "USD",
    ...over,
  };
}

function stock(symbol: string, units: number, price: number, costBasis: number, kind = "stock"): BrokerPosition {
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
    pnl: units * (price - costBasis),
    currency: "USD",
  };
}

function account(id: string, positions: BrokerPosition[]): BrokerAccount {
  return {
    id,
    broker: "ROBINHOOD",
    name: `Secret Name ${id}`,
    masked: "9999",
    type: "margin",
    netValue: 0,
    currency: "USD",
    lastSync: null,
    positions,
    skipped: false,
  };
}

const spread = [
  leg({ strike: 600, units: -2, price: 0.5, costBasis: 1.2 }),
  leg({ strike: 595, units: 2, price: 0.2, costBasis: 0.3 }),
];

describe("brokerBook", () => {
  it("turns broker option structures into open trades with broker marks", () => {
    const book = brokerBook([account("a1", spread)], []);
    expect(book.trades).toHaveLength(1);
    const trade = book.trades[0];
    expect(trade).toMatchObject({
      ticker: "SPY",
      strategy: "Put Credit Spread",
      contracts: 2,
      shortStrike: 600,
      longStrike: 595,
      status: "open",
    });
    // Not in the journal, so the open date is unknown rather than made up.
    expect(trade.openDate).toBe("");
    expect(book.marks[trade.id]?.mark).toBeCloseTo(0.3, 5);
    expect(book.extras.accountOf?.[trade.id]).toBe("A1");
  });

  it("takes the open date from a matching journal trade but the numbers from the broker", () => {
    const first = brokerBook([account("a1", spread)], []).trades[0];
    const journal: Trade = { ...first, id: "journal-1", openDate: "2026-11-20", premiumOpen: first.premiumOpen };
    const book = brokerBook([account("a1", spread)], [journal]);
    expect(book.trades[0].openDate).toBe("2026-11-20");
    expect(book.trades[0].id).not.toBe("journal-1");
  });

  it("lists shares with account labels and leaves out cash funds", () => {
    const book = brokerBook(
      [account("a1", [stock("NVDA", 100, 180, 120)]), account("a2", [stock("SPAXX", 5000, 1, 1, "stock"), stock("NVDA", 50, 180, 150)])],
      []
    );
    expect(book.extras.shares?.map((s) => [s.ticker, s.account, s.qty])).toEqual([
      ["NVDA", "A1", 100],
      ["NVDA", "A2", 50],
    ]);
    expect(book.tickers).toEqual(["NVDA"]);
  });

  it("describes option positions that can't be journal strategies", () => {
    const naked = [leg({ optionType: "CALL", strike: 700, units: -1 })];
    const book = brokerBook([account("a1", naked)], []);
    expect(book.trades).toHaveLength(0);
    expect(book.extras.other?.[0]).toContain("SPY");
  });

  it("swaps in live share prices without touching the trades", () => {
    const book = brokerBook([account("a1", [stock("NVDA", 100, 180, 120)])], []);
    const live = withLiveSharePrices(book, { NVDA: { price: 190, dir: 0 } });
    expect(live.extras.shares?.[0].price).toBe(190);
    expect(live.trades).toBe(book.trades);
    expect(withLiveSharePrices(book, {}).extras.shares?.[0].price).toBe(180);
  });
});

describe("openPositionsPrompt with broker data", () => {
  it("adds account labels and share holdings, and never the account name or number", () => {
    const book = brokerBook(
      [account("a1", [...spread, stock("NVDA", 100, 180, 120)])],
      []
    );
    const prompt = openPositionsPrompt(book.trades, {}, book.marks, {}, {}, book.extras);
    expect(prompt).toContain("pulled from my brokerage accounts");
    expect(prompt).toMatch(/vwap,acct\n/);
    expect(prompt).toContain("tkr,acct,qty,price,avg_cost");
    expect(prompt).toContain("NVDA,A1,100,180,120");
    expect(prompt).not.toContain("Secret Name");
    expect(prompt).not.toContain("9999");
  });

  it("is unchanged when no broker data is given", () => {
    const book = brokerBook([account("a1", spread)], []);
    const prompt = openPositionsPrompt(book.trades, {}, book.marks);
    expect(prompt).not.toContain("acct");
    expect(prompt).not.toContain("Shares held");
  });
});
