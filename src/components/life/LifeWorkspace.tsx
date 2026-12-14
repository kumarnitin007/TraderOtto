"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CalendarHeart, EyeOff, Pencil, Plus, Star, Trash2, X } from "lucide-react";
import { ActionSheet, SheetAction } from "@/components/ui/ActionSheet";
import { LifeBillsScreen } from "@/components/life/LifeBillsScreen";
import { LifeBottomNav } from "@/components/life/LifeBottomNav";
import { LIFE_COLORS, LifeDatesOverview, type LifeDateRow } from "@/components/life/LifeDatesOverview";
import { LifeListsScreen } from "@/components/life/LifeListsScreen";
import { LifeSettingsScreen } from "@/components/life/LifeSettingsScreen";
import { LifeTasksScreen } from "@/components/life/LifeTasksScreen";
import { LifeTodayScreen } from "@/components/life/LifeTodayScreen";
import { useBills } from "@/hooks/useBills";
import { useLife } from "@/hooks/useLife";
import { useScreenOption } from "@/hooks/useScreenOption";
import {
  LIFE_CATEGORY_LABEL,
  applyLifeDate,
  lifeCountdownLabel,
  lifeDateInput,
  lifeDaysUntil,
  milestoneHideDaysLeft,
  milestoneHideLabel,
  snoozeMilestone,
  lifeIdentityKey,
  lifeOccasionLabel,
} from "@/lib/life";
import { isoDay, lifeTaskKey } from "@/lib/lifeTasks";
import { lifeExportCsv, lifeExportJson, type LifeExportOptions } from "@/lib/lifeTransfer";
import {
  JOURNAL_PREFERENCES_EVENT,
  readJournalPreferences,
} from "@/lib/journalPreferences";
import {
  fetchUpcomingHolidays,
  HOLIDAY_COUNTRY_STYLE,
  type HolidayRegion,
  type PublicHoliday,
} from "@/lib/onThisDayFeeds";
import type { LifeCategory, LifeInput, LifeItem, LifeListItemInput, LifeTaskInput } from "@/types/life";
import { EMPTY_LIFE_INPUT, LIFE_CATEGORIES } from "@/types/life";

const COLORS = LIFE_COLORS;

type Filter = "all" | LifeCategory | "milestones";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "•";
}

function sectionFor(days: number) {
  if (days < 0) return "Past";
  if (days === 0) return "Today";
  if (days <= 14) return "Soon";
  return "Upcoming";
}

