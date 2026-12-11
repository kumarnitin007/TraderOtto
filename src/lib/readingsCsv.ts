import type {
  ReadingEntry,
  ReadingSeries,
  ReadingSource,
  ReadingTemplate,
} from "@/types/readings";

function csvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildReadingsCsv(
  series: ReadingSeries[],
  readings: ReadingEntry[]
): string {
  const byId = new Map(series.map((s) => [s.id, s]));
  const header = [
    "series",
    "unit",
    "date",
    "value",
    "value2",
    "note",
    "source",
  ].join(",");

  const rows = readings.map((r) => {
    const s = byId.get(r.seriesId);
    return [
      csvCell(s?.name ?? r.seriesId),
      csvCell(s?.unit ?? ""),
      csvCell(r.recordedAt),
      csvCell(r.value),
      csvCell(r.value2),
      csvCell(r.note),
      csvCell(r.source),
    ].join(",");
  });

  return [header, ...rows].join("\n");
}

export type ParsedCsvReadingRow = {
  seriesName: string;
  unit: string;
  recordedAt: string;
  value: number;
  value2: number | null;
  note: string | null;
  source: ReadingSource;
};

/** RFC-4180 style CSV line parser supporting quoted fields and escaped quotes. */
function parseCsvLines(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const clean = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) {
        rows.push(row);
      }
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== "")) {
      rows.push(row);
    }
  }
  return rows;
}

function normalizeRecordedAt(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Date-only YYYY-MM-DD -> noon UTC to avoid timezone day-shift
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T12:00:00.000Z`;
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

function normalizeSource(raw: string | undefined): ReadingSource {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "manual" || v === "nl" || v === "import") return v;
  return "import";
}

export function parseReadingsCsv(csvText: string): {
  rows: ParsedCsvReadingRow[];
  skipped: number;
} {
  const lines = parseCsvLines(csvText);
  if (lines.length < 2) return { rows: [], skipped: 0 };

  const headers = lines[0].map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => {
    for (const n of names) {
      const idx = headers.indexOf(n);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const seriesIdx = col("series", "series_name", "name");
  const unitIdx = col("unit", "units");
  const dateIdx = col("date", "recorded_at", "timestamp");
  const valIdx = col("value", "val");
  const val2Idx = col("value2", "val2");
  const noteIdx = col("note", "notes");
  const sourceIdx = col("source");

  if (seriesIdx < 0 || dateIdx < 0 || valIdx < 0) {
    throw new Error(
      "CSV must include header columns: series, date (or recorded_at), and value."
    );
  }

  const rows: ParsedCsvReadingRow[] = [];
  let skipped = 0;

  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i];
    const seriesName = (cells[seriesIdx] ?? "").trim();
    const recordedAt = normalizeRecordedAt(cells[dateIdx] ?? "");
    const rawVal = (cells[valIdx] ?? "").trim();
    const value = Number(rawVal);

    if (!seriesName || !recordedAt || rawVal === "" || !Number.isFinite(value)) {
      skipped++;
      continue;
    }

    const rawVal2 = val2Idx >= 0 ? (cells[val2Idx] ?? "").trim() : "";
    const value2 =
      rawVal2 !== "" && Number.isFinite(Number(rawVal2)) ? Number(rawVal2) : null;

    rows.push({
      seriesName,
      unit: unitIdx >= 0 ? (cells[unitIdx] ?? "").trim() : "",
      recordedAt,
      value,
      value2,
      note: noteIdx >= 0 ? (cells[noteIdx] ?? "").trim() || null : null,
      source: sourceIdx >= 0 ? normalizeSource(cells[sourceIdx]) : "import",
    });
  }

  return { rows, skipped };
}

export function matchTemplateForSeriesName(
  seriesName: string,
  templates: ReadingTemplate[]
): ReadingTemplate | null {
  const norm = seriesName.trim().toLowerCase();
  return (
    templates.find(
      (t) =>
        t.slug !== "blank" &&
        (t.name.toLowerCase() === norm ||
          t.slug.replace(/_/g, " ") === norm)
    ) ?? null
  );
}

export function inferDecimals(values: number[]): number {
  let maxDecimals = 0;
  for (const v of values) {
    const str = String(v);
    const dot = str.indexOf(".");
    if (dot >= 0) {
      maxDecimals = Math.max(maxDecimals, str.length - dot - 1);
    }
  }
  return Math.min(2, maxDecimals);
}

export function readingDuplicateKey(
  seriesId: string,
  recordedAt: string,
  value: number,
  value2: number | null
): string {
  const day = recordedAt.slice(0, 10);
  return `${seriesId}|${day}|${value}|${value2 ?? ""}`;
}
