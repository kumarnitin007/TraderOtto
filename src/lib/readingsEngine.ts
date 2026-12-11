import type {
  ReadingEntry,
  ReadingMessageTemplate,
  ReadingSeries,
  ReadingSeriesMessage,
  ReadingTrigger,
} from "@/types/readings";

export type RangeStatus = "in_range" | "above_range" | "below_range" | "no_range";

export const TRIGGER_PRIORITY: ReadingTrigger[] = [
  "stale",
  "back_in_range",
  "new_low",
  "new_high",
  "streak_in_range",
  "above_range",
  "below_range",
  "change_30d_up",
  "change_30d_down",
  "in_range",
];

const DEFAULT_STALE_DAYS = 14;
const DEFAULT_STREAK_MIN = 3;
const DEFAULT_CHANGE_30D_PCT = 3;

export function isReadingInRange(
  series: Pick<ReadingSeries, "kind" | "bandMin" | "bandMax" | "bandMin2" | "bandMax2">,
  reading: Pick<ReadingEntry, "value" | "value2">
): RangeStatus {
  const hasPrimary = series.bandMin != null || series.bandMax != null;
  const hasSecondary =
    series.kind === "pair" && (series.bandMin2 != null || series.bandMax2 != null);

  if (!hasPrimary && !hasSecondary) return "no_range";

  const abovePrimary = series.bandMax != null && reading.value > series.bandMax;
  const belowPrimary = series.bandMin != null && reading.value < series.bandMin;

  const aboveSecondary =
    series.kind === "pair" &&
    reading.value2 != null &&
    series.bandMax2 != null &&
    reading.value2 > series.bandMax2;
  const belowSecondary =
    series.kind === "pair" &&
    reading.value2 != null &&
    series.bandMin2 != null &&
    reading.value2 < series.bandMin2;

  if (abovePrimary || aboveSecondary) return "above_range";
  if (belowPrimary || belowSecondary) return "below_range";
  return "in_range";
}

function sortNewestFirst(readings: ReadingEntry[]): ReadingEntry[] {
  return [...readings].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
}

export function countInRangeStreak(
  series: ReadingSeries,
  newestFirst: ReadingEntry[]
): number {
  let streak = 0;
  for (const r of newestFirst) {
    if (isReadingInRange(series, r) === "in_range") {
      streak += 1;
    } else {
      break;
    }
  }
  return streak;
}

export function evaluate(
  series: ReadingSeries,
  readings: ReadingEntry[],
  options?: {
    now?: Date;
    staleDays?: number;
    streakThreshold?: number;
    change30dPercent?: number;
  }
): ReadingTrigger[] {
  if (readings.length === 0) return [];

  const now = options?.now ?? new Date();
  const staleDays = options?.staleDays ?? DEFAULT_STALE_DAYS;
  const streakThreshold = options?.streakThreshold ?? DEFAULT_STREAK_MIN;
  const change30dPct = options?.change30dPercent ?? DEFAULT_CHANGE_30D_PCT;

  const sorted = sortNewestFirst(readings);
  const latest = sorted[0];
  const previous = sorted[1] ?? null;

  const triggers: ReadingTrigger[] = [];

  // Stale check
  const latestMs = Date.parse(latest.recordedAt);
  if (Number.isFinite(latestMs)) {
    const daysSince = (now.getTime() - latestMs) / (1000 * 60 * 60 * 24);
    if (daysSince >= staleDays) {
      triggers.push("stale");
    }
  }

  // Range status
  const latestStatus = isReadingInRange(series, latest);
  if (latestStatus === "in_range") {
    triggers.push("in_range");
    if (previous) {
      const prevStatus = isReadingInRange(series, previous);
      if (prevStatus === "above_range" || prevStatus === "below_range") {
        triggers.push("back_in_range");
      }
    }
  } else if (latestStatus === "above_range") {
    triggers.push("above_range");
  } else if (latestStatus === "below_range") {
    triggers.push("below_range");
  }

  // New low / new high (requires at least 2 readings so first entry isn't both)
  if (sorted.length >= 2) {
    const olderValues = sorted.slice(1).map((r) => r.value);
    const minOlder = Math.min(...olderValues);
    const maxOlder = Math.max(...olderValues);
    if (latest.value < minOlder) triggers.push("new_low");
    if (latest.value > maxOlder) triggers.push("new_high");
  }

  // Streak in range
  const streak = countInRangeStreak(series, sorted);
  if (streak >= streakThreshold) {
    triggers.push("streak_in_range");
  }

  // 30-day change
  if (Number.isFinite(latestMs) && sorted.length >= 2) {
    const cutoff = latestMs - 30 * 24 * 60 * 60 * 1000;
    const baseline = sorted.slice(1).find((r) => {
      const ms = Date.parse(r.recordedAt);
      return Number.isFinite(ms) && ms <= cutoff;
    });
    if (baseline && baseline.value !== 0) {
      const pct = ((latest.value - baseline.value) / Math.abs(baseline.value)) * 100;
      if (pct >= change30dPct) triggers.push("change_30d_up");
      if (pct <= -change30dPct) triggers.push("change_30d_down");
    }
  }

  return triggers;
}

/**
 * Merge rule: if the user has AI messages for a trigger, those replace the
 * template's messages for that trigger; other triggers still come from the template.
 */
