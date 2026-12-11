import { findSeedTemplate, SEED_READING_TEMPLATES } from "@/lib/readingsTemplates";
import type {
  ReadingEntry,
  ReadingEntryInput,
  ReadingEntryUpdate,
  ReadingPinLevel,
  ReadingSeries,
  ReadingSeriesInput,
  ReadingSeriesMessage,
  ReadingSeriesMessageInput,
  ReadingSeriesUpdate,
  ReadingTemplate,
} from "@/types/readings";

export interface ReadingsRepository {
  listTemplates(): Promise<ReadingTemplate[]>;
  listSeries(): Promise<ReadingSeries[]>;
  createSeries(input: ReadingSeriesInput): Promise<ReadingSeries>;
  updateSeries(id: string, patch: ReadingSeriesUpdate): Promise<ReadingSeries>;
  deleteSeries(id: string): Promise<void>;
  reorderSeries(orderedIds: string[]): Promise<void>;
  listReadings(seriesId?: string): Promise<ReadingEntry[]>;
  createReading(input: ReadingEntryInput): Promise<ReadingEntry>;
  updateReading(id: string, patch: ReadingEntryUpdate): Promise<ReadingEntry>;
  deleteReading(id: string): Promise<void>;
  listSeriesMessages(seriesId?: string): Promise<ReadingSeriesMessage[]>;
  replaceSeriesMessages(
    seriesId: string,
    messages: ReadingSeriesMessageInput[]
  ): Promise<ReadingSeriesMessage[]>;
  resetSeriesToTemplate(seriesId: string): Promise<ReadingSeries>;
}

const PIN_RANK: Record<ReadingPinLevel, number> = {
  pinned: 0,
  high: 1,
  normal: 2,
};

