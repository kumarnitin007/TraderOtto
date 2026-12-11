"use client";

import { useMemo, useState } from "react";
import "./readings.css";
import { useReadings } from "@/hooks/useReadings";
import {
  ReadingsDesktopRail,
  ReadingsMobileDock,
  type ReadingsTab,
} from "@/components/readings/ReadingsNav";
import { ReadingsOverview } from "@/components/readings/ReadingsOverview";
import { ReadingsDetail } from "@/components/readings/ReadingsDetail";
import { ReadingsTemplates } from "@/components/readings/ReadingsTemplates";
import { ReadingsTrends } from "@/components/readings/ReadingsTrends";
import { ReadingsSettingsView } from "@/components/readings/ReadingsSettings";
import { AddReadingSheet } from "@/components/readings/AddReadingSheet";
import { NewSeriesModal } from "@/components/readings/NewSeriesModal";
import { AiReviewModal } from "@/components/readings/AiReviewModal";
import {
  parseNaturalLanguageReading,
  personalizeReadingSeries,
  type PersonalizeProposal,
} from "@/lib/readingsAi";
import {
  buildReadingsCsv,
  inferDecimals,
  matchTemplateForSeriesName,
  parseReadingsCsv,
  readingDuplicateKey,
} from "@/lib/readingsCsv";
import type {
  ReadingAiOverrides,
  ReadingChartRange,
  ReadingPinLevel,
  ReadingSeries,
  ReadingTemplate,
} from "@/types/readings";

