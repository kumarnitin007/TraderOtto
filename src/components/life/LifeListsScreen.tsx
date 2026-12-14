"use client";

import { useState } from "react";
import { Calendar, CalendarCheck, Check, ListTodo, Pencil, Plus, Trash2 } from "lucide-react";
import { ActionSheet, SheetAction } from "@/components/ui/ActionSheet";
import { isoDay } from "@/lib/lifeTasks";
import { LifeStatCard } from "@/components/life/LifeStatCard";
import type { LifeList, LifeListItem, LifeListItemInput } from "@/types/life";

export function LifeListsScreen({
  lists,
  items,
  loading,
  error,
  readonly,
  notice,
  onSaveList,
  onRemoveList,
  onSaveItem,
  onRemoveItem,
}: {
  lists: LifeList[];
  items: LifeListItem[];
  loading: boolean;
  error: string;
  readonly: boolean;
  notice: string;
  onSaveList: (name: string, id?: string) => Promise<void>;
  onRemoveList: (id: string) => Promise<void>;
  onSaveItem: (input: LifeListItemInput, id?: string) => Promise<void>;
  onRemoveItem: (id: string) => Promise<void>;
}) {
  const [adding, setAdding] = useState(false);
  const [listName, setListName] = useState("");
  const [drafts, setDrafts] = useState<Record<string, { text: string; dueOn: string }>>({});
  const [selectedList, setSelectedList] = useState<LifeList | null>(null);
  const [rename, setRename] = useState("");
  const [selectedItem, setSelectedItem] = useState<LifeListItem | null>(null);
  const [dueOn, setDueOn] = useState("");

  const todayIso = isoDay(new Date());
  const openTotal = items.filter((item) => !item.done).length;
  const overdueTotal = items.filter((item) => !item.done && item.dueOn && item.dueOn < todayIso).length;
  const doneTotal = items.length - openTotal;
  const donePercent = items.length ? (doneTotal / items.length) * 100 : 0;

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-[-0.3px]">To-dos</h1>
          <p className="text-[13px] text-otto-text-dim">One-off items, organized into lists</p>
        </div>
        <button
          type="button"
          disabled={readonly}
          onClick={() => setAdding((current) => !current)}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-otto-text text-otto-bg disabled:opacity-40"
          aria-label="Add a list"
        >
          <Plus size={18} />
        </button>
      </div>
      {adding && (
        <form
          className="mb-3 flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const name = listName.trim();
            if (!name) return;
            void onSaveList(name).then(() => {
              setListName("");
              setAdding(false);
            });
          }}
        >
          <input
            value={listName}
            onChange={(event) => setListName(event.target.value)}
            placeholder="List name"
            className="w-0 min-w-0 flex-1 rounded-xl border border-otto-divider bg-otto-surface px-3 py-2.5 text-base"
          />
          <button
            type="submit"
            disabled={!listName.trim()}
            className="rounded-full bg-otto-text px-4 text-sm font-bold text-otto-bg disabled:opacity-40"
          >
            Add
          </button>
        </form>
      )}
      {error && (
        <p className="mb-3 rounded-xl border border-otto-red/30 bg-otto-red-soft px-3 py-2 text-xs text-otto-red">
          {error}
        </p>
      )}
      {notice && <p className="mb-3 text-[13px] text-otto-text-dim">{notice}</p>}
      {!loading && lists.length > 0 && (
        <>
          <div className="mb-3 grid grid-cols-3 gap-2 desk:hidden">
            <div className="rounded-2xl bg-otto-surface px-3 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-[0.06em] text-otto-text-faint">Open</p>
              <p className="mt-0.5 text-[18px] font-extrabold">{openTotal}</p>
            </div>
            <div className="rounded-2xl bg-otto-surface px-3 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-[0.06em] text-otto-text-faint">Overdue</p>
              <p className={`mt-0.5 text-[18px] font-extrabold ${overdueTotal ? "text-otto-red" : ""}`}>
                {overdueTotal}
              </p>
            </div>
            <div className="rounded-2xl bg-otto-surface px-3 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-[0.06em] text-otto-text-faint">Done</p>
              <p className="mt-0.5 text-[18px] font-extrabold text-otto-green">{Math.round(donePercent)}%</p>
            </div>
          </div>
          <div className="mb-4 hidden grid-cols-3 gap-3 desk:grid">
            <LifeStatCard label="Open" value={String(openTotal)} hint="Across all lists" />
            <LifeStatCard
              label="Overdue"
              value={String(overdueTotal)}
              hint={overdueTotal ? "Past their due date" : "Nothing overdue"}
              tone={overdueTotal ? "danger" : "default"}
            />
            <LifeStatCard
              label="Completed"
              value={`${doneTotal} of ${items.length}`}
              hint={`${Math.round(donePercent)}% done`}
              progress={donePercent}
            />
          </div>
        </>
      )}
      {loading ? (
        <p className="text-sm text-otto-text-dim">Loading lists…</p>
      ) : lists.length === 0 ? (
        <div className="rounded-2xl bg-otto-surface px-4 py-8 text-center">
          <p className="text-sm font-semibold">No lists yet</p>
          <p className="mt-1 text-[13px] text-otto-text-dim">Add a list for groceries, errands, or anything else.</p>
        </div>
      ) : (
        <div className="desk:grid desk:grid-cols-3 desk:items-start desk:gap-4">
        {lists.map((list) => {
          const rows = items
            .filter((item) => item.listId === list.id)
            .sort((left, right) => Number(left.done) - Number(right.done) || left.createdAt.localeCompare(right.createdAt));
          const open = rows.filter((item) => !item.done).length;
          return (
            <section key={list.id} className="mb-4 desk:mb-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedList(list);
                  setRename(list.name);
                }}
                className="mb-2 flex w-full items-center justify-between text-left"
              >
                <span className="text-[15px] font-extrabold">{list.name}</span>
                <span className="rounded-full bg-otto-surface px-2.5 py-0.5 text-[11px] font-bold text-otto-text-dim">
                  {open} open
                </span>
              </button>
              <div className="overflow-hidden rounded-2xl bg-otto-surface">
                {rows.map((item) => {
                  const overdue = !item.done && Boolean(item.dueOn && item.dueOn < todayIso);
                  const dueToday = !item.done && item.dueOn === todayIso;
                  return (
                  <div key={item.id} className="flex items-center gap-3 border-b border-otto-divider px-3 py-3">
                    <button
                      type="button"
                      disabled={readonly}
                      aria-label={item.done ? `Undo ${item.text}` : `Mark ${item.text} done`}
                      onClick={() =>
                        void onSaveItem(
                          { listId: item.listId, text: item.text, done: !item.done, dueOn: item.dueOn },
                          item.id,
                        )
                      }
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
                        item.done ? "border-otto-green bg-otto-green text-white" : "border-otto-divider text-transparent"
                      }`}
                    >
                      <Check size={15} />
                    </button>
                    <button type="button" onClick={() => {
                      setSelectedItem(item);
                      setDueOn(item.dueOn ?? "");
                    }} className="min-w-0 flex-1 text-left">
                      <span className={`block truncate text-[15px] ${item.done ? "text-otto-text-dim line-through" : "font-semibold"}`}>
                        {item.text}
                      </span>
                      <span
                        className={`block text-[12px] ${
                          overdue
                            ? "font-semibold text-otto-red"
                            : dueToday
                              ? "font-semibold text-otto-amber"
                              : "text-otto-text-dim"
                        }`}
                      >
                        {overdue
                          ? `Overdue · ${item.dueOn}`
                          : dueToday
                            ? "Due today"
                            : item.dueOn
                              ? `Due ${item.dueOn}`
                              : "No date"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedItem(item);
                        setDueOn(item.dueOn ?? "");
                      }}
                      className={`flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-bold ${
                        overdue
                          ? "bg-otto-red-soft text-otto-red"
                          : dueToday
                            ? "bg-otto-amber-soft text-otto-amber"
                            : "bg-otto-bg text-otto-text-dim"
                      }`}
                      aria-label={`Set a date for ${item.text}`}
                    >
                      <Calendar size={13} />
                      {overdue ? "Late" : dueToday ? "Today" : "Date"}
                    </button>
                  </div>
                  );
                })}
                <form
                  className="flex gap-2 px-3 py-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const draft = drafts[list.id] ?? { text: "", dueOn: "" };
                    const text = draft.text.trim();
                    if (!text) return;
                    void onSaveItem({
                      listId: list.id,
                      text,
                      done: false,
                      dueOn: draft.dueOn || null,
                    }).then(() => {
                      setDrafts((current) => ({ ...current, [list.id]: { text: "", dueOn: "" } }));
                    });
                  }}
                >
                  <input
                    value={drafts[list.id]?.text ?? ""}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [list.id]: {
                          text: event.target.value,
                          dueOn: current[list.id]?.dueOn ?? "",
                        },
                      }))
                    }
                    placeholder="Add an item"
                    className="w-0 min-w-0 flex-1 bg-transparent py-2 text-base"
                  />
                  <input
                    type="date"
                    value={drafts[list.id]?.dueOn ?? ""}
                    onChange={(event) =>
                      setDrafts((current) => ({
                        ...current,
                        [list.id]: {
                          text: current[list.id]?.text ?? "",
                          dueOn: event.target.value,
                        },
                      }))
                    }
                    aria-label={`Due date for a new ${list.name} item`}
                    className="w-[132px] shrink-0 bg-transparent py-2 text-[13px] text-otto-text-dim"
                  />
                  <button type="submit" className="text-[13px] font-bold text-otto-text-dim" aria-label={`Add item to ${list.name}`}>
                    Add
                  </button>
                </form>
              </div>
            </section>
          );
        })}
        </div>
      )}

      {selectedList && (
        <ActionSheet
          title={selectedList.name}
          subtitle={`${items.filter((item) => item.listId === selectedList.id && !item.done).length} open`}
          icon={ListTodo}
          onClose={() => setSelectedList(null)}
        >
          <div className="px-3 pb-1">
            <input
              value={rename}
              onChange={(event) => setRename(event.target.value)}
              aria-label="List name"
              className="w-full rounded-xl border border-otto-divider bg-otto-surface px-3 py-2.5 text-base"
            />
          </div>
          <SheetAction
            icon={Pencil}
            label="Rename"
            onClick={() => {
              if (!rename.trim()) return;
              void onSaveList(rename.trim(), selectedList.id).then(() => setSelectedList(null));
            }}
          />
          <SheetAction
            icon={Trash2}
            label="Delete list"
            tone="danger"
            onClick={() => {
              void onRemoveList(selectedList.id).then(() => setSelectedList(null));
            }}
          />
        </ActionSheet>
      )}

      {selectedItem && (
        <ActionSheet
          title={selectedItem.text}
          subtitle={selectedItem.dueOn ? `Due ${selectedItem.dueOn}` : "No due date"}
          icon={ListTodo}
          onClose={() => setSelectedItem(null)}
        >
          <label className="mb-1 block px-3 text-[13px] font-semibold">
            Due date
            <input
              type="date"
              value={dueOn}
              onChange={(event) => setDueOn(event.target.value)}
              className="mt-1 w-full rounded-xl border border-otto-divider bg-otto-surface px-3 py-2.5 text-base font-normal"
            />
          </label>
          <SheetAction
            icon={CalendarCheck}
            label="Save date"
            onClick={() => {
              void onSaveItem(
                {
                  listId: selectedItem.listId,
                  text: selectedItem.text,
                  done: selectedItem.done,
                  dueOn: dueOn || null,
                },
                selectedItem.id,
              ).then(() => setSelectedItem(null));
            }}
          />
          <SheetAction
            icon={Check}
            label={selectedItem.done ? "Mark as open" : "Mark as done"}
            onClick={() => {
              void onSaveItem(
                {
                  listId: selectedItem.listId,
                  text: selectedItem.text,
                  done: !selectedItem.done,
                  dueOn: selectedItem.dueOn,
                },
                selectedItem.id,
              ).then(() => setSelectedItem(null));
            }}
          />
          <SheetAction
            icon={Trash2}
            label="Delete item"
            tone="danger"
            onClick={() => {
              void onRemoveItem(selectedItem.id).then(() => setSelectedItem(null));
            }}
          />
        </ActionSheet>
      )}
    </div>
  );
}
