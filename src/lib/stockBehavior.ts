export type DailyBar = {
  t: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
};

export type HistoricalEarning = {
  date: string; // YYYY-MM-DD
  epsActual?: number | null;
  epsEstimate?: number | null;
  surprisePct?: number | null;
  quarter?: string | null;
};

export type CyclePoint = {
  day: number; // trading days since earnings (0 = pre-earnings close)
  date: string;
  close: number;
  pct: number; // % change from day 0 close
};

export type EarningsCycle = {
  id: string;
  earningsDate: string;
  label: string; // e.g. "Q3 2025" or "Oct 2025"
  isCurrent: boolean;
  baseClose: number;
  points: CyclePoint[];
  gapPct: number | null; // Day 0 -> Day +1 %
  drift10dPct: number | null; // Day +1 -> Day +10 %
  preRunupPct: number | null; // last 10 trading days before next earnings
  maxUpPct: number;
  maxDownPct: number;
  surprisePct: number | null;
};

export type EarningsCycleAnalysis = {
  cycles: EarningsCycle[];
  medianPath: { day: number; pct: number }[];
  avgAbsGapPct: number | null;
  avgSignedGapPct: number | null;
  medianDrift10dPct: number | null;
  medianPreRunupPct: number | null;
};

export type DteEnvelope = {
  calendarDays: number;
  tradingDays: number;
  sampleCount: number;
  /** 10th percentile return (90% of windows finished above this %) */
  p10Pct: number;
  /** 20th percentile return (80% of windows finished above this %) */
  p20Pct: number;
  medianPct: number;
  /** 80th percentile return */
  p80Pct: number;
  /** 90th percentile return (90% of windows finished below this %) */
  p90Pct: number;
  /** 90th percentile worst intra-window drawdown from start close */
  p90MaxDropPct: number;
  /** Implied strike levels from current spot */
  put90Level: number;
  call90Level: number;
};

export type VolatilityRegime = {
  hv20: number | null;
  hv60: number | null;
  hv20Percentile: number | null; // 0-100 over available history
  regime: "Compressed" | "Normal" | "Elevated" | "Unavailable";
};

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return percentile(sorted, 50);
}

function shortMonthLabel(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-US", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
}

/** Find the index of the trading bar on or immediately before `isoDate`. */
function findAnchorIndex(bars: DailyBar[], isoDate: string): number {
  let best = -1;
  for (let i = 0; i < bars.length; i++) {
    if (bars[i].t <= isoDate) best = i;
    else break;
  }
  return best;
}