export function ReadingsWorkspace() {
  const state = useReadings();
  const [tab, setTab] = useState<ReadingsTab>("readings");
  const [selectedSeriesId, setSelectedSeriesId] = useState<string | null>(null);
  const [chartRange, setChartRange] = useState<ReadingChartRange>(
    state.settings.chartRange
  );
  const [reorderMode, setReorderMode] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);
  const [importBanner, setImportBanner] = useState<string | null>(null);

  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [addSheetSeriesId, setAddSheetSeriesId] = useState<string | undefined>(
    undefined
  );

  const [seriesModalOpen, setSeriesModalOpen] = useState(false);
  const [seriesModalTemplate, setSeriesModalTemplate] =
    useState<ReadingTemplate | null>(null);
  const [editingSeries, setEditingSeries] = useState<ReadingSeries | null>(null);

  const [aiReviewOpen, setAiReviewOpen] = useState(false);
  const [aiProposal, setAiProposal] = useState<PersonalizeProposal | null>(null);
  const [aiDraft, setAiDraft] = useState<{
    name: string;
    unit: string;
    pinLevel: ReadingPinLevel;
    userText: string;
    templateSlug?: string;
    templateId?: string;
  } | null>(null);

  const selectedSeries = useMemo(
    () => state.series.find((s) => s.id === selectedSeriesId) ?? null,
    [state.series, selectedSeriesId]
  );

  function openAdd(seriesId?: string) {
    if (state.series.length === 0) {
      setTab("templates");
      return;
    }
    setAddSheetSeriesId(seriesId ?? selectedSeriesId ?? state.series[0]?.id);
    setAddSheetOpen(true);
  }

  function handleSelectTab(next: ReadingsTab) {
    setTab(next);
    setSelectedSeriesId(null);
    setReorderMode(false);
  }

  async function handleMoveSeries(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= state.series.length) return;
    const ids = state.series.map((s) => s.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    await state.reorderSeries(ids);
  }

  function handleExportCsv() {
    const csv = buildReadingsCsv(state.series, state.readings);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `otto-readings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImportCsv(file: File) {
    setImportingCsv(true);
    setImportBanner(null);
    try {
      const text = await file.text();
      const { rows, skipped } = parseReadingsCsv(text);
      if (rows.length === 0) {
        setImportBanner("No valid rows found in CSV.");
        return;
      }

      // Group rows by series name (case-insensitive)
      const byName = new Map<string, typeof rows>();
      for (const row of rows) {
        const key = row.seriesName.toLowerCase();
        const list = byName.get(key) ?? [];
        list.push(row);
        byName.set(key, list);
      }

      const existingSeriesByName = new Map(
        state.series.map((s) => [s.name.toLowerCase(), s])
      );
      const existingKeys = new Set(
        state.readings.map((r) =>
          readingDuplicateKey(r.seriesId, r.recordedAt, r.value, r.value2)
        )
      );

      let createdSeriesCount = 0;
      let importedCount = 0;
      let duplicateCount = 0;

      for (const [key, groupRows] of byName.entries()) {
        let targetSeries = existingSeriesByName.get(key);
        if (!targetSeries) {
          const sample = groupRows[0];
          const tpl = matchTemplateForSeriesName(sample.seriesName, state.templates);
          const hasPair = groupRows.some((r) => r.value2 != null);
          targetSeries = await state.repo.createSeries({
            templateId: tpl?.id ?? null,
            templateSlug: tpl?.slug ?? null,
            name: sample.seriesName,
            unit: sample.unit || tpl?.unit || "",
            kind: hasPair ? "pair" : (tpl?.kind ?? "single"),
            decimals: tpl?.decimals ?? inferDecimals(groupRows.map((r) => r.value)),
            pinLevel: createdSeriesCount === 0 && state.series.length === 0 ? "high" : "normal",
          });
          existingSeriesByName.set(key, targetSeries);
          createdSeriesCount++;
        }

        for (const r of groupRows) {
          const dupKey = readingDuplicateKey(
            targetSeries.id,
            r.recordedAt,
            r.value,
            r.value2
          );
          if (existingKeys.has(dupKey)) {
            duplicateCount++;
            continue;
          }
          await state.repo.createReading({
            seriesId: targetSeries.id,
            value: r.value,
            value2: r.value2,
            recordedAt: r.recordedAt,
            note: r.note,
            source: r.source,
          });
          existingKeys.add(dupKey);
          importedCount++;
        }
      }

      await state.refresh();
      setTab("readings");
      setSelectedSeriesId(null);
      const parts = [
        `Imported ${importedCount} reading${importedCount === 1 ? "" : "s"}`,
      ];
      if (createdSeriesCount > 0) {
        parts.push(`created ${createdSeriesCount} series`);
      }
      if (duplicateCount > 0) {
        parts.push(`${duplicateCount} duplicate${duplicateCount === 1 ? "" : "s"} skipped`);
      }
      if (skipped > 0) {
        parts.push(`${skipped} invalid row${skipped === 1 ? "" : "s"} skipped`);
      }
      setImportBanner(`${parts.join(" · ")}.`);
    } catch (e) {
      setImportBanner(
        e instanceof Error ? e.message : "Could not import CSV."
      );
    } finally {
      setImportingCsv(false);
    }
  }

  const activeTemplate = useMemo(() => {
    if (!selectedSeries) return null;
    return (
      state.templates.find(
        (t) =>
          t.id === selectedSeries.templateId ||
          t.slug === selectedSeries.templateSlug
      ) ?? null
    );
  }, [selectedSeries, state.templates]);

  return (
    <div className="readings-root -mx-[18px] -mt-3.5 min-h-[calc(100vh-80px)] rounded-t-[24px] border border-[var(--rd-border)] lg:mx-0 lg:mt-0 lg:flex lg:min-h-[760px] lg:overflow-hidden lg:rounded-[28px]">
      <ReadingsDesktopRail
        active={tab}
        onSelect={handleSelectTab}
        onAdd={() => openAdd()}
      />

      <div className="min-w-0 flex-1 px-4 pb-28 pt-5 lg:px-7 lg:pb-8">
        {state.error && (
          <div className="mb-4 rounded-2xl border border-[var(--rd-warn)]/40 bg-[var(--rd-warn-tint)] px-4 py-3 text-xs text-[var(--rd-warn)]">
            {state.error}
          </div>
        )}
        {importBanner && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-[var(--rd-accent)]/30 bg-[var(--rd-accent-tint)] px-4 py-3 text-xs text-[var(--rd-accent)]">
            <span>{importBanner}</span>
            <button
              type="button"
              onClick={() => setImportBanner(null)}
              className="font-semibold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {state.loading ? (
          <div className="rounded-[24px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-6 text-sm text-[var(--rd-muted)]">
            Loading readings…
          </div>
        ) : selectedSeries ? (
          <ReadingsDetail
            series={selectedSeries}
            readings={state.readingsBySeries.get(selectedSeries.id) ?? []}
            templateMessages={activeTemplate?.messages ?? []}
            userMessages={state.messagesBySeries.get(selectedSeries.id) ?? []}
            chartRange={chartRange}
            onChangeChartRange={setChartRange}
            onBack={() => setSelectedSeriesId(null)}
            onEditSeries={() => {
              setEditingSeries(selectedSeries);
              setSeriesModalTemplate(null);
              setSeriesModalOpen(true);
            }}
            onAddReading={() => openAdd(selectedSeries.id)}
            onDeleteReading={(id) => void state.deleteReading(id)}
            onResetToTemplate={() =>
              void state.resetSeriesToTemplate(selectedSeries.id)
            }
            onDeleteSeries={async () => {
              await state.deleteSeries(selectedSeries.id);
              setSelectedSeriesId(null);
            }}
          />
        ) : tab === "readings" ? (
          <ReadingsOverview
            series={state.series}
            readingsBySeries={state.readingsBySeries}
            chartRange={chartRange}
            onChangeChartRange={setChartRange}
            reorderMode={reorderMode}
            onToggleReorder={() => setReorderMode((v) => !v)}
            onMoveSeries={(i, dir) => void handleMoveSeries(i, dir)}
            onSelectSeries={(id) => setSelectedSeriesId(id)}
            onOpenAdd={(id) => openAdd(id)}
            onOpenTemplates={() => setTab("templates")}
            onImportCsv={(file) => void handleImportCsv(file)}
          />
        ) : tab === "trends" ? (
          <ReadingsTrends
            series={state.series}
            readingsBySeries={state.readingsBySeries}
            chartRange={chartRange}
            onChangeChartRange={setChartRange}
            onSelectSeries={(id) => setSelectedSeriesId(id)}
          />
        ) : tab === "templates" ? (
          <ReadingsTemplates
            templates={state.templates}
            series={state.series}
            onUseTemplate={(tpl) => {
              setEditingSeries(null);
              setSeriesModalTemplate(tpl);
              setSeriesModalOpen(true);
            }}
            onCreateCustom={() => {
              setEditingSeries(null);
              setSeriesModalTemplate(null);
              setSeriesModalOpen(true);
            }}
          />
        ) : (
          <ReadingsSettingsView
            settings={state.settings}
            onUpdate={state.updateSettings}
            onImportCsv={(file) => void handleImportCsv(file)}
            onExportCsv={handleExportCsv}
            importingCsv={importingCsv}
          />
        )}
      </div>

      <ReadingsMobileDock
        active={tab}
        onSelect={handleSelectTab}
        onAdd={() => openAdd()}
      />

      <AddReadingSheet
        open={addSheetOpen}
        series={state.series}
        readingsBySeries={state.readingsBySeries}
        initialSeriesId={addSheetSeriesId}
        aiEnabled={state.settings.aiSetupHelp}
        onClose={() => setAddSheetOpen(false)}
        onSave={async (input) => {
          await state.createReading(input);
        }}
        onParseNaturalLanguage={parseNaturalLanguageReading}
      />

      <NewSeriesModal
        open={seriesModalOpen}
        baseTemplate={seriesModalTemplate}
        editingSeries={editingSeries}
        aiEnabled={state.settings.aiSetupHelp}
        onClose={() => setSeriesModalOpen(false)}
        onSaveManual={async (input, editingId) => {
          if (editingId) {
            await state.updateSeries(editingId, input);
          } else {
            const created = await state.createSeries(input);
            setTab("readings");
            setSelectedSeriesId(created.id);
          }
        }}
        onPersonalizeWithAi={async (draft) => {
          const proposal = await personalizeReadingSeries({
            name: draft.name,
            unit: draft.unit,
            userText: draft.userText,
            templateSlug: draft.templateSlug,
          });
          setAiDraft(draft);
          setAiProposal(proposal);
          setSeriesModalOpen(false);
          setAiReviewOpen(true);
        }}
      />

      <AiReviewModal
        open={aiReviewOpen}
        userNote={aiDraft?.userText ?? ""}
        proposal={aiProposal}
        templateRangeLabel={
          seriesModalTemplate &&
          seriesModalTemplate.defaultMin != null &&
          seriesModalTemplate.defaultMax != null
            ? `${seriesModalTemplate.defaultMin}–${seriesModalTemplate.defaultMax}`
            : null
        }
        onClose={() => setAiReviewOpen(false)}
        onEditManually={() => {
          setAiReviewOpen(false);
          setSeriesModalOpen(true);
        }}
        onAccept={async (selection) => {
          if (!aiDraft || !aiProposal) return;
          const overrides: ReadingAiOverrides = {};
          if (selection.acceptRange && aiProposal.range) {
            overrides.bandMin = aiProposal.range.min;
            overrides.bandMax = aiProposal.range.max;
            overrides.rangeReason = aiProposal.range.reason;
          }
          if (selection.acceptReminder && aiProposal.reminder) {
            overrides.reminder = aiProposal.reminder;
          }
          if (selection.acceptPin && aiProposal.suggestedPin) {
            overrides.pinLevel = aiProposal.suggestedPin;
          }
          const hasOverrides = Object.keys(overrides).length > 0;
          const created = await state.createSeries({
            templateId: aiDraft.templateId ?? null,
            templateSlug: aiDraft.templateSlug ?? null,
            name: aiDraft.name,
            unit: aiDraft.unit || aiProposal.unit,
            decimals: aiProposal.decimals ?? 1,
            bandMin: selection.acceptRange
              ? (aiProposal.range?.min ?? undefined)
              : undefined,
            bandMax: selection.acceptRange
              ? (aiProposal.range?.max ?? undefined)
              : undefined,
            pinLevel:
              selection.acceptPin && aiProposal.suggestedPin
                ? aiProposal.suggestedPin
                : aiDraft.pinLevel,
            reminder:
              selection.acceptReminder && aiProposal.reminder
                ? aiProposal.reminder
                : null,
            userText: aiDraft.userText || null,
            aiOverrides: hasOverrides ? overrides : null,
            aiVersion: hasOverrides || selection.acceptMessages ? 1 : null,
          });
          if (selection.acceptMessages && aiProposal.messages.length > 0) {
            await state.replaceSeriesMessages(created.id, aiProposal.messages);
          }
          setAiReviewOpen(false);
          setTab("readings");
          setSelectedSeriesId(created.id);
        }}
      />
    </div>
  );
}
