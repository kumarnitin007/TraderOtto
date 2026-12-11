import { describe, expect, it } from "vitest";
import {
  buildReadingsCsv,
  inferDecimals,
  matchTemplateForSeriesName,
  parseReadingsCsv,
} from "@/lib/readingsCsv";
import { SEED_READING_TEMPLATES } from "@/lib/readingsTemplates";

const SAMPLE_CSV = `series,unit,date,value,value2,note,source
Weight,lb,2024-09-16,139.6,,,import
Weight,lb,2026-12-10,140,,Approximate current weight,manual
Blood pressure,mmHg,2026-07-31,112,60,,import
BMI,,2026-08-03,22.35,,,import
Temperature,°F,2024-09-16,97.4,,,import
`;

describe("readingsCsv", () => {
  it("parses series, unit, date, value, value2, note, and source", () => {
    const { rows, skipped } = parseReadingsCsv(SAMPLE_CSV);
    expect(skipped).toBe(0);
    expect(rows).toHaveLength(5);

    expect(rows[0]).toEqual({
      seriesName: "Weight",
      unit: "lb",
      recordedAt: "2024-09-16T12:00:00.000Z",
      value: 139.6,
      value2: null,
      note: null,
      source: "import",
    });

    expect(rows[1].note).toBe("Approximate current weight");
    expect(rows[1].source).toBe("manual");

    expect(rows[2].seriesName).toBe("Blood pressure");
    expect(rows[2].value).toBe(112);
    expect(rows[2].value2).toBe(60);

    expect(rows[3].seriesName).toBe("BMI");
    expect(rows[3].unit).toBe("");
    expect(rows[3].value).toBe(22.35);
  });

  it("matches known templates by name and infers decimals", () => {
    expect(matchTemplateForSeriesName("Weight", SEED_READING_TEMPLATES)?.slug).toBe(
      "weight"
    );
    expect(
      matchTemplateForSeriesName("Blood pressure", SEED_READING_TEMPLATES)?.slug
    ).toBe("blood_pressure");
    expect(matchTemplateForSeriesName("BMI", SEED_READING_TEMPLATES)).toBeNull();

    expect(inferDecimals([163, 158])).toBe(0);
    expect(inferDecimals([139.6, 145])).toBe(1);
    expect(inferDecimals([22.35, 24.6])).toBe(2);
  });

  it("round-trips with buildReadingsCsv", () => {
    const csv = buildReadingsCsv(
      [
        {
          id: "s1",
          userId: "u1",
          templateId: null,
          name: "Weight",
          unit: "lb",
          decimals: 1,
          kind: "single",
          bandMin: 120,
          bandMax: 161,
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
        },
      ],
      [
        {
          id: "r1",
          seriesId: "s1",
          userId: "u1",
          value: 140,
          value2: null,
          recordedAt: "2026-12-10T12:00:00.000Z",
          note: "Morning, fasted",
          source: "manual",
        },
      ]
    );
    const { rows } = parseReadingsCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].seriesName).toBe("Weight");
    expect(rows[0].value).toBe(140);
    expect(rows[0].note).toBe("Morning, fasted");
  });
});