export function LifeWorkspace() {
  const {
    items,
    tasks,
    checks,
    lists,
    listItems,
    loading,
    error,
    taskError,
    listError,
    readonly,
    save,
    remove,
    saveTask,
    removeTask,
    toggleToday,
    saveList,
    removeList,
    saveListItem,
    removeListItem,
  } = useLife();
  const { bills } = useBills();
  const [tab, setTab] = useScreenOption("lifeTab");
  const [filter, setFilter] = useState<Filter>("all");
  const [editing, setEditing] = useState<LifeInput | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [taskEditing, setTaskEditing] = useState(false);
  const [selected, setSelected] = useState<LifeItem | null>(null);
  const [incoming, setIncoming] = useState<{ dates: LifeInput[]; tasks: LifeTaskInput[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [holidayRegion, setHolidayRegion] = useState<HolidayRegion>(() =>
    readJournalPreferences().holidayRegion,
  );
  const [holidays, setHolidays] = useState<PublicHoliday[]>([]);

  useEffect(() => {
    const syncRegion = () => setHolidayRegion(readJournalPreferences().holidayRegion);
    window.addEventListener(JOURNAL_PREFERENCES_EVENT, syncRegion);
    return () => window.removeEventListener(JOURNAL_PREFERENCES_EVENT, syncRegion);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const todayIso = isoDay(new Date());
    void fetchUpcomingHolidays(todayIso, holidayRegion, 90).then((list) => {
      if (!cancelled) setHolidays(list);
    });
    return () => {
      cancelled = true;
    };
  }, [holidayRegion]);

  const visible = useMemo(() => {
    return items
      .filter((item) => {
        if (filter === "milestones") return item.milestone;
        if (filter === "all") return true;
        return item.category === filter;
      })
      .map((item) => ({ item, days: lifeDaysUntil(item) }))
      .sort((a, b) => a.days - b.days || a.item.name.localeCompare(b.item.name));
  }, [filter, items]);

  const groups = useMemo(() => {
    const order = ["Today", "Soon", "Upcoming", "Past"];
    return order
      .map((label) => ({
        label,
        rows: visible.filter((row) => sectionFor(row.days) === label),
      }))
      .filter((group) => group.rows.length);
  }, [visible]);

  const datedRows = useMemo<LifeDateRow[]>(
    () =>
      items
        .map((item) => ({ item, days: lifeDaysUntil(item) }))
        .sort((a, b) => a.days - b.days || a.item.name.localeCompare(b.item.name)),
    [items],
  );
  const milestoneRows = useMemo(() => datedRows.filter((row) => row.item.milestone), [datedRows]);

  async function onSave(input: LifeInput) {
    setBusy(true);
    setNotice("");
    try {
      await save(input, editingId ?? undefined);
      setEditing(null);
      setEditingId(null);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function onImport() {
    if (!incoming) return;
    setBusy(true);
    setNotice("");
    try {
      const existingDates = new Set(items.map(lifeIdentityKey));
      const existingTasks = new Set(tasks.map(lifeTaskKey));
      let added = 0;
      for (const item of incoming.dates) {
        if (existingDates.has(lifeIdentityKey(item))) continue;
        await save(item);
        added += 1;
      }
      for (const task of incoming.tasks) {
        if (existingTasks.has(lifeTaskKey(task))) continue;
        await saveTask(task);
        added += 1;
      }
      setIncoming(null);
      setNotice(added ? `Added ${added}.` : "Those are already here.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not import.");
    } finally {
      setBusy(false);
    }
  }

  async function onSaveTask(input: LifeTaskInput, id?: string) {
    setBusy(true);
    setNotice("");
    try {
      await saveTask(input, id);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not save.");
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function onSaveNamedList(name: string, id?: string) {
    setNotice("");
    try {
      await saveList(name, id);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not save.");
      throw err;
    }
  }

  async function onSaveNamedItem(input: LifeListItemInput, id?: string) {
    setNotice("");
    try {
      await saveListItem(input, id);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not save.");
      throw err;
    }
  }

  async function onToggleHabit(taskId: string, doneOn?: string) {
    setNotice("");
    try {
      await toggleToday(taskId, doneOn);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not update that habit.");
    }
  }

  function exportLife(format: "json" | "csv", options: LifeExportOptions) {
    const payload = { dates: items, habits: tasks, checks, lists, listItems, bills };
    const text =
      format === "csv" ? lifeExportCsv(payload, options) : lifeExportJson(payload, options);
    const blob = new Blob([text], {
      type: format === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `otto-life-${new Date().toISOString().slice(0, 10)}.${format}`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function onToggleTodo(input: LifeListItemInput, id: string) {
    setNotice("");
    try {
      await saveListItem(input, id);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not update that to-do.");
    }
  }

  if (editing) {
    return (
      <LifeEditor
        initial={editing}
        busy={busy}
        notice={notice}
        onCancel={() => {
          setEditing(null);
          setEditingId(null);
        }}
        onSave={(input) => void onSave(input)}
      />
    );
  }

  const wideDesktop = tab !== "settings";

  return (
    <div className={`mx-auto pb-8 max-w-[720px] ${wideDesktop ? "desk:max-w-[960px]" : ""}`}>
      {tab === "today" ? (
        <LifeTodayScreen
          dates={items}
          tasks={tasks}
          checks={checks}
          lists={lists}
          listItems={listItems}
          bills={bills}
          holidays={holidays}
          loading={loading}
          errors={[error, taskError, listError].filter(Boolean)}
          readonly={readonly}
          notice={notice}
          onDate={setSelected}
          onToggleTask={(taskId, doneOn) => onToggleHabit(taskId, doneOn)}
          onToggleListItem={(item) =>
            onToggleTodo(
              {
                listId: item.listId,
                text: item.text,
                done: true,
                dueOn: item.dueOn,
              },
              item.id,
            )
          }
          onOpenDates={() => setTab("dates")}
          onOpenTasks={() => setTab("tasks")}
          onOpenLists={() => setTab("lists")}
          onOpenBills={() => setTab("bills")}
        />
      ) : tab === "tasks" ? (
        <LifeTasksScreen
          tasks={tasks}
          checks={checks}
          loading={loading}
          error={taskError}
          readonly={readonly}
          busy={busy}
          notice={notice}
          onToggle={onToggleHabit}
          onSave={onSaveTask}
          onRemove={removeTask}
          onEditingChange={setTaskEditing}
        />
      ) : tab === "lists" ? (
        <LifeListsScreen
          lists={lists}
          items={listItems}
          loading={loading}
          error={listError}
          readonly={readonly}
          notice={notice}
          onSaveList={onSaveNamedList}
          onRemoveList={async (id) => {
            setNotice("");
            await removeList(id);
          }}
          onSaveItem={onSaveNamedItem}
          onRemoveItem={async (id) => {
            setNotice("");
            await removeListItem(id);
          }}
        />
      ) : tab === "bills" ? (
        <LifeBillsScreen />
      ) : tab === "settings" ? (
        <LifeSettingsScreen
          readonly={readonly}
          notice={notice}
          onFile={(dates, importedTasks) => {
            setNotice(
              dates.length || importedTasks.length
                ? ""
                : "No dates or tracked tasks in that file.",
            );
            setIncoming(dates.length || importedTasks.length ? { dates, tasks: importedTasks } : null);
          }}
          onExport={(format, options) => exportLife(format, options)}
        />
      ) : (
      <>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-[-0.3px]">Dates</h1>
          <p className="text-[13px] text-otto-text-dim">Birthdays and the days around them</p>
        </div>
        <button
          type="button"
          onClick={() => {
            const today = new Date();
            setEditingId(null);
            setEditing({
              ...EMPTY_LIFE_INPUT,
              month: today.getMonth() + 1,
              day: today.getDate(),
            });
          }}
          disabled={readonly}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-otto-text text-otto-bg disabled:opacity-40"
          aria-label="Add a date"
        >
          <Plus size={18} />
        </button>
      </div>

      <LifeDatesOverview rows={datedRows} milestones={milestoneRows} holidays={holidays} />

      {/* Mobile highlight: Next up + quick milestone strip */}
      {!loading && datedRows[0] && (
        <div className="mb-4 space-y-2.5 desk:hidden">
          <button
            type="button"
            onClick={() => setSelected(datedRows[0].item)}
            className="flex w-full items-center gap-3 rounded-2xl bg-otto-surface px-4 py-3.5 text-left"
          >
            <span
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold text-white"
              style={{ background: COLORS[datedRows[0].item.category] }}
            >
              {initials(datedRows[0].item.name)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
                Next up
              </span>
              <span className="block truncate text-[15px] font-extrabold">{datedRows[0].item.name}</span>
              <span className="block truncate text-[12px] text-otto-text-dim">
                {[lifeOccasionLabel(datedRows[0].item), LIFE_CATEGORY_LABEL[datedRows[0].item.category]]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <span
              className={`shrink-0 rounded-full px-3 py-1 text-[12px] font-extrabold ${
                datedRows[0].days === 0
                  ? "bg-otto-green text-white"
                  : datedRows[0].days <= 7
                    ? "bg-otto-amber-soft text-otto-amber"
                    : "bg-otto-bg text-otto-text"
              }`}
            >
              {lifeCountdownLabel(datedRows[0].days)}
            </span>
          </button>

          {milestoneRows.length > 0 && (
            <div className="-mx-[18px] flex gap-2 overflow-x-auto px-[18px] pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {milestoneRows.slice(0, 5).map(({ item, days }) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelected(item)}
                  className="flex shrink-0 items-center gap-2 rounded-full bg-otto-surface px-3 py-1.5 text-left"
                >
                  <Star size={12} className="shrink-0 fill-current text-otto-amber" />
                  <span className="max-w-[130px] truncate text-[12px] font-bold">{item.name}</span>
                  <span className="text-[11px] font-extrabold text-otto-text-dim">
                    {lifeCountdownLabel(days)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="mb-4 overflow-x-auto">
        <div className="flex w-max gap-2">
          {(
            [
              ["all", "All"],
              ["birthday", "Birthdays"],
              ["anniversary", "Anniversaries"],
              ["holiday", "Holidays"],
              ["special", "Special"],
              ["milestones", "Milestones"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`whitespace-nowrap rounded-full px-3.5 py-2 text-[12px] font-bold ${
                filter === id ? "bg-otto-text text-otto-bg" : "bg-otto-surface text-otto-text-dim"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p className="mb-3 rounded-xl border border-otto-red/30 bg-otto-red-soft px-3 py-2 text-xs text-otto-red">
          {error}
        </p>
      )}
      {notice && <p className="mb-3 text-[13px] text-otto-text-dim">{notice}</p>}

      {loading ? (
        <p className="text-sm text-otto-text-dim">Loading dates…</p>
      ) : groups.length === 0 ? (
        <div className="rounded-2xl bg-otto-surface px-4 py-8 text-center">
          <CalendarHeart className="mx-auto mb-2 text-otto-text-faint" size={28} />
          <p className="text-sm font-semibold">Nothing on this list yet</p>
          <p className="mt-1 text-[13px] text-otto-text-dim">
            Add a birthday here, or import dates from Settings.
          </p>
        </div>
      ) : (
        groups.map((group) => (
          <section key={group.label} className="mb-4">
            <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-otto-text-faint">
              {group.label}
            </h2>
            <div className="overflow-hidden rounded-2xl bg-otto-surface desk:grid desk:grid-cols-2">
              {group.rows.map(({ item, days }) => {
                const occasion = lifeOccasionLabel(item);
                const hiddenDays = milestoneHideDaysLeft(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelected(item)}
                    className="flex w-full items-center gap-3 border-b border-otto-divider px-3 py-3 text-left last:border-b-0 desk:border-b desk:odd:border-r"
                  >
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[12px] font-extrabold text-white"
                      style={{ background: COLORS[item.category] }}
                    >
                      {initials(item.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1">
                        <span className="truncate text-[15px] font-bold">{item.name}</span>
                        {item.milestone && <Star size={13} className="shrink-0 fill-current text-otto-amber" />}
                      </span>
                      <span className="block truncate text-[12px] text-otto-text-dim">
                        {[occasion, LIFE_CATEGORY_LABEL[item.category]].filter(Boolean).join(" · ")}
                      </span>
                      {hiddenDays != null && (
                        <span className="mt-0.5 block truncate text-[12px] font-semibold text-otto-amber">
                          {milestoneHideLabel(hiddenDays)}
                        </span>
                      )}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-right font-extrabold ${
                        days === 0
                          ? "bg-otto-green text-white text-[12px]"
                          : days > 0 && days <= 7
                            ? "bg-otto-amber-soft text-otto-amber text-[12px]"
                            : item.milestone
                              ? "bg-otto-bg text-otto-text text-[13px]"
                              : "bg-otto-bg text-otto-text-dim text-[12px]"
                      }`}
                    >
                      {lifeCountdownLabel(days)}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        ))
      )}

      {(filter === "all" || filter === "holiday") && holidays.length > 0 && (
        <section className="mb-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-otto-text-faint">
              Public holidays · next 90 days
            </h2>
            <div className="flex items-center gap-2.5 text-[10.5px] font-bold text-otto-text-dim">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ background: HOLIDAY_COUNTRY_STYLE.US.bg }} />
                US
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-full" style={{ background: HOLIDAY_COUNTRY_STYLE.IN.bg }} />
                IN
              </span>
            </div>
          </div>
          <div className="overflow-hidden rounded-2xl bg-otto-surface desk:grid desk:grid-cols-2">
            {holidays.map((h) => {
              const style = HOLIDAY_COUNTRY_STYLE[h.country];
              const dateLabel = new Date(`${h.date}T00:00:00`).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                weekday: "short",
              });
              return (
                <div
                  key={h.id}
                  className="flex items-center gap-3 border-b border-otto-divider px-3 py-3 last:border-b-0 desk:border-b desk:odd:border-r"
                  style={{ borderLeft: `3.5px solid ${style.bg}` }}
                >
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white"
                    style={{ background: style.bg }}
                  >
                    {style.short}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-bold">{h.name}</span>
                    <span className="block truncate text-[12px] text-otto-text-dim">
                      {dateLabel} · {style.label}
                    </span>
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-extrabold ${
                      h.daysUntil === 0
                        ? "bg-otto-green text-white"
                        : h.daysUntil <= 7
                          ? "bg-otto-amber-soft text-otto-amber"
                          : "bg-otto-bg text-otto-text-dim"
                    }`}
                  >
                    {lifeCountdownLabel(h.daysUntil)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}
      </>
      )}

      {!editing && !taskEditing && <LifeBottomNav tab={tab} onTab={setTab} />}

      {incoming && (
        <ReviewSheet
          title={`Add ${[incoming.dates.length ? `${incoming.dates.length} dates` : "", incoming.tasks.length ? `${incoming.tasks.length} tasks` : ""].filter(Boolean).join(" and ")}?`}
          onClose={() => setIncoming(null)}
        >
          <ul className="mb-3 max-h-64 overflow-y-auto text-[13px]">
            {[...incoming.dates.map((item) => item.name), ...incoming.tasks.map((task) => task.name)]
              .slice(0, 12)
              .map((name, index) => (
                <li key={`${name}-${index}`} className="border-b border-otto-divider py-2">
                  {name}
                </li>
              ))}
            {incoming.dates.length + incoming.tasks.length > 12 && (
              <li className="py-2 text-otto-text-dim">
                and {incoming.dates.length + incoming.tasks.length - 12} more
              </li>
            )}
          </ul>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onImport()}
            className="w-full rounded-full bg-otto-text py-3 text-sm font-bold text-otto-bg disabled:opacity-40"
          >
            {busy ? "Adding…" : "Add these"}
          </button>
        </ReviewSheet>
      )}

      {selected && (
        <ActionSheet
          title={selected.name}
          subtitle={[
            lifeCountdownLabel(lifeDaysUntil(selected)),
            lifeOccasionLabel(selected),
            selected.notes,
          ]
            .filter(Boolean)
            .join(" · ")}
          icon={CalendarHeart}
          iconColor={COLORS[selected.category]}
          onClose={() => setSelected(null)}
        >
          <SheetAction
            icon={Star}
            label={selected.milestone ? "Remove milestone" : "Mark as milestone"}
            filled={selected.milestone}
            onClick={() => {
              void save({ ...toInput(selected), milestone: !selected.milestone }, selected.id)
                .then((saved) => setSelected(saved))
                .catch((err) => setNotice(err instanceof Error ? err.message : "Could not save."));
            }}
          />
          {selected.milestone && (
            <>
              <SheetAction
                icon={EyeOff}
                label="Hide for 7 days"
                onClick={() => {
                  snoozeMilestone(selected.id, 7);
                  setSelected(null);
                }}
              />
              <SheetAction
                icon={EyeOff}
                label="Hide for 30 days"
                onClick={() => {
                  snoozeMilestone(selected.id, 30);
                  setSelected(null);
                }}
              />
            </>
          )}
          <SheetAction
            icon={Pencil}
            label="Edit"
            onClick={() => {
              setEditingId(selected.id);
              setEditing(toInput(selected));
              setSelected(null);
            }}
          />
          <SheetAction
            icon={Trash2}
            label="Delete"
            tone="danger"
            onClick={() => {
              void remove(selected.id)
                .then(() => setSelected(null))
                .catch((err) => setNotice(err instanceof Error ? err.message : "Could not delete."));
            }}
          />
        </ActionSheet>
      )}
    </div>
  );
}

function toInput(item: LifeItem): LifeInput {
  return {
    name: item.name,
    category: item.category,
    notes: item.notes,
    month: item.month,
    day: item.day,
    year: item.year,
    occursOn: item.occursOn,
    repeats: item.repeats,
    remindDays: item.remindDays,
    milestone: item.milestone,
  };
}

function LifeEditor({
  initial,
  busy,
  notice,
  onCancel,
  onSave,
}: {
  initial: LifeInput;
  busy: boolean;
  notice: string;
  onCancel: () => void;
  onSave: (input: LifeInput) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [yearText, setYearText] = useState(initial.year ? String(initial.year) : "");
  const yearLabel = draft.category === "anniversary" ? "Started" : "Birth year";
  return (
    <div className="mx-auto max-w-[720px] pb-8">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-[22px] font-extrabold">Date</h1>
        <button type="button" onClick={onCancel} className="text-sm font-semibold text-otto-text-dim">
          Cancel
        </button>
      </div>
      <label className="mb-3 block text-[13px] font-semibold">
        Name
        <input
          value={draft.name}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          className="mt-1 rounded-xl border border-otto-divider bg-otto-surface px-3 py-2.5 text-base font-normal"
        />
      </label>
      <div className="mb-3 flex flex-wrap gap-2">
        {LIFE_CATEGORIES.filter((category) => category !== "other").map((category) => (
          <button
            key={category}
            type="button"
            onClick={() => setDraft({ ...draft, category })}
            className={`rounded-full px-3.5 py-2 text-[12px] font-bold ${
              draft.category === category ? "bg-otto-text text-otto-bg" : "bg-otto-surface text-otto-text-dim"
            }`}
          >
            {LIFE_CATEGORY_LABEL[category]}
          </button>
        ))}
      </div>
      <label className="mb-3 block text-[13px] font-semibold">
        Date
        <input
          type="date"
          value={lifeDateInput(draft)}
          onChange={(event) => setDraft(applyLifeDate(event.target.value, draft))}
          className="mt-1 rounded-xl border border-otto-divider bg-otto-surface px-3 py-2.5 text-base font-normal"
        />
      </label>
      <label className="mb-3 flex items-center gap-2 text-[13px] font-semibold">
        <input
          type="checkbox"
          checked={draft.repeats === "yearly"}
          onChange={(event) => {
            const repeats = event.target.checked ? "yearly" : "once";
            const iso = lifeDateInput({ ...draft, repeats });
            setDraft(applyLifeDate(iso, { ...draft, repeats }));
          }}
          className="h-5 w-5 shrink-0"
        />
        Repeats every year
      </label>
      {(draft.category === "birthday" || draft.category === "anniversary") && (
        <label className="mb-3 block text-[13px] font-semibold">
          {yearLabel}
          <input
            inputMode="numeric"
            value={yearText}
            onChange={(event) => setYearText(event.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="Optional"
            className="mt-1 rounded-xl border border-otto-divider bg-otto-surface px-3 py-2.5 text-base font-normal"
          />
        </label>
      )}
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-otto-text-faint">
        Remind
      </p>
      <div className="mb-3 flex gap-2">
        {[0, 1, 3, 7].map((days) => (
          <button
            key={days}
            type="button"
            onClick={() => setDraft({ ...draft, remindDays: days })}
            className={`rounded-full px-3.5 py-2 text-[12px] font-bold ${
              draft.remindDays === days ? "bg-otto-text text-otto-bg" : "bg-otto-surface text-otto-text-dim"
            }`}
          >
            {days === 0 ? "Day of" : `${days}d`}
          </button>
        ))}
      </div>
      <label className="mb-3 flex items-center gap-2 text-[13px] font-semibold">
        <input
          type="checkbox"
          checked={draft.milestone}
          onChange={(event) => setDraft({ ...draft, milestone: event.target.checked })}
          className="h-5 w-5 shrink-0"
        />
        Milestone countdown
      </label>
      <label className="mb-4 block text-[13px] font-semibold">
        Note
        <textarea
          value={draft.notes}
          onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
          rows={3}
          className="mt-1 rounded-xl border border-otto-divider bg-otto-surface px-3 py-2.5 text-base font-normal"
        />
      </label>
      {notice && <p className="mb-3 text-[13px] text-otto-red">{notice}</p>}
      <button
        type="button"
        disabled={busy || !draft.name.trim()}
        onClick={() => {
          const year = Number(yearText);
          onSave({
            ...draft,
            year: yearText.length === 4 && year >= 1900 && year <= 2100 ? year : null,
          });
        }}
        className="w-full rounded-full bg-otto-text py-3 text-sm font-bold text-otto-bg disabled:opacity-40"
      >
        {busy ? "Saving…" : "Save"}
      </button>
    </div>
  );
}

function ReviewSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/55 desk:items-center"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="w-full max-w-[720px] rounded-t-[28px] bg-otto-bg p-4 desk:rounded-[24px]">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-lg font-extrabold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-otto-text-dim">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

