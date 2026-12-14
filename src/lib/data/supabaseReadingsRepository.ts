import type { SupabaseClient } from "@supabase/supabase-js";
import {
  sortReadingSeries,
  type ReadingsRepository,
} from "@/lib/readingsRepository";
import { findSeedTemplate, SEED_READING_TEMPLATES } from "@/lib/readingsTemplates";
import type {
  ReadingAiOverrides,
  ReadingEntry,
  ReadingEntryInput,
  ReadingEntryUpdate,
  ReadingKind,
  ReadingMessageTemplate,
  ReadingPinLevel,
  ReadingReminder,
  ReadingSeries,
  ReadingSeriesInput,
  ReadingSeriesMessage,
  ReadingSeriesMessageInput,
  ReadingSeriesUpdate,
  ReadingSource,
  ReadingTemplate,
  ReadingTrigger,
  ReadingTriggerThreshold,
} from "@/types/readings";

type TemplateRow = {
  id: string;
  slug: string;
  name: string;
  unit: string;
  decimals: number;
  kind: ReadingKind;
  default_min: number | null;
  default_max: number | null;
  default_min2: number | null;
  default_max2: number | null;
  messages: ReadingMessageTemplate[];
  version: number;
  active: boolean;
};

type SeriesRow = {
  id: string;
  user_id: string;
  template_id: string | null;
  name: string;
  unit: string;
  decimals: number;
  kind: ReadingKind;
  band_min: number | null;
  band_max: number | null;
  band_min2: number | null;
  band_max2: number | null;
  pin_level: ReadingPinLevel;
  sort_order: number;
  user_text: string | null;
  ai_overrides: ReadingAiOverrides | null;
  ai_version: number | null;
  user_edited: boolean;
  reminder: ReadingReminder | null;
  created_at: string;
};

type ReadingRow = {
  id: string;
  series_id: string;
  user_id: string;
  value: number;
  value2: number | null;
  recorded_at: string;
  note: string | null;
  source: ReadingSource;
};

type MessageRow = {
  id: string;
  series_id: string;
  user_id: string;
  trigger: ReadingTrigger;
  text: string;
  threshold: ReadingTriggerThreshold | null;
};

const toNum = (v: number | string | null | undefined): number | null =>
  v == null ? null : Number(v);

function mapTemplate(row: TemplateRow): ReadingTemplate {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    unit: row.unit,
    decimals: row.decimals,
    kind: row.kind,
    defaultMin: toNum(row.default_min),
    defaultMax: toNum(row.default_max),
    defaultMin2: toNum(row.default_min2),
    defaultMax2: toNum(row.default_max2),
    messages: Array.isArray(row.messages) ? row.messages : [],
    version: row.version,
    active: row.active,
  };
}

function mapSeries(row: SeriesRow): ReadingSeries {
  return {
    id: row.id,
    userId: row.user_id,
    templateId: row.template_id,
    name: row.name,
    unit: row.unit,
    decimals: row.decimals,
    kind: row.kind,
    bandMin: toNum(row.band_min),
    bandMax: toNum(row.band_max),
    bandMin2: toNum(row.band_min2),
    bandMax2: toNum(row.band_max2),
    pinLevel: row.pin_level,
    sortOrder: row.sort_order,
    userText: row.user_text,
    aiOverrides: row.ai_overrides,
    aiVersion: row.ai_version,
    userEdited: row.user_edited,
    reminder: row.reminder,
    createdAt: row.created_at,
  };
}

function mapReading(row: ReadingRow): ReadingEntry {
  return {
    id: row.id,
    seriesId: row.series_id,
    userId: row.user_id,
    value: Number(row.value),
    value2: toNum(row.value2),
    recordedAt: row.recorded_at,
    note: row.note,
    source: row.source,
  };
}

