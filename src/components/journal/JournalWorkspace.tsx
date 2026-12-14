"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CalendarDays,
  ExternalLink,
  Globe,
  Maximize2,
  NotebookPen,
  Pencil,
  Pin,
  Plus,
  Search,
  Settings,
  Sparkles,
  Star,
  StickyNote,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { ActionSheet, SheetAction } from "@/components/ui/ActionSheet";
import { JournalDataTransfer } from "@/components/journal/JournalDataTransfer";
import { OttoPreferencesEntry } from "@/components/settings/OttoPreferences";
import {
  SettingsGroup,
  SettingsInfoRow,
  SettingsPageHeader,
  SettingsToggleRow,
} from "@/components/settings/SettingsPrimitives";
import { useJournal } from "@/hooks/useJournal";
import { useLife } from "@/hooks/useLife";
import { ModuleNav } from "@/components/nav/ModuleNav";
import { useScreenOption } from "@/hooks/useScreenOption";
import {
  dayOfMonth,
  formatFullEntryDate,
  groupEntriesByMonth,
  journalStreak,
  noteTitle,
  onThisDay,
  orderedNotes,
  promptForDay,
  weekStripDays,
} from "@/lib/journal";
import { LIFE_CATEGORY_LABEL, lifeOccasionLabel, lifeOnThisDay } from "@/lib/life";
import {
  BOOKS_PREFERENCES_EVENT,
  readBooksPreferences,
  type BooksPreferences,
} from "@/lib/booksPreferences";
import {
  JOURNAL_PREFERENCES_EVENT,
  readJournalPreferences,
  writeJournalPreferences,
  type JournalPrefs,
} from "@/lib/journalPreferences";
import {
  buildComingUpList,
  fetchHistoryHighlights,
  fetchUpcomingHolidays,
  formatCountdown,
  HOLIDAY_COUNTRY_STYLE,
  type HistoryHighlight,
  type HolidayRegion,
  type PublicHoliday,
} from "@/lib/onThisDayFeeds";
import { fmtDate, todayISO } from "@/lib/pnl";
import type { JournalEntry, JournalInput, JournalKind } from "@/types/journal";
import type { LifeItem } from "@/types/life";

type JournalTab = "entries" | "notes" | "add" | "day" | "settings";

const TABS: { id: JournalTab; label: string; icon: LucideIcon }[] = [
  { id: "entries", label: "Entries", icon: NotebookPen },
  { id: "notes", label: "Notes", icon: StickyNote },
  { id: "add", label: "Add", icon: Plus },
  { id: "day", label: "On this day", icon: CalendarDays },
  { id: "settings", label: "Settings", icon: Settings },
];

const QUICK_STARTERS = [
  { label: "Today I learned", prefix: "Today I learned ", tag: "" },
  { label: "Progress on Otto", prefix: "Progress on Otto\n", tag: "Otto" },
  { label: "Gratitude", prefix: "Grateful for ", tag: "gratitude" },
  { label: "Book notes", prefix: "Book notes\n", tag: "books" },
] as const;

