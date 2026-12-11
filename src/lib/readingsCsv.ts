import type { ReadingEntry, ReadingSeries } from "@/types/readings";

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
    "series_name",
    "unit",
    "value",
    "value2",
    "recorded_at",
    "note",
    "source",
  ].join(",");

  const rows = readings.map((r) => {
    const s = byId.get(r.seriesId);
    return [
      csvCell(s?.name ?? r.seriesId),
      csvCell(s?.unit ?? ""),
      csvCell(r.value),
      csvCell(r.value2),
      csvCell(r.recordedAt),
      csvCell(r.note),
      csvCell(r.source),
    ].join(",");
  });

  return [header, ...rows].join("\n");
}