function mapMessage(row: MessageRow): ReadingSeriesMessage {
  return {
    id: row.id,
    seriesId: row.series_id,
    userId: row.user_id,
    trigger: row.trigger,
    text: row.text,
    threshold: row.threshold,
  };
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class SupabaseReadingsRepository implements ReadingsRepository {
  constructor(
    private readonly client: SupabaseClient,
    private readonly userId: string
  ) {}

  async listTemplates(): Promise<ReadingTemplate[]> {
    const { data, error } = await this.client
      .from("reading_templates")
      .select("*")
      .eq("active", true);
    if (error || !data || data.length === 0) {
      return SEED_READING_TEMPLATES;
    }
    return (data as TemplateRow[]).map(mapTemplate);
  }

  /**
   * Templates from Supabase carry UUID ids, which the seed list does not know about.
   * Resolve them from the database first so the starting range is copied into the series.
   */
  private async resolveTemplate(
    templateId: string | null | undefined,
    templateSlug: string | null | undefined
  ): Promise<ReadingTemplate | null> {
    if (templateId && UUID_RE.test(templateId)) {
      const { data } = await this.client
        .from("reading_templates")
        .select("*")
        .eq("id", templateId)
        .maybeSingle();
      if (data) return mapTemplate(data as TemplateRow);
    }
    if (templateSlug) {
      const { data } = await this.client
        .from("reading_templates")
        .select("*")
        .eq("slug", templateSlug)
        .maybeSingle();
      if (data) return mapTemplate(data as TemplateRow);
    }
    return findSeedTemplate(templateId ?? templateSlug);
  }

  async listSeries(): Promise<ReadingSeries[]> {
    const { data, error } = await this.client
      .from("reading_series")
      .select("*")
      .eq("user_id", this.userId);
    if (error) throw new Error(error.message);
    return sortReadingSeries((data as SeriesRow[]).map(mapSeries));
  }

  async createSeries(input: ReadingSeriesInput): Promise<ReadingSeries> {
    const tpl = await this.resolveTemplate(input.templateId, input.templateSlug);
    const templateId = tpl && UUID_RE.test(tpl.id) ? tpl.id : null;

    const { data, error } = await this.client
      .from("reading_series")
      .insert({
        user_id: this.userId,
        template_id: templateId,
        name: input.name.trim(),
        unit: input.unit.trim(),
        decimals: input.decimals ?? tpl?.decimals ?? 1,
        kind: input.kind ?? tpl?.kind ?? "single",
        band_min:
          input.bandMin !== undefined ? input.bandMin : (tpl?.defaultMin ?? null),
        band_max:
          input.bandMax !== undefined ? input.bandMax : (tpl?.defaultMax ?? null),
        band_min2:
          input.bandMin2 !== undefined ? input.bandMin2 : (tpl?.defaultMin2 ?? null),
        band_max2:
          input.bandMax2 !== undefined ? input.bandMax2 : (tpl?.defaultMax2 ?? null),
        pin_level: input.pinLevel ?? "normal",
        sort_order: input.sortOrder ?? 0,
        user_text: input.userText ?? null,
        ai_overrides: input.aiOverrides ?? null,
        ai_version: input.aiVersion ?? null,
        user_edited: input.userEdited ?? false,
        reminder: input.reminder ?? null,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return mapSeries(data as SeriesRow);
  }

  async updateSeries(
    id: string,
    patch: ReadingSeriesUpdate
  ): Promise<ReadingSeries> {
    const update: Record<string, unknown> = {};
    if (patch.name !== undefined) update.name = patch.name.trim();
    if (patch.unit !== undefined) update.unit = patch.unit.trim();
    if (patch.decimals !== undefined) update.decimals = patch.decimals;
    if (patch.kind !== undefined) update.kind = patch.kind;
    if (patch.bandMin !== undefined) update.band_min = patch.bandMin;
    if (patch.bandMax !== undefined) update.band_max = patch.bandMax;
    if (patch.bandMin2 !== undefined) update.band_min2 = patch.bandMin2;
    if (patch.bandMax2 !== undefined) update.band_max2 = patch.bandMax2;
    if (patch.pinLevel !== undefined) update.pin_level = patch.pinLevel;
    if (patch.sortOrder !== undefined) update.sort_order = patch.sortOrder;
    if (patch.userText !== undefined) update.user_text = patch.userText;
    if (patch.aiOverrides !== undefined) update.ai_overrides = patch.aiOverrides;
    if (patch.aiVersion !== undefined) update.ai_version = patch.aiVersion;
    if (patch.userEdited !== undefined) update.user_edited = patch.userEdited;
    if (patch.reminder !== undefined) update.reminder = patch.reminder;

    const { data, error } = await this.client
      .from("reading_series")
      .update(update)
      .eq("id", id)
      .eq("user_id", this.userId)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return mapSeries(data as SeriesRow);
  }

  async deleteSeries(id: string): Promise<void> {
    const { error } = await this.client
      .from("reading_series")
      .delete()
      .eq("id", id)
      .eq("user_id", this.userId);
    if (error) throw new Error(error.message);
  }

  async reorderSeries(orderedIds: string[]): Promise<void> {
    await Promise.all(
      orderedIds.map((id, idx) =>
        this.client
          .from("reading_series")
          .update({ sort_order: idx })
          .eq("id", id)
          .eq("user_id", this.userId)
      )
    );
  }

  async listReadings(seriesId?: string): Promise<ReadingEntry[]> {
    let q = this.client
      .from("readings")
      .select("*")
      .eq("user_id", this.userId)
      .order("recorded_at", { ascending: false });
    if (seriesId) q = q.eq("series_id", seriesId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data as ReadingRow[]).map(mapReading);
  }

  async createReading(input: ReadingEntryInput): Promise<ReadingEntry> {
    const { data, error } = await this.client
      .from("readings")
      .insert({
        series_id: input.seriesId,
        user_id: this.userId,
        value: input.value,
        value2: input.value2 ?? null,
        recorded_at: input.recordedAt ?? new Date().toISOString(),
        note: input.note?.trim() || null,
        source: input.source ?? "manual",
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return mapReading(data as ReadingRow);
  }

  async updateReading(
    id: string,
    patch: ReadingEntryUpdate
  ): Promise<ReadingEntry> {
    const update: Record<string, unknown> = {};
    if (patch.value !== undefined) update.value = patch.value;
    if (patch.value2 !== undefined) update.value2 = patch.value2;
    if (patch.recordedAt !== undefined) update.recorded_at = patch.recordedAt;
    if (patch.note !== undefined) update.note = patch.note?.trim() || null;
    if (patch.source !== undefined) update.source = patch.source;

    const { data, error } = await this.client
      .from("readings")
      .update(update)
      .eq("id", id)
      .eq("user_id", this.userId)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return mapReading(data as ReadingRow);
  }

  async deleteReading(id: string): Promise<void> {
    const { error } = await this.client
      .from("readings")
      .delete()
      .eq("id", id)
      .eq("user_id", this.userId);
    if (error) throw new Error(error.message);
  }

  async listSeriesMessages(seriesId?: string): Promise<ReadingSeriesMessage[]> {
    let q = this.client
      .from("reading_series_messages")
      .select("*")
      .eq("user_id", this.userId);
    if (seriesId) q = q.eq("series_id", seriesId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data as MessageRow[]).map(mapMessage);
  }

  async replaceSeriesMessages(
    seriesId: string,
    messages: ReadingSeriesMessageInput[]
  ): Promise<ReadingSeriesMessage[]> {
    const { error: delError } = await this.client
      .from("reading_series_messages")
      .delete()
      .eq("series_id", seriesId)
      .eq("user_id", this.userId);
    if (delError) throw new Error(delError.message);

    if (messages.length === 0) return [];
    const { data, error } = await this.client
      .from("reading_series_messages")
      .insert(
        messages.map((m) => ({
          series_id: seriesId,
          user_id: this.userId,
          trigger: m.trigger,
          text: m.text.trim().slice(0, 120),
          threshold: m.threshold ?? null,
        }))
      )
      .select("*");
    if (error) throw new Error(error.message);
    return (data as MessageRow[]).map(mapMessage);
  }

  async resetSeriesToTemplate(seriesId: string): Promise<ReadingSeries> {
    await this.replaceSeriesMessages(seriesId, []);
    const { data: current, error: fetchErr } = await this.client
      .from("reading_series")
      .select("*")
      .eq("id", seriesId)
      .eq("user_id", this.userId)
      .single();
    if (fetchErr) throw new Error(fetchErr.message);

    const row = current as SeriesRow;
    let tpl: ReadingTemplate | null = null;
    if (row.template_id) {
      const { data: tData } = await this.client
        .from("reading_templates")
        .select("*")
        .eq("id", row.template_id)
        .maybeSingle();
      if (tData) tpl = mapTemplate(tData as TemplateRow);
    }

    return this.updateSeries(seriesId, {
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
    });
  }
}
