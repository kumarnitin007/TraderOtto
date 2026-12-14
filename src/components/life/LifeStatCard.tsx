"use client";

/** Summary card used in the desktop Life layouts (Habits, To-dos, Bills). */
export function LifeStatCard({
  label,
  value,
  hint,
  progress,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  /** 0–100. Renders a thin progress bar when provided. */
  progress?: number;
  tone?: "default" | "warn" | "danger";
}) {
  const valueTone =
    tone === "danger" ? "text-otto-red" : tone === "warn" ? "text-otto-amber" : "";
  return (
    <div className="rounded-2xl bg-otto-surface px-4 py-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">{label}</p>
      <p className={`mt-1 text-[22px] font-extrabold tracking-[-0.3px] ${valueTone}`}>{value}</p>
      {hint && <p className="mt-0.5 text-[12px] text-otto-text-dim">{hint}</p>}
      {progress != null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-otto-divider">
          <span
            className="block h-full rounded-full bg-otto-green transition-[width]"
            style={{ width: `${Math.max(0, Math.min(100, Math.round(progress)))}%` }}
          />
        </div>
      )}
    </div>
  );
}
