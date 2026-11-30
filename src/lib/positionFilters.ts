import type { PositionFocusFilter } from "@/lib/positionFocus";
import type { PositionRiskThresholds } from "@/types/notification";

export type PositionFilterPrefs = {
  /** Filters shown on the Positions page, in the order of POSITION_FILTERS. */
  enabled: PositionFocusFilter[];
  /** The Risk filter matches Risk Analyzer scores above this number. */
  riskMin: number;
  /** The Expiring filter matches trades with at most this many days left. */
  expiringDays: number;
};

export type PositionFilterDef = {
  id: PositionFocusFilter;
  /** Name in the settings list. */
  name: string;
  /** One line in the settings list. */
  detail: string;
};

export const POSITION_FILTERS: PositionFilterDef[] = [
  {
    id: "focus",
    name: "Focus",
    detail: "Close to a short strike, using most of its time, or losing.",
  },
  {
    id: "near",
    name: "Near",
    detail: "Stock is close to the nearest short strike.",
  },
  {
    id: "time",
    name: "Time",
    detail: "Most of the open-to-expiry time has been used.",
  },
  {
    id: "losing",
    name: "Losing",
    detail: "Live option mark shows an unrealized loss.",
  },
  {
    id: "winning",
    name: "Winning",
    detail: "Live option mark shows an unrealized gain.",
  },
  {
    id: "itm",
    name: "ITM",
    detail: "Stock is through the nearest short strike.",
  },
  {
    id: "otm",
    name: "OTM",
    detail: "Stock is on the safe side of the nearest short strike.",
  },
  {
    id: "risk",
    name: "Risk above a score",
    detail: "Risk Analyzer score is above a number you choose.",
  },
  {
    id: "expiring",
    name: "Expiring soon",
    detail: "Expires within a number of days you choose.",
  },
  {
    id: "earnings",
    name: "Earnings",
    detail: "Earnings fall before the trade expires.",
  },
  {
    id: "all",
    name: "All",
    detail: "Every open position.",
  },
];

export const RISK_MIN_RANGE = { min: 1, max: 99 };
export const EXPIRING_DAYS_RANGE = { min: 1, max: 365 };

export const DEFAULT_POSITION_FILTER_PREFS: PositionFilterPrefs = {
  enabled: ["focus", "near", "time", "losing", "all"],
  riskMin: 60,
  expiringDays: 7,
};

const KNOWN = new Set<PositionFocusFilter>(POSITION_FILTERS.map((f) => f.id));

function clampInt(value: unknown, range: { min: number; max: number }, fallback: number) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(range.max, Math.max(range.min, n));
}

/** Accepts anything saved on a device or account and returns safe preferences. */
export function normalizePositionFilterPrefs(value: unknown): PositionFilterPrefs {
  const raw =
    value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const picked = Array.isArray(raw.enabled)
    ? new Set(
        raw.enabled.filter(
          (id): id is PositionFocusFilter =>
            typeof id === "string" && KNOWN.has(id as PositionFocusFilter)
        )
      )
    : null;
  const enabled = picked
    ? POSITION_FILTERS.map((f) => f.id).filter((id) => picked.has(id))
    : [...DEFAULT_POSITION_FILTER_PREFS.enabled];
  return {
    // Always keep at least one filter so the page is never left without a list.
    enabled: enabled.length ? enabled : ["all"],
    riskMin: clampInt(raw.riskMin, RISK_MIN_RANGE, DEFAULT_POSITION_FILTER_PREFS.riskMin),
    expiringDays: clampInt(
      raw.expiringDays,
      EXPIRING_DAYS_RANGE,
      DEFAULT_POSITION_FILTER_PREFS.expiringDays
    ),
  };
}

/** Text on a filter pill; the number-based filters show their current setting. */
export function positionFilterLabel(id: PositionFocusFilter, prefs: PositionFilterPrefs) {
  if (id === "risk") return `Risk > ${prefs.riskMin}`;
  if (id === "expiring") return `≤ ${prefs.expiringDays}d`;
  return POSITION_FILTERS.find((f) => f.id === id)?.name ?? id;
}

/** The line shown under the pills describing the selected filter. */
export function positionFilterHint(
  id: PositionFocusFilter,
  prefs: PositionFilterPrefs,
  thresholds: PositionRiskThresholds
) {
  switch (id) {
    case "focus":
      return `Within ${thresholds.watchStrikeDistancePct}% of a short strike, ${thresholds.watchTimeUsedPct}% of duration used, or currently losing.`;
    case "near":
      return `Stock is within ${thresholds.watchStrikeDistancePct}% of the nearest short strike.`;
    case "time":
      return `${thresholds.watchTimeUsedPct}% or more of the open-to-expiry duration has been used.`;
    case "losing":
      return "Live option mark shows an unrealized loss.";
    case "winning":
      return "Live option mark shows an unrealized gain.";
    case "itm":
      return "Stock is through the nearest short strike. Needs a live stock price.";
    case "otm":
      return "Stock is on the safe side of the nearest short strike. Needs a live stock price.";
    case "risk":
      return `Risk Analyzer score is above ${prefs.riskMin}.`;
    case "expiring":
      return `${prefs.expiringDays} day${prefs.expiringDays === 1 ? "" : "s"} or fewer until expiry.`;
    case "earnings":
      return "Earnings are scheduled before the trade expires.";
    default:
      return "Every open position.";
  }
}
