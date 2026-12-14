export type DailyBar = {
  t: string; // YYYY-MM-DD
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number | null;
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

// ---------------------------------------------------------------------------
// Drawdown & Recovery Rhythm
// ---------------------------------------------------------------------------

export type DrawdownEpisode = {
  peakDate: string;
  troughDate: string;
  recoveryDate: string | null;
  depthPct: number; // negative, e.g. -12.4
  daysToTrough: number;
  daysToRecover: number | null; // trading days from peak to recovery
};

export type DrawdownBucketSummary = {
  thresholdPct: number; // 5, 10, 15
  count: number;
  medianDepthPct: number | null;
  medianRecoveryDays: number | null;
};

export type DrawdownRhythm = {
  currentFrom52wHighPct: number | null;
  high52w: number | null;
  maxDrawdownPct: number | null;
  episodes: DrawdownEpisode[];
  buckets: DrawdownBucketSummary[];
};

export function buildDrawdownRhythm(rawBars: DailyBar[], lookbackBars = 504): DrawdownRhythm {
  const sorted = [...rawBars].sort((a, b) => a.t.localeCompare(b.t));
  const bars = sorted.slice(-lookbackBars);
  if (bars.length < 10) {
    return {
      currentFrom52wHighPct: null,
      high52w: null,
      maxDrawdownPct: null,
      episodes: [],
      buckets: [5, 10, 15].map((t) => ({
        thresholdPct: t,
        count: 0,
        medianDepthPct: null,
        medianRecoveryDays: null,
      })),
    };
  }

  const lastYear = bars.slice(-252);
  const high52w = Math.max(...lastYear.map((b) => b.high));
  const latestClose = bars[bars.length - 1].close;
  const currentFrom52wHighPct =
    high52w > 0 ? ((latestClose - high52w) / high52w) * 100 : null;

  const episodes: DrawdownEpisode[] = [];
  let peakIdx = 0;
  let peakPrice = bars[0].close;
  let troughIdx = 0;
  let troughPrice = bars[0].close;
  let inDrawdown = false;

  for (let i = 1; i < bars.length; i++) {
    const close = bars[i].close;
    if (close >= peakPrice) {
      if (inDrawdown) {
        const depthPct = ((troughPrice - peakPrice) / peakPrice) * 100;
        if (depthPct <= -5) {
          episodes.push({
            peakDate: bars[peakIdx].t,
            troughDate: bars[troughIdx].t,
            recoveryDate: bars[i].t,
            depthPct,
            daysToTrough: troughIdx - peakIdx,
            daysToRecover: i - peakIdx,
          });
        }
        inDrawdown = false;
      }
      peakIdx = i;
      peakPrice = close;
      troughIdx = i;
      troughPrice = close;
    } else {
      if (close < troughPrice) {
        troughPrice = close;
        troughIdx = i;
      }
      const dd = ((troughPrice - peakPrice) / peakPrice) * 100;
      if (dd <= -5) inDrawdown = true;
    }
  }

  if (inDrawdown) {
    const depthPct = ((troughPrice - peakPrice) / peakPrice) * 100;
    if (depthPct <= -5) {
      episodes.push({
        peakDate: bars[peakIdx].t,
        troughDate: bars[troughIdx].t,
        recoveryDate: null,
        depthPct,
        daysToTrough: troughIdx - peakIdx,
        daysToRecover: null,
      });
    }
  }

  const maxDrawdownPct = episodes.length
    ? Math.min(...episodes.map((e) => e.depthPct))
    : currentFrom52wHighPct;

  const buckets: DrawdownBucketSummary[] = [5, 10, 15].map((threshold) => {
    const matched = episodes.filter((e) => e.depthPct <= -threshold);
    const recovered = matched
      .map((e) => e.daysToRecover)
      .filter((v): v is number => v != null);
    return {
      thresholdPct: threshold,
      count: matched.length,
      medianDepthPct: median(matched.map((e) => e.depthPct)),
      medianRecoveryDays: median(recovered),
    };
  });

  return {
    currentFrom52wHighPct,
    high52w,
    maxDrawdownPct,
    episodes: episodes.sort((a, b) => b.peakDate.localeCompare(a.peakDate)),
    buckets,
  };
}

// ---------------------------------------------------------------------------
// Monthly Seasonality & Overnight vs Intraday Split
// ---------------------------------------------------------------------------

export type MonthSeasonality = {
  month: number; // 1..12
  label: string;
  avgReturnPct: number | null;
  winRatePct: number | null;
  samples: number;
};

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function buildMonthlySeasonality(rawBars: DailyBar[]): MonthSeasonality[] {
  const bars = [...rawBars].sort((a, b) => a.t.localeCompare(b.t));
  // Group bars by YYYY-MM
  const byMonth = new Map<string, DailyBar[]>();
  for (const b of bars) {
    const ym = b.t.slice(0, 7);
    const list = byMonth.get(ym);
    if (list) list.push(b);
    else byMonth.set(ym, [b]);
  }

  const returnsByCalMonth: number[][] = Array.from({ length: 12 }, () => []);
  const sortedKeys = [...byMonth.keys()].sort();
  let prevClose: number | null = null;
  for (const ym of sortedKeys) {
    const group = byMonth.get(ym)!;
    const firstOpen = prevClose ?? group[0].open;
    const lastClose = group[group.length - 1].close;
    prevClose = lastClose;
    if (group.length < 5 || !firstOpen || firstOpen <= 0) continue;
    const mIdx = Number(ym.slice(5, 7)) - 1;
    if (mIdx >= 0 && mIdx < 12) {
      returnsByCalMonth[mIdx].push(((lastClose - firstOpen) / firstOpen) * 100);
    }
  }

  return returnsByCalMonth.map((vals, idx) => {
    const samples = vals.length;
    if (samples === 0) {
      return { month: idx + 1, label: MONTH_SHORT[idx], avgReturnPct: null, winRatePct: null, samples: 0 };
    }
    const avgReturnPct = vals.reduce((s, v) => s + v, 0) / samples;
    const wins = vals.filter((v) => v > 0).length;
    return {
      month: idx + 1,
      label: MONTH_SHORT[idx],
      avgReturnPct,
      winRatePct: Math.round((wins / samples) * 100),
      samples,
    };
  });
}

export type OvernightIntradaySplit = {
  sampleDays: number;
  avgAbsOvernightPct: number | null;
  avgAbsIntradayPct: number | null;
  cumOvernightPct: number | null;
  cumIntradayPct: number | null;
  overnightVolSharePct: number | null;
};

export function buildOvernightVsIntraday(rawBars: DailyBar[], lookbackDays = 252): OvernightIntradaySplit {
  const bars = [...rawBars].sort((a, b) => a.t.localeCompare(b.t)).slice(-(lookbackDays + 1));
  if (bars.length < 15) {
    return {
      sampleDays: 0,
      avgAbsOvernightPct: null,
      avgAbsIntradayPct: null,
      cumOvernightPct: null,
      cumIntradayPct: null,
      overnightVolSharePct: null,
    };
  }

  let absOnSum = 0;
  let absInSum = 0;
  let cumOn = 1;
  let cumIn = 1;
  let count = 0;

  for (let i = 1; i < bars.length; i++) {
    const prev = bars[i - 1].close;
    const open = bars[i].open;
    const close = bars[i].close;
    if (!prev || prev <= 0 || !open || open <= 0 || !close || close <= 0) continue;
    const onRet = (open - prev) / prev;
    const inRet = (close - open) / open;
    absOnSum += Math.abs(onRet) * 100;
    absInSum += Math.abs(inRet) * 100;
    cumOn *= 1 + onRet;
    cumIn *= 1 + inRet;
    count++;
  }

  if (count === 0) {
    return {
      sampleDays: 0,
      avgAbsOvernightPct: null,
      avgAbsIntradayPct: null,
      cumOvernightPct: null,
      cumIntradayPct: null,
      overnightVolSharePct: null,
    };
  }

  const avgAbsOvernightPct = absOnSum / count;
  const avgAbsIntradayPct = absInSum / count;
  const totalAbs = avgAbsOvernightPct + avgAbsIntradayPct;

  return {
    sampleDays: count,
    avgAbsOvernightPct,
    avgAbsIntradayPct,
    cumOvernightPct: (cumOn - 1) * 100,
    cumIntradayPct: (cumIn - 1) * 100,
    overnightVolSharePct: totalAbs > 0 ? Math.round((avgAbsOvernightPct / totalAbs) * 100) : null,
  };
}

// ---------------------------------------------------------------------------
// SPY Benchmark Comparison (Beta, Correlation, Relative Strength)
// ---------------------------------------------------------------------------

export type BenchmarkComparison = {
  benchmark: string;
  points: { t: string; tickerPct: number; benchPct: number }[];
  tickerReturnPct: number | null;
  benchReturnPct: number | null;
  alphaPct: number | null;
  beta: number | null;
  correlation: number | null;
};

function pearsonAndBeta(xs: number[], ys: number[]): { correlation: number | null; beta: number | null } {
  const n = Math.min(xs.length, ys.length);
  if (n < 15) return { correlation: null, beta: null };
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  if (varX <= 0 || varY <= 0) return { correlation: null, beta: null };
  return {
    correlation: cov / Math.sqrt(varX * varY),
    beta: cov / varY, // cov(ticker, bench) / var(bench)
  };
}

export function buildBenchmarkComparison(
  rawTickerBars: DailyBar[],
  rawBenchBars: DailyBar[],
  lookbackDays = 252,
  benchmark = "SPY"
): BenchmarkComparison {
  const tickerBars = [...rawTickerBars].sort((a, b) => a.t.localeCompare(b.t));
  const benchMap = new Map(rawBenchBars.map((b) => [b.t, b.close]));
  const aligned: { t: string; ticker: number; bench: number }[] = [];

  for (const b of tickerBars) {
    const bc = benchMap.get(b.t);
    if (bc != null && bc > 0 && b.close > 0) {
      aligned.push({ t: b.t, ticker: b.close, bench: bc });
    }
  }

  const slice = aligned.slice(-lookbackDays);
  if (slice.length < 10) {
    return {
      benchmark,
      points: [],
      tickerReturnPct: null,
      benchReturnPct: null,
      alphaPct: null,
      beta: null,
      correlation: null,
    };
  }

  const baseTicker = slice[0].ticker;
  const baseBench = slice[0].bench;
  const points = slice.map((p) => ({
    t: p.t,
    tickerPct: ((p.ticker - baseTicker) / baseTicker) * 100,
    benchPct: ((p.bench - baseBench) / baseBench) * 100,
  }));

  const tRets: number[] = [];
  const bRets: number[] = [];
  for (let i = 1; i < slice.length; i++) {
    tRets.push(Math.log(slice[i].ticker / slice[i - 1].ticker));
    bRets.push(Math.log(slice[i].bench / slice[i - 1].bench));
  }

  const { correlation, beta } = pearsonAndBeta(tRets, bRets);
  const last = points[points.length - 1];

  return {
    benchmark,
    points,
    tickerReturnPct: last.tickerPct,
    benchReturnPct: last.benchPct,
    alphaPct: last.tickerPct - last.benchPct,
    beta,
    correlation,
  };
}

// ---------------------------------------------------------------------------
// Technical Indicators for TradingView-style Chart
// ---------------------------------------------------------------------------

export type TechnicalBar = DailyBar & {
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  bbUpper: number | null;
  bbLower: number | null;
  rsi14: number | null;
};

export function buildTechnicalSeries(rawBars: DailyBar[]): TechnicalBar[] {
  const bars = [...rawBars].sort((a, b) => a.t.localeCompare(b.t));
  const closes = bars.map((b) => b.close);

  // Wilder's RSI(14)
  const rsiValues: Array<number | null> = new Array(bars.length).fill(null);
  if (bars.length > 14) {
    let gainSum = 0;
    let lossSum = 0;
    for (let i = 1; i <= 14; i++) {
      const diff = closes[i] - closes[i - 1];
      if (diff >= 0) gainSum += diff;
      else lossSum += -diff;
    }
    let avgGain = gainSum / 14;
    let avgLoss = lossSum / 14;
    rsiValues[14] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    for (let i = 15; i < bars.length; i++) {
      const diff = closes[i] - closes[i - 1];
      const gain = diff > 0 ? diff : 0;
      const loss = diff < 0 ? -diff : 0;
      avgGain = (avgGain * 13 + gain) / 14;
      avgLoss = (avgLoss * 13 + loss) / 14;
      rsiValues[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
  }

  return bars.map((bar, i) => {
    const sma = (win: number) => {
      if (i + 1 < win) return null;
      let s = 0;
      for (let j = i - win + 1; j <= i; j++) s += closes[j];
      return s / win;
    };
    const sma20 = sma(20);
    let bbUpper: number | null = null;
    let bbLower: number | null = null;
    if (sma20 != null) {
      let sq = 0;
      for (let j = i - 19; j <= i; j++) sq += (closes[j] - sma20) ** 2;
      const std = Math.sqrt(sq / 20);
      bbUpper = sma20 + 2 * std;
      bbLower = sma20 - 2 * std;
    }
    return {
      ...bar,
      sma20,
      sma50: sma(50),
      sma200: sma(200),
      bbUpper,
      bbLower,
      rsi14: rsiValues[i],
    };
  });
}

// ---------------------------------------------------------------------------
// Portfolio Correlation Matrix
// ---------------------------------------------------------------------------

export type CorrelationMatrix = {
  tickers: string[];
  /** matrix[i][j] = Pearson correlation (-1..+1) or null if insufficient overlap */
  matrix: Array<Array<number | null>>;
  avgPairwiseCorr: number | null;
};

export function buildCorrelationMatrix(
  seriesByTicker: Record<string, DailyBar[]>,
  lookbackDays = 126
): CorrelationMatrix {
  const tickers = Object.keys(seriesByTicker);
  const returnsMap = new Map<string, Map<string, number>>();

  for (const ticker of tickers) {
    const bars = [...seriesByTicker[ticker]]
      .sort((a, b) => a.t.localeCompare(b.t))
      .slice(-(lookbackDays + 1));
    const retByDate = new Map<string, number>();
    for (let i = 1; i < bars.length; i++) {
      if (bars[i - 1].close > 0 && bars[i].close > 0) {
        retByDate.set(bars[i].t, Math.log(bars[i].close / bars[i - 1].close));
      }
    }
    returnsMap.set(ticker, retByDate);
  }

  const matrix: Array<Array<number | null>> = tickers.map(() =>
    new Array(tickers.length).fill(null)
  );
  let pairSum = 0;
  let pairCount = 0;

  for (let i = 0; i < tickers.length; i++) {
    matrix[i][i] = 1;
    for (let j = i + 1; j < tickers.length; j++) {
      const a = returnsMap.get(tickers[i])!;
      const b = returnsMap.get(tickers[j])!;
      const xs: number[] = [];
      const ys: number[] = [];
      for (const [date, rA] of a.entries()) {
        const rB = b.get(date);
        if (rB != null) {
          xs.push(rA);
          ys.push(rB);
        }
      }
      const { correlation } = pearsonAndBeta(xs, ys);
      matrix[i][j] = correlation;
      matrix[j][i] = correlation;
      if (correlation != null) {
        pairSum += correlation;
        pairCount++;
      }
    }
  }

  return {
    tickers,
    matrix,
    avgPairwiseCorr: pairCount > 0 ? pairSum / pairCount : null,
  };
}
