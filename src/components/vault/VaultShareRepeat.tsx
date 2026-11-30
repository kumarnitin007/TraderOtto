"use client";

import { useMemo, useState } from "react";
import { Repeat, Send, Trash2 } from "lucide-react";
import { DataTransferButton } from "@/components/settings/DataTransferPrimitives";
import type { VaultSharing } from "@/lib/data/supabaseShareRepository";
import { SHARE_MAX_ITEMS, shareKeyFingerprint } from "@/lib/vault/sharing";
import type { VaultItem, VaultTag } from "@/lib/vaultRepository";
import {
  ROUTINE_INTERVAL_OPTIONS,
  describeRoutineStatus,
  markRoutineSent,
  resolveRoutineItems,
  routineStatus,
  type ShareRoutine,
} from "@/lib/vaultShareRoutines";

export function VaultShareRepeat({
  sharing,
  items,
  tags,
  routines,
  onChange,
  onSent,
}: {
  sharing: VaultSharing;
  items: VaultItem[];
  tags: VaultTag[];
  routines: ShareRoutine[];
  onChange: (routines: ShareRoutine[]) => Promise<void>;
  onSent: (recipientName: string, count: number) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const tagIds = useMemo(() => tags.map((tag) => tag.id), [tags]);
  const tagNames = useMemo(() => new Map(tags.map((tag) => [tag.id, tag.name])), [tags]);

  const ordered = useMemo(
    () =>
      [...routines].sort(
        (a, b) => routineStatus(a).dueAt.getTime() - routineStatus(b).dueAt.getTime()
      ),
    [routines]
  );

  async function run(id: string, task: () => Promise<void>) {
    setBusyId(id);
    setError("");
    try {
      await task();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That did not work.");
    } finally {
      setBusyId(null);
    }
  }

  function sendNow(routine: ShareRoutine) {
    return run(routine.id, async () => {
      const { items: matched, missingTagIds } = resolveRoutineItems(routine, items, tagIds);
      if (!matched.length) {
        throw new Error(
          missingTagIds.length === routine.tagIds.length
            ? "The tags for this repeat share no longer exist. Delete it and set up a new one."
            : "No passwords have these tags right now, so there is nothing to send."
        );
      }
      if (matched.length > SHARE_MAX_ITEMS) {
        throw new Error(`These tags now cover ${matched.length} items. You can send up to ${SHARE_MAX_ITEMS} at a time.`);
      }
      const [recipient] = await sharing.getUsers([routine.recipient.userId]);
      if (!recipient) {
        throw new Error(`${routine.recipient.displayName} is no longer available to receive shares.`);
      }
      const fingerprint = await shareKeyFingerprint(recipient.publicKey);
      let nextRoutine = routine;
      if (routine.recipientFingerprint && routine.recipientFingerprint !== fingerprint) {
        const trust = window.confirm(
          `Warning: ${recipient.displayName}'s sharing key has changed since you set this up. That happens if they reset their vault, but it could also mean someone is impersonating them.\n\nConfirm the new fingerprint with them (${fingerprint}) before continuing. Send anyway?`
        );
        if (!trust) return;
        nextRoutine = { ...routine, recipientFingerprint: fingerprint };
      }
      const ok = window.confirm(
        `Send ${matched.length} ${matched.length === 1 ? "item" : "items"}, including their passwords, to ${recipient.displayName} (${recipient.email})? They choose whether to accept. Items they already have are offered as updates.`
      );
      if (!ok) return;
      await sharing.send({ recipient, items: matched, tags, message: routine.message });
      const next = markRoutineSent(
        routines.map((entry) => (entry.id === routine.id ? nextRoutine : entry)),
        routine.id
      );
      try {
        await onChange(next);
      } catch {
        setError("Sent, but the next reminder date could not be saved.");
      }
      onSent(recipient.displayName, matched.length);
    });
  }

  function changeInterval(routine: ShareRoutine, intervalDays: number) {
    return run(routine.id, () =>
      onChange(routines.map((entry) => (entry.id === routine.id ? { ...entry, intervalDays } : entry)))
    );
  }

  function remove(routine: ShareRoutine) {
    if (!window.confirm(`Delete the repeat share "${routine.name}"? Nothing already sent is affected.`)) {
      return;
    }
    return run(routine.id, () => onChange(routines.filter((entry) => entry.id !== routine.id)));
  }

  return (
    <div className="space-y-3">
      <p className="text-[12.5px] leading-relaxed text-otto-text-dim">
        A repeat share remembers the tags and the person. When it is due, open it and tap
        &ldquo;Send now&rdquo;. Whatever carries those tags at that moment is sent, so new passwords
        are included. Sending needs your vault to be unlocked, so Otto reminds you instead of
        sending by itself.
      </p>

      {error && (
        <p className="rounded-xl bg-otto-red-soft px-3 py-2 text-[12.5px] text-otto-red">{error}</p>
      )}

      {!ordered.length && (
        <p className="rounded-2xl bg-otto-surface px-4 py-6 text-center text-[13px] text-otto-text-dim">
          No repeat shares yet. On the Send tab, choose tags and a person, then turn on &ldquo;Repeat
          this share&rdquo;.
        </p>
      )}

      {ordered.map((routine) => {
        const status = routineStatus(routine);
        const current = resolveRoutineItems(routine, items, tagIds);
        const names = routine.tagIds.map((id) => tagNames.get(id) ?? "(deleted tag)");
        const busy = busyId === routine.id;
        return (
          <div key={routine.id} className="rounded-2xl bg-otto-surface px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[14px] font-semibold">
                  <Repeat size={14} className="shrink-0 text-otto-text-faint" />
                  <span className="truncate">{routine.name}</span>
                </p>
                <p className="mt-0.5 text-[12px] text-otto-text-dim">
                  To {routine.recipient.displayName} · {names.join(", ")}
                </p>
                <p className="mt-0.5 text-[12px] text-otto-text-faint">
                  {current.items.length} {current.items.length === 1 ? "item" : "items"} now ·{" "}
                  {routine.lastSentAt
                    ? `last sent ${new Date(routine.lastSentAt).toLocaleDateString()}`
                    : "not sent yet"}
                </p>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  status.due ? "bg-otto-amber-soft text-otto-amber" : "bg-otto-bg text-otto-text-dim"
                }`}
              >
                {describeRoutineStatus(status)}
              </span>
            </div>
            {current.missingTagIds.length > 0 && (
              <p className="mt-2 text-[11.5px] text-otto-amber">
                {current.missingTagIds.length === 1 ? "One tag was" : "Some tags were"} deleted and
                no longer count.
              </p>
            )}
            <div className="mt-3 flex items-center gap-3">
              <div className="min-w-[110px] flex-1">
                <DataTransferButton onClick={() => void sendNow(routine)} disabled={busy}>
                  <Send size={14} />
                  {busy ? "Working…" : "Send now"}
                </DataTransferButton>
              </div>
              <label className="flex items-center gap-1.5 text-[12px] text-otto-text-dim">
                Every
                <select
                  value={routine.intervalDays}
                  disabled={busy}
                  onChange={(event) => void changeInterval(routine, Number(event.target.value))}
                  className="rounded-lg border border-otto-divider bg-otto-bg px-2 py-1.5 text-[13px]"
                >
                  {[...new Set([...ROUTINE_INTERVAL_OPTIONS, routine.intervalDays])]
                    .sort((a, b) => a - b)
                    .map((days) => (
                      <option key={days} value={days}>
                        {days} days
                      </option>
                    ))}
                </select>
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void remove(routine)}
                aria-label={`Delete ${routine.name}`}
                className="ml-auto p-1.5 text-otto-text-faint"
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