export function resolveMessagesForTrigger(
  trigger: ReadingTrigger,
  templateMessages: ReadingMessageTemplate[],
  userMessages: Pick<ReadingSeriesMessage, "trigger" | "text" | "threshold">[]
): { trigger: ReadingTrigger; text: string }[] {
  const userForTrigger = userMessages.filter((m) => m.trigger === trigger);
  if (userForTrigger.length > 0) {
    return userForTrigger.map((m) => ({ trigger: m.trigger, text: m.text }));
  }
  return templateMessages
    .filter((m) => m.trigger === trigger)
    .map((m) => ({ trigger: m.trigger, text: m.text }));
}

export function selectMessage(
  series: ReadingSeries,
  readings: ReadingEntry[],
  templateMessages: ReadingMessageTemplate[],
  userMessages: Pick<ReadingSeriesMessage, "trigger" | "text" | "threshold">[],
  options?: {
    now?: Date;
    random?: () => number;
  }
): { trigger: ReadingTrigger; text: string } | null {
  const activeTriggers = evaluate(series, readings, { now: options?.now });
  if (activeTriggers.length === 0) return null;

  const activeSet = new Set(activeTriggers);
  for (const trigger of TRIGGER_PRIORITY) {
    if (!activeSet.has(trigger)) continue;
    const candidates = resolveMessagesForTrigger(trigger, templateMessages, userMessages);
    if (candidates.length === 0) continue;
    const rng = options?.random ?? Math.random;
    const index = Math.min(
      candidates.length - 1,
      Math.max(0, Math.floor(rng() * candidates.length))
    );
    return candidates[index];
  }
  return null;
}

export type SeriesStats = {
  latest: ReadingEntry | null;
  previous: ReadingEntry | null;
  deltaFromPrev: number | null;
  lowest: number | null;
  highest: number | null;
  streakInRange: number;
  status: RangeStatus;
  daysSinceLast: number | null;
  isStale: boolean;
};

export function computeSeriesStats(
  series: ReadingSeries,
  readings: ReadingEntry[],
  now: Date = new Date()
): SeriesStats {
  const sorted = sortNewestFirst(readings);
  const latest = sorted[0] ?? null;
  const previous = sorted[1] ?? null;

  if (!latest) {
    return {
      latest: null,
      previous: null,
      deltaFromPrev: null,
      lowest: null,
      highest: null,
      streakInRange: 0,
      status: "no_range",
      daysSinceLast: null,
      isStale: false,
    };
  }

  const values = sorted.map((r) => r.value);
  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  const deltaFromPrev = previous ? latest.value - previous.value : null;
  const status = isReadingInRange(series, latest);
  const streakInRange = countInRangeStreak(series, sorted);

  const latestMs = Date.parse(latest.recordedAt);
  const daysSinceLast = Number.isFinite(latestMs)
    ? Math.max(0, Math.floor((now.getTime() - latestMs) / (1000 * 60 * 60 * 24)))
    : null;

  return {
    latest,
    previous,
    deltaFromPrev,
    lowest,
    highest,
    streakInRange,
    status,
    daysSinceLast,
    isStale: daysSinceLast != null && daysSinceLast >= DEFAULT_STALE_DAYS,
  };
}

export function formatReadingNumber(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return "—";
  const rounded = Number(value.toFixed(decimals));
  return rounded.toString();
}

export function formatReadingValue(
  series: Pick<ReadingSeries, "kind" | "decimals">,
  reading: Pick<ReadingEntry, "value" | "value2">
): string {
  const primary = formatReadingNumber(reading.value, series.decimals);
  if (series.kind === "pair" && reading.value2 != null) {
    return `${primary}/${formatReadingNumber(reading.value2, series.decimals)}`;
  }
  return primary;
}

export function formatRangeLabel(
  series: Pick<ReadingSeries, "kind" | "bandMin" | "bandMax" | "bandMin2" | "bandMax2">
): string | null {
  if (series.bandMin == null && series.bandMax == null) return null;
  const primary =
    series.bandMin != null && series.bandMax != null
      ? `${series.bandMin}–${series.bandMax}`
      : series.bandMin != null
        ? `>= ${series.bandMin}`
        : `<= ${series.bandMax}`;
  if (series.kind === "pair" && (series.bandMin2 != null || series.bandMax2 != null)) {
    const secondary =
      series.bandMin2 != null && series.bandMax2 != null
        ? `${series.bandMin2}–${series.bandMax2}`
        : series.bandMin2 != null
          ? `>= ${series.bandMin2}`
          : `<= ${series.bandMax2}`;
    return `${primary} / ${secondary}`;
  }
  return primary;
}

export function describeRangeDistance(
  series: Pick<ReadingSeries, "kind" | "unit" | "decimals" | "bandMin" | "bandMax" | "bandMin2" | "bandMax2">,
  reading: Pick<ReadingEntry, "value" | "value2">
): string {
  const status = isReadingInRange(series, reading);
  const rangeText = formatRangeLabel(series);
  if (status === "no_range") return "No range set";
  if (status === "in_range") {
    return rangeText ? `In range ${rangeText}` : "In range";
  }
  const unitSuffix = series.unit ? ` ${series.unit}` : "";
  if (status === "above_range" && series.bandMax != null && reading.value > series.bandMax) {
    const diff = formatReadingNumber(reading.value - series.bandMax, series.decimals);
    return `${diff}${unitSuffix} above your range`;
  }
  if (status === "below_range" && series.bandMin != null && reading.value < series.bandMin) {
    const diff = formatReadingNumber(series.bandMin - reading.value, series.decimals);
    return `${diff}${unitSuffix} below your range`;
  }
  return status === "above_range" ? "Above your range" : "Below your range";
}
