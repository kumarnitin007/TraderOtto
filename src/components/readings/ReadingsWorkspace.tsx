"use client";

import { useState } from "react";
import "./readings.css";
import { useReadings } from "@/hooks/useReadings";
import {
  ReadingsDesktopRail,
  ReadingsMobileDock,
  type ReadingsTab,
} from "@/components/readings/ReadingsNav";

export function ReadingsWorkspace() {
  const state = useReadings();
  const [tab, setTab] = useState<ReadingsTab>("readings");

  return (
    <div className="readings-root -mx-[18px] -mt-3.5 min-h-[calc(100vh-80px)] rounded-t-[24px] border border-[var(--rd-border)] lg:mx-0 lg:mt-0 lg:flex lg:min-h-[760px] lg:rounded-[28px] lg:overflow-hidden">
      <ReadingsDesktopRail active={tab} onSelect={setTab} onAdd={() => setTab("templates")} />
      <div className="min-w-0 flex-1 px-4 pb-28 pt-5 lg:px-7 lg:pb-8">
        <header className="mb-5 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Readings</h1>
            <p className="text-xs text-[var(--rd-muted)]">
              {state.series.length === 0
                ? "Start from a template or create a custom series"
                : `${state.series.length} series tracked`}
            </p>
          </div>
        </header>
        {state.loading ? (
          <div className="rounded-[24px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-6 text-sm text-[var(--rd-muted)]">
            Loading readings…
          </div>
        ) : (
          <div className="rounded-[24px] border border-[var(--rd-border)] bg-[var(--rd-card)] p-6 text-sm text-[var(--rd-soft)]">
            Empty state shell ready ({tab}).
          </div>
        )}
      </div>
      <ReadingsMobileDock active={tab} onSelect={setTab} onAdd={() => setTab("templates")} />
    </div>
  );
}
