import type { JournalEntry } from "@/types/journal";

export const JOURNAL_PROMPTS = [
  "What's one thing that went well today?",
  "What did you finish, and how did it feel?",
  "What are you glad you did not rush?",
  "What is one small thing you want to remember?",
  "What felt harder than it needed to be?",
  "Who or what did you pay attention to today?",
  "What would make tomorrow a little lighter?",
  "What did you read, watch, or notice?",
];

function dayNumber(iso: string) {
  const date = new Date(`${iso}T00:00:00`);
  const start = new Date(date.getFullYear(), 0, 0);
  return Math.round((date.getTime() - start.getTime()) / 86_400_000);
}

export function promptForDay(iso: string) {
  return JOURNAL_PROMPTS[dayNumber(iso) % JOURNAL_PROMPTS.length];
}

function formatIso(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function previousIso(iso: string) {
  const date = new Date(`${iso}T00:00:00`);
  date.setDate(date.getDate() - 1);
  return formatIso(date);
}

export function mondayOf(iso: string) {
  const date = new Date(`${iso}T00:00:00`);
  const day = date.getDay();
  const distance = day === 0 ? 6 : day - 1;
  date.setDate(date.getDate() - distance);
  return formatIso(date);
}

/** Consecutive entry days ending today, or yesterday if today is still empty. */
export function journalStreak(dates: string[], today: string) {
  const unique = new Set(dates);
  let cursor = unique.has(today) ? today : previousIso(today);
  if (!unique.has(cursor)) return 0;
  let count = 0;
  while (unique.has(cursor)) {
    count += 1;
    cursor = previousIso(cursor);
  }
  return count;
}

const INTEGER_MAX = 2_147_483_647;
const INTEGER_MIN = -2_147_483_648;

/** A sort key that fits a Postgres integer. Millisecond timestamps do not. */
export function journalSortOrder(value?: number, now = Date.now()) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.min(INTEGER_MAX, Math.max(INTEGER_MIN, Math.trunc(value)));
  }
  return Math.floor(now / 1000);
}

export function orderedNotes(notes: JournalEntry[]) {
  return [...notes].sort(
    (left, right) =>
      Number(right.pinned) - Number(left.pinned) ||
      Number(right.favorite) - Number(left.favorite) ||
      left.sortOrder - right.sortOrder ||
      right.updatedAt.localeCompare(left.updatedAt)
  );
}

/** First three words become the list title. The remainder keeps its line breaks. */
export function noteTitle(body: string) {
  const trimmed = body.replace(/^\s+/, "");
  let words = 0;
  let index = 0;
  while (index < trimmed.length && words < 3) {
    while (index < trimmed.length && /\s/.test(trimmed[index]!)) index += 1;
    if (index >= trimmed.length) break;
    while (index < trimmed.length && !/\s/.test(trimmed[index]!)) index += 1;
    words += 1;
  }
  return {
    title: trimmed.slice(0, index).replace(/\s+/g, " "),
    rest: trimmed.slice(index).replace(/^\s+/, ""),
  };
}

export function onThisDay(entries: JournalEntry[], today: string) {
  const monthDay = today.slice(5);
  return entries
    .filter((entry) => entry.entryDate.slice(5) === monthDay)
    .sort((left, right) => right.entryDate.localeCompare(left.entryDate));
}

export function finishedBookBody(book: {
  title: string;
  author: string;
  rating: number;
  notes: string;
}) {
  const lines = [`Finished "${book.title.trim()}" by ${book.author.trim() || "an unknown author"}`];
  if (book.rating > 0) lines.push(`Rated ${book.rating} out of 5.`);
  const review = book.notes.trim();
  lines.push(review || "Add a few words about it?");
  return lines.join("\n");
}

const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"] as const;

export function weekStripDays(today: string): {
  iso: string;
  letter: string;
  isToday: boolean;
}[] {
  const start = mondayOf(today);
  const base = new Date(`${start}T00:00:00`);
  return WEEKDAY_LETTERS.map((letter, idx) => {
    const d = new Date(base);
    d.setDate(base.getDate() + idx);
    const iso = formatIso(d);
    return { iso, letter, isToday: iso === today };
  });
}

export function groupEntriesByMonth(entries: JournalEntry[]): {
  monthKey: string;
  label: string;
  entries: JournalEntry[];
}[] {
  const sorted = [...entries].sort((a, b) =>
    b.entryDate.localeCompare(a.entryDate) || b.updatedAt.localeCompare(a.updatedAt)
  );
  const groups = new Map<string, { monthKey: string; label: string; entries: JournalEntry[] }>();
  for (const entry of sorted) {
    const monthKey = entry.entryDate.slice(0, 7);
    let group = groups.get(monthKey);
    if (!group) {
      const date = new Date(`${monthKey}-01T00:00:00`);
      const label = Number.isNaN(date.getTime())
        ? monthKey
        : date
            .toLocaleDateString("en-US", { month: "long", year: "numeric" })
            .toUpperCase();
      group = { monthKey, label, entries: [] };
      groups.set(monthKey, group);
    }
    group.entries.push(entry);
  }
  return Array.from(groups.values());
}

export function formatFullEntryDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date
    .toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })
    .toUpperCase();
}

export function dayOfMonth(iso: string): string {
  const parts = iso.split("-");
  const day = Number(parts[2]);
  return Number.isFinite(day) && day > 0 ? String(day) : iso;
}
