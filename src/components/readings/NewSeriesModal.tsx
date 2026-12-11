"use client";

import { useEffect, useState } from "react";
import { Sparkles, X } from "lucide-react";
import type {
  ReadingKind,
  ReadingPinLevel,
  ReadingSeries,
  ReadingSeriesInput,
  ReadingTemplate,
} from "@/types/readings";

export function NewSeriesModal({
  open,
  baseTemplate,
  editingSeries,
  aiEnabled,
  onClose,
  onSaveManual,
  onPersonalizeWithAi,
}: {
  open: boolean;
  baseTemplate?: ReadingTemplate | null;
  editingSeries?: ReadingSeries | null;
  aiEnabled: boolean;
  onClose: () => void;
  onSaveManual: (input: ReadingSeriesInput, editingId?: string) => Promise<void>;
  onPersonalizeWithAi?: (draft: {
    name: string;
    unit: string;
    pinLevel: ReadingPinLevel;
    userText: string;
    templateSlug?: string;
    templateId?: string;
  }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [kind, setKind] = useState<ReadingKind>("single");
  const [decimals, setDecimals] = useState(1);
  const [bandMin, setBandMin] = useState("");
  const [bandMax, setBandMax] = useState("");
  const [bandMin2, setBandMin2] = useState("");
  const [bandMax2, setBandMax2] = useState("");
  const [pinLevel, setPinLevel] = useState<ReadingPinLevel>("high");
  const [userText, setUserText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingSeries) {
      setName(editingSeries.name);
      setUnit(editingSeries.unit);
      setKind(editingSeries.kind);
      setDecimals(editingSeries.decimals);
      setBandMin(editingSeries.bandMin != null ? String(editingSeries.bandMin) : "");
      setBandMax(editingSeries.bandMax != null ? String(editingSeries.bandMax) : "");
      setBandMin2(editingSeries.bandMin2 != null ? String(editingSeries.bandMin2) : "");
      setBandMax2(editingSeries.bandMax2 != null ? String(editingSeries.bandMax2) : "");
      setPinLevel(editingSeries.pinLevel);
      setUserText(editingSeries.userText ?? "");
    } else if (baseTemplate) {
      setName(baseTemplate.slug === "blank" ? "" : baseTemplate.name);
      setUnit(baseTemplate.unit);
      setKind(baseTemplate.kind);
      setDecimals(baseTemplate.decimals);
      setBandMin(baseTemplate.defaultMin != null ? String(baseTemplate.defaultMin) : "");
      setBandMax(baseTemplate.defaultMax != null ? String(baseTemplate.defaultMax) : "");
      setBandMin2(
        baseTemplate.defaultMin2 != null ? String(baseTemplate.defaultMin2) : ""
      );
      setBandMax2(
        baseTemplate.defaultMax2 != null ? String(baseTemplate.defaultMax2) : ""
      );
      setPinLevel("high");
      setUserText("");
    } else {
      setName("");
      setUnit("");
      setKind("single");
      setDecimals(1);
      setBandMin("");
      setBandMax("");
      setBandMin2("");
      setBandMax2("");
      setPinLevel("high");
      setUserText("");
    }
  }, [open, baseTemplate, editingSeries]);

  if (!open) return null;

  const parseOptNum = (s: string) =>
    s.trim() === "" ? null : Number.isFinite(Number(s)) ? Number(s) : null;

  async function handleManualSave() {
    if (!name.trim()) {
      setError("Enter a name.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSaveManual(
        {
          templateId: editingSeries?.templateId ?? baseTemplate?.id ?? null,
          templateSlug: editingSeries?.templateSlug ?? baseTemplate?.slug ?? null,
          name: name.trim(),
          unit: unit.trim(),
          kind,
          decimals,
          bandMin: parseOptNum(bandMin),
          bandMax: parseOptNum(bandMax),
          bandMin2: kind === "pair" ? parseOptNum(bandMin2) : null,
          bandMax2: kind === "pair" ? parseOptNum(bandMax2) : null,
          pinLevel,
          userText: userText.trim() || null,
          userEdited: Boolean(editingSeries),
        },
        editingSeries?.id
      );
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save series.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAiPersonalize() {
    if (!name.trim()) {
      setError("Enter a name first.");
      return;
    }
    if (!onPersonalizeWithAi) return;
    setBusy(true);
    setError(null);
    try {
      await onPersonalizeWithAi({
        name: name.trim(),
        unit: unit.trim(),
        pinLevel,
        userText: userText.trim(),
        templateSlug: baseTemplate?.slug,
        templateId: baseTemplate?.id,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "AI setup failed. You can set up manually.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={editingSeries ? "Edit reading series" : "New reading"}
      onClick={onClose}
    >
      <div
        className="readings-root max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[28px] border border-[var(--rd-border-strong)] bg-[var(--rd-card)] p-5 shadow-2xl sm:rounded-[28px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">
              {editingSeries ? "Edit series" : "New reading"}
            </h2>
            <p className="text-xs text-[var(--rd-muted)]">
              Tell us what you are tracking.
            </p>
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

        <div className="space-y-3.5">
          <div className="grid grid-cols-3 gap-2.5">
            <label className="col-span-2 block">
              <span className="text-xs text-[var(--rd-muted)]">Name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Weight"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--rd-border)] bg-[var(--rd-bg)] px-3 text-sm text-[var(--rd-text)]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--rd-muted)]">Unit</span>
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="lb"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--rd-border)] bg-[var(--rd-bg)] px-3 text-sm text-[var(--rd-text)]"
              />
            </label>
          </div>

          <div>
            <span className="text-xs text-[var(--rd-muted)]">Priority on your list</span>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5 rounded-full border border-[var(--rd-border)] bg-[var(--rd-bg)] p-1">
              {(["pinned", "high", "normal"] as ReadingPinLevel[]).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setPinLevel(level)}
                  className={`min-h-[36px] rounded-full text-xs font-semibold capitalize ${
                    pinLevel === level
                      ? "bg-[var(--rd-accent)] text-[var(--rd-on-accent)]"
                      : "text-[var(--rd-muted)]"
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-xs text-[var(--rd-muted)]">Range min (editable)</span>
              <input
                type="number"
                inputMode="decimal"
                value={bandMin}
                onChange={(e) => setBandMin(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--rd-border)] bg-[var(--rd-bg)] px-3 text-sm text-[var(--rd-text)]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[var(--rd-muted)]">Range max (editable)</span>
              <input
                type="number"
                inputMode="decimal"
                value={bandMax}
                onChange={(e) => setBandMax(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--rd-border)] bg-[var(--rd-bg)] px-3 text-sm text-[var(--rd-text)]"
              />
            </label>
          </div>

          {kind === "pair" && (
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="text-xs text-[var(--rd-muted)]">Second min</span>
                <input
                  type="number"
                  inputMode="decimal"
                  value={bandMin2}
                  onChange={(e) => setBandMin2(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--rd-border)] bg-[var(--rd-bg)] px-3 text-sm text-[var(--rd-text)]"
                />
              </label>
              <label className="block">
                <span className="text-xs text-[var(--rd-muted)]">Second max</span>
                <input
                  type="number"
                  inputMode="decimal"
                  value={bandMax2}
                  onChange={(e) => setBandMax2(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-[var(--rd-border)] bg-[var(--rd-bg)] px-3 text-sm text-[var(--rd-text)]"
                />
              </label>
            </div>
          )}

          <label className="block">
            <span className="text-xs text-[var(--rd-muted)]">Describe it (optional)</span>
            <textarea
              rows={3}
              value={userText}
              onChange={(e) => setUserText(e.target.value)}
              placeholder="Morning weight. I'm trying to hold around 140 lb."
              className="mt-1 w-full rounded-xl border border-[var(--rd-border)] bg-[var(--rd-bg)] p-3 text-sm text-[var(--rd-text)] placeholder:text-[var(--rd-muted)]"
            />
          </label>

          {baseTemplate && (
            <div className="flex items-center gap-2 text-xs text-[var(--rd-muted)]">
              <span>Base template:</span>
              <span className="rounded-full bg-[var(--rd-accent-tint)] px-2.5 py-0.5 font-semibold text-[var(--rd-accent)]">
                {baseTemplate.name}
              </span>
            </div>
          )}

          <p className="text-[11px] text-[var(--rd-muted)]">
            AI sees only the name, unit and your note. Never your readings.
          </p>

          {error && <div className="text-xs text-[var(--rd-warn)]">{error}</div>}

          <div className="space-y-2 pt-1">
            {!editingSeries && aiEnabled && onPersonalizeWithAi && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleAiPersonalize()}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[var(--rd-accent)] text-sm font-semibold text-[var(--rd-on-accent)] disabled:opacity-50"
              >
                <Sparkles size={16} />
                {busy ? "Preparing suggestions…" : "Personalize with AI"}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleManualSave()}
              className={`min-h-[46px] w-full rounded-full text-sm font-semibold disabled:opacity-50 ${
                !editingSeries && aiEnabled && onPersonalizeWithAi
                  ? "border border-[var(--rd-border-strong)] bg-transparent text-[var(--rd-soft)]"
                  : "bg-[var(--rd-accent)] text-[var(--rd-on-accent)]"
              }`}
            >
              {editingSeries ? "Save changes" : "Skip AI, set up manually"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
