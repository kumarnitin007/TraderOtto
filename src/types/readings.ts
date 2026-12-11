export type ReadingKind = "single" | "pair";

export type ReadingPinLevel = "pinned" | "high" | "normal";

export type ReadingSource = "manual" | "nl" | "import";

export type ReadingChartRange = "1y" | "5y" | "all";

export type ReadingTrigger =
  | "in_range"
  | "above_range"
  | "below_range"
  | "back_in_range"
  | "new_low"
  | "new_high"
  | "streak_in_range"
  | "change_30d_up"
  | "change_30d_down"
  | "stale";

export type ReadingTriggerThreshold = {
  days?: number;
  streak?: number;
  percent?: number;
};

export type ReadingMessageTemplate = {
  trigger: ReadingTrigger;
  text: string;
  threshold?: ReadingTriggerThreshold;
};

export type ReadingTemplate = {
  id: string;
  slug: string;
  name: string;
  unit: string;
  decimals: number;
  kind: ReadingKind;
  defaultMin: number | null;
  defaultMax: number | null;
  defaultMin2: number | null;
  defaultMax2: number | null;
  messages: ReadingMessageTemplate[];
  version: number;
  active: boolean;
};

export type ReadingReminder = {
  cadence: "daily" | "weekly" | "monthly" | "none";
  time: string; // HH:MM
};

export type ReadingAiOverrides = {
  name?: string;
  unit?: string;
  decimals?: number;
  bandMin?: number | null;
  bandMax?: number | null;
  bandMin2?: number | null;
  bandMax2?: number | null;
  pinLevel?: ReadingPinLevel;
  reminder?: ReadingReminder | null;
  rangeReason?: string;
  range2Reason?: string;
};

export type ReadingSeries = {
  id: string;
  userId: string;
  templateId: string | null;
  templateSlug?: string | null;
  name: string;
  unit: string;
  decimals: number;
  kind: ReadingKind;
  bandMin: number | null;
  bandMax: number | null;
  bandMin2: number | null;
  bandMax2: number | null;
  pinLevel: ReadingPinLevel;
  sortOrder: number;
  userText: string | null;
  aiOverrides: ReadingAiOverrides | null;
  aiVersion: number | null;
  userEdited: boolean;
  reminder: ReadingReminder | null;
  createdAt: string;
};

export type ReadingSeriesInput = {
  templateId?: string | null;
  templateSlug?: string | null;
  name: string;
  unit: string;
  decimals?: number;
  kind?: ReadingKind;
  bandMin?: number | null;
  bandMax?: number | null;
  bandMin2?: number | null;
  bandMax2?: number | null;
  pinLevel?: ReadingPinLevel;
  sortOrder?: number;
  userText?: string | null;
  aiOverrides?: ReadingAiOverrides | null;
  aiVersion?: number | null;
  userEdited?: boolean;
  reminder?: ReadingReminder | null;
};

export type ReadingSeriesUpdate = Partial<ReadingSeriesInput>;

export type ReadingEntry = {
  id: string;
  seriesId: string;
  userId: string;
  value: number;
  value2: number | null;
  recordedAt: string;
  note: string | null;
  source: ReadingSource;
};

export type ReadingEntryInput = {
  seriesId: string;
  value: number;
  value2?: number | null;
  recordedAt?: string;
  note?: string | null;
  source?: ReadingSource;
};

export type ReadingEntryUpdate = {
  value?: number;
  value2?: number | null;
  recordedAt?: string;
  note?: string | null;
  source?: ReadingSource;
};

export type ReadingSeriesMessage = {
  id: string;
  seriesId: string;
  userId: string;
  trigger: ReadingTrigger;
  text: string;
  threshold?: ReadingTriggerThreshold | null;
};

export type ReadingSeriesMessageInput = {
  trigger: ReadingTrigger;
  text: string;
  threshold?: ReadingTriggerThreshold | null;
};

export type ReadingsSettings = {
  defaultSort: "priority" | "name" | "recent";
  chartRange: ReadingChartRange;
  units: "imperial" | "metric";
  aiSetupHelp: boolean;
  useTemplatesFirst: boolean;
  defaultReminderTime: string;
  addToEvents: boolean;
  lockWithVault: boolean;
  hideFromOtherProfiles: boolean;
};

export const DEFAULT_READINGS_SETTINGS: ReadingsSettings = {
  defaultSort: "priority",
  chartRange: "all",
  units: "imperial",
  aiSetupHelp: true,
  useTemplatesFirst: true,
  defaultReminderTime: "07:30",
  addToEvents: true,
  lockWithVault: false,
  hideFromOtherProfiles: true,
};
