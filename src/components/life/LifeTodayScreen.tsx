"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, CircleCheckBig, Receipt, Star } from "lucide-react";
import { LIFE_COLORS } from "@/components/life/LifeDatesOverview";
import { LifeStatCard } from "@/components/life/LifeStatCard";
import { useScreenOption } from "@/hooks/useScreenOption";
import { dueThisMonthTotal, pendingBills } from "@/lib/bills";
import {
  LIFE_CATEGORY_LABEL,
  lifeCountdownLabel,
  lifeDaysUntil,
  lifeMilestones,
  lifeOccasionLabel,
  MILESTONE_SNOOZE_EVENT,
  MILESTONE_WINDOWS,
  milestoneSnoozed,
  startOfDay,
  type MilestoneWindow,
} from "@/lib/life";
import { dueListItems } from "@/lib/lifeLists";
import { isoDay, recentDayDots, taskProgress } from "@/lib/lifeTasks";
import { daysBetween } from "@/lib/life";
import { HOLIDAY_COUNTRY_STYLE, type PublicHoliday } from "@/lib/onThisDayFeeds";
import { fmtMoney } from "@/lib/pnl";
import type { Bill } from "@/types/bill";
import type {
  LifeItem,
  LifeList,
  LifeListItem,
  LifeTask,
  LifeTaskCheck,
} from "@/types/life";

function initials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("") || "•";
}

