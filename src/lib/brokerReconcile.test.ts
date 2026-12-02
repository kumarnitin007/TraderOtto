import { describe, expect, it } from "vitest";
import type { Trade } from "@/types/trade";
import type { BrokerAccount, BrokerPosition } from "@/lib/brokerPortfolio";
import { journalGaps } from "@/lib/brokerReconcile";

const NOW = new Date("2026-12-01T12:00:00");

function option(
  symbol: string,
  expiration: string,
  optionType: "CALL" | "PUT",
  strike: number,
  units: number
): BrokerPosition {
  return {
    kind: "option",
    symbol,
    description: null,
    optionType,
    strike,
    expiration,
    units,
    price: 1,
    costBasis: 1,
    marketValue: units * 100,
    pnl: 0,
    currency: "USD",
  };
}

function account(positions: BrokerPosition[], id = "acct-1"): BrokerAccount {
  return {
    id,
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

const spreadLegs = [
  option("MSFT", "2026-12-11", "PUT", 480, -1),
  option("MSFT", "2026-12-11", "PUT", 460, 1),
];

describe("journalGaps", () => {
  it("reports nothing when the brokers hold every leg", () => {
    expect(journalGaps([trade()], [account(spreadLegs)], NOW)).toEqual([]);
  });

  it("flags an open journal trade the brokers don't hold", () => {
    const [gap] = journalGaps([trade()], [account([option("AAPL", "2026-12-11", "PUT", 200, -1)])], NOW);
    expect(gap).toMatchObject({ kind: "missing", heldContracts: 0, expired: false });
  });

  it("matches legs across accounts", () => {
    const accounts = [
      account([spreadLegs[0]], "a"),
      account([spreadLegs[1]], "b"),
    ];
    expect(journalGaps([trade()], accounts, NOW)).toEqual([]);
  });

  it("flags fewer contracts at the broker as partial", () => {
    const [gap] = journalGaps([trade({ contracts: 5 })], [account(spreadLegs.map((l) => ({ ...l, units: l.units * 3 })))], NOW);
    expect(gap).toMatchObject({ kind: "partial", heldContracts: 3 });
  });

  it("flags a spread with only one leg left as partial", () => {
    const [gap] = journalGaps([trade()], [account([spreadLegs[0]])], NOW);
    expect(gap).toMatchObject({ kind: "partial", heldContracts: 0 });
  });

  it("does not let two journal trades claim the same broker position", () => {
    const first = trade({ id: "a", openDate: "2026-11-01" });
    const second = trade({ id: "b", openDate: "2026-11-10" });
    const gaps = journalGaps([second, first], [account(spreadLegs)], NOW);
    expect(gaps.map((g) => g.trade.id)).toEqual(["b"]);
    expect(gaps[0].kind).toBe("missing");
  });

  it("marks trades past their expiry", () => {
    const [gap] = journalGaps([trade({ expiry: "2026-11-27" })], [account([])], NOW);
    expect(gap.expired).toBe(true);
  });

  it("checks an iron condor leg by leg", () => {
    const condor = trade({
      strategy: "Iron Condor",
      shortStrike: 480,
      longStrike: 470,
      callShortStrike: 520,
      callLongStrike: 530,
    });
    const legs = [
      option("MSFT", "2026-12-11", "PUT", 480, -1),
      option("MSFT", "2026-12-11", "PUT", 470, 1),
      option("MSFT", "2026-12-11", "CALL", 520, -1),
      option("MSFT", "2026-12-11", "CALL", 530, 1),
    ];
    expect(journalGaps([condor], [account(legs)], NOW)).toEqual([]);
    expect(journalGaps([condor], [account(legs.slice(0, 2))], NOW)[0].kind).toBe("partial");
  });

  it("handles strangles and covered calls, which the structure matcher does not build", () => {
    const strangle = trade({
      id: "s",
      strategy: "Strangle",
      shortStrike: 480,
      longStrike: null,
      callShortStrike: 520,
    });
    const coveredCall = trade({ id: "c", strategy: "Covered Call", shortStrike: 520, longStrike: null });
    const legs = [
      option("MSFT", "2026-12-11", "PUT", 480, -1),
      option("MSFT", "2026-12-11", "CALL", 520, -2),
    ];
    expect(journalGaps([strangle, coveredCall], [account(legs)], NOW)).toEqual([]);
  });

  it("ignores closed trades and trades without strikes", () => {
    const closed = trade({ id: "x", status: "closed" });
    const noStrikes = trade({ id: "y", shortStrike: null, longStrike: null });
    expect(journalGaps([closed, noStrikes], [account([])], NOW)).toEqual([]);
  });

  it("lists missing trades before partial ones", () => {
    const missing = trade({ id: "m", ticker: "ZZZ", expiry: "2026-12-18" });
    const partial = trade({ id: "p", contracts: 2, expiry: "2026-12-11" });
    const gaps = journalGaps([partial, missing], [account(spreadLegs)], NOW);
    expect(gaps.map((g) => g.trade.id)).toEqual(["m", "p"]);
  });
});
