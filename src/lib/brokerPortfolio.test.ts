import { describe, expect, it } from "vitest";
import {
  buildStructures,
  draftFromStructure,
  journalMatch,
  stockLines,
  strikesLabel,
  type BrokerAccount,
  type BrokerPosition,
} from "@/lib/brokerPortfolio";
import type { Trade } from "@/types/trade";

const NOW = new Date(2026, 10, 30); // Nov 30, 2026

function option(
  symbol: string,
  expiration: string,
  optionType: "CALL" | "PUT",
  strike: number,
  units: number,
  costBasis: number,
  price: number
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

function stock(symbol: string, units: number, price: number, cost: number): BrokerPosition {
  return {
    kind: "stock",
    symbol,
    description: symbol,
    optionType: null,
    strike: null,
    expiration: null,
    units,
    price,
    costBasis: cost,
    marketValue: units * price,
    pnl: (price - cost) * units,
    currency: "USD",
  };
}

function account(positions: BrokerPosition[]): BrokerAccount {
  return {
    id: "acct-1",
    broker: "Robinhood",
    name: "Individual",
    masked: "****4230",
    type: "INDIVIDUAL",
    netValue: 50_000,
    currency: "USD",
    lastSync: null,
    positions,
    skipped: false,
  };
}

describe("buildStructures", () => {
  it("pairs a short and long put into a put credit spread with journal strike conventions", () => {
    const [spread] = buildStructures(
      account([
        option("MSFT", "2026-12-11", "PUT", 480, -1, 4.11, 9.4),
        option("MSFT", "2026-12-11", "PUT", 460, 1, 2.19, 4.05),
      ]),
      NOW
    );

    expect(spread.strategy).toBe("Put Credit Spread");
    expect(spread.shortStrike).toBe(480);
    expect(spread.longStrike).toBe(460);
    expect(spread.contracts).toBe(1);
    expect(spread.openPremium).toBeCloseTo(1.92);
    expect(spread.maxProfit).toBeCloseTo(192);
    expect(spread.maxLoss).toBeCloseTo(1808);
    expect(spread.pnl).toBeCloseTo(-343);
    expect(spread.dte).toBe(11);
    expect(strikesLabel(spread)).toBe("480/460P");
  });

  it("recognizes a put debit spread when the long strike is higher", () => {
    const [spread] = buildStructures(
      account([
        option("NBIS", "2027-02-19", "PUT", 110, 1, 2.0, 2.61),
        option("NBIS", "2027-02-19", "PUT", 50, -1, 1.0, 1.0),
      ]),
      NOW
    );
    // Short 50 / long 110 on puts: short strike below long strike is a debit spread.
    expect(spread.strategy).toBe("Put Debit Spread");
    expect(spread.debit).toBe(true);
  });

  it("builds call credit spreads and merges matching put and call credit spreads into an iron condor", () => {
    const structures = buildStructures(
      account([
        option("SPY", "2026-12-18", "PUT", 500, -2, 3, 2),
        option("SPY", "2026-12-18", "PUT", 490, 2, 1.5, 1),
        option("SPY", "2026-12-18", "CALL", 560, -2, 3, 2),
        option("SPY", "2026-12-18", "CALL", 570, 2, 1.5, 1),
      ]),
      NOW
    );

    expect(structures).toHaveLength(1);
    const [condor] = structures;
    expect(condor.strategy).toBe("Iron Condor");
    expect(condor.shortStrike).toBe(500);
    expect(condor.longStrike).toBe(490);
    expect(condor.callShortStrike).toBe(560);
    expect(condor.callLongStrike).toBe(570);
    expect(condor.contracts).toBe(2);
    expect(condor.legs).toHaveLength(4);
    expect(condor.openPremium).toBeCloseTo(3);
    expect(strikesLabel(condor)).toBe("500/490P 560/570C");
  });

  it("labels single legs with the journal's strategy names", () => {
    const structures = buildStructures(
      account([
        stock("HOOD", 100, 69, 80),
        option("HOOD", "2027-01-15", "CALL", 90, -1, 2, 1),
        option("GLD", "2027-02-19", "PUT", 300, 1, 4.5, 4.8),
        option("AMZN", "2026-12-04", "PUT", 250, -1, 2.64, 1.92),
        option("APLD", "2027-06-17", "CALL", 20, 2, 3.35, 2.58),
      ]),
      NOW
    );
    const byTicker = Object.fromEntries(structures.map((s) => [s.ticker, s]));

    expect(byTicker.HOOD.strategy).toBe("Covered Call");
    expect(byTicker.GLD.strategy).toBe("Long Put");
    expect(byTicker.AMZN.strategy).toBe("Cash-Secured Put");
    expect(byTicker.APLD.strategy).toBe("Long Call");
    expect(byTicker.AMZN.maxLoss).toBeCloseTo(250 * 100 - 264);
  });

  it("does not call an uncovered short call a covered call", () => {
    const [call] = buildStructures(account([option("TSLA", "2026-12-18", "CALL", 400, -1, 5, 4)]), NOW);
    expect(call.strategy).toBeNull();
    expect(call.label).toBe("Short Call");
  });

  it("leaves different expiries and uneven sizes unpaired rather than guessing", () => {
    const structures = buildStructures(
      account([
        option("QQQ", "2026-12-18", "PUT", 600, -1, 3, 2),
        option("QQQ", "2027-01-15", "PUT", 590, 1, 4, 5),
        option("META", "2026-12-18", "PUT", 560, -2, 4.6, 4),
        option("META", "2026-12-18", "PUT", 550, 1, 3.45, 3),
      ]),
      NOW
    );
    expect(structures).toHaveLength(4);
    expect(structures.every((s) => s.legs.length === 1)).toBe(true);
  });

  it("reports how much of max profit a credit structure has captured", () => {
    const [spread] = buildStructures(
      account([
        option("BA", "2026-12-11", "PUT", 165, -1, 2.45, 1.89),
        option("BA", "2026-12-11", "PUT", 155, 1, 0.8, 0.4),
      ]),
      NOW
    );
    // Credit 1.65 => max profit 165. P&L = 56 + (-40) = 16.
    expect(spread.pnl).toBeCloseTo(16);
    expect(spread.captured).toBeCloseTo(16 / 165);
  });
});

describe("journal integration", () => {
  const spread = buildStructures(
    account([
      option("MSFT", "2026-12-11", "PUT", 480, -1, 4.11, 9.4),
      option("MSFT", "2026-12-11", "PUT", 460, 1, 2.19, 4.05),
    ]),
    NOW
  )[0];

  function trade(overrides: Partial<Trade> = {}): Trade {
    return {
      id: "t1",
      ticker: "MSFT",
      strategy: "Put Credit Spread",
      contracts: 1,
      expiry: "2026-12-11",
      openDate: "2026-11-20",
      shortStrike: 480,
      longStrike: 460,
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

  it("matches an open journal trade with the same structure", () => {
    expect(journalMatch(spread, [trade()])?.id).toBe("t1");
  });

  it("matches split fills that add up to the broker's contracts", () => {
    const fills = [
      trade({ id: "f2", contracts: 1, openDate: "2026-11-25" }),
      trade({ id: "f1", contracts: 1, openDate: "2026-11-20" }),
    ];
    const two = { ...spread, contracts: 2 };
    expect(journalMatch(two, fills)?.id).toBe("f1");
  });

  it("does not match split fills that fall short of the broker's contracts", () => {
    const fills = [trade({ id: "f1", contracts: 1 }), trade({ id: "f2", contracts: 1 })];
    expect(journalMatch({ ...spread, contracts: 3 }, fills)).toBeNull();
  });

  it("does not match closed trades or different strikes", () => {
    expect(journalMatch(spread, [trade({ status: "closed" })])).toBeNull();
    expect(journalMatch(spread, [trade({ longStrike: 455 })])).toBeNull();
  });

  it("builds a log-form draft in the journal's text format", () => {
    const draft = draftFromStructure(spread, account([]));
    expect(draft.ticker).toBe("MSFT");
    expect(draft.strategy).toBe("Put Credit Spread");
    expect(draft.form).toMatchObject({
      expiry: "2026-12-11",
      contracts: "1",
      shortStrike: "480",
      longStrike: "460",
      premiumOpen: "1.92",
    });
  });
});

describe("stockLines", () => {
  it("excludes options and sorts by market value", () => {
    const lines = stockLines(
      account([stock("A", 1, 10, 9), option("A", "2026-12-18", "PUT", 5, 1, 1, 1), stock("B", 10, 10, 9)])
    );
    expect(lines.map((l) => l.symbol)).toEqual(["B", "A"]);
  });
});