export function JournalWorkspace() {
  const journal = useJournal();
  const life = useLife();
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [picked, setPicked] = useState<JournalEntry | null>(null);
  const [viewing, setViewing] = useState<JournalEntry | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [draftSeed, setDraftSeed] = useState<{
    kind?: JournalKind;
    body?: string;
    tag?: string;
  } | null>(null);
  const [tab, setTab] = useScreenOption("journalTab");
  const [prefs, setPrefs] = useState<JournalPrefs>(readJournalPreferences);
  const [booksPrefs, setBooksPrefs] = useState<BooksPreferences>(() =>
    typeof window === "undefined"
      ? { audience: "", likedGenres: "", avoid: "", readerNotes: "", catalogs: [], logFinishedBooks: true }
      : readBooksPreferences()
  );

  useEffect(() => {
    const syncJournal = () => setPrefs(readJournalPreferences());
    const syncBooks = () => setBooksPrefs(readBooksPreferences());
    window.addEventListener(JOURNAL_PREFERENCES_EVENT, syncJournal);
    window.addEventListener(BOOKS_PREFERENCES_EVENT, syncBooks);
    return () => {
      window.removeEventListener(JOURNAL_PREFERENCES_EVENT, syncJournal);
      window.removeEventListener(BOOKS_PREFERENCES_EVENT, syncBooks);
    };
  }, []);

  // Keyboard shortcut: press "n" when not typing to start a new entry
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key.toLowerCase() !== "n") return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      setEditing(null);
      setDraftSeed(null);
      setTab("add");
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setTab]);

  const today = todayISO();
  const entries = useMemo(
    () => journal.entries.filter((item) => item.kind === "entry"),
    [journal.entries]
  );
  const notes = useMemo(
    () => orderedNotes(journal.entries.filter((item) => item.kind === "note")),
    [journal.entries]
  );
  const streak = journalStreak(
    entries.map((item) => item.entryDate),
    today
  );
  const tags = useMemo(
    () => Array.from(new Set(journal.entries.flatMap((item) => item.tags))).slice(0, 12),
    [journal.entries]
  );

  function savePrefs(next: JournalPrefs) {
    setPrefs(next);
    writeJournalPreferences(next);
  }

  function startNewEntry(seed?: { kind?: JournalKind; body?: string; tag?: string }) {
    setEditing(null);
    setDraftSeed(seed ?? null);
    setTab("add");
  }

  function move(note: JournalEntry, direction: -1 | 1) {
    const group = notes.filter(
      (item) => item.pinned === note.pinned && item.favorite === note.favorite
    );
    const index = group.findIndex((item) => item.id === note.id);
    const neighbor = group[index + direction];
    if (!neighbor) return;
    void journal.update(note.id, { sortOrder: neighbor.sortOrder });
    void journal.update(neighbor.id, { sortOrder: note.sortOrder });
  }

  const isSplitView = (tab === "entries" || tab === "notes" || tab === "day") && !editing;

  return (
    <div
      className={`${
        isSplitView ? "mx-auto max-w-[1040px]" : "mx-auto max-w-[720px]"
      } pb-28`}
    >
      {journal.error && (
        <p className="mb-3 rounded-xl bg-otto-red-soft px-3.5 py-3 text-[12px] text-otto-red">
          {journal.error}
        </p>
      )}
      {editing ? (
        <Composer
          initial={editing}
          tags={prefs.suggestTags ? tags : []}
          showPrompt={false}
          readonly={journal.readonly}
          onCancel={() => setEditing(null)}
          onSave={async (input) => {
            await journal.update(editing.id, {
              body: input.body,
              entryDate: input.entryDate,
              tags: input.tags,
              prompt: input.prompt,
            });
            setEditing(null);
          }}
        />
      ) : (
        tab === "entries" && (
          <EntriesScreen
            entries={entries}
            today={today}
            streak={streak}
            showStreak={prefs.showStreak}
            loading={journal.loading}
            readonly={journal.readonly}
            selectedId={selectedId}
            onSelectId={setSelectedId}
            onOpenMobile={setPicked}
            onEdit={setEditing}
            onStartNew={startNewEntry}
            onTogglePin={(entry) =>
              void journal.update(entry.id, { pinned: !entry.pinned })
            }
            onAddTag={(entry, nextTag) => {
              const cleaned = nextTag.trim().replace(/^#/, "");
              if (!cleaned || entry.tags.includes(cleaned)) return;
              void journal.update(entry.id, { tags: [...entry.tags, cleaned] });
            }}
            onAppendToEntry={async (entry, extra) => {
              const text = extra.trim();
              if (!text) return;
              await journal.update(entry.id, { body: `${entry.body}\n\n${text}` });
            }}
            onQuickCreate={async (text, tag) => {
              const body = text.trim();
              if (!body) return;
              const created = await journal.add({
                kind: "entry",
                body,
                entryDate: today,
                prompt: "",
                tags: tag ? [tag] : [],
              });
              if (created?.id) setSelectedId(created.id);
            }}
            onDelete={(entry) => {
              if (window.confirm("Remove this entry?")) {
                void journal.remove(entry.id);
                if (selectedId === entry.id) setSelectedId(null);
              }
            }}
          />
        )
      )}
      {tab === "notes" && !editing && (
        <NotesScreen
          notes={notes}
          today={today}
          loading={journal.loading}
          readonly={journal.readonly}
          selectedId={selectedNoteId}
          onSelectId={setSelectedNoteId}
          onOpenMobile={setPicked}
          onEdit={setEditing}
          onStartNew={(seed) => startNewEntry({ kind: "note", ...seed })}
          onTogglePin={(note) =>
            void journal.update(note.id, { pinned: !note.pinned })
          }
          onToggleStar={(note) =>
            void journal.update(note.id, { favorite: !note.favorite })
          }
          onMove={move}
          onAddTag={(note, nextTag) => {
            const cleaned = nextTag.trim().replace(/^#/, "");
            if (!cleaned || note.tags.includes(cleaned)) return;
            void journal.update(note.id, { tags: [...note.tags, cleaned] });
          }}
          onAppendToNote={async (note, extra) => {
            const text = extra.trim();
            if (!text) return;
            await journal.update(note.id, { body: `${note.body}\n\n${text}` });
          }}
          onQuickCreate={async (text) => {
            const body = text.trim();
            if (!body) return;
            const created = await journal.add({
              kind: "note",
              body,
              entryDate: today,
              prompt: "",
              tags: [],
            });
            if (created?.id) setSelectedNoteId(created.id);
          }}
          onDelete={(note) => {
            if (window.confirm("Remove this note?")) {
              void journal.remove(note.id);
              if (selectedNoteId === note.id) setSelectedNoteId(null);
            }
          }}
        />
      )}
      {tab === "add" && !editing && (
        <Composer
          key={
            draftSeed
              ? `${draftSeed.kind ?? "entry"}|${draftSeed.body ?? ""}|${draftSeed.tag ?? ""}`
              : "blank"
          }
          seed={draftSeed ?? undefined}
          tags={prefs.suggestTags ? tags : []}
          showPrompt={prefs.promptOfDay}
          readonly={journal.readonly}
          onSave={async (input) => {
            const created = await journal.add(input);
            setDraftSeed(null);
            if (created?.id) {
              if (input.kind === "note") setSelectedNoteId(created.id);
              else setSelectedId(created.id);
            }
            setTab(input.kind === "note" ? "notes" : "entries");
          }}
        />
      )}
      {tab === "day" && !editing && (
        <OnThisDay
          entries={onThisDay(journal.entries, today)}
          totalEntries={entries.length}
          streak={streak}
          occasions={lifeOnThisDay(life.items, today)}
          allLifeItems={life.items}
          today={today}
          holidayRegion={prefs.holidayRegion}
          showHistory={prefs.showHistory}
          readonly={journal.readonly}
          onOpen={setPicked}
          onStartNew={startNewEntry}
        />
      )}
      {tab === "settings" && !editing && (
        <JournalSettings
          prefs={prefs}
          books={booksPrefs}
          entries={journal.entries}
          readonly={journal.readonly}
          onPrefs={savePrefs}
          onImport={async (incoming) => {
            for (const entry of incoming) await journal.add(entry);
          }}
        />
      )}
      <ModuleNav
        workspace="journal"
        label="Journal navigation"
        items={TABS}
        active={tab}
        onSelect={(next) => {
          if (next === "add") setDraftSeed(null);
          setEditing(null);
          setTab(next);
        }}
        centerActionId="add"
      />
      {picked && (
        <ActionSheet
          title={noteTitle(picked.body).title}
          subtitle={`${picked.kind === "note" ? "Note" : "Entry"} · ${fmtDate(picked.entryDate)}`}
          icon={picked.kind === "note" ? StickyNote : NotebookPen}
          onClose={() => setPicked(null)}
        >
          <SheetAction
            icon={Maximize2}
            label="View"
            onClick={() => {
              setViewing(picked);
              setPicked(null);
            }}
          />
          <SheetAction
            icon={Pencil}
            label="Edit"
            onClick={() => {
              setEditing(picked);
              setPicked(null);
            }}
          />
          {picked.kind === "note" && (
            <>
              <SheetAction
                icon={Pin}
                label={picked.pinned ? "Unpin" : "Pin"}
                filled={picked.pinned}
                onClick={() => {
                  void journal.update(picked.id, { pinned: !picked.pinned });
                  setPicked(null);
                }}
              />
              <SheetAction
                icon={Star}
                label={picked.favorite ? "Unfavorite" : "Favorite"}
                filled={picked.favorite}
                onClick={() => {
                  void journal.update(picked.id, { favorite: !picked.favorite });
                  setPicked(null);
                }}
              />
              <SheetAction
                icon={ArrowUp}
                label="Move up"
                onClick={() => {
                  move(picked, -1);
                  setPicked(null);
                }}
              />
              <SheetAction
                icon={ArrowDown}
                label="Move down"
                onClick={() => {
                  move(picked, 1);
                  setPicked(null);
                }}
              />
            </>
          )}
          <SheetAction
            icon={Trash2}
            label="Remove"
            tone="danger"
            onClick={() => {
              if (window.confirm("Remove this?")) void journal.remove(picked.id);
              setPicked(null);
            }}
          />
        </ActionSheet>
      )}
      {viewing && (
        <div className="fixed inset-0 z-40 overflow-y-auto bg-otto-bg">
          <header className="sticky top-0 z-10 flex items-center justify-between border-b border-otto-divider bg-otto-bg/95 px-3 py-3 backdrop-blur">
            <button
              type="button"
              onClick={() => setViewing(null)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-otto-surface"
              aria-label="Close"
            >
              <X size={18} />
            </button>
            <b className="text-[15px]">{viewing.kind === "note" ? "Note" : "Entry"}</b>
            <button
              type="button"
              onClick={() => {
                setEditing(viewing);
                setViewing(null);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-otto-surface"
              aria-label="Edit"
            >
              <Pencil size={16} />
            </button>
          </header>
          <main className="mx-auto w-full max-w-[720px] px-[18px] py-7 pb-12">
            <p className="text-[12px] font-bold uppercase tracking-wide text-otto-text-faint">
              {formatFullEntryDate(viewing.entryDate)}
            </p>
            <h1 className="mt-2 text-[24px] font-extrabold leading-snug">
              {noteTitle(viewing.body).title}
            </h1>
            {viewing.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {viewing.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-otto-divider bg-otto-surface px-2.5 py-0.5 text-[11px] font-semibold text-otto-text-dim"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
            {noteTitle(viewing.body).rest && (
              <p className="mt-4 whitespace-pre-wrap text-[16px] leading-relaxed">
                {noteTitle(viewing.body).rest}
              </p>
            )}
          </main>
        </div>
      )}
    </div>
  );
}

function EntriesScreen({
  entries,
  today,
  streak,
  showStreak,
  loading,
  readonly,
  selectedId,
  onSelectId,
  onOpenMobile,
  onEdit,
  onStartNew,
  onTogglePin,
  onAddTag,
  onAppendToEntry,
  onQuickCreate,
  onDelete,
}: {
  entries: JournalEntry[];
  today: string;
  streak: number;
  showStreak: boolean;
  loading: boolean;
  readonly: boolean;
  selectedId: string | null;
  onSelectId: (id: string) => void;
  onOpenMobile: (entry: JournalEntry) => void;
  onEdit: (entry: JournalEntry) => void;
  onStartNew: (seed?: { body?: string; tag?: string }) => void;
  onTogglePin: (entry: JournalEntry) => void;
  onAddTag: (entry: JournalEntry, tag: string) => void;
  onAppendToEntry: (entry: JournalEntry, text: string) => Promise<void>;
  onQuickCreate: (text: string, tag?: string) => Promise<void>;
  onDelete: (entry: JournalEntry) => void;
}) {
  const [query, setQuery] = useState("");
  const [activeTag, setActiveTag] = useState<string>("all");
  const [addingTag, setAddingTag] = useState(false);
  const [tagDraft, setTagDraft] = useState("");
  const [quickText, setQuickText] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);

  const entryTags = useMemo(
    () => Array.from(new Set(entries.flatMap((e) => e.tags))).slice(0, 12),
    [entries]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (activeTag !== "all" && !entry.tags.includes(activeTag)) return false;
      if (!q) return true;
      return (
        entry.body.toLowerCase().includes(q) ||
        entry.tags.some((t) => t.toLowerCase().includes(q)) ||
        entry.entryDate.includes(q)
      );
    });
  }, [entries, query, activeTag]);

  const monthGroups = useMemo(() => groupEntriesByMonth(filtered), [filtered]);
  const weekDays = useMemo(() => weekStripDays(today), [today]);
  const entryDates = useMemo(() => new Set(entries.map((e) => e.entryDate)), [entries]);
  const wroteThisWeek = weekDays.some((d) => entryDates.has(d.iso));

  const selectedEntry = useMemo(() => {
    if (filtered.length === 0) return null;
    return filtered.find((e) => e.id === selectedId) ?? filtered[0];
  }, [filtered, selectedId]);

  const selectedParts = selectedEntry ? noteTitle(selectedEntry.body) : null;

  async function submitQuick(mode: "append" | "new") {
    if (!quickText.trim() || readonly) return;
    setQuickBusy(true);
    try {
      if (mode === "append" && selectedEntry) {
        await onAppendToEntry(selectedEntry, quickText);
      } else {
        await onQuickCreate(quickText);
      }
      setQuickText("");
    } finally {
      setQuickBusy(false);
    }
  }

  return (
    <section className="desk:grid desk:grid-cols-[340px_minmax(0,1fr)] desk:gap-0">
      {/* Left/Middle Column: List Pane (Full width on mobile, 340px sidebar list on desktop) */}
      <div className="min-w-0 desk:border-r desk:border-otto-divider desk:pr-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-otto-text-faint desk:hidden">
              {formatFullEntryDate(today)}
            </p>
            <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.4px]">
              Journal
            </h1>
          </div>
          <div className="flex items-center gap-2 pt-1">
            {showStreak && (
              <span className="rounded-full bg-otto-surface px-3 py-1 text-[11.5px] font-semibold text-otto-green desk:bg-transparent desk:px-0">
                {streak}-day streak
              </span>
            )}
            <button
              type="button"
              disabled={readonly}
              onClick={() => onStartNew()}
              className="hidden items-center gap-1.5 rounded-full bg-otto-green px-3 py-1.5 text-[12px] font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-40 desk:inline-flex"
            >
              <Plus size={14} strokeWidth={2.5} />
              <span>New</span>
              <kbd className="ml-0.5 rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-bold">
                N
              </kbd>
            </button>
          </div>
        </div>

        {/* Search input */}
        <div className="relative mt-3">
          <Search
            size={14}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-otto-text-faint"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search entries"
            aria-label="Search entries"
            className="w-full rounded-xl border border-otto-divider bg-otto-bg py-2 pl-9 pr-3 text-[13px] text-otto-text placeholder:text-otto-text-faint"
          />
        </div>

        {/* Mobile "What's on your mind?" quick-start card */}
        <div className="mt-3 rounded-2xl border border-otto-divider bg-otto-bg p-3.5 shadow-sm desk:hidden">
          <button
            type="button"
            disabled={readonly}
            onClick={() => onStartNew()}
            className="block w-full text-left text-[15px] font-semibold text-otto-text disabled:opacity-40"
          >
            What&apos;s on your mind?
          </button>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {QUICK_STARTERS.slice(0, 3).map((starter) => (
              <button
                key={starter.label}
                type="button"
                disabled={readonly}
                onClick={() =>
                  onStartNew({ body: starter.prefix, tag: starter.tag })
                }
                className="rounded-full border border-otto-divider bg-otto-surface/60 px-3 py-1 text-[11.5px] font-medium text-otto-text-dim hover:text-otto-text"
              >
                {starter.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tag filter pills */}
        {entryTags.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTag("all")}
              className={`rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors ${
                activeTag === "all"
                  ? "bg-otto-text text-otto-bg"
                  : "border border-otto-divider bg-otto-bg text-otto-text-dim hover:text-otto-text"
              }`}
            >
              All
            </button>
            {entryTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setActiveTag(activeTag === tag ? "all" : tag)}
                className={`rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors ${
                  activeTag === tag
                    ? "bg-otto-text text-otto-bg"
                    : "border border-otto-divider bg-otto-bg text-otto-text-dim hover:text-otto-text"
                }`}
              >
                {tag}
              </button>
            ))}
          </div>
        )}

        {/* 7-day week strip: desktop compact card, mobile open strip */}
        {showStreak && (
          <>
            <div className="mt-3 hidden items-center gap-3 rounded-2xl bg-otto-surface px-3.5 py-3 desk:flex">
              <div className="flex shrink-0 gap-1.5" aria-label="This week">
                {weekDays.map((day) => {
                  const filled = entryDates.has(day.iso);
                  return (
                    <div
                      key={day.iso}
                      className="flex flex-col items-center gap-1.5"
                    >
                      <span className="text-[9.5px] font-bold text-otto-text-faint">
                        {day.letter}
                      </span>
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${
                          filled
                            ? "bg-otto-green"
                            : day.isToday
                              ? "border-2 border-otto-green bg-transparent"
                              : "bg-otto-divider"
                        }`}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="min-w-0 text-[11.5px] leading-snug text-otto-text-dim">
                {wroteThisWeek ? (
                  <>
                    <strong className="font-semibold text-otto-text">
                      {streak}-day streak.
                    </strong>{" "}
                    Keep it going.
                  </>
                ) : (
                  <>
                    Nothing yet this week.{" "}
                    <button
                      type="button"
                      onClick={() => onStartNew()}
                      className="font-bold text-otto-text underline-offset-2 hover:underline"
                    >
                      Write today
                    </button>{" "}
                    to start a streak.
                  </>
                )}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between px-1 desk:hidden">
              {weekDays.map((day) => {
                const filled = entryDates.has(day.iso);
                return (
                  <div
                    key={day.iso}
                    className="flex flex-col items-center gap-1.5"
                  >
                    <span className="text-[10.5px] font-semibold text-otto-text-faint">
                      {day.letter}
                    </span>
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        filled
                          ? "bg-otto-green"
                          : day.isToday
                            ? "border-2 border-otto-green bg-transparent"
                            : "bg-otto-divider"
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Entries grouped by MONTH YEAR */}
        {loading && entries.length === 0 ? (
          <p className="mt-5 rounded-2xl bg-otto-surface px-4 py-5 text-[13px] text-otto-text-dim">
            Loading entries…
          </p>
        ) : monthGroups.length === 0 ? (
          <p className="mt-5 rounded-2xl bg-otto-surface px-4 py-5 text-[13px] text-otto-text-dim">
            {query || activeTag !== "all"
              ? "No entries match your filter."
              : "Nothing written yet. Tap New to write your first entry."}
          </p>
        ) : (
          <div className="mt-5 space-y-5">
            {monthGroups.map((group) => (
              <div key={group.monthKey}>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.09em] text-otto-text-faint">
                  {group.label}
                </p>
                <div className="space-y-2">
                  {group.entries.map((entry) => {
                    const { title, rest } = noteTitle(entry.body);
                    const isSelected = selectedEntry?.id === entry.id;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => {
                          onSelectId(entry.id);
                          if (
                            typeof window !== "undefined" &&
                            window.innerWidth < 1024
                          ) {
                            onOpenMobile(entry);
                          }
                        }}
                        className={`flex w-full items-start gap-3.5 rounded-2xl px-3.5 py-3 text-left transition-colors ${
                          isSelected
                            ? "bg-otto-surface desk:border desk:border-otto-divider desk:bg-otto-bg desk:shadow-sm"
                            : "bg-otto-surface hover:bg-otto-surface-raise/70 desk:bg-transparent desk:hover:bg-otto-surface/60"
                        }`}
                      >
                        <span className="w-7 shrink-0 pt-0.5 text-center text-[18px] font-extrabold leading-none text-otto-text">
                          {dayOfMonth(entry.entryDate)}
                        </span>
                        <div className="min-w-0 flex-1">
                          <h2 className="truncate text-[14.5px] font-bold leading-snug text-otto-text">
                            {title}
                          </h2>
                          {rest && (
                            <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-[12.5px] leading-relaxed text-otto-text-dim">
                              {rest}
                            </p>
                          )}
                          {entry.tags.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {entry.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="inline-flex items-center gap-1 rounded-full border border-otto-divider bg-otto-bg px-2 py-0.5 text-[10px] font-semibold text-otto-text-dim"
                                >
                                  {entry.sourceType === "book" && (
                                    <BookOpen size={9} />
                                  )}
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right Column: Desktop Detail Pane */}
      <div className="hidden min-w-0 flex-col justify-between pl-8 pt-1 desk:flex desk:min-h-[640px]">
        {selectedEntry && selectedParts ? (
          <>
            <div>
              {/* Top metadata & action pills */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
                  {formatFullEntryDate(selectedEntry.entryDate)}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={readonly}
                    onClick={() => setAddingTag((v) => !v)}
                    className="rounded-full border border-otto-divider bg-otto-bg px-3 py-1 text-[11.5px] font-semibold text-otto-text-dim hover:text-otto-text disabled:opacity-40"
                  >
                    + Tag
                  </button>
                  <button
                    type="button"
                    disabled={readonly}
                    onClick={() => onTogglePin(selectedEntry)}
                    className={`rounded-full border px-3 py-1 text-[11.5px] font-semibold disabled:opacity-40 ${
                      selectedEntry.pinned
                        ? "border-otto-green bg-otto-green-soft text-otto-green"
                        : "border-otto-divider bg-otto-bg text-otto-text-dim hover:text-otto-text"
                    }`}
                  >
                    {selectedEntry.pinned ? "Pinned" : "Pin"}
                  </button>
                  <button
                    type="button"
                    disabled={readonly}
                    onClick={() => onEdit(selectedEntry)}
                    className="rounded-full border border-otto-divider bg-otto-bg px-3 py-1 text-[11.5px] font-semibold text-otto-text-dim hover:text-otto-text disabled:opacity-40"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={readonly}
                    onClick={() => onDelete(selectedEntry)}
                    className="rounded-full border border-otto-divider bg-otto-bg px-3 py-1 text-[11.5px] font-semibold text-otto-text-dim hover:text-otto-red disabled:opacity-40"
                  >
                    Delete
                  </button>
                </div>
              </div>

              {/* Title */}
              <h2 className="mt-4 text-[28px] font-extrabold leading-tight tracking-[-0.4px] text-otto-text">
                {selectedParts.title}
              </h2>

              {/* Tags + inline add tag */}
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {selectedEntry.tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 rounded-full border border-otto-divider bg-otto-surface px-2.5 py-0.5 text-[11px] font-semibold text-otto-text-dim"
                  >
                    {selectedEntry.sourceType === "book" && <BookOpen size={10} />}
                    {tag}
                  </span>
                ))}
                {addingTag && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (tagDraft.trim()) {
                        onAddTag(selectedEntry, tagDraft);
                        setTagDraft("");
                        setAddingTag(false);
                      }
                    }}
                    className="inline-flex items-center gap-1"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value.slice(0, 24))}
                      placeholder="Tag name"
                      className="w-28 rounded-full border border-otto-divider bg-otto-bg px-2.5 py-0.5 text-[11px]"
                    />
                    <button
                      type="submit"
                      className="rounded-full bg-otto-text px-2.5 py-0.5 text-[11px] font-semibold text-otto-bg"
                    >
                      Add
                    </button>
                  </form>
                )}
              </div>

              {/* Body */}
              {selectedParts.rest && (
                <p className="mt-6 whitespace-pre-wrap text-[15.5px] leading-[1.7] text-otto-text">
                  {selectedParts.rest}
                </p>
              )}
            </div>

            {/* Bottom quick-capture / prompt box */}
            <div className="mt-10 rounded-2xl border border-otto-divider bg-otto-bg p-4 shadow-sm">
              <textarea
                rows={2}
                value={quickText}
                disabled={readonly || quickBusy}
                onChange={(e) => setQuickText(e.target.value)}
                placeholder="Add to this entry, or start something new..."
                className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-otto-text placeholder:text-otto-text-faint focus:outline-none"
              />
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_STARTERS.map((starter) => (
                    <button
                      key={starter.label}
                      type="button"
                      disabled={readonly}
                      onClick={() =>
                        onStartNew({ body: starter.prefix, tag: starter.tag })
                      }
                      className="rounded-full border border-otto-divider bg-otto-surface/60 px-3 py-1 text-[11px] font-medium text-otto-text-dim hover:text-otto-text"
                    >
                      {starter.label}
                    </button>
                  ))}
                </div>
                {quickText.trim() && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={quickBusy}
                      onClick={() => void submitQuick("append")}
                      className="rounded-full border border-otto-divider bg-otto-surface px-3 py-1 text-[11.5px] font-semibold text-otto-text"
                    >
                      Append
                    </button>
                    <button
                      type="button"
                      disabled={quickBusy}
                      onClick={() => void submitQuick("new")}
                      className="rounded-full bg-otto-green px-3 py-1 text-[11.5px] font-semibold text-white"
                    >
                      New entry
                    </button>
                  </div>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <p className="text-[15px] font-semibold text-otto-text">
              Start your journal
            </p>
            <p className="mt-1 max-w-xs text-[13px] text-otto-text-dim">
              Select an entry on the left or write a new one to capture today.
            </p>
            <button
              type="button"
              disabled={readonly}
              onClick={() => onStartNew()}
              className="mt-4 rounded-full bg-otto-green px-5 py-2.5 text-[13px] font-semibold text-white disabled:opacity-40"
            >
              + New entry
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function NotesScreen({
  notes,
  today,
  loading,
  readonly,
  selectedId,
  onSelectId,
  onOpenMobile,
  onEdit,
  onStartNew,
  onTogglePin,
  onToggleStar,
  onMove,
  onAddTag,
  onAppendToNote,
  onQuickCreate,
  onDelete,
}: {
  notes: JournalEntry[];
  today: string;
  loading: boolean;
  readonly: boolean;
  selectedId: string | null;
  onSelectId: (id: string) => void;
  onOpenMobile: (note: JournalEntry) => void;
  onEdit: (note: JournalEntry) => void;
  onStartNew: (seed?: { body?: string; tag?: string }) => void;
  onTogglePin: (note: JournalEntry) => void;
  onToggleStar: (note: JournalEntry) => void;
  onMove: (note: JournalEntry, direction: -1 | 1) => void;
  onAddTag: (note: JournalEntry, tag: string) => void;
  onAppendToNote: (note: JournalEntry, text: string) => Promise<void>;
  onQuickCreate: (text: string) => Promise<void>;
  onDelete: (note: JournalEntry) => void;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string>("all");
  const [addingTag, setAddingTag] = useState(false);
  const [tagDraft, setTagDraft] = useState("");
  const [quickText, setQuickText] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);

  const noteTags = useMemo(
    () => Array.from(new Set(notes.flatMap((n) => n.tags))).slice(0, 12),
    [notes]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((note) => {
      if (filter === "pinned" && !note.pinned) return false;
      if (filter === "starred" && !note.favorite) return false;
      if (
        filter !== "all" &&
        filter !== "pinned" &&
        filter !== "starred" &&
        !note.tags.includes(filter)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        note.body.toLowerCase().includes(q) ||
        note.tags.some((t) => t.toLowerCase().includes(q)) ||
        note.entryDate.includes(q)
      );
    });
  }, [notes, query, filter]);

  const sections = useMemo(() => {
    const pinned = filtered.filter((n) => n.pinned);
    const starred = filtered.filter((n) => !n.pinned && n.favorite);
    const other = filtered.filter((n) => !n.pinned && !n.favorite);
    return [
      { key: "pinned", label: "PINNED", items: pinned },
      { key: "starred", label: "STARRED", items: starred },
      { key: "notes", label: "ALL NOTES", items: other },
    ].filter((s) => s.items.length > 0);
  }, [filtered]);

  const selectedNote = useMemo(() => {
    if (filtered.length === 0) return null;
    return filtered.find((n) => n.id === selectedId) ?? filtered[0];
  }, [filtered, selectedId]);

  const selectedParts = selectedNote ? noteTitle(selectedNote.body) : null;

  async function submitQuick(mode: "append" | "new") {
    if (!quickText.trim() || readonly) return;
    setQuickBusy(true);
    try {
      if (mode === "append" && selectedNote) {
        await onAppendToNote(selectedNote, quickText);
      } else {
        await onQuickCreate(quickText);
      }
      setQuickText("");
    } finally {
      setQuickBusy(false);
    }
  }

  return (
    <section className="desk:grid desk:grid-cols-[340px_minmax(0,1fr)] desk:gap-0">
      {/* Left/Middle Column: Notes List Pane */}
      <div className="min-w-0 desk:border-r desk:border-otto-divider desk:pr-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-[0.08em] text-otto-text-faint desk:hidden">
              {formatFullEntryDate(today)}
            </p>
            <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.4px]">
              Notes
            </h1>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <span className="rounded-full bg-otto-surface px-3 py-1 text-[11.5px] font-semibold text-otto-text-dim desk:bg-transparent desk:px-0">
              {notes.length} {notes.length === 1 ? "note" : "notes"}
            </span>
            <button
              type="button"
              disabled={readonly}
              onClick={() => onStartNew()}
              className="hidden items-center gap-1.5 rounded-full bg-otto-green px-3 py-1.5 text-[12px] font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-40 desk:inline-flex"
            >
              <Plus size={14} strokeWidth={2.5} />
              <span>New note</span>
            </button>
          </div>
        </div>

        {/* Search input */}
        <div className="relative mt-3">
          <Search
            size={14}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-otto-text-faint"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search notes"
            aria-label="Search notes"
            className="w-full rounded-xl border border-otto-divider bg-otto-bg py-2 pl-9 pr-3 text-[13px] text-otto-text placeholder:text-otto-text-faint"
          />
        </div>

        {/* Mobile quick-start card */}
        <div className="mt-3 rounded-2xl border border-otto-divider bg-otto-bg p-3.5 shadow-sm desk:hidden">
          <button
            type="button"
            disabled={readonly}
            onClick={() => onStartNew()}
            className="block w-full text-left text-[15px] font-semibold text-otto-text disabled:opacity-40"
          >
            Jot a quick note…
          </button>
          <p className="mt-1 text-[12px] text-otto-text-dim">
            Pin important notes to the top or star the ones you check often.
          </p>
        </div>

        {/* Filter pills: All / Pinned / Starred / tags */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {[
            { id: "all", label: "All" },
            ...(notes.some((n) => n.pinned) ? [{ id: "pinned", label: "Pinned" }] : []),
            ...(notes.some((n) => n.favorite) ? [{ id: "starred", label: "Starred" }] : []),
            ...noteTags.map((tag) => ({ id: tag, label: tag })),
          ].map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilter(filter === pill.id ? "all" : pill.id)}
              className={`rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors ${
                filter === pill.id
                  ? "bg-otto-text text-otto-bg"
                  : "border border-otto-divider bg-otto-bg text-otto-text-dim hover:text-otto-text"
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        {/* Grouped notes list */}
        {loading && notes.length === 0 ? (
          <p className="mt-5 rounded-2xl bg-otto-surface px-4 py-5 text-[13px] text-otto-text-dim">
            Loading notes…
          </p>
        ) : sections.length === 0 ? (
          <p className="mt-5 rounded-2xl bg-otto-surface px-4 py-5 text-[13px] text-otto-text-dim">
            {query || filter !== "all"
              ? "No notes match your filter."
              : "Quick notes keep the date you choose, starting with today."}
          </p>
        ) : (
          <div className="mt-5 space-y-5">
            {sections.map((section) => (
              <div key={section.key}>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.09em] text-otto-text-faint">
                  {section.label}
                </p>
                <div className="space-y-2">
                  {section.items.map((note) => {
                    const { title, rest } = noteTitle(note.body);
                    const isSelected = selectedNote?.id === note.id;
                    return (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => {
                          onSelectId(note.id);
                          if (
                            typeof window !== "undefined" &&
                            window.innerWidth < 1024
                          ) {
                            onOpenMobile(note);
                          }
                        }}
                        className={`block w-full rounded-2xl px-3.5 py-3 text-left transition-colors ${
                          isSelected
                            ? "bg-otto-surface desk:border desk:border-otto-divider desk:bg-otto-bg desk:shadow-sm"
                            : "bg-otto-surface hover:bg-otto-surface-raise/70 desk:bg-transparent desk:hover:bg-otto-surface/60"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h2 className="truncate text-[14.5px] font-bold leading-snug text-otto-text">
                            {title}
                          </h2>
                          <span className="flex shrink-0 items-center gap-1 pt-0.5 text-otto-green">
                            {note.pinned && <Pin size={12} />}
                            {note.favorite && <Star size={12} />}
                          </span>
                        </div>
                        {rest && (
                          <p className="mt-0.5 line-clamp-2 whitespace-pre-line text-[12.5px] leading-relaxed text-otto-text-dim">
                            {rest}
                          </p>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                          <span className="text-[10.5px] text-otto-text-faint">
                            {fmtDate(note.entryDate)}
                          </span>
                          {note.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {note.tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-full border border-otto-divider bg-otto-bg px-2 py-0.5 text-[10px] font-semibold text-otto-text-dim"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right Column: Desktop Note Detail Pane */}
      <div className="hidden min-w-0 flex-col justify-between pl-8 pt-1 desk:flex desk:min-h-[640px]">
        {selectedNote && selectedParts ? (
          <>
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
                  {formatFullEntryDate(selectedNote.entryDate)}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={readonly}
                    onClick={() => setAddingTag((v) => !v)}
                    className="rounded-full border border-otto-divider bg-otto-bg px-3 py-1 text-[11.5px] font-semibold text-otto-text-dim hover:text-otto-text disabled:opacity-40"
                  >
                    + Tag
                  </button>
                  <button
                    type="button"
                    disabled={readonly}
                    onClick={() => onTogglePin(selectedNote)}
                    className={`rounded-full border px-3 py-1 text-[11.5px] font-semibold disabled:opacity-40 ${
                      selectedNote.pinned
                        ? "border-otto-green bg-otto-green-soft text-otto-green"
                        : "border-otto-divider bg-otto-bg text-otto-text-dim hover:text-otto-text"
                    }`}
                  >
                    {selectedNote.pinned ? "Pinned" : "Pin"}
                  </button>
                  <button
                    type="button"
                    disabled={readonly}
                    onClick={() => onToggleStar(selectedNote)}
                    className={`rounded-full border px-3 py-1 text-[11.5px] font-semibold disabled:opacity-40 ${
                      selectedNote.favorite
                        ? "border-otto-green bg-otto-green-soft text-otto-green"
                        : "border-otto-divider bg-otto-bg text-otto-text-dim hover:text-otto-text"
                    }`}
                  >
                    {selectedNote.favorite ? "Starred" : "Star"}
                  </button>
                  <button
                    type="button"
                    aria-label="Move note up"
                    disabled={readonly}
                    onClick={() => onMove(selectedNote, -1)}
                    className="flex h-7 w-7 items-center justify-center rounded-full border border-otto-divider bg-otto-bg text-otto-text-dim hover:text-otto-text disabled:opacity-40"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    aria-label="Move note down"
                    disabled={readonly}
                    onClick={() => onMove(selectedNote, 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-full border border-otto-divider bg-otto-bg text-otto-text-dim hover:text-otto-text disabled:opacity-40"
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button
                    type="button"
                    disabled={readonly}
                    onClick={() => onEdit(selectedNote)}
                    className="rounded-full border border-otto-divider bg-otto-bg px-3 py-1 text-[11.5px] font-semibold text-otto-text-dim hover:text-otto-text disabled:opacity-40"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={readonly}
                    onClick={() => onDelete(selectedNote)}
                    className="rounded-full border border-otto-divider bg-otto-bg px-3 py-1 text-[11.5px] font-semibold text-otto-text-dim hover:text-otto-red disabled:opacity-40"
                  >
                    Delete
                  </button>
                </div>
              </div>

              <h2 className="mt-4 text-[28px] font-extrabold leading-tight tracking-[-0.4px] text-otto-text">
                {selectedParts.title}
              </h2>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {selectedNote.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-otto-divider bg-otto-surface px-2.5 py-0.5 text-[11px] font-semibold text-otto-text-dim"
                  >
                    {tag}
                  </span>
                ))}
                {addingTag && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (tagDraft.trim()) {
                        onAddTag(selectedNote, tagDraft);
                        setTagDraft("");
                        setAddingTag(false);
                      }
                    }}
                    className="inline-flex items-center gap-1"
                  >
                    <input
                      type="text"
                      autoFocus
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value.slice(0, 24))}
                      placeholder="Tag name"
                      className="w-28 rounded-full border border-otto-divider bg-otto-bg px-2.5 py-0.5 text-[11px]"
                    />
                    <button
                      type="submit"
                      className="rounded-full bg-otto-text px-2.5 py-0.5 text-[11px] font-semibold text-otto-bg"
                    >
                      Add
                    </button>
                  </form>
                )}
              </div>

              {selectedParts.rest && (
                <p className="mt-6 whitespace-pre-wrap text-[15.5px] leading-[1.7] text-otto-text">
                  {selectedParts.rest}
                </p>
              )}
            </div>

            <div className="mt-10 rounded-2xl border border-otto-divider bg-otto-bg p-4 shadow-sm">
              <textarea
                rows={2}
                value={quickText}
                disabled={readonly || quickBusy}
                onChange={(e) => setQuickText(e.target.value)}
                placeholder="Add to this note, or jot a new quick note…"
                className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-otto-text placeholder:text-otto-text-faint focus:outline-none"
              />
              {quickText.trim() && (
                <div className="mt-2 flex justify-end gap-1.5">
                  <button
                    type="button"
                    disabled={quickBusy}
                    onClick={() => void submitQuick("append")}
                    className="rounded-full border border-otto-divider bg-otto-surface px-3 py-1 text-[11.5px] font-semibold text-otto-text"
                  >
                    Append
                  </button>
                  <button
                    type="button"
                    disabled={quickBusy}
                    onClick={() => void submitQuick("new")}
                    className="rounded-full bg-otto-green px-3 py-1 text-[11.5px] font-semibold text-white"
                  >
                    New note
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <p className="text-[15px] font-semibold text-otto-text">No notes yet</p>
            <p className="mt-1 max-w-xs text-[13px] text-otto-text-dim">
              Keep scratchpads, lists, and quick ideas close at hand.
            </p>
            <button
              type="button"
              disabled={readonly}
              onClick={() => onStartNew()}
              className="mt-4 rounded-full bg-otto-green px-5 py-2.5 text-[13px] font-semibold text-white disabled:opacity-40"
            >
              + New note
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function Composer({
  tags,
  showPrompt,
  readonly,
  initial,
  seed,
  onCancel,
  onSave,
}: {
  tags: string[];
  showPrompt: boolean;
  readonly: boolean;
  initial?: JournalEntry;
  seed?: { kind?: JournalKind; body?: string; tag?: string };
  onCancel?: () => void;
  onSave: (input: {
    kind: JournalKind;
    body: string;
    entryDate: string;
    prompt: string;
    tags: string[];
  }) => Promise<void>;
}) {
  const today = todayISO();
  const [kind, setKind] = useState<JournalKind>(initial?.kind ?? seed?.kind ?? "entry");
  const [entryDate, setEntryDate] = useState(initial?.entryDate ?? today);
  const prompt = promptForDay(entryDate);
  const [body, setBody] = useState(initial?.body ?? seed?.body ?? "");
  const [tag, setTag] = useState(initial?.tags[0] ?? seed?.tag ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!body.trim()) {
      setError(kind === "note" ? "Write the note first." : "Write a few words first.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave({
        kind,
        body: body.trim(),
        entryDate,
        prompt: kind === "entry" && showPrompt ? prompt : "",
        tags: tag.trim() ? [tag.trim().replace(/^#/, "")] : [],
      });
      setBody("");
      setTag("");
      setEntryDate(todayISO());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-[22px] font-extrabold">{initial ? "Edit" : "New"}</h1>
        <div className="flex items-center gap-3">
          {initial && (
            <button
              type="button"
              onClick={onCancel}
              className="text-[13px] font-semibold text-otto-text-dim"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || readonly}
            className="text-[14px] font-bold text-otto-green disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
      {!initial && (
        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-otto-surface p-1.5">
          {(["entry", "note"] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setKind(item)}
              className={`rounded-xl py-2.5 text-[13px] font-bold ${
                kind === item ? "bg-otto-text text-otto-bg" : "text-otto-text-dim"
              }`}
            >
              {item === "entry" ? "Journal entry" : "Quick note"}
            </button>
          ))}
        </div>
      )}
      <label className="mt-3 block">
        <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-otto-text-faint">
          Date
        </span>
        <input
          type="date"
          value={entryDate}
          onChange={(event) => setEntryDate(event.target.value || todayISO())}
          className="w-full rounded-2xl bg-otto-surface px-4 py-2.5 text-[14px]"
        />
      </label>
      {kind === "entry" && showPrompt && (
        <p className="mt-3 rounded-xl bg-otto-green-soft px-3 py-2 text-[12.5px] font-medium text-otto-green">
          {prompt}
        </p>
      )}
      <textarea
        value={body}
        onChange={(event) => setBody(event.target.value.slice(0, 8000))}
        placeholder={kind === "note" ? "A note to keep…" : "Start writing…"}
        rows={8}
        className="mt-3 w-full rounded-2xl bg-otto-surface px-4 py-3 text-[15px] leading-relaxed"
      />
      <input
        value={tag}
        onChange={(event) => setTag(event.target.value.slice(0, 24))}
        placeholder="Tag, optional"
        className="mt-2 w-full rounded-full bg-otto-surface px-4 py-2.5 text-[13px]"
      />
      {tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {tags.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTag(item)}
              className="rounded-full bg-otto-surface px-2.5 py-1 text-[11px] font-semibold text-otto-text-dim"
            >
              {item}
            </button>
          ))}
        </div>
      )}
      {error && <p className="mt-2 text-[12px] text-otto-red">{error}</p>}
      <button
        type="button"
        onClick={() => void save()}
        disabled={saving || readonly}
        className="mt-4 w-full rounded-full bg-otto-green py-3 text-[15px] font-bold text-white disabled:opacity-40"
      >
        {saving ? "Saving…" : "Save"}
      </button>
    </section>
  );
}

function OnThisDay({
  entries,
  totalEntries,
  streak,
  occasions,
  allLifeItems,
  today,
  holidayRegion,
  showHistory,
  readonly,
  onOpen,
  onStartNew,
}: {
  entries: JournalEntry[];
  totalEntries: number;
  streak: number;
  occasions: ReturnType<typeof lifeOnThisDay>;
  allLifeItems: LifeItem[];
  today: string;
  holidayRegion: HolidayRegion;
  showHistory: boolean;
  readonly: boolean;
  onOpen: (entry: JournalEntry) => void;
  onStartNew: (seed?: { kind?: JournalKind; body?: string; tag?: string }) => void;
}) {
  const todayDate = new Date(`${today}T00:00:00`);
  const prompt = promptForDay(today);
  const [holidays, setHolidays] = useState<PublicHoliday[]>([]);
  const [history, setHistory] = useState<HistoryHighlight[]>([]);
  const [loadingFeeds, setLoadingFeeds] = useState(true);

  useEffect(() => {
    let active = true;
    setLoadingFeeds(true);
    Promise.all([
      fetchUpcomingHolidays(today, holidayRegion, 45),
      showHistory ? fetchHistoryHighlights(today, 5) : Promise.resolve([]),
    ])
      .then(([hols, hist]) => {
        if (!active) return;
        setHolidays(hols);
        setHistory(hist);
      })
      .finally(() => {
        if (active) setLoadingFeeds(false);
      });
    return () => {
      active = false;
    };
  }, [today, holidayRegion, showHistory]);

  const comingUp = useMemo(
    () => buildComingUpList(today, allLifeItems, holidays, 45),
    [today, allLifeItems, holidays]
  );

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
            {formatFullEntryDate(today)}
          </p>
          <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.4px]">
            On this day
          </h1>
        </div>
        <div className="flex items-center gap-2 text-[11.5px] font-semibold">
          <span className="rounded-full bg-otto-surface px-3 py-1 text-otto-green">
            {streak}-day streak
          </span>
          <span className="rounded-full bg-otto-surface px-3 py-1 text-otto-text-dim">
            {totalEntries} {totalEntries === 1 ? "entry" : "entries"}
          </span>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 desk:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        {/* Left Column: Reflection Prompt + Your Memories Today + In History Today */}
        <div className="space-y-5">
          {/* Today's Reflection Prompt */}
          <div className="rounded-2xl border border-otto-divider bg-otto-bg p-4 shadow-sm">
            <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.08em] text-otto-green">
              <Sparkles size={12} />
              <span>Today&apos;s prompt</span>
            </div>
            <p className="mt-1.5 text-[15px] font-semibold leading-snug text-otto-text">
              {prompt}
            </p>
            <button
              type="button"
              disabled={readonly}
              onClick={() => onStartNew({ kind: "entry" })}
              className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-otto-green px-4 py-1.5 text-[12px] font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-40"
            >
              <Plus size={14} strokeWidth={2.5} />
              <span>Write for today</span>
            </button>
          </div>

          {/* Your memories & Life dates today */}
          <div>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.09em] text-otto-text-faint">
              Your memories today
            </p>
            {occasions.length === 0 && entries.length === 0 ? (
              <p className="rounded-2xl bg-otto-surface px-4 py-4 text-[13px] leading-relaxed text-otto-text-dim">
                No past journal entries or Life occasions on {fmtDate(today)} yet. Write
                an entry today and it will greet you here next year.
              </p>
            ) : (
              <div className="space-y-2">
                {occasions.map((item) => {
                  const occasion = lifeOccasionLabel(item, todayDate);
                  return (
                    <article
                      key={item.id}
                      className="rounded-2xl border border-otto-green/30 bg-otto-green-soft/60 px-4 py-3.5"
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wide text-otto-green">
                        {LIFE_CATEGORY_LABEL[item.category]}
                        {item.repeats === "once" && item.year ? ` · ${item.year}` : ""}
                      </div>
                      <h2 className="mt-1 text-[15px] font-extrabold">{item.name}</h2>
                      {occasion && (
                        <p className="mt-0.5 text-[12px] text-otto-text-dim">{occasion}</p>
                      )}
                      {item.notes && (
                        <p className="mt-1 line-clamp-3 whitespace-pre-line text-[13px] leading-relaxed text-otto-text-dim">
                          {item.notes}
                        </p>
                      )}
                    </article>
                  );
                })}
                {entries.map((entry) => {
                  const { title, rest } = noteTitle(entry.body);
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => onOpen(entry)}
                      className="block w-full rounded-2xl bg-otto-surface px-4 py-3.5 text-left transition-colors hover:bg-otto-surface-raise/70"
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wide text-otto-text-faint">
                        {entry.entryDate.slice(0, 4)}
                        {entry.kind === "note" ? " · Note" : " · Journal"}
                      </div>
                      <h2 className="mt-1 text-[15px] font-extrabold leading-snug">
                        {title}
                      </h2>
                      {rest && (
                        <p className="mt-1 line-clamp-3 whitespace-pre-line text-[13px] leading-relaxed text-otto-text-dim">
                          {rest}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* In history today (Wikimedia) */}
          {showHistory && (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.09em] text-otto-text-faint">
                  <Globe size={11} />
                  <span>In history today</span>
                </p>
                <span className="text-[10px] text-otto-text-faint">Wikipedia</span>
              </div>
              {loadingFeeds && history.length === 0 ? (
                <p className="rounded-2xl bg-otto-surface px-4 py-4 text-[12.5px] text-otto-text-dim">
                  Loading historical highlights…
                </p>
              ) : history.length === 0 ? (
                <p className="rounded-2xl bg-otto-surface px-4 py-4 text-[12.5px] text-otto-text-dim">
                  Historical highlights unavailable offline.
                </p>
              ) : (
                <div className="space-y-2">
                  {history.map((item, idx) => (
                    <div
                      key={`${item.year}-${idx}`}
                      className="rounded-2xl bg-otto-surface px-4 py-3"
                    >
                      <div className="flex items-start gap-3">
                        <span className="w-11 shrink-0 pt-0.5 text-[13px] font-extrabold text-otto-green">
                          {item.year}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] leading-relaxed text-otto-text">
                            {item.text}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] font-semibold">
                            {item.url && (
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-otto-text-dim hover:text-otto-text"
                              >
                                <span>Read more</span>
                                <ExternalLink size={10} />
                              </a>
                            )}
                            <button
                              type="button"
                              disabled={readonly}
                              onClick={() =>
                                onStartNew({
                                  kind: "entry",
                                  body: `On this day in ${item.year}: ${item.text}\n\n`,
                                  tag: "history",
                                })
                              }
                              className="text-otto-green hover:underline disabled:opacity-40"
                            >
                              Write about this
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Coming up (Next 45 days: Otto Life + US/India Holidays) */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-[10px] font-bold uppercase tracking-[0.09em] text-otto-text-faint">
              Coming up · next 45 days
            </p>
            <span className="text-[10px] text-otto-text-faint">
              Life &amp; holidays
            </span>
          </div>

          {loadingFeeds && comingUp.length === 0 ? (
            <p className="rounded-2xl bg-otto-surface px-4 py-4 text-[12.5px] text-otto-text-dim">
              Loading upcoming dates…
            </p>
          ) : comingUp.length === 0 ? (
            <p className="rounded-2xl bg-otto-surface px-4 py-4 text-[12.5px] text-otto-text-dim">
              No upcoming Life dates or holidays in the next 45 days.
            </p>
          ) : (
            <div className="space-y-2">
              {comingUp.map((item) => {
                const countryStyle = item.country ? HOLIDAY_COUNTRY_STYLE[item.country] : null;
                return (
                  <div
                    key={item.id}
                    className={`flex items-start justify-between gap-3 rounded-2xl px-4 py-3 ${
                      item.source === "life"
                        ? "border border-otto-divider bg-otto-bg shadow-sm"
                        : "bg-otto-surface"
                    }`}
                    style={
                      countryStyle
                        ? { borderLeft: `3.5px solid ${countryStyle.bg}` }
                        : undefined
                    }
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {countryStyle ? (
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.04em] text-white"
                            style={{ background: countryStyle.bg }}
                          >
                            {countryStyle.short}
                          </span>
                        ) : (
                          <span className="rounded-full bg-otto-green-soft px-2 py-0.5 text-[10px] font-bold uppercase text-otto-green">
                            {item.badge}
                          </span>
                        )}
                        <span className="text-[11px] font-medium text-otto-text-faint">
                          {fmtDate(item.date)}
                        </span>
                      </div>
                      <h3 className="mt-1 text-[14px] font-bold leading-snug text-otto-text">
                        {item.title}
                      </h3>
                      <p className="mt-0.5 text-[12px] text-otto-text-dim">
                        {item.subtitle}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        item.daysUntil <= 3
                          ? "bg-otto-green text-white"
                          : "bg-otto-bg text-otto-text-dim"
                      }`}
                    >
                      {formatCountdown(item.daysUntil)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function JournalSettings({
  prefs,
  books,
  entries,
  readonly,
  onPrefs,
  onImport,
}: {
  prefs: JournalPrefs;
  books: BooksPreferences;
  entries: JournalEntry[];
  readonly: boolean;
  onPrefs: (next: JournalPrefs) => void;
  onImport: (entries: JournalInput[]) => Promise<void>;
}) {
  return (
    <section>
      <SettingsPageHeader
        eyebrow="Journal preferences"
        description="Choose writing aids, backups, and connections to other Otto workspaces."
      />
      <div className="mt-5">
        <OttoPreferencesEntry />
      </div>
      <JournalDataTransfer entries={entries} readonly={readonly} onImport={onImport} />
      <SettingsGroup title="Writing" className="mt-5">
        <SettingsToggleRow
          label="Show streak on Entries"
          detail="Counts days with a journal entry"
          checked={prefs.showStreak}
          onChange={(showStreak) => onPrefs({ ...prefs, showStreak })}
        />
        <div className="mx-3.5 border-t border-otto-divider" />
        <SettingsToggleRow
          label="Prompt of the day"
          detail="A short question above a new entry"
          checked={prefs.promptOfDay}
          onChange={(promptOfDay) => onPrefs({ ...prefs, promptOfDay })}
        />
        <div className="mx-3.5 border-t border-otto-divider" />
        <SettingsToggleRow
          label="Suggest tags"
          detail="Offer tags you have used before"
          checked={prefs.suggestTags}
          onChange={(suggestTags) => onPrefs({ ...prefs, suggestTags })}
        />
      </SettingsGroup>
      <SettingsGroup title="On this day & Coming up" className="mt-5">
        <div className="flex items-center justify-between gap-3 px-3.5 py-3">
          <div className="min-w-0">
            <div className="text-[14px] font-medium">Public holidays</div>
            <div className="text-[12px] text-otto-text-faint">
              Shown in Coming up alongside your Otto Life dates
            </div>
          </div>
          <select
            aria-label="Public holidays region"
            value={prefs.holidayRegion}
            onChange={(e) =>
              onPrefs({ ...prefs, holidayRegion: e.target.value as HolidayRegion })
            }
            className="w-auto shrink-0 rounded-full border border-otto-divider bg-otto-bg px-3 py-1.5 text-[12px] font-semibold text-otto-text"
          >
            <option value="US_IN">US &amp; India</option>
            <option value="US">United States</option>
            <option value="IN">India</option>
            <option value="none">Off</option>
          </select>
        </div>
        <div className="mx-3.5 border-t border-otto-divider" />
        <SettingsToggleRow
          label="In history today"
          detail="Curated Wikipedia highlights for today's calendar date"
          checked={prefs.showHistory}
          onChange={(showHistory) => onPrefs({ ...prefs, showHistory })}
        />
      </SettingsGroup>
      <SettingsGroup title="From books" className="mt-5">
        <SettingsInfoRow
          icon={BookOpen}
          label="Log finished books"
          detail={`${books.logFinishedBooks ? "On" : "Off"} · change it in Books settings`}
        />
      </SettingsGroup>
    </section>
  );
}
