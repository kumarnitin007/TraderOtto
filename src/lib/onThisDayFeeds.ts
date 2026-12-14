import { daysBetween, LIFE_CATEGORY_LABEL, lifeDaysUntil, nextLifeDate } from "@/lib/life";
import type { LifeItem } from "@/types/life";

export type HolidayRegion = "US_IN" | "US" | "IN" | "none";

export type HolidayCountry = "US" | "IN";

export const HOLIDAY_COUNTRY_STYLE: Record<
  HolidayCountry,
  { label: string; short: string; bg: string; softBg: string; border: string }
> = {
  US: {
    label: "US holiday",
    short: "US",
    bg: "#2b5ea8",
    softBg: "rgba(43, 94, 168, 0.14)",
    border: "rgba(43, 94, 168, 0.35)",
  },
  IN: {
    label: "India holiday",
    short: "IN",
    bg: "#c46210",
    softBg: "rgba(196, 98, 16, 0.14)",
    border: "rgba(196, 98, 16, 0.35)",
  },
};

export type PublicHoliday = {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  country: HolidayCountry;
  daysUntil: number;
};

export type HistoryHighlight = {
  year: number;
  text: string;
  title?: string;
  url?: string;
};

export type ComingUpItem = {
  id: string;
  date: string; // YYYY-MM-DD
  daysUntil: number;
  title: string;
  subtitle: string;
  badge: string;
  source: "life" | "holiday";
  country?: HolidayCountry;
};

type RawHoliday = { date: string; name: string; localName?: string };

const HOLIDAY_CACHE_PREFIX = "otto.journal.holidays.v1.";
const HISTORY_CACHE_PREFIX = "otto.journal.history.v1.";

// Fixed-date fallback holidays when offline or if an upstream country is unavailable
function fallbackHolidaysForYear(year: number, country: "US" | "IN"): RawHoliday[] {
  if (country === "US") {
    return [
      { date: `${year}-01-01`, name: "New Year's Day" },
      { date: `${year}-06-19`, name: "Juneteenth" },
      { date: `${year}-07-04`, name: "Independence Day" },
      { date: `${year}-11-11`, name: "Veterans Day" },
      { date: `${year}-12-25`, name: "Christmas Day" },
    ];
  }
  return [
    { date: `${year}-01-14`, name: "Makar Sankranti / Pongal" },
    { date: `${year}-01-26`, name: "Republic Day (India)" },
    { date: `${year}-05-01`, name: "Labour Day (India)" },
    { date: `${year}-08-15`, name: "Independence Day (India)" },
    { date: `${year}-10-02`, name: "Gandhi Jayanti" },
    { date: `${year}-12-25`, name: "Christmas Day" },
  ];
}

function readCache<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeCache<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

async function fetchYearHolidays(
  year: number,
  country: "US" | "IN"
): Promise<RawHoliday[]> {
  const cacheKey = `${HOLIDAY_CACHE_PREFIX}${year}.${country}`;
  const cached = readCache<RawHoliday[]>(cacheKey);
  if (cached && cached.length > 0) return cached;

  try {
    const res = await fetch(
      `https://date.nager.at/api/v3/PublicHolidays/${year}/${country}`
    );
    if (res.ok) {
      const data = (await res.json()) as RawHoliday[];
      if (Array.isArray(data) && data.length > 0) {
        const cleaned = data.map((h) => ({
          date: h.date,
          name: h.name || h.localName || "Holiday",
        }));
        writeCache(cacheKey, cleaned);
        return cleaned;
      }
    }
  } catch {
    // Fall through to built-in fallback
  }
  return fallbackHolidaysForYear(year, country);
}

export function regionCountries(region: HolidayRegion): ("US" | "IN")[] {
  if (region === "none") return [];
  if (region === "US") return ["US"];
  if (region === "IN") return ["IN"];
  return ["US", "IN"];
}