export function sortReadingSeries(list: ReadingSeries[]): ReadingSeries[] {
  return [...list].sort((a, b) => {
    const pinDiff = PIN_RANK[a.pinLevel] - PIN_RANK[b.pinLevel];
    if (pinDiff !== 0) return pinDiff;
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

type LocalStore = {
  series: ReadingSeries[];
  readings: ReadingEntry[];
  messages: ReadingSeriesMessage[];
};

const EMPTY_STORE: LocalStore = {
  series: [],
  readings: [],
  messages: [],
};

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export class LocalReadingsRepository implements ReadingsRepository {
  private readonly storageKey: string;
  private readonly userId: string;
  private memoryStore: LocalStore | null = null;
  private readonly templates: ReadingTemplate[];

  constructor(options?: {
    storageKey?: string;
    userId?: string;
    templates?: ReadingTemplate[];
  }) {
    this.storageKey = options?.storageKey ?? "otto.readings.v1";
    this.userId = options?.userId ?? "local-user";
    this.templates = options?.templates ?? SEED_READING_TEMPLATES;
  }

  private readStore(): LocalStore {
    if (typeof window === "undefined" || !window.localStorage) {
      if (!this.memoryStore) {
        this.memoryStore = { series: [], readings: [], messages: [] };
      }
      return this.memoryStore;
    }
    try {
      const raw = window.localStorage.getItem(this.storageKey);
      if (!raw) return { ...EMPTY_STORE, series: [], readings: [], messages: [] };
      const parsed = JSON.parse(raw) as Partial<LocalStore>;
      return {
        series: Array.isArray(parsed.series) ? parsed.series : [],
        readings: Array.isArray(parsed.readings) ? parsed.readings : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      };
    } catch {
      return { series: [], readings: [], messages: [] };
    }
  }

  private writeStore(store: LocalStore): void {
    if (typeof window === "undefined" || !window.localStorage) {
      this.memoryStore = store;
      return;
    }
    window.localStorage.setItem(this.storageKey, JSON.stringify(store));
  }

  async listTemplates(): Promise<ReadingTemplate[]> {
    return this.templates.filter((t) => t.active);
  }

  async listSeries(): Promise<ReadingSeries[]> {
    const store = this.readStore();
    return sortReadingSeries(store.series);
  }

  async createSeries(input: ReadingSeriesInput): Promise<ReadingSeries> {
    const name = input.name.trim();
    if (!name) throw new Error("Enter a series name.");

    const store = this.readStore();
    const tpl = findSeedTemplate(input.templateId ?? input.templateSlug);
    const nextOrder =
      input.sortOrder ??
      (store.series.length > 0
        ? Math.max(...store.series.map((s) => s.sortOrder)) + 1
        : 0);

    const series: ReadingSeries = {
      id: makeId("series"),
      userId: this.userId,
      templateId: input.templateId ?? tpl?.id ?? null,
      templateSlug: input.templateSlug ?? tpl?.slug ?? null,
      name,
      unit: input.unit.trim(),
      decimals: input.decimals ?? tpl?.decimals ?? 1,
      kind: input.kind ?? tpl?.kind ?? "single",
      // Ranges are copied into the series at creation so later template edits never move a user's range.
      bandMin: input.bandMin !== undefined ? input.bandMin : (tpl?.defaultMin ?? null),
      bandMax: input.bandMax !== undefined ? input.bandMax : (tpl?.defaultMax ?? null),
      bandMin2: input.bandMin2 !== undefined ? input.bandMin2 : (tpl?.defaultMin2 ?? null),
      bandMax2: input.bandMax2 !== undefined ? input.bandMax2 : (tpl?.defaultMax2 ?? null),
      pinLevel: input.pinLevel ?? "normal",
      sortOrder: nextOrder,
      userText: input.userText ?? null,
      aiOverrides: input.aiOverrides ?? null,
      aiVersion: input.aiVersion ?? null,
      userEdited: input.userEdited ?? false,
      reminder: input.reminder ?? null,
      createdAt: new Date().toISOString(),
    };

    store.series.push(series);
    this.writeStore(store);
    return series;
  }

  async updateSeries(id: string, patch: ReadingSeriesUpdate): Promise<ReadingSeries> {
    const store = this.readStore();
    const index = store.series.findIndex((s) => s.id === id);
    if (index < 0) throw new Error("Series not found.");

    const current = store.series[index];
    const next: ReadingSeries = {
      ...current,
      ...patch,
      name: patch.name !== undefined ? patch.name.trim() : current.name,
      unit: patch.unit !== undefined ? patch.unit.trim() : current.unit,
    };
    if (!next.name) throw new Error("Enter a series name.");

    store.series[index] = next;
    this.writeStore(store);
    return next;
  }

  async deleteSeries(id: string): Promise<void> {
    const store = this.readStore();
    store.series = store.series.filter((s) => s.id !== id);
    store.readings = store.readings.filter((r) => r.seriesId !== id);
    store.messages = store.messages.filter((m) => m.seriesId !== id);
    this.writeStore(store);
  }

  async reorderSeries(orderedIds: string[]): Promise<void> {
    const store = this.readStore();
    const orderMap = new Map<string, number>();
    orderedIds.forEach((id, idx) => orderMap.set(id, idx));

    store.series = store.series.map((s) => {
      const idx = orderMap.get(s.id);
      return idx !== undefined ? { ...s, sortOrder: idx } : s;
    });
    this.writeStore(store);
  }

  async listReadings(seriesId?: string): Promise<ReadingEntry[]> {
    const store = this.readStore();
    const filtered = seriesId
      ? store.readings.filter((r) => r.seriesId === seriesId)
      : store.readings;
    return [...filtered].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }

  async createReading(input: ReadingEntryInput): Promise<ReadingEntry> {
    if (!Number.isFinite(input.value)) throw new Error("Enter a valid numeric value.");
    if (input.value2 != null && !Number.isFinite(input.value2)) {
      throw new Error("Enter a valid second numeric value.");
    }

    const store = this.readStore();
    const entry: ReadingEntry = {
      id: makeId("reading"),
      seriesId: input.seriesId,
      userId: this.userId,
      value: input.value,
      value2: input.value2 ?? null,
      recordedAt: input.recordedAt ?? new Date().toISOString(),
      note: input.note?.trim() || null,
      source: input.source ?? "manual",
    };

    store.readings.push(entry);
    this.writeStore(store);
    return entry;
  }

  async updateReading(id: string, patch: ReadingEntryUpdate): Promise<ReadingEntry> {
    const store = this.readStore();
    const index = store.readings.findIndex((r) => r.id === id);
    if (index < 0) throw new Error("Reading not found.");

    const current = store.readings[index];
    const next: ReadingEntry = {
      ...current,
      ...patch,
      note: patch.note !== undefined ? patch.note?.trim() || null : current.note,
    };
    store.readings[index] = next;
    this.writeStore(store);
    return next;
  }

  async deleteReading(id: string): Promise<void> {
    const store = this.readStore();
    store.readings = store.readings.filter((r) => r.id !== id);
    this.writeStore(store);
  }

  async listSeriesMessages(seriesId?: string): Promise<ReadingSeriesMessage[]> {
    const store = this.readStore();
    return seriesId
      ? store.messages.filter((m) => m.seriesId === seriesId)
      : [...store.messages];
  }

  async replaceSeriesMessages(
    seriesId: string,
    messages: ReadingSeriesMessageInput[]
  ): Promise<ReadingSeriesMessage[]> {
    const store = this.readStore();
    store.messages = store.messages.filter((m) => m.seriesId !== seriesId);
    const created: ReadingSeriesMessage[] = messages.map((m) => ({
      id: makeId("msg"),
      seriesId,
      userId: this.userId,
      trigger: m.trigger,
      text: m.text.trim().slice(0, 120),
      threshold: m.threshold ?? null,
    }));
    store.messages.push(...created);
    this.writeStore(store);
    return created;
  }

  async resetSeriesToTemplate(seriesId: string): Promise<ReadingSeries> {
    const store = this.readStore();
    const index = store.series.findIndex((s) => s.id === seriesId);
    if (index < 0) throw new Error("Series not found.");

    const current = store.series[index];
    const tpl = this.templates.find(
      (t) => t.id === current.templateId || t.slug === current.templateSlug
    );

    const next: ReadingSeries = {
      ...current,
      aiOverrides: null,
      aiVersion: null,
      ...(tpl
        ? {
            bandMin: tpl.defaultMin,
            bandMax: tpl.defaultMax,
            bandMin2: tpl.defaultMin2,
            bandMax2: tpl.defaultMax2,
          }
        : {}),
    };

    store.series[index] = next;
    store.messages = store.messages.filter((m) => m.seriesId !== seriesId);
    this.writeStore(store);
    return next;
  }
}
