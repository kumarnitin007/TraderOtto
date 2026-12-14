import { describe, expect, it } from "vitest";
import {
  buildComingUpList,
  formatCountdown,
  regionCountries,
} from "@/lib/onThisDayFeeds";
import type { LifeItem } from "@/types/life";

const sampleLife: LifeItem = {
  id: "l1",
  name: "Mom's birthday",
  category: "birthday",
  notes: "Call in the morning",
  month: 12,
  day: 18,
  year: 1965,
  occursOn: null,
  repeats: "yearly",
  remindDays: 7,
  milestone: true,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("onThisDayFeeds", () => {
  it("maps holiday region options to country lists", () => {
    expect(regionCountries("US_IN")).toEqual(["US", "IN"]);
    expect(regionCountries("US")).toEqual(["US"]);
    expect(regionCountries("IN")).toEqual(["IN"]);
    expect(regionCountries("none")).toEqual([]);
  });

  it("merges upcoming Life occasions and public holidays sorted by daysUntil", () => {
    const list = buildComingUpList(
      "2026-12-13",
      [sampleLife],
      [
        {
          id: "h1",
          date: "2026-12-25",
          name: "Christmas Day",
          country: "US",
          daysUntil: 12,
        },
        {
          id: "h2",
          date: "2027-01-01",
          name: "New Year's Day",
          country: "US",
          daysUntil: 19,
        },
      ],
      45
    );

    expect(list.map((i) => i.title)).toEqual([
      "Mom's birthday",
      "Christmas Day",
      "New Year's Day",
    ]);
    expect(list[0].daysUntil).toBe(5);
    expect(formatCountdown(0)).toBe("Today");
    expect(formatCountdown(1)).toBe("Tomorrow");
    expect(formatCountdown(5)).toBe("In 5d");
  });
});
