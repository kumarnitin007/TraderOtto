import { describe, expect, it } from "vitest";
import {
  buildInsights,
  matchesInsightFilter,
  standInTrade,
  topRisk,
  type InsightInputs,
} from "@/lib/brokerJournal";
import type { BrokerAccount, BrokerStructure } from "@/lib/brokerPortfolio";
import type { StructureHolding } from "@/lib/brokerGroups";
import type { Trade } from "@/types/trade";

const TODAY = "2026-12-04";

const account: BrokerAccount = {
  id: "acc1",
  broker: "ROBINHOOD",
  name: "Robinhood Individual",
  masked: "1234",
  type: "margin",
  netValue: 0,
  currency: "USD",
  lastSync: null,
  positions: [],
  skipped: false,
};

function structure(over: Partial<BrokerStructure> = {}): BrokerStructure {
  return {
    id: "s1",
    accountId: "acc1",
    ticker: "SPY",
    strategy: "Put Credit Spread",
    label: "Put credit spread",
    expiry: "2026-12-18",
    contracts: 2,
    legs: [],
    shortStrike: 600,
    longStrike: 595,
    callShortStrike: null,
    callLongStrike: null,
    debit: false,
    openPremium: 1,
    markPremium: 0.4,
    marketValue: -80,
    pnl: 120,
    maxProfit: 200,
    maxLoss: 800,
    captured: 0.6,
    dte: 14,
    ...over,
  };
}

function holding(s: BrokerStructure, match: Trade | null = null): StructureHolding {
  return {
    kind: "structure",
    id: s.id,
    ticker: s.ticker,
    account,
    structure: s,
    match,
    value: s.marketValue,
    pnl: s.pnl,
    starred: false,
  };
}

function journalTrade(over: Partial<Trade> = {}): Trade {
  return {
    ...standInTrade(structure(), TODAY)!,
    id: "trade-1",
    openDate: "2026-11-20",
    delta: 0.2,
    ...over,
  };
}

const inputs = (over: Partial<InsightInputs> = {}): InsightInputs => ({
  spots: { SPY: 640 },
  marks: {},
  earnings: {},
  filterPrefs: { riskMin: 30, expiringDays: 7 },
  ...over,
});

describe("standInTrade", () => {
  it("copies the structure's strikes, expiry and premium", () => {
    const trade = standInTrade(structure(), TODAY)!;
    expect(trade).toMatchObject({
      ticker: "SPY",
      strategy: "Put Credit Spread",
      shortStrike: 600,
      longStrike: 595,
      contracts: 2,
      premiumOpen: 1,
      status: "open",
    });
  });

  it("is null for something that isn't a journal strategy", () => {
    expect(standInTrade(structure({ strategy: null }), TODAY)).toBeNull();
    expect(standInTrade(structure({ openPremium: null }), TODAY)).toBeNull();
  });
});

describe("buildInsights", () => {
  it("scores a structure that isn't in the journal, without pace", () => {
    const h = holding(structure());
    const insight = buildInsights([h], inputs(), TODAY).get(h.id)!;
    expect(insight.journaled).toBe(false);
    expect(insight.pace).toBeNull();
    expect(insight.report.score).toBeGreaterThan(0);
    expect(insight.focus.distancePct).toBeCloseTo(((640 - 600) / 600) * 100, 5);
    expect(insight.markSource).toBe("broker");
    expect(insight.focus.winning).toBe(true);
  });

  it("judges a journaled structure as the journal trade, with live marks and pace", () => {
    const trade = journalTrade();
    const h = holding(structure(), trade);
    const insight = buildInsights([h], inputs({ marks: { [trade.id]: { mark: 0.2 } } }), TODAY).get(h.id)!;
    expect(insight.journaled).toBe(true);
    expect(insight.trade.id).toBe("trade-1");
    expect(insight.markSource).toBe("live");
    expect(insight.mark?.mark).toBe(0.2);
    expect(insight.pace).not.toBeNull();
  });

  it("falls back to the broker's mark for a journaled structure with no live mark", () => {
    const h = holding(structure(), journalTrade());
    const insight = buildInsights([h], inputs(), TODAY).get(h.id)!;
    expect(insight.markSource).toBe("broker");
    expect(insight.mark?.mark).toBe(0.4);
  });

  it("flags earnings that fall before expiry", () => {
    const h = holding(structure());
    const insight = buildInsights(
      [h],
      inputs({ earnings: { SPY: { earningsDate: "2026-12-10", earningsTiming: "after close" } } }),
      TODAY
    ).get(h.id)!;
    expect(insight.crossesEarnings).toBe(true);
    expect(insight.report.factors.some((f) => f.id === "earnings")).toBe(true);
  });

  it("counts other positions on the same ticker toward concentration", () => {
    const a = holding(structure({ id: "a" }));
    const b = holding(structure({ id: "b", expiry: "2026-12-26" }));
    const alone = buildInsights([a], inputs(), TODAY).get("a")!;
    const together = buildInsights([a, b], inputs(), TODAY).get("a")!;
    expect(together.report.score).toBeGreaterThan(alone.report.score);
  });

  it("skips structures that can't be journaled", () => {
    const h = holding(structure({ strategy: null }));
    expect(buildInsights([h], inputs(), TODAY).size).toBe(0);
  });

  it("uses the broker's loss for losing when it has no open date to judge from", () => {
    const h = holding(structure({ markPremium: null, pnl: -150 }));
    const insight = buildInsights([h], inputs(), TODAY).get(h.id)!;
    expect(insight.focus.losing).toBe(true);
    expect(insight.focus.focused).toBe(true);
  });
});

describe("matchesInsightFilter", () => {
  it("matches the same filters Positions has", () => {
    const near = holding(structure({ id: "near" }));
    const far = holding(structure({ id: "far", shortStrike: 400, longStrike: 395 }));
    const map = buildInsights([near, far], inputs({ spots: { SPY: 610 } }), TODAY);
    const prefs = { riskMin: 30, expiringDays: 20 };
    expect(matchesInsightFilter(map.get("near"), "near", prefs)).toBe(true);
    expect(matchesInsightFilter(map.get("far"), "near", prefs)).toBe(false);
    expect(matchesInsightFilter(map.get("far"), "otm", prefs)).toBe(true);
    expect(matchesInsightFilter(map.get("near"), "expiring", prefs)).toBe(true);
    expect(matchesInsightFilter(map.get("near"), "expiring", { riskMin: 30, expiringDays: 3 })).toBe(false);
    expect(matchesInsightFilter(map.get("near"), "all", prefs)).toBe(true);
  });

  it("never matches a position that couldn't be scored, except All", () => {
    const prefs = { riskMin: 30, expiringDays: 7 };
    expect(matchesInsightFilter(undefined, "focus", prefs)).toBe(false);
    expect(matchesInsightFilter(undefined, "all", prefs)).toBe(true);
  });
});

describe("topRisk", () => {
  it("returns the highest score, or null when none were scored", () => {
    const a = holding(structure({ id: "a" }));
    const b = holding(structure({ id: "b", shortStrike: 400, longStrike: 395 }));
    const map = buildInsights([a, b], inputs({ spots: { SPY: 601 } }), TODAY);
    expect(topRisk([a, b], map)).toBe(Math.max(map.get("a")!.report.score, map.get("b")!.report.score));
    expect(topRisk([{ id: "none", kind: "stock" }], map)).toBeNull();
  });
});
