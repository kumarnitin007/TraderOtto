"use client";

import { useRef } from "react";
import { Download, Upload } from "lucide-react";
import type { ReadingsSettings } from "@/types/readings";

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex min-h-[52px] cursor-pointer items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="text-sm font-medium text-[var(--rd-text)]">{label}</div>
        {description && (
          <div className="text-xs text-[var(--rd-muted)]">{description}</div>
        )}
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 accent-[var(--rd-accent)]"
      />
    </label>
  );
}

export function ReadingsSettingsView({
  settings,
  onUpdate,
  onImportCsv,
  onExportCsv,
  importingCsv,
}: {
  settings: ReadingsSettings;
  onUpdate: (patch: Partial<ReadingsSettings>) => void;
  onImportCsv: (file: File) => void;
  onExportCsv: () => void;
  importingCsv?: boolean;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
      </header>

      <section className="rounded-[22px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-4">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--rd-muted)]">
          Display
        </h2>
        <div className="divide-y divide-[var(--rd-border)]">
          <div className="flex min-h-[48px] items-center justify-between gap-3 py-2">
            <span className="text-sm font-medium">Default sort</span>
            <select
              aria-label="Default sort"
              value={settings.defaultSort}
              onChange={(e) =>
                onUpdate({
                  defaultSort: e.target.value as ReadingsSettings["defaultSort"],
                })
              }
              className="rounded-lg border border-[var(--rd-border)] bg-[var(--rd-bg)] px-2.5 py-1.5 text-xs text-[var(--rd-text)]"
            >
              <option value="priority">Priority</option>
              <option value="name">Name</option>
              <option value="recent">Most recent</option>
            </select>
          </div>
          <div className="flex min-h-[48px] items-center justify-between gap-3 py-2">
            <span className="text-sm font-medium">Chart range</span>
            <select
              aria-label="Default chart range"
              value={settings.chartRange}
              onChange={(e) =>
                onUpdate({
                  chartRange: e.target.value as ReadingsSettings["chartRange"],
                })
              }
              className="rounded-lg border border-[var(--rd-border)] bg-[var(--rd-bg)] px-2.5 py-1.5 text-xs text-[var(--rd-text)]"
            >
              <option value="1y">1y</option>
              <option value="5y">5y</option>
              <option value="all">All</option>
            </select>
          </div>
          <div className="flex min-h-[48px] items-center justify-between gap-3 py-2">
            <span className="text-sm font-medium">Units</span>
            <select
              aria-label="Units"
              value={settings.units}
              onChange={(e) =>
                onUpdate({
                  units: e.target.value as ReadingsSettings["units"],
                })
              }
              className="rounded-lg border border-[var(--rd-border)] bg-[var(--rd-bg)] px-2.5 py-1.5 text-xs text-[var(--rd-text)]"
            >
              <option value="imperial">lb · °F</option>
              <option value="metric">kg · °C</option>
            </select>
          </div>
        </div>
      </section>

      <section className="rounded-[22px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-4">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--rd-muted)]">
          AI Setup
        </h2>
        <div className="divide-y divide-[var(--rd-border)]">
          <ToggleRow
            label="AI setup help"
            description="Sends only the name, unit and your note. Never your readings."
            checked={settings.aiSetupHelp}
            onChange={(aiSetupHelp) => onUpdate({ aiSetupHelp })}
          />
          <ToggleRow
            label="Use templates first"
            description="Skip AI for common readings."
            checked={settings.useTemplatesFirst}
            onChange={(useTemplatesFirst) => onUpdate({ useTemplatesFirst })}
          />
        </div>
      </section>

      <section className="rounded-[22px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-4">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--rd-muted)]">
          Reminders
        </h2>
        <div className="divide-y divide-[var(--rd-border)]">
          <div className="flex min-h-[48px] items-center justify-between gap-3 py-2">
            <span className="text-sm font-medium">Default time</span>
            <input
              type="time"
              aria-label="Default reminder time"
              value={settings.defaultReminderTime}
              onChange={(e) => onUpdate({ defaultReminderTime: e.target.value })}
              className="rounded-lg border border-[var(--rd-border)] bg-[var(--rd-bg)] px-2.5 py-1.5 text-xs text-[var(--rd-text)]"
            />
          </div>
          <ToggleRow
            label="Add to Events"
            description="Show due readings in your Events feed."
            checked={settings.addToEvents}
            onChange={(addToEvents) => onUpdate({ addToEvents })}
          />
        </div>
      </section>

      <section className="rounded-[22px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-4">
        <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--rd-muted)]">
          Data and Privacy
        </h2>
        <div className="divide-y divide-[var(--rd-border)]">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportCsv(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={importingCsv}
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[48px] w-full items-center justify-between py-2 text-left text-sm font-medium text-[var(--rd-text)] disabled:opacity-50"
          >
            <span>{importingCsv ? "Importing CSV…" : "Import CSV"}</span>
            <Upload size={16} className="text-[var(--rd-muted)]" />
          </button>
          <button
            type="button"
            onClick={onExportCsv}
            className="flex min-h-[48px] w-full items-center justify-between py-2 text-left text-sm font-medium text-[var(--rd-text)]"
          >
            <span>Export CSV</span>
            <Download size={16} className="text-[var(--rd-muted)]" />
          </button>
          <ToggleRow
            label="Lock with Vault auto-lock"
            description="Require unlock before opening Readings."
            checked={settings.lockWithVault}
            onChange={(lockWithVault) => onUpdate({ lockWithVault })}
          />
          <ToggleRow
            label="Hide from other profiles"
            description="Keep all series and readings strictly on your account."
            checked={settings.hideFromOtherProfiles}
            onChange={(hideFromOtherProfiles) => onUpdate({ hideFromOtherProfiles })}
          />
        </div>
      </section>
    </div>
  );
}