export function buildEarningsCycles(
  rawBars: DailyBar[],
  rawEarnings: HistoricalEarning[],
  maxCycles = 8
): EarningsCycleAnalysis {
  const bars = [...rawBars].sort((a, b) => a.t.localeCompare(b.t));
  if (bars.length < 10) {
    return {
      cycles: [],
      medianPath: [],
      avgAbsGapPct: null,
      avgSignedGapPct: null,
      medianDrift10dPct: null,
      medianPreRunupPct: null,
    };
  }

  const firstBarDate = bars[0].t;
  const lastBarDate = bars[bars.length - 1].t;

  // Deduplicate earnings dates within 10 calendar days of each other and keep within bar range
  const sortedEarnings = [...rawEarnings]
    .filter((e) => e.date >= firstBarDate && e.date <= lastBarDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  const deduped: HistoricalEarning[] = [];
  for (const e of sortedEarnings) {
    const prev = deduped[deduped.length - 1];
    if (prev) {
      const diffDays =
        (new Date(`${e.date}T00:00:00Z`).getTime() -
          new Date(`${prev.date}T00:00:00Z`).getTime()) /
        86_400_000;
      if (diffDays < 20) continue;
    }
    deduped.push(e);
  }

  const recent = deduped.slice(-maxCycles);
  const cycles: EarningsCycle[] = [];

  for (let i = 0; i < recent.length; i++) {
    const earning = recent[i];
    const nextEarning = recent[i + 1];
    const startIdx = findAnchorIndex(bars, earning.date);
    if (startIdx < 0) continue;

    const endIdx = nextEarning
      ? Math.min(findAnchorIndex(bars, nextEarning.date), startIdx + 70)
      : Math.min(bars.length - 1, startIdx + 70);

    if (endIdx <= startIdx) continue;

    const baseClose = bars[startIdx].close;
    if (!baseClose || baseClose <= 0) continue;

    const points: CyclePoint[] = [];
    let maxUpPct = 0;
    let maxDownPct = 0;

    for (let idx = startIdx; idx <= endIdx; idx++) {
      const bar = bars[idx];
      const pct = ((bar.close - baseClose) / baseClose) * 100;
      if (pct > maxUpPct) maxUpPct = pct;
      if (pct < maxDownPct) maxDownPct = pct;
      points.push({
        day: idx - startIdx,
        date: bar.t,
        close: bar.close,
        pct,
      });
    }

    const gapPct = points.length > 1 ? points[1].pct : null;
    const drift10dPct =
      points.length > 10 && points[1].close > 0
        ? ((points[10].close - points[1].close) / points[1].close) * 100
        : null;

    // Pre-earnings run-up: last 10 trading days of a completed cycle
    let preRunupPct: number | null = null;
    if (nextEarning && points.length > 12) {
      const lastPt = points[points.length - 1];
      const tenBefore = points[points.length - 11];
      if (tenBefore.close > 0) {
        preRunupPct = ((lastPt.close - tenBefore.close) / tenBefore.close) * 100;
      }
    }

    cycles.push({
      id: `${earning.date}-${i}`,
      earningsDate: earning.date,
      label: earning.quarter || shortMonthLabel(earning.date),
      isCurrent: i === recent.length - 1 && !nextEarning,
      baseClose,
      points,
      gapPct,
      drift10dPct,
      preRunupPct,
      maxUpPct,
      maxDownPct,
      surprisePct: earning.surprisePct ?? null,
    });
  }

  // Compute median path across completed (non-current) cycles, or all cycles if only 1
  const pastCycles = cycles.filter((c) => !c.isCurrent);
  const pathSource = pastCycles.length >= 2 ? pastCycles : cycles;
  const maxDay = pathSource.reduce(
    (m, c) => Math.max(m, c.points[c.points.length - 1]?.day ?? 0),
    0
  );

  const medianPath: { day: number; pct: number }[] = [];
  for (let day = 0; day <= maxDay; day++) {
    const vals: number[] = [];
    for (const c of pathSource) {
      if (day < c.points.length) vals.push(c.points[day].pct);
    }
    if (vals.length >= Math.min(2, pathSource.length)) {
      const med = median(vals);
      if (med != null) medianPath.push({ day, pct: med });
    }
  }

  const gaps = cycles.map((c) => c.gapPct).filter((v): v is number => v != null);
  const drifts = cycles.map((c) => c.drift10dPct).filter((v): v is number => v != null);
  const runups = cycles.map((c) => c.preRunupPct).filter((v): v is number => v != null);

  return {
    cycles,
    medianPath,
    avgAbsGapPct: gaps.length
      ? gaps.reduce((s, v) => s + Math.abs(v), 0) / gaps.length
      : null,
    avgSignedGapPct: gaps.length
      ? gaps.reduce((s, v) => s + v, 0) / gaps.length
      : null,
    medianDrift10dPct: median(drifts),
    medianPreRunupPct: median(runups),
  };
}

const DTE_WINDOWS: { calendarDays: number; tradingDays: number }[] = [
  { calendarDays: 7, tradingDays: 5 },
  { calendarDays: 14, tradingDays: 10 },
  { calendarDays: 30, tradingDays: 21 },
  { calendarDays: 45, tradingDays: 31 },
];

export function buildDteEnvelopes(rawBars: DailyBar[]): DteEnvelope[] {
  const bars = [...rawBars].sort((a, b) => a.t.localeCompare(b.t));
  if (bars.length < 15) return [];
  const spot = bars[bars.length - 1].close;

  const out: DteEnvelope[] = [];
  for (const { calendarDays, tradingDays } of DTE_WINDOWS) {
    if (bars.length <= tradingDays + 5) continue;
    const returns: number[] = [];
    const maxDrops: number[] = [];

    for (let i = 0; i + tradingDays < bars.length; i++) {
      const start = bars[i].close;
      if (!start || start <= 0) continue;
      const end = bars[i + tradingDays].close;
      returns.push(((end - start) / start) * 100);

      let lowest = start;
      for (let j = i + 1; j <= i + tradingDays; j++) {
        if (bars[j].low < lowest) lowest = bars[j].low;
      }
      maxDrops.push(((lowest - start) / start) * 100);
    }

    if (returns.length < 10) continue;
    returns.sort((a, b) => a - b);
    maxDrops.sort((a, b) => a - b);

    const p10Pct = percentile(returns, 10);
    const p90Pct = percentile(returns, 90);

    out.push({
      calendarDays,
      tradingDays,
      sampleCount: returns.length,
      p10Pct,
      p20Pct: percentile(returns, 20),
      medianPct: percentile(returns, 50),
      p80Pct: percentile(returns, 80),
      p90Pct,
      p90MaxDropPct: percentile(maxDrops, 10), // 10th percentile of negative drops = 90% worst-case
      put90Level: spot * (1 + p10Pct / 100),
      call90Level: spot * (1 + p90Pct / 100),
    });
  }

  return out;
}

function annualizedHv(logReturns: number[]): number | null {
  if (logReturns.length < 5) return null;
  const mean = logReturns.reduce((s, v) => s + v, 0) / logReturns.length;
  const variance =
    logReturns.reduce((s, v) => s + (v - mean) ** 2, 0) / (logReturns.length - 1);
  return Math.sqrt(variance * 252) * 100;
}

export function buildVolatilityRegime(rawBars: DailyBar[]): VolatilityRegime {
  const bars = [...rawBars].sort((a, b) => a.t.localeCompare(b.t));
  if (bars.length < 25) {
    return { hv20: null, hv60: null, hv20Percentile: null, regime: "Unavailable" };
  }

  const logReturns: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    if (bars[i - 1].close > 0 && bars[i].close > 0) {
      logReturns.push(Math.log(bars[i].close / bars[i - 1].close));
    }
  }

  const hv20 = annualizedHv(logReturns.slice(-20));
  const hv60 = logReturns.length >= 60 ? annualizedHv(logReturns.slice(-60)) : null;

  const rollingHv20: number[] = [];
  for (let end = 20; end <= logReturns.length; end++) {
    const v = annualizedHv(logReturns.slice(end - 20, end));
    if (v != null) rollingHv20.push(v);
  }

  let hv20Percentile: number | null = null;
  if (hv20 != null && rollingHv20.length >= 10) {
    const below = rollingHv20.filter((v) => v <= hv20).length;
    hv20Percentile = Math.round((below / rollingHv20.length) * 100);
  }

  let regime: VolatilityRegime["regime"] = "Normal";
  if (hv20Percentile == null) regime = "Unavailable";
  else if (hv20Percentile <= 25) regime = "Compressed";
  else if (hv20Percentile >= 75) regime = "Elevated";

  return { hv20, hv60, hv20Percentile, regime };
}
