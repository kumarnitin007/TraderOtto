import { describe, expect, it } from "vitest";
import {
  DEFAULT_POSITION_FILTER_PREFS,
  normalizePositionFilterPrefs,
  positionFilterLabel,
} from "@/lib/positionFilters";
import { matchesPositionFocus, type PositionFocus } from "@/lib/positionFocus";

const focus = (patch: Partial<PositionFocus> = {}): PositionFocus => ({
  distancePct: 8,
  remainingPct: 50,
  daysToExpiry: 10,
  pnl: 25,
  near: false,
  time: false,
  losing: false,
  winning: true,
  itm: false,
  otm: true,
  focused: false,
  ...patch,
});

describe("position filter preferences", () => {
  it("defaults to the original five filters", () => {
    expect(normalizePositionFilterPrefs(undefined)).toEqual(
      DEFAULT_POSITION_FILTER_PREFS
    );
  });

  it("drops unknown filters, keeps page order, and never ends up empty", () => {
    const prefs = normalizePositionFilterPrefs({
      enabled: ["all", "itm", "bogus", "focus"],
      riskMin: 500,
      expiringDays: 0,
    });
    expect(prefs.enabled).toEqual(["focus", "itm", "all"]);
    expect(prefs.riskMin).toBe(99);
    expect(prefs.expiringDays).toBe(1);
    expect(normalizePositionFilterPrefs({ enabled: [] }).enabled).toEqual(["all"]);
  });

  it("shows the chosen numbers on the pill labels", () => {
    const prefs = { ...DEFAULT_POSITION_FILTER_PREFS, riskMin: 70, expiringDays: 14 };
    expect(positionFilterLabel("risk", prefs)).toBe("Risk > 70");
    expect(positionFilterLabel("expiring", prefs)).toBe("≤ 14d");
    expect(positionFilterLabel("itm", prefs)).toBe("ITM");
  });
});

describe("matching the new filters", () => {
  it("splits ITM from OTM and ignores trades without a live price", () => {
    expect(matchesPositionFocus(focus({ itm: true, otm: false }), "itm")).toBe(true);
    expect(matchesPositionFocus(focus({ itm: true, otm: false }), "otm")).toBe(false);
    expect(
      matchesPositionFocus(focus({ itm: false, otm: false }), "otm")
    ).toBe(false);
  });

  it("matches risk strictly above the chosen score", () => {
    expect(matchesPositionFocus(focus(), "risk", { riskScore: 61, riskMin: 60 })).toBe(true);
    expect(matchesPositionFocus(focus(), "risk", { riskScore: 60, riskMin: 60 })).toBe(false);
    expect(matchesPositionFocus(focus(), "risk", { riskScore: null })).toBe(false);
  });

  it("matches trades expiring within the chosen days", () => {
    expect(
      matchesPositionFocus(focus({ daysToExpiry: 7 }), "expiring", { expiringDays: 7 })
    ).toBe(true);
    expect(
      matchesPositionFocus(focus({ daysToExpiry: 8 }), "expiring", { expiringDays: 7 })
    ).toBe(false);
  });

  it("matches winning and earnings", () => {
    expect(matchesPositionFocus(focus(), "winning")).toBe(true);
    expect(matchesPositionFocus(focus(), "earnings", { crossesEarnings: true })).toBe(true);
    expect(matchesPositionFocus(focus(), "earnings")).toBe(false);
  });
});
