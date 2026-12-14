import { describe, expect, it } from "vitest";
import {
  buildDteEnvelopes,
  buildEarningsCycles,
  buildVolatilityRegime,
  type DailyBar,
} from "@/lib/stockBehavior";

function makeBars(count: number, startPrice = 100, stepPct = 0.2): DailyBar[] {
  const bars: DailyBar[] = [];
  let price = startPrice;
  const start = new Date("2025-01-02T00:00:00Z");
  let offset = 0;
  while (bars.length < count) {
    const d = new Date(start.getTime() + offset * 86_400_000);
    offset++;
    const dow = d.getUTCDay();
    if (dow === 0 || dow === 6) continue;
    const close = Number(price.toFixed(2));
    bars.push({
      t: d.toISOString().slice(0, 10),
      open: close,
      high: Number((close * 1.01).toFixed(2)),
      low: Number((close * 0.99).toFixed(2)),
      close,
    });
    price = price * (1 + stepPct / 100);
  }
  return bars;
}

describe("stockBehavior", () => {
  it("builds normalized earnings-to-earnings cycles and median path", () => {
    const bars = makeBars(180, 100, 0.15);
    // Pick 3 earnings dates spaced ~60 trading days apart
    const e1 = bars[10].t;
    const e2 = bars[70].t;
    const e3 = bars[130].t;

    const analysis = buildEarningsCycles(bars, [
      { date: e1, quarter: "Q1 2025", surprisePct: 4.2 },
      { date: e2, quarter: "Q2 2025", surprisePct: -1.5 },
      { date: e3, quarter: "Q3 2025", surprisePct: 6.0 },
    ]);

    expect(analysis.cycles).toHaveLength(3);
    expect(analysis.cycles[0].isCurrent).toBe(false);
    expect(analysis.cycles[2].isCurrent).toBe(true);
    expect(analysis.cycles[0].points[0].pct).toBe(0);
    expect(analysis.medianPath.length).toBeGreaterThan(20);
    expect(analysis.avgAbsGapPct).not.toBeNull();
  });

  it("computes rolling DTE envelopes and volatility regime", () => {
    const bars = makeBars(150, 200, 0.1);
    const envelopes = buildDteEnvelopes(bars);
    expect(envelopes.map((e) => e.calendarDays)).toEqual([7, 14, 30, 45]);
    for (const env of envelopes) {
      expect(env.p10Pct).toBeLessThanOrEqual(env.medianPct);
      expect(env.medianPct).toBeLessThanOrEqual(env.p90Pct);
      expect(env.put90Level).toBeLessThanOrEqual(env.call90Level);
    }

    const vol = buildVolatilityRegime(bars);
    expect(vol.hv20).not.toBeNull();
    expect(vol.hv60).not.toBeNull();
    expect(vol.hv20Percentile).not.toBeNull();
  });
});
