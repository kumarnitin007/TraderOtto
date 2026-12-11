import { describe, expect, it } from "vitest";
import {
  computeSeriesStats,
  describeRangeDistance,
  evaluate,
  isReadingInRange,
  selectMessage,
} from "@/lib/readingsEngine";
import type {
  ReadingEntry,
  ReadingMessageTemplate,
  ReadingSeries,
} from "@/types/readings";

const baseSeries: ReadingSeries = {
  id: "s1",
  userId: "u1",
  templateId: "tpl-weight",
  templateSlug: "weight",
  name: "Weight",
  unit: "lb",
  decimals: 1,
  kind: "single",
  bandMin: 135,
  bandMax: 150,
  bandMin2: null,
  bandMax2: null,
  pinLevel: "high",
  sortOrder: 0,
  userText: null,
  aiOverrides: null,
  aiVersion: null,
  userEdited: false,
  reminder: null,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function makeReading(value: number, isoDate: string, value2: number | null = null): ReadingEntry {
  return {
    id: `r-${isoDate}-${value}`,
    seriesId: "s1",
    userId: "u1",
    value,
    value2,
    recordedAt: isoDate,
    note: null,
    source: "manual",
  };
}

describe("readingsEngine.evaluate", () => {
  it("detects in_range, above_range, below_range, and back_in_range", () => {
    const now = new Date("2026-12-10T12:00:00.000Z");

    expect(
      evaluate(baseSeries, [makeReading(140, "2026-12-10T08:00:00.000Z")], { now })
    ).toContain("in_range");

    expect(
      evaluate(baseSeries, [makeReading(153, "2026-12-10T08:00:00.000Z")], { now })
    ).toContain("above_range");

    expect(
      evaluate(baseSeries, [makeReading(130, "2026-12-10T08:00:00.000Z")], { now })
    ).toContain("below_range");

    const back = evaluate(
      baseSeries,
      [
        makeReading(155, "2026-12-08T08:00:00.000Z"),
        makeReading(145, "2026-12-10T08:00:00.000Z"),
      ],
      { now }
    );
    expect(back).toContain("in_range");
    expect(back).toContain("back_in_range");
  });

  it("detects new_low, new_high, streak_in_range, stale, and 30d changes", () => {
    const now = new Date("2026-12-10T12:00:00.000Z");
    const readings = [
      makeReading(148, "2026-11-01T08:00:00.000Z"),
      makeReading(144, "2026-12-01T08:00:00.000Z"),
      makeReading(142, "2026-12-05T08:00:00.000Z"),
      makeReading(139.6, "2026-12-10T08:00:00.000Z"),
    ];
    const triggers = evaluate(baseSeries, readings, { now });
    expect(triggers).toContain("in_range");
    expect(triggers).toContain("new_low");
    expect(triggers).toContain("streak_in_range");
    expect(triggers).toContain("change_30d_down");

    const staleTriggers = evaluate(
      baseSeries,
      [makeReading(140, "2026-10-01T08:00:00.000Z")],
      { now }
    );
    expect(staleTriggers).toContain("stale");
  });

  it("handles pair series (blood pressure) for both values", () => {
    const bp: ReadingSeries = {
      ...baseSeries,
      kind: "pair",
      name: "Blood pressure",
      unit: "mmHg",
      bandMin: 90,
      bandMax: 120,
      bandMin2: 60,
      bandMax2: 80,
    };
    expect(isReadingInRange(bp, { value: 112, value2: 60 })).toBe("in_range");
    expect(isReadingInRange(bp, { value: 112, value2: 85 })).toBe("above_range");
    expect(isReadingInRange(bp, { value: 88, value2: 70 })).toBe("below_range");
  });
});

describe("readingsEngine.selectMessage", () => {
  const templateMsgs: ReadingMessageTemplate[] = [
    { trigger: "in_range", text: "Template in range" },
    { trigger: "above_range", text: "Template above range" },
    { trigger: "stale", text: "Template stale" },
  ];

  it("overrides only triggers present in user AI messages, falling back to template for others", () => {
    const now = new Date("2026-12-10T12:00:00.000Z");
    const userMsgs = [{ trigger: "in_range" as const, text: "Custom AI in range" }];

    // in_range -> uses user AI override
    const m1 = selectMessage(
      baseSeries,
      [makeReading(140, "2026-12-10T08:00:00.000Z")],
      templateMsgs,
      userMsgs,
      { now, random: () => 0 }
    );
    expect(m1?.text).toBe("Custom AI in range");

    // above_range -> not overridden, uses template message
    const m2 = selectMessage(
      baseSeries,
      [makeReading(155, "2026-12-10T08:00:00.000Z")],
      templateMsgs,
      userMsgs,
      { now, random: () => 0 }
    );
    expect(m2?.text).toBe("Template above range");
  });

  it("computes stats and neutral range distance copy", () => {
    const now = new Date("2026-12-10T12:00:00.000Z");
    const stats = computeSeriesStats(
      baseSeries,
      [
        makeReading(147, "2026-12-01T08:00:00.000Z"),
        makeReading(140, "2026-12-10T08:00:00.000Z"),
      ],
      now
    );
    expect(stats.deltaFromPrev).toBe(-7);
    expect(stats.lowest).toBe(140);
    expect(stats.highest).toBe(147);
    expect(stats.streakInRange).toBe(2);

    expect(describeRangeDistance(baseSeries, { value: 153, value2: null })).toBe(
      "3 lb above your range"
    );
    expect(describeRangeDistance(baseSeries, { value: 140, value2: null })).toBe(
      "In range 135–150"
    );
  });
});