export function LifeTodayScreen({
  dates,
  tasks,
  checks,
  lists,
  listItems,
  bills = [],
  holidays = [],
  loading,
  errors,
  readonly,
  notice,
  onDate,
  onToggleTask,
  onToggleListItem,
  onOpenDates,
  onOpenTasks,
  onOpenLists,
  onOpenBills,
}: {
  dates: LifeItem[];
  tasks: LifeTask[];
  checks: LifeTaskCheck[];
  lists: LifeList[];
  listItems: LifeListItem[];
  bills?: Bill[];
  holidays?: PublicHoliday[];
  loading: boolean;
  errors: string[];
  readonly: boolean;
  notice: string;
  onDate: (item: LifeItem) => void;
  onToggleTask: (taskId: string, doneOn: string) => Promise<void>;
  onToggleListItem: (item: LifeListItem) => Promise<void>;
  onOpenDates: () => void;
  onOpenTasks: () => void;
  onOpenLists: () => void;
  onOpenBills?: () => void;
}) {
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [milestoneWindow, setMilestoneWindow] = useScreenOption("lifeMilestoneWindow");
  const [snoozeTick, setSnoozeTick] = useState(0);
  useEffect(() => {
    const refresh = () => setSnoozeTick((current) => current + 1);
    window.addEventListener(MILESTONE_SNOOZE_EVENT, refresh);
    return () => window.removeEventListener(MILESTONE_SNOOZE_EVENT, refresh);
  }, []);
  const now = day;
  const viewingToday = isoDay(day) === isoDay(new Date());
  const dateRows = dates
    .map((item) => ({ item, days: lifeDaysUntil(item, now) }))
    .filter(({ item, days }) => days >= 0 && days <= item.remindDays)
    .sort((left, right) => left.days - right.days || left.item.name.localeCompare(right.item.name));
  const milestones = useMemo(
    () =>
      lifeMilestones(dates, milestoneWindow, now).filter(
        ({ item }) => !milestoneSnoozed(item.id, now),
      ),
    [dates, milestoneWindow, now, snoozeTick],
  );
  const dueItems = dueListItems(listItems, now);
  const todayIso = isoDay(now);
  const overdueTodos = dueItems.filter((item) => item.dueOn && item.dueOn < todayIso).length;
  const completedTodosToday = listItems.filter(
    (item) =>
      item.done &&
      item.dueOn &&
      item.dueOn <= todayIso &&
      item.updatedAt.slice(0, 10) === todayIso,
  ).length;
  const listNames = new Map(lists.map((list) => [list.id, list.name]));
  const doneToday = tasks.filter((task) => taskProgress(task, checks, now).doneToday).length;
  const totalActions = tasks.length + dueItems.length + completedTodosToday;
  const completedActions = doneToday + completedTodosToday;
  const percent = totalActions ? Math.round((completedActions / totalActions) * 100) : 100;

  const pending = useMemo(() => pendingBills(bills, now), [bills, now]);
  const attentionBills = useMemo(
    () => pending.filter((row) => row.days <= 7).slice(0, 5),
    [pending],
  );
  const lateBillsCount = pending.filter((row) => row.days < 0).length;
  const dueBillsTotal = useMemo(() => dueThisMonthTotal(bills, now), [bills, now]);
  const upcomingHolidays = useMemo(
    () =>
      holidays
        .map((h) => ({
          holiday: h,
          days: daysBetween(now, new Date(`${h.date}T00:00:00`)),
        }))
        .filter(({ days }) => days >= 0 && days <= 7)
        .sort((a, b) => a.days - b.days || a.holiday.name.localeCompare(b.holiday.name)),
    [holidays, now],
  );

  const dateLabel = now.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  function onDateInputChange(next: string) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(next)) {
      const [year, month, date] = next.split("-").map(Number);
      setDay(new Date(year, month - 1, date));
    }
  }

  return (
    <div>
      {/* Mobile header */}
      <div className="mb-4 flex items-center justify-between gap-2 desk:hidden">
        <button
          type="button"
          onClick={() => setDay((current) => shiftDay(current, -1))}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-otto-surface"
          aria-label="Previous day"
        >
          <ChevronLeft size={18} />
        </button>
        <div className="min-w-0 text-center">
          <h1 className="text-[22px] font-extrabold tracking-[-0.3px]">
            {viewingToday ? "Today" : dateLabel}
          </h1>
          <input
            type="date"
            value={isoDay(day)}
            onChange={(event) => onDateInputChange(event.target.value)}
            aria-label="Choose a day"
            className="bg-transparent text-center text-[13px] text-otto-text-dim"
          />
        </div>
        <button
          type="button"
          onClick={() => setDay((current) => shiftDay(current, 1))}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-otto-surface"
          aria-label="Next day"
        >
          <ChevronRight size={18} />
        </button>
      </div>
      {!viewingToday && (
        <button
          type="button"
          onClick={() => setDay(startOfDay(new Date()))}
          className="mb-4 text-[13px] font-bold text-otto-text-dim desk:hidden"
        >
          Back to today
        </button>
      )}

      {/* Desktop header: left-aligned title + right date switcher */}
      <div className="mb-5 hidden items-end justify-between gap-4 desk:flex">
        <div>
          <h1 className="text-[26px] font-extrabold tracking-[-0.4px]">
            {viewingToday ? "Today" : dateLabel}
          </h1>
          <p className="text-[13px] text-otto-text-dim">
            {viewingToday ? dateLabel : "Viewing another day"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!viewingToday && (
            <button
              type="button"
              onClick={() => setDay(startOfDay(new Date()))}
              className="rounded-full bg-otto-surface px-3.5 py-2 text-[12px] font-bold text-otto-text-dim hover:text-otto-text"
            >
              Back to today
            </button>
          )}
          <div className="flex items-center gap-1 rounded-full bg-otto-surface p-1">
            <button
              type="button"
              onClick={() => setDay((current) => shiftDay(current, -1))}
              className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-otto-bg"
              aria-label="Previous day"
            >
              <ChevronLeft size={16} />
            </button>
            <input
              type="date"
              value={isoDay(day)}
              onChange={(event) => onDateInputChange(event.target.value)}
              aria-label="Choose a day"
              className="bg-transparent px-1.5 text-[12.5px] font-semibold text-otto-text"
            />
            <button
              type="button"
              onClick={() => setDay((current) => shiftDay(current, 1))}
              className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-otto-bg"
              aria-label="Next day"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {errors.map((message) => (
        <p
          key={message}
          className="mb-3 rounded-xl border border-otto-red/30 bg-otto-red-soft px-3 py-2 text-xs text-otto-red"
        >
          {message}
        </p>
      ))}
      {notice && <p className="mb-3 text-[13px] text-otto-text-dim">{notice}</p>}

      {loading ? (
        <p className="text-sm text-otto-text-dim">Loading today…</p>
      ) : (
        <>
          {/* Mobile Hero card: Progress ring + 3 tappable summary pills */}
          <section className="mb-4 rounded-2xl bg-otto-surface p-3.5 desk:hidden">
            <div className="flex items-center gap-3.5">
              <ProgressRing percent={percent} />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
                  Daily progress
                </p>
                <p className="mt-0.5 text-[16px] font-extrabold tracking-[-0.2px]">
                  {totalActions
                    ? `${completedActions} of ${totalActions} checked`
                    : viewingToday
                      ? "All clear today"
                      : "Nothing waiting"}
                </p>
                <p className="text-[12px] text-otto-text-dim">
                  {totalActions === 0
                    ? "No habits or due to-dos"
                    : percent === 100
                      ? "Everything checked off"
                      : `${totalActions - completedActions} left to go`}
                </p>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={onOpenTasks}
                className="rounded-xl bg-otto-bg px-2.5 py-2 text-left"
              >
                <span className="block text-[10px] font-bold uppercase tracking-[0.06em] text-otto-text-faint">
                  Habits
                </span>
                <span className="mt-0.5 block text-[14px] font-extrabold">
                  {tasks.length ? `${doneToday}/${tasks.length}` : "0"}
                </span>
              </button>
              <button
                type="button"
                onClick={onOpenLists}
                className="rounded-xl bg-otto-bg px-2.5 py-2 text-left"
              >
                <span className="block text-[10px] font-bold uppercase tracking-[0.06em] text-otto-text-faint">
                  To-dos
                </span>
                <span
                  className={`mt-0.5 block text-[14px] font-extrabold ${
                    overdueTodos ? "text-otto-red" : ""
                  }`}
                >
                  {dueItems.length} due
                </span>
              </button>
              <button
                type="button"
                onClick={onOpenBills}
                disabled={!onOpenBills}
                className="rounded-xl bg-otto-bg px-2.5 py-2 text-left disabled:opacity-60"
              >
                <span className="block text-[10px] font-bold uppercase tracking-[0.06em] text-otto-text-faint">
                  Bills
                </span>
                <span
                  className={`mt-0.5 block truncate text-[14px] font-extrabold ${
                    lateBillsCount ? "text-otto-red" : ""
                  }`}
                >
                  {lateBillsCount ? `${lateBillsCount} late` : pending.length ? `${pending.length} open` : "Paid"}
                </span>
              </button>
            </div>
          </section>

          {/* Desktop Hero Strip: Progress Ring + 3 summary stat cards */}
          <div className="mb-5 hidden grid-cols-[1.35fr_repeat(3,1fr)] gap-3 desk:grid">
            <div className="flex items-center gap-4 rounded-2xl bg-otto-surface px-4 py-3">
              <ProgressRing percent={percent} />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
                  Daily progress
                </p>
                <p className="mt-0.5 text-[16px] font-extrabold tracking-[-0.2px]">
                  {totalActions
                    ? `${completedActions} of ${totalActions} checked`
                    : viewingToday
                      ? "All clear today"
                      : "Nothing waiting"}
                </p>
                <p className="mt-0.5 text-[12px] text-otto-text-dim">
                  {totalActions === 0
                    ? "No habits or due to-dos"
                    : percent === 100
                      ? "Everything checked off"
                      : `${totalActions - completedActions} left to go`}
                </p>
              </div>
            </div>

            <button type="button" onClick={onOpenTasks} className="text-left">
              <LifeStatCard
                label="Habits"
                value={tasks.length ? `${doneToday} / ${tasks.length}` : "0"}
                hint={
                  tasks.length === 0
                    ? "No habits yet"
                    : doneToday === tasks.length
                      ? "All done"
                      : `${tasks.length - doneToday} remaining`
                }
                progress={tasks.length ? (doneToday / tasks.length) * 100 : 0}
              />
            </button>

            <button type="button" onClick={onOpenLists} className="text-left">
              <LifeStatCard
                label="To-dos due"
                value={String(dueItems.length)}
                hint={
                  overdueTodos
                    ? `${overdueTodos} overdue`
                    : dueItems.length
                      ? "Due today"
                      : "Nothing overdue"
                }
                tone={overdueTodos ? "danger" : "default"}
              />
            </button>

            <button
              type="button"
              onClick={onOpenBills}
              disabled={!onOpenBills}
              className="text-left disabled:cursor-default"
            >
              <LifeStatCard
                label="Bills"
                value={lateBillsCount ? `${lateBillsCount} late` : fmtMoney(dueBillsTotal)}
                hint={
                  lateBillsCount
                    ? `${fmtMoney(dueBillsTotal)} unpaid this month`
                    : pending.length
                      ? `${pending.length} unpaid this month`
                      : "All paid this month"
                }
                tone={lateBillsCount ? "danger" : attentionBills.length ? "warn" : "default"}
              />
            </button>
          </div>

          {/* Two-column body on desktop: Left = Actionable (Habits, To-dos, Bills), Right = Calendar (Milestones, Dates) */}
          <div className="flex flex-col gap-4 desk:grid desk:grid-cols-[1.15fr_1fr] desk:items-start">
            <div className="flex flex-col gap-4">
              <TodaySection title="Habits" count={tasks.length} onOpen={onOpenTasks}>
                {tasks.length ? (
                  tasks.map((task) => {
                    const progress = taskProgress(task, checks, now);
                    const dots = task.cadence === "daily" ? recentDayDots(task.id, checks, now) : null;
                    return (
                      <div
                        key={task.id}
                        className="flex items-center gap-3 border-b border-otto-divider px-3.5 py-3 last:border-b-0"
                      >
                        <button
                          type="button"
                          disabled={readonly}
                          onClick={() => void onToggleTask(task.id, isoDay(day))}
                          aria-label={progress.doneToday ? `Undo ${task.name}` : `Mark ${task.name} done`}
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-colors ${
                            progress.doneToday
                              ? "border-otto-green bg-otto-green text-white"
                              : "border-otto-divider text-transparent hover:border-otto-green"
                          }`}
                        >
                          <Check size={16} />
                        </button>
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block truncate text-[15px] font-bold ${
                              progress.doneToday ? "text-otto-text-dim" : ""
                            }`}
                          >
                            {task.name}
                          </span>
                          <span className="block text-[12px] text-otto-text-dim">
                            {viewingToday || task.cadence === "weekly"
                              ? progress.label
                              : progress.doneToday
                                ? "Done"
                                : "Not done"}
                          </span>
                          {dots && (
                            <span className="mt-1 flex gap-1 desk:hidden">
                              {dots.map((dot) => (
                                <span
                                  key={dot.doneOn}
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    dot.done ? "bg-otto-green" : "bg-otto-divider"
                                  }`}
                                />
                              ))}
                            </span>
                          )}
                        </span>
                        {dots ? (
                          <span className="hidden shrink-0 items-center gap-1.5 desk:flex" aria-hidden="true">
                            {dots.map((dot) => (
                              <span
                                key={dot.doneOn}
                                title={dot.doneOn}
                                className={`h-2.5 w-2.5 rounded-full ${
                                  dot.done ? "bg-otto-green" : "bg-otto-divider"
                                }`}
                              />
                            ))}
                          </span>
                        ) : (
                          <span className="hidden w-20 shrink-0 desk:block">
                            <span className="block h-1.5 overflow-hidden rounded-full bg-otto-divider">
                              <span
                                className="block h-full rounded-full bg-otto-green"
                                style={{
                                  width: `${Math.min(100, (progress.count / progress.target) * 100)}%`,
                                }}
                              />
                            </span>
                          </span>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <EmptyRow text="No habits yet" />
                )}
              </TodaySection>

              <TodaySection title="To-dos" count={dueItems.length} onOpen={onOpenLists}>
                {dueItems.length ? (
                  dueItems.map((item) => {
                    const overdue = Boolean(item.dueOn && item.dueOn < todayIso);
                    return (
                      <div
                        key={item.id}
                        className="flex items-center gap-3 border-b border-otto-divider px-3.5 py-3 last:border-b-0"
                      >
                        <button
                          type="button"
                          disabled={readonly}
                          onClick={() => void onToggleListItem(item)}
                          aria-label={`Complete ${item.text}`}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-otto-divider text-transparent hover:border-otto-green"
                        >
                          <Check size={16} />
                        </button>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-bold">{item.text}</span>
                          <span className="block text-[12px] text-otto-text-dim">
                            {listNames.get(item.listId) ?? "To-dos"}
                          </span>
                        </span>
                        {item.dueOn && (
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                              overdue
                                ? "bg-otto-red-soft text-otto-red"
                                : "bg-otto-amber-soft text-otto-amber"
                            }`}
                          >
                            {overdue ? `Overdue · ${item.dueOn.slice(5)}` : "Due today"}
                          </span>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <EmptyRow text="No due or overdue to-dos" done />
                )}
              </TodaySection>

              {onOpenBills && (
                <TodaySection
                  title={lateBillsCount ? "Bills running late" : "Bills due soon"}
                  count={attentionBills.length}
                  onOpen={onOpenBills}
                >
                  {attentionBills.length ? (
                    attentionBills.map((row) => (
                      <button
                        key={row.bill.id}
                        type="button"
                        onClick={onOpenBills}
                        className="flex w-full items-center gap-3 border-b border-otto-divider px-3.5 py-3 text-left last:border-b-0"
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                            row.days < 0
                              ? "bg-otto-red-soft text-otto-red"
                              : "bg-otto-amber-soft text-otto-amber"
                          }`}
                        >
                          <Receipt size={16} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-bold">{row.bill.name}</span>
                          <span
                            className={`block text-[12px] font-semibold ${
                              row.days < 0 ? "text-otto-red" : "text-otto-amber"
                            }`}
                          >
                            {row.label}
                          </span>
                        </span>
                        <span className="shrink-0 text-[14px] font-extrabold">
                          {row.bill.amount != null ? fmtMoney(row.bill.amount) : "—"}
                        </span>
                      </button>
                    ))
                  ) : (
                    <EmptyRow text="No bills overdue or due in the next 7 days" done />
                  )}
                </TodaySection>
              )}
            </div>

            <div className="flex flex-col gap-4">
              <section>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="text-[13px] font-extrabold">Milestones</span>
                  <div className="flex rounded-full bg-otto-surface p-1">
                    {MILESTONE_WINDOWS.map((days) => (
                      <button
                        key={days}
                        type="button"
                        aria-pressed={milestoneWindow === days}
                        onClick={() => setMilestoneWindow(days as MilestoneWindow)}
                        className={`rounded-full px-2.5 py-1 text-[10.5px] font-bold ${
                          milestoneWindow === days
                            ? "bg-otto-text text-otto-bg"
                            : "text-otto-text-dim"
                        }`}
                      >
                        {days === 365 ? "1y" : `${days}d`}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="overflow-hidden rounded-2xl bg-otto-surface">
                  {milestones.length ? (
                    milestones.map(({ item, days }) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onDate(item)}
                        className="flex w-full items-center gap-3 border-b border-otto-divider px-4 py-3 text-left last:border-b-0"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-otto-amber-soft text-otto-amber">
                          <Star size={16} className="fill-current" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-extrabold">
                            {item.name}
                          </span>
                          <span className="block truncate text-[12px] text-otto-text-dim">
                            {[lifeOccasionLabel(item, now), LIFE_CATEGORY_LABEL[item.category]]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-extrabold ${
                            days === 0
                              ? "bg-otto-green text-white"
                              : days <= 7
                                ? "bg-otto-amber-soft text-otto-amber"
                                : "bg-otto-bg text-otto-text"
                          }`}
                        >
                          {lifeCountdownLabel(days)}
                        </span>
                      </button>
                    ))
                  ) : (
                    <EmptyRow
                      text={`No milestones in the next ${milestoneWindow === 365 ? "year" : `${milestoneWindow} days`}`}
                    />
                  )}
                </div>
              </section>

              <TodaySection title="Dates & holidays" count={dateRows.length + upcomingHolidays.length} onOpen={onOpenDates}>
                {dateRows.length || upcomingHolidays.length ? (
                  <>
                    {dateRows.map(({ item, days }) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onDate(item)}
                        className="flex w-full items-center gap-3 border-b border-otto-divider px-3.5 py-3 text-left last:border-b-0"
                      >
                        <span
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white"
                          style={{ background: LIFE_COLORS[item.category] }}
                        >
                          {initials(item.name)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-bold">{item.name}</span>
                          <span className="block truncate text-[12px] text-otto-text-dim">
                            {[lifeOccasionLabel(item, now), LIFE_CATEGORY_LABEL[item.category]]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-extrabold ${
                            days === 0 ? "bg-otto-green text-white" : "bg-otto-bg text-otto-text"
                          }`}
                        >
                          {lifeCountdownLabel(days)}
                        </span>
                      </button>
                    ))}
                    {upcomingHolidays.map(({ holiday, days }) => {
                      const style = HOLIDAY_COUNTRY_STYLE[holiday.country];
                      return (
                        <div
                          key={holiday.id}
                          className="flex w-full items-center gap-3 border-b border-otto-divider px-3.5 py-3 last:border-b-0"
                          style={{ borderLeft: `3.5px solid ${style.bg}` }}
                        >
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold text-white"
                            style={{ background: style.bg }}
                          >
                            {style.short}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-bold">{holiday.name}</span>
                            <span className="block truncate text-[12px] text-otto-text-dim">
                              {style.label}
                            </span>
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-extrabold ${
                              days === 0
                                ? "bg-otto-green text-white"
                                : "bg-otto-amber-soft text-otto-amber"
                            }`}
                          >
                            {lifeCountdownLabel(days)}
                          </span>
                        </div>
                      );
                    })}
                  </>
                ) : (
                  <EmptyRow text={viewingToday ? "No date reminders or holidays" : "No date reminders"} />
                )}
              </TodaySection>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function ProgressRing({ percent }: { percent: number }) {
  const size = 60;
  const stroke = 6;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const offset = circumference * (1 - clamped / 100);
  return (
    <div className="relative flex h-[60px] w-[60px] shrink-0 items-center justify-center">
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          className="text-otto-divider"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="text-otto-green transition-[stroke-dashoffset]"
        />
      </svg>
      <span className="absolute text-[13px] font-extrabold">{clamped}%</span>
    </div>
  );
}

function shiftDay(date: Date, count: number) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + count);
  return next;
}

function TodaySection({
  title,
  count,
  onOpen,
  children,
}: {
  title: string;
  count: number;
  onOpen: () => void;
  children: ReactNode;
}) {
  return (
    <section>
      <button
        type="button"
        onClick={onOpen}
        className="mb-2 flex w-full items-center justify-between text-left"
      >
        <span className="text-[13px] font-extrabold">{title}</span>
        <span className="flex items-center gap-1 text-[12px] text-otto-text-dim">
          {count}
          <ChevronRight size={14} />
        </span>
      </button>
      <div className="overflow-hidden rounded-2xl bg-otto-surface">{children}</div>
    </section>
  );
}

function EmptyRow({ text, done }: { text: string; done?: boolean }) {
  return (
    <div className="flex items-center gap-2 px-3.5 py-3 text-[13px] text-otto-text-dim">
      {done && <CircleCheckBig size={16} className="text-otto-green" />}
      {text}
    </div>
  );
}