export async function fetchUpcomingHolidays(
  todayIso: string,
  region: HolidayRegion,
  windowDays = 45
): Promise<PublicHoliday[]> {
  const countries = regionCountries(region);
  if (countries.length === 0) return [];

  const today = new Date(`${todayIso}T00:00:00`);
  const year = today.getFullYear();
  const years = today.getMonth() >= 10 ? [year, year + 1] : [year];

  const results = await Promise.all(
    years.flatMap((y) =>
      countries.map(async (country) => {
        const list = await fetchYearHolidays(y, country);
        return list.map((h) => ({ ...h, country }));
      })
    )
  );

  const flat = results.flat();
  const seen = new Set<string>();
  const upcoming: PublicHoliday[] = [];

  for (const h of flat) {
    const d = new Date(`${h.date}T00:00:00`);
    if (Number.isNaN(d.getTime())) continue;
    const diff = daysBetween(today, d);
    if (diff < 0 || diff > windowDays) continue;
    const dedup = `${h.date}|${h.name.toLowerCase()}`;
    if (seen.has(dedup)) continue;
    seen.add(dedup);
    upcoming.push({
      id: `${h.country}-${h.date}-${h.name}`,
      date: h.date,
      name: h.name,
      country: h.country,
      daysUntil: diff,
    });
  }

  return upcoming.sort(
    (a, b) => a.daysUntil - b.daysUntil || a.name.localeCompare(b.name)
  );
}

export async function fetchHistoryHighlights(
  todayIso: string,
  limit = 5
): Promise<HistoryHighlight[]> {
  const [, month, day] = todayIso.split("-");
  if (!month || !day) return [];

  const cacheKey = `${HISTORY_CACHE_PREFIX}${month}-${day}`;
  const cached = readCache<HistoryHighlight[]>(cacheKey);
  if (cached && cached.length > 0) return cached.slice(0, limit);

  try {
    const res = await fetch(
      `https://api.wikimedia.org/feed/v1/wikipedia/en/onthisday/selected/${month}/${day}`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      selected?: {
        year?: number;
        text?: string;
        pages?: {
          normalizedtitle?: string;
          content_urls?: { desktop?: { page?: string } };
        }[];
      }[];
    };
    const items = (data.selected ?? [])
      .filter((e) => typeof e.year === "number" && typeof e.text === "string" && e.text.trim())
      .slice(0, 8)
      .map((e) => ({
        year: e.year!,
        text: e.text!.trim(),
        title: e.pages?.[0]?.normalizedtitle,
        url: e.pages?.[0]?.content_urls?.desktop?.page,
      }));
    if (items.length > 0) writeCache(cacheKey, items);
    return items.slice(0, limit);
  } catch {
    return [];
  }
}

export function buildComingUpList(
  todayIso: string,
  lifeItems: LifeItem[],
  holidays: PublicHoliday[],
  windowDays = 45
): ComingUpItem[] {
  const today = new Date(`${todayIso}T00:00:00`);
  const items: ComingUpItem[] = [];

  for (const life of lifeItems) {
    const days = lifeDaysUntil(life, today);
    if (days < 1 || days > windowDays) continue;
    const nextDate = nextLifeDate(life, today);
    const iso = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(nextDate.getDate()).padStart(2, "0")}`;
    items.push({
      id: `life-${life.id}`,
      date: iso,
      daysUntil: days,
      title: life.name,
      subtitle: life.notes?.trim() || LIFE_CATEGORY_LABEL[life.category],
      badge: LIFE_CATEGORY_LABEL[life.category],
      source: "life",
    });
  }

  for (const h of holidays) {
    if (h.daysUntil < 0 || h.daysUntil > windowDays) continue;
    items.push({
      id: `hol-${h.id}`,
      date: h.date,
      daysUntil: h.daysUntil,
      title: h.name,
      subtitle: h.country === "US" ? "US public holiday" : "India holiday",
      badge: h.country,
      source: "holiday",
      country: h.country,
    });
  }

  return items.sort(
    (a, b) => a.daysUntil - b.daysUntil || a.title.localeCompare(b.title)
  );
}

export function formatCountdown(days: number): string {
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  return `In ${days}d`;
}
