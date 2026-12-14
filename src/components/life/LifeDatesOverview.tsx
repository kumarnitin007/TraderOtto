"use client";

import { Star } from "lucide-react";
import { LIFE_CATEGORY_LABEL, lifeCountdownLabel, lifeOccasionLabel } from "@/lib/life";
import { HOLIDAY_COUNTRY_STYLE, type PublicHoliday } from "@/lib/onThisDayFeeds";
import type { LifeCategory, LifeItem } from "@/types/life";

export const LIFE_COLORS: Record<LifeCategory, string> = {
  birthday: "#3f68a0",
  anniversary: "#bd5038",
  holiday: "#75507a",
  special: "#3e8179",
  other: "#ad7d22",
};

export type LifeDateRow = { item: LifeItem; days: number };

const HORIZON_DAYS = 100;
const TICKS = [0, 25, 50, 75, 100];
const LANES: { label: string; categories: LifeCategory[] }[] = [
  { label: "Birthdays", categories: ["birthday"] },
  { label: "Anniversaries", categories: ["anniversary"] },
  { label: "Holidays & special", categories: ["holiday", "special", "other"] },
];

function initials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "•";
}

/**
 * Desktop-only overview for the Dates tab: next-up cards, milestones, and a
 * "Next 100 days" timeline. Hidden below the desk breakpoint.
 */
export function LifeDatesOverview({
  rows,
  milestones,
  holidays = [],
}: {
  rows: LifeDateRow[];
  milestones: LifeDateRow[];
  holidays?: PublicHoliday[];
}) {
  const [next, then] = rows;
  const upcomingWindow = rows.filter((row) => row.days >= 0 && row.days <= HORIZON_DAYS);
  const holidayWindow = holidays.filter((h) => h.daysUntil >= 0 && h.daysUntil <= HORIZON_DAYS);

  return (
    <div className="mb-5 hidden space-y-4 desk:block">
      <div className="grid grid-cols-[1.3fr_1fr_1.2fr] gap-3">
        <div className="rounded-2xl bg-otto-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-otto-text-faint">Next up</p>
          {next ? (
            <div className="mt-3 flex items-center gap-3">
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold text-white"
                style={{ background: LIFE_COLORS[next.item.category] }}
              >
                {initials(next.item.name)}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-extrabold">{next.item.name}</span>
                <span className="block truncate text-[12px] text-otto-text-dim">
                  {[lifeOccasionLabel(next.item), LIFE_CATEGORY_LABEL[next.item.category]].filter(Boolean).join(" · ")}
                </span>
              </span>
            </div>
          ) : (
            <p className="mt-3 text-[13px] text-otto-text-dim">Nothing scheduled yet</p>
          )}
          {next && <p className="mt-3 text-[22px] font-extrabold tracking-[-0.3px]">{lifeCountdownLabel(next.days)}</p>}
        </div>

        <div className="rounded-2xl bg-otto-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-otto-text-faint">Then</p>
          {then ? (
            <>
              <p className="mt-3 truncate text-[15px] font-extrabold">{then.item.name}</p>
              <p className="truncate text-[12px] text-otto-text-dim">{LIFE_CATEGORY_LABEL[then.item.category]}</p>
              <p className="mt-3 text-[22px] font-extrabold tracking-[-0.3px]">{lifeCountdownLabel(then.days)}</p>
            </>
          ) : (
            <p className="mt-3 text-[13px] text-otto-text-dim">Add one more date to see it here</p>
          )}
        </div>

        <div className="rounded-2xl bg-otto-surface p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-otto-text-faint">Milestones</p>
          {milestones.length ? (
            <ul className="mt-3 space-y-2.5">
              {milestones.slice(0, 3).map(({ item, days }) => (
                <li key={item.id} className="flex items-center gap-2.5">
                  <Star size={14} className="shrink-0 fill-current text-otto-amber" />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-bold">{item.name}</span>
                  <span className="shrink-0 text-[12px] font-extrabold text-otto-text-dim">
                    {lifeCountdownLabel(days)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-[13px] text-otto-text-dim">Mark a date as a milestone to track it here</p>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-otto-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-[14px] font-extrabold">Next 100 days</p>
            <p className="text-[12px] text-otto-text-dim">
              {upcomingWindow.length + holidayWindow.length
                ? `${upcomingWindow.length} ${upcomingWindow.length === 1 ? "date" : "dates"}${
                    holidayWindow.length ? ` · ${holidayWindow.length} public holidays` : ""
                  }`
                : "Nothing in the window"}
            </p>
          </div>
          {holidayWindow.length > 0 && (
            <div className="flex items-center gap-3 text-[11px] font-semibold text-otto-text-dim">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: HOLIDAY_COUNTRY_STYLE.US.bg }} />
                US
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: HOLIDAY_COUNTRY_STYLE.IN.bg }} />
                IN
              </span>
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          {LANES.map((lane) => (
            <div key={lane.label} className="grid grid-cols-[130px_minmax(0,1fr)] items-center gap-3">
              <span className="text-[12px] font-semibold text-otto-text-dim">{lane.label}</span>
              <div className="relative h-6">
                <div className="absolute inset-y-0 left-0 right-0 border-b border-otto-divider" />
                {TICKS.map((tick) => (
                  <span
                    key={tick}
                    className="absolute inset-y-0 w-px bg-otto-divider"
                    style={{ left: `${(tick / HORIZON_DAYS) * 100}%` }}
                  />
                ))}
                {upcomingWindow
                  .filter((row) => lane.categories.includes(row.item.category))
                  .map(({ item, days }) => (
                    <span
                      key={item.id}
                      title={`${item.name} · ${lifeCountdownLabel(days)}`}
                      className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-otto-surface"
                      style={{ left: `${(days / HORIZON_DAYS) * 100}%`, background: LIFE_COLORS[item.category] }}
                    />
                  ))}
                {lane.categories.includes("holiday") &&
                  holidayWindow.map((h) => (
                    <span
                      key={h.id}
                      title={`${h.name} (${h.country}) · ${lifeCountdownLabel(h.daysUntil)}`}
                      className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-otto-surface"
                      style={{
                        left: `${(h.daysUntil / HORIZON_DAYS) * 100}%`,
                        background: HOLIDAY_COUNTRY_STYLE[h.country].bg,
                      }}
                    />
                  ))}
              </div>
            </div>
          ))}

          <div className="grid grid-cols-[130px_minmax(0,1fr)] items-center gap-3">
            <span />
            <div className="relative h-4 text-[10.5px] font-semibold text-otto-text-faint">
              {TICKS.map((tick) => (
                <span
                  key={tick}
                  className={`absolute top-0 whitespace-nowrap ${
                    tick === 0 ? "" : tick === HORIZON_DAYS ? "-translate-x-full" : "-translate-x-1/2"
                  }`}
                  style={{ left: `${(tick / HORIZON_DAYS) * 100}%` }}
                >
                  {tick === 0 ? "Today" : `${tick}d`}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
