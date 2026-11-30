import { describe, expect, it } from "vitest";
import type { Trade } from "@/types/trade";
import { normalizeTradeScope, tradesInScope } from "@/lib/tradeScope";

const trade = (strategy: string) => ({ strategy }) as Trade;

describe("trade scope", () => {
  const all = [
    trade("Put Credit Spread"),
    trade("Iron Condor"),
    trade("Cash-Secured Put"),
    trade("Long Call"),
    trade("Covered Call"),
  ];

  it("splits trades into spreads, options, and stocks", () => {
    expect(tradesInScope(all, "spreads").map((t) => t.strategy)).toEqual([
      "Put Credit Spread",
      "Iron Condor",
    ]);
    expect(tradesInScope(all, "options").map((t) => t.strategy)).toEqual([
      "Cash-Secured Put",
      "Long Call",
    ]);
    expect(tradesInScope(all, "stocks").map((t) => t.strategy)).toEqual([
      "Covered Call",
    ]);
    expect(tradesInScope(all, "all")).toHaveLength(5);
  });

  it("reads the old saved value", () => {
    expect(normalizeTradeScope("credit_spreads")).toBe("spreads");
    expect(normalizeTradeScope("nonsense")).toBe("all");
  });
});
