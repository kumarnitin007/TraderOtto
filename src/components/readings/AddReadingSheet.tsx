"use client";

import { useEffect, useState } from "react";
import { Minus, Plus, Sparkles, X } from "lucide-react";
import {
  describeRangeDistance,
  formatReadingValue,
  isReadingInRange,
} from "@/lib/readingsEngine";
import type { ReadingEntry, ReadingEntryInput, ReadingSeries } from "@/types/readings";

function toLocalDatetimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function AddReadingSheet({
  open,
  series,
  readingsBySeries,
  initialSeriesId,
  aiEnabled,
  onClose,
  onSave,
  onParseNaturalLanguage,
}: {
  open: boolean;
  series: ReadingSeries[];
  readingsBySeries: Map<string, ReadingEntry[]>;
  initialSeriesId?: string;
  aiEnabled: boolean;
  onClose: () => void;
  onSave: (input: ReadingEntryInput) => Promise<void>;
  onParseNaturalLanguage?: (
    text: string,
    seriesNames: string[]
  ) => Promise<{
    series: string;
    value: number;
    value2?: number | null;
    recordedAt?: string;
    confidence?: number;
  }>;
}) {
  const [selectedId, setSelectedId] = useState<string>(
    initialSeriesId ?? series[0]?.id ?? ""
  );
  const [valueStr, setValueStr] = useState("");
  const [value2Str, setValue2Str] = useState("");
  const [recordedAtLocal, setRecordedAtLocal] = useState(() =>
    toLocalDatetimeInput(new Date())
  );
  const [note, setNote] = useState("");
  const [nlText, setNlText] = useState("");
  const [nlStatus, setNlStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeSeries =
    series.find((s) => s.id === selectedId) ?? series[0] ?? null;
  const activeReadings = activeSeries
    ? readingsBySeries.get(activeSeries.id) ?? []
    : [];
  const latest = activeReadings[0] ?? null;

  useEffect(() => {
    if (!open) return;
    const id = initialSeriesId ?? series[0]?.id ?? "";
    setSelectedId(id);
    setRecordedAtLocal(toLocalDatetimeInput(new Date()));
    setNote("");
    setNlText("");
    setNlStatus(null);
    setError(null);
  }, [open, initialSeriesId, series]);

  useEffect(() => {
    if (!open || !activeSeries) return;
    const last = (readingsBySeries.get(activeSeries.id) ?? [])[0];
    if (last) {
      setValueStr(String(last.value));
      setValue2Str(last.value2 != null ? String(last.value2) : "");
    } else if (activeSeries.bandMin != null && activeSeries.bandMax != null) {
      const mid = (activeSeries.bandMin + activeSeries.bandMax) / 2;
      setValueStr(String(Number(mid.toFixed(activeSeries.decimals))));
      if (
        activeSeries.kind === "pair" &&
        activeSeries.bandMin2 != null &&
        activeSeries.bandMax2 != null
      ) {
        const mid2 = (activeSeries.bandMin2 + activeSeries.bandMax2) / 2;
        setValue2Str(String(Number(mid2.toFixed(activeSeries.decimals))));
      } else {
        setValue2Str("");
      }
    } else {
      setValueStr("");
      setValue2Str("");
    }
  }, [open, activeSeries?.id]);

  if (!open || !activeSeries) return null;

  const parsedVal = Number(valueStr);
  const parsedVal2 = value2Str.trim() === "" ? null : Number(value2Str);
  const validVal = valueStr.trim() !== "" && Number.isFinite(parsedVal);
  const step = activeSeries.decimals > 0 ? 0.5 : 1;

  const liveStatus = validVal
    ? isReadingInRange(activeSeries, { value: parsedVal, value2: parsedVal2 })
    : "no_range";
  const liveLabel = validVal
    ? describeRangeDistance(activeSeries, { value: parsedVal, value2: parsedVal2 })
    : "Enter a value";

  function nudge(delta: number) {
    const base = Number.isFinite(parsedVal) ? parsedVal : 0;
    const next = Number((base + delta).toFixed(activeSeries!.decimals));
    setValueStr(String(next));
  }

  async function handleParseNl() {
    if (!nlText.trim() || !onParseNaturalLanguage) return;
    setNlStatus("Parsing…");
    setError(null);
    try {
      const parsed = await onParseNaturalLanguage(
        nlText.trim(),
        series.map((s) => s.name)
      );
      const match = series.find(
        (s) => s.name.toLowerCase() === parsed.series.toLowerCase()
      );
      if (match) setSelectedId(match.id);
      setValueStr(String(parsed.value));
      if (parsed.value2 != null) setValue2Str(String(parsed.value2));
      if (parsed.recordedAt) {
        const d = new Date(parsed.recordedAt);
        if (!Number.isNaN(d.getTime())) setRecordedAtLocal(toLocalDatetimeInput(d));
      }
      setNlStatus("Parsed — review the fields below and tap Save reading.");
    } catch (e) {
      setNlStatus(null);
      setError(e instanceof Error ? e.message : "Could not parse text.");
    }
  }

  async function handleSave() {
    if (!validVal) {
      setError("Enter a numeric value.");
      return;
    }
    if (
      activeSeries!.kind === "pair" &&
      (parsedVal2 == null || !Number.isFinite(parsedVal2))
    ) {
      setError("Enter both values.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const iso = recordedAtLocal
        ? new Date(recordedAtLocal).toISOString()
        : new Date().toISOString();
      await onSave({
        seriesId: activeSeries!.id,
        value: parsedVal,
        value2: activeSeries!.kind === "pair" ? parsedVal2 : null,
        recordedAt: iso,
        note: note.trim() || null,
        source: nlStatus ? "nl" : "manual",
      });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save reading.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add reading"
      onClick={onClose}
    >
      <div
        className="readings-root w-full max-w-md rounded-t-[28px] border border-[var(--rd-border-strong)] bg-[var(--rd-card)] p-5 shadow-2xl sm:rounded-[28px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">Add reading</h2>
            {latest && (
              <div className="text-xs text-[var(--rd-muted)]">
                Last: {formatReadingValue(activeSeries, latest)} {activeSeries.unit} ·{" "}
                {new Date(latest.recordedAt).toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                })}
              </div>
            )}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[var(--rd-border)] text-[var(--rd-muted)]"
          >
            <X size={18} />
          </button>
        </div>

        {/* Series chips */}
        <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
          {series.map((s) => {
            const selected = s.id === activeSeries.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedId(s.id)}
                className={`min-h-[36px] shrink-0 rounded-full px-3.5 text-xs font-semibold ${
                  selected
                    ? "bg-[var(--rd-accent)] text-[var(--rd-on-accent)]"
                    : "border border-[var(--rd-border)] bg-[var(--rd-dock)] text-[var(--rd-soft)]"
                }`}
              >
                {s.name}
              </button>
            );
          })}
        </div>

        {/* Big stepper input */}
        <div className="flex flex-col items-center py-3">
          {activeSeries.kind === "pair" ? (
            <div className="flex items-center gap-2">
              <input
                type="number"
                inputMode="decimal"
                aria-label="Primary value"
                value={valueStr}
                onChange={(e) => setValueStr(e.target.value)}
                className="rd-num w-24 rounded-2xl border border-[var(--rd-border-strong)] bg-[var(--rd-bg)] px-3 py-2 text-center text-3xl text-[var(--rd-text)]"
              />
              <span className="rd-num text-2xl text-[var(--rd-muted)]">/</span>
              <input
                type="number"
                inputMode="decimal"
                aria-label="Secondary value"
                value={value2Str}
                onChange={(e) => setValue2Str(e.target.value)}
                className="rd-num w-24 rounded-2xl border border-[var(--rd-border-strong)] bg-[var(--rd-bg)] px-3 py-2 text-center text-3xl text-[var(--rd-text)]"
              />
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <button
                type="button"
                aria-label="Decrease value"
                onClick={() => nudge(-step)}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--rd-border-strong)] bg-[var(--rd-dock)] text-[var(--rd-text)]"
              >
                <Minus size={18} />
              </button>
              <div className="flex items-baseline gap-1">
                <input
                  type="number"
                  inputMode="decimal"
                  aria-label={`${activeSeries.name} value`}
                  value={valueStr}
                  onChange={(e) => setValueStr(e.target.value)}
                  className="rd-num w-32 bg-transparent text-center text-5xl text-[var(--rd-text)] focus:outline-none"
                />
                {activeSeries.unit && (
                  <span className="text-sm text-[var(--rd-muted)]">
                    {activeSeries.unit}
                  </span>
                )}
              </div>
              <button
                type="button"
                aria-label="Increase value"
                onClick={() => nudge(step)}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--rd-border-strong)] bg-[var(--rd-dock)] text-[var(--rd-text)]"
              >
                <Plus size={18} />
              </button>
            </div>
          )}

          <div className="mt-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                liveStatus === "in_range"
                  ? "bg-[var(--rd-accent-tint)] text-[var(--rd-accent)]"
                  : liveStatus === "above_range" || liveStatus === "below_range"
                    ? "bg-[var(--rd-warn-tint)] text-[var(--rd-warn)]"
                    : "bg-[var(--rd-dock)] text-[var(--rd-muted)]"
              }`}
            >
              {liveLabel}
            </span>
          </div>
        </div>

        {/* Date/time & note */}
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <input
            type="datetime-local"
            aria-label="Date and time"
            value={recordedAtLocal}
            onChange={(e) => setRecordedAtLocal(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[var(--rd-border)] bg-[var(--rd-bg)] px-3 text-xs text-[var(--rd-text)]"
          />
          <input
            type="text"
            aria-label="Note"
            placeholder="Add a note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="min-h-[44px] rounded-xl border border-[var(--rd-border)] bg-[var(--rd-bg)] px-3 text-xs text-[var(--rd-text)] placeholder:text-[var(--rd-muted)]"
          />
        </div>

        {/* Optional natural-language input */}
        {aiEnabled && onParseNaturalLanguage && (
          <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-[var(--rd-border)] bg-[var(--rd-bg)] px-3 py-1.5">
            <input
              type="text"
              aria-label="Natural language reading"
              placeholder='Or type it: "weight 140 this morning"'
              value={nlText}
              onChange={(e) => setNlText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleParseNl();
                }
              }}
              className="min-h-[36px] flex-1 bg-transparent text-xs text-[var(--rd-text)] placeholder:text-[var(--rd-muted)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleParseNl()}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[var(--rd-accent-tint)] px-2.5 text-[11px] font-semibold text-[var(--rd-accent)]"
            >
              <Sparkles size={12} /> AI
            </button>
          </div>
        )}
        {nlStatus && (
          <div className="mt-1.5 text-xs text-[var(--rd-accent)]">{nlStatus}</div>
        )}
        {error && <div className="mt-2 text-xs text-[var(--rd-warn)]">{error}</div>}

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="mt-4 min-h-[48px] w-full rounded-full bg-[var(--rd-accent)] text-sm font-semibold text-[var(--rd-on-accent)] disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save reading"}
        </button>
      </div>
    </div>
  );
}
