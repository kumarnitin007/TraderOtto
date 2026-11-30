"use client";

import { useEffect, useState } from "react";
import {
  SettingsGroup,
  SettingsToggleRow,
} from "@/components/settings/SettingsPrimitives";
import { useScreenOption } from "@/hooks/useScreenOption";
import {
  EXPIRING_DAYS_RANGE,
  normalizePositionFilterPrefs,
  POSITION_FILTERS,
  RISK_MIN_RANGE,
  type PositionFilterPrefs,
} from "@/lib/positionFilters";
import type { PositionFocusFilter } from "@/lib/positionFocus";

/** A number box that lets you clear it while typing and saves once it holds a valid value. */
function NumberSetting({
  label,
  value,
  min,
  max,
  suffix,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  suffix: string;
  onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  return (
    <label className="flex items-center justify-between gap-3 border-t border-otto-divider px-3.5 py-3 pl-[50px] text-[13px] text-otto-text-dim">
      <span>{label}</span>
      <span className="flex items-center gap-2">
        <input
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          step={1}
          value={draft}
          aria-label={label}
          className="w-20 text-right"
          onChange={(event) => {
            setDraft(event.target.value);
            const next = Math.round(Number(event.target.value));
            if (event.target.value !== "" && next >= min && next <= max) {
              onCommit(next);
            }
          }}
          onBlur={() => setDraft(String(value))}
        />
        <span className="w-9 text-[12px] text-otto-text-faint">{suffix}</span>
      </span>
    </label>
  );
}

export function PositionFilterSettings() {
  const [stored, setStored] = useScreenOption("positionFilters");
  const prefs = normalizePositionFilterPrefs(stored);
  const enabledCount = prefs.enabled.length;

  function save(next: Partial<PositionFilterPrefs>) {
    setStored(normalizePositionFilterPrefs({ ...prefs, ...next }));
  }

  function toggle(id: PositionFocusFilter, on: boolean) {
    if (!on && prefs.enabled.length === 1) return;
    save({
      enabled: on
        ? [...prefs.enabled, id]
        : prefs.enabled.filter((item) => item !== id),
    });
  }

  return (
    <div className="space-y-4">
      <p className="px-1 text-[12px] leading-relaxed text-otto-text-dim">
        Choose which filters appear on the Open and Tracked lists. They show in
        the order below. At least one stays on.
      </p>
      <SettingsGroup title={`Positions filters · ${enabledCount} on`}>
        {POSITION_FILTERS.map((filter, index) => {
          const on = prefs.enabled.includes(filter.id);
          return (
            <div
              key={filter.id}
              className={index > 0 ? "border-t border-otto-divider" : ""}
            >
              <SettingsToggleRow
                label={filter.name}
                detail={filter.detail}
                checked={on}
                onChange={(next) => toggle(filter.id, next)}
              />
              {filter.id === "risk" && on && (
                <NumberSetting
                  label="Show trades with a risk score above"
                  value={prefs.riskMin}
                  min={RISK_MIN_RANGE.min}
                  max={RISK_MIN_RANGE.max}
                  suffix="of 100"
                  onCommit={(riskMin) => save({ riskMin })}
                />
              )}
              {filter.id === "expiring" && on && (
                <NumberSetting
                  label="Show trades expiring within"
                  value={prefs.expiringDays}
                  min={EXPIRING_DAYS_RANGE.min}
                  max={EXPIRING_DAYS_RANGE.max}
                  suffix="days"
                  onCommit={(expiringDays) => save({ expiringDays })}
                />
              )}
            </div>
          );
        })}
      </SettingsGroup>
      <p className="px-1 text-[11.5px] leading-relaxed text-otto-text-faint">
        ITM and OTM need a live stock price. Winning and Losing need a live
        option mark. The Near, Time, and Focus rules use the thresholds under
        Position risk rules.
      </p>
    </div>
  );
}
