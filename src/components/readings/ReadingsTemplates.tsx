"use client";

import type { ReadingSeries, ReadingTemplate } from "@/types/readings";

function templateRangeLabel(t: ReadingTemplate): string {
  if (t.defaultMin == null && t.defaultMax == null) return "Name, unit and range set by you";
  const primary = `${t.defaultMin}–${t.defaultMax}`;
  if (t.kind === "pair" && t.defaultMin2 != null && t.defaultMax2 != null) {
    return `${t.unit} · starting range ${primary} / ${t.defaultMin2}–${t.defaultMax2}`;
  }
  return `${t.unit} · starting range ${primary}`;
}

export function ReadingsTemplates({
  templates,
  series,
  onUseTemplate,
  onCreateCustom,
}: {
  templates: ReadingTemplate[];
  series: ReadingSeries[];
  onUseTemplate: (template: ReadingTemplate) => void;
  onCreateCustom: () => void;
}) {
  const addedSlugs = new Set(
    series.map((s) => s.templateSlug ?? s.templateId).filter(Boolean)
  );

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Templates</h1>
        <p className="mt-1 text-xs text-[var(--rd-muted)]">
          Ready-made readings. No AI needed. Starting ranges are editable.
        </p>
      </header>

      <div className="space-y-2.5">
        {templates.map((t) => {
          const isBlank = t.slug === "blank";
          const added = !isBlank && (addedSlugs.has(t.slug) || addedSlugs.has(t.id));
          return (
            <div
              key={t.id}
              className="flex items-center justify-between gap-3 rounded-[20px] border border-[var(--rd-border)] bg-[var(--rd-card)] px-4 py-3.5"
            >
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-[var(--rd-text)]">{t.name}</div>
                <div className="mt-0.5 text-xs text-[var(--rd-muted)]">
                  {templateRangeLabel(t)}
                </div>
                {!isBlank && (
                  <div className="mt-2 h-1.5 w-32 rounded-full bg-[var(--rd-border)]">
                    <div className="ml-6 h-1.5 w-16 rounded-full bg-[var(--rd-accent-tint)]" />
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onUseTemplate(t)}
                className={`min-h-[40px] shrink-0 rounded-full px-4 text-xs font-semibold ${
                  added
                    ? "bg-[var(--rd-accent-tint)] text-[var(--rd-accent)]"
                    : "border border-[var(--rd-border-strong)] bg-[var(--rd-dock)] text-[var(--rd-text)]"
                }`}
              >
                {added ? "Added" : "Use"}
              </button>
            </div>
          );
        })}
      </div>

      {/* Custom reading CTA card */}
      <div className="rounded-[24px] border border-[var(--rd-border-strong)] bg-[var(--rd-card)] p-5">
        <div className="text-sm font-semibold text-[var(--rd-text)]">
          Something else?
        </div>
        <p className="mt-1 text-xs text-[var(--rd-muted)]">
          Describe it and AI proposes the unit, range and messages for you to review.
        </p>
        <button
          type="button"
          onClick={onCreateCustom}
          className="mt-4 min-h-[44px] rounded-full bg-[var(--rd-accent)] px-5 text-xs font-semibold text-[var(--rd-on-accent)]"
        >
          Create custom reading
        </button>
      </div>
    </div>
  );
}
