"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { getSupabaseClient } from "@/lib/supabase";
import { SupabaseReadingsRepository } from "@/lib/data/supabaseReadingsRepository";
import {
  LocalReadingsRepository,
  type ReadingsRepository,
} from "@/lib/readingsRepository";
import {
  DEFAULT_READINGS_SETTINGS,
  type ReadingEntry,
  type ReadingEntryInput,
  type ReadingEntryUpdate,
  type ReadingSeries,
  type ReadingSeriesInput,
  type ReadingSeriesMessage,
  type ReadingSeriesMessageInput,
  type ReadingSeriesUpdate,
  type ReadingsSettings,
  type ReadingTemplate,
} from "@/types/readings";

const SETTINGS_KEY = "otto.readings.settings.v1";

function loadSettings(): ReadingsSettings {
  if (typeof window === "undefined") return DEFAULT_READINGS_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_READINGS_SETTINGS;
    return { ...DEFAULT_READINGS_SETTINGS, ...(JSON.parse(raw) as Partial<ReadingsSettings>) };
  } catch {
    return DEFAULT_READINGS_SETTINGS;
  }
}

export function useReadings(repoOverride?: ReadingsRepository) {
  const { user } = useAuth();
  const repo = useMemo<ReadingsRepository>(() => {
    if (repoOverride) return repoOverride;
    const client = getSupabaseClient();
    if (client && user && user.method !== "demo") {
      return new SupabaseReadingsRepository(client, user.id);
    }
    return new LocalReadingsRepository({ userId: user?.id ?? "local-user" });
  }, [repoOverride, user]);

  const [templates, setTemplates] = useState<ReadingTemplate[]>([]);
  const [series, setSeries] = useState<ReadingSeries[]>([]);
  const [readings, setReadings] = useState<ReadingEntry[]>([]);
  const [messages, setMessages] = useState<ReadingSeriesMessage[]>([]);
  const [settings, setSettings] = useState<ReadingsSettings>(DEFAULT_READINGS_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tpls, sList, rList, mList] = await Promise.all([
        repo.listTemplates(),
        repo.listSeries(),
        repo.listReadings(),
        repo.listSeriesMessages(),
      ]);
      setTemplates(tpls);
      setSeries(sList);
      setReadings(rList);
      setMessages(mList);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load readings.");
    } finally {
      setLoading(false);
    }
  }, [repo]);

  useEffect(() => {
    setSettings(loadSettings());
    void refresh();
  }, [refresh]);

  const updateSettings = useCallback((patch: Partial<ReadingsSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const createSeries = useCallback(
    async (input: ReadingSeriesInput) => {
      const created = await repo.createSeries(input);
      await refresh();
      return created;
    },
    [repo, refresh]
  );

  const updateSeries = useCallback(
    async (id: string, patch: ReadingSeriesUpdate) => {
      const updated = await repo.updateSeries(id, patch);
      await refresh();
      return updated;
    },
    [repo, refresh]
  );

  const deleteSeries = useCallback(
    async (id: string) => {
      await repo.deleteSeries(id);
      await refresh();
    },
    [repo, refresh]
  );

  const reorderSeries = useCallback(
    async (orderedIds: string[]) => {
      await repo.reorderSeries(orderedIds);
      await refresh();
    },
    [repo, refresh]
  );

  const createReading = useCallback(
    async (input: ReadingEntryInput) => {
      const created = await repo.createReading(input);
      await refresh();
      return created;
    },
    [repo, refresh]
  );

  const updateReading = useCallback(
    async (id: string, patch: ReadingEntryUpdate) => {
      const updated = await repo.updateReading(id, patch);
      await refresh();
      return updated;
    },
    [repo, refresh]
  );

  const deleteReading = useCallback(
    async (id: string) => {
      await repo.deleteReading(id);
      await refresh();
    },
    [repo, refresh]
  );

  const replaceSeriesMessages = useCallback(
    async (seriesId: string, nextMessages: ReadingSeriesMessageInput[]) => {
      const saved = await repo.replaceSeriesMessages(seriesId, nextMessages);
      await refresh();
      return saved;
    },
    [repo, refresh]
  );

  const resetSeriesToTemplate = useCallback(
    async (seriesId: string) => {
      const reset = await repo.resetSeriesToTemplate(seriesId);
      await refresh();
      return reset;
    },
    [repo, refresh]
  );

  const readingsBySeries = useMemo(() => {
    const map = new Map<string, ReadingEntry[]>();
    for (const r of readings) {
      const arr = map.get(r.seriesId) ?? [];
      arr.push(r);
      map.set(r.seriesId, arr);
    }
    return map;
  }, [readings]);

  const messagesBySeries = useMemo(() => {
    const map = new Map<string, ReadingSeriesMessage[]>();
    for (const m of messages) {
      const arr = map.get(m.seriesId) ?? [];
      arr.push(m);
      map.set(m.seriesId, arr);
    }
    return map;
  }, [messages]);

  return {
    repo,
    templates,
    series,
    readings,
    messages,
    readingsBySeries,
    messagesBySeries,
    settings,
    loading,
    error,
    refresh,
    updateSettings,
    createSeries,
    updateSeries,
    deleteSeries,
    reorderSeries,
    createReading,
    updateReading,
    deleteReading,
    replaceSeriesMessages,
    resetSeriesToTemplate,
  };
}
