"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, MessageSquareQuote, ShieldAlert } from "lucide-react";
import { DataTransferButton } from "@/components/settings/DataTransferPrimitives";
import type { IncomingShare, VaultSharing } from "@/lib/data/supabaseShareRepository";
import { shareKeyFingerprint, type SharePayload } from "@/lib/vault/sharing";
import { kindMeta } from "@/lib/vaultItemTypes";
import {
  classifyShare,
  isSelectedByDefault,
  type ShareClassification,
  type ShareSelection,
} from "@/lib/vaultShareImport";
import type { VaultItem } from "@/lib/vaultRepository";

function senderLabel(share: IncomingShare) {
  return share.sender
    ? `${share.sender.displayName} (${share.sender.email})`
    : "An unknown user";
}

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function VaultShareInbox({
  sharing,
  existingItems,
  onAccept,
  onChanged,
}: {
  sharing: VaultSharing;
  existingItems: VaultItem[];
  /** Imports the chosen items into the vault. Must throw if saving fails. */
  onAccept: (
    payload: SharePayload,
    selections: ShareSelection[],
    senderId: string
  ) => Promise<void>;
  onChanged: () => void;
}) {
  const [shares, setShares] = useState<IncomingShare[] | null>(null);
  const [error, setError] = useState("");
  const [active, setActive] = useState<IncomingShare | null>(null);

  const load = useCallback(async () => {
    try {
      setShares(await sharing.listIncoming());
      setError("");
    } catch (cause) {
      setShares([]);
      setError(cause instanceof Error ? cause.message : "Could not load shares.");
    }
  }, [sharing]);

  useEffect(() => {
    void load();
  }, [load]);

  if (active) {
    return (
      <ShareReview
        key={active.id}
        share={active}
        sharing={sharing}
        existingItems={existingItems}
        onBack={() => setActive(null)}
        onAccept={onAccept}
        onDone={() => {
          setActive(null);
          void load();
          onChanged();
        }}
      />
    );
  }

  return (
    <div>
      {error && (
        <p className="mb-3 rounded-xl bg-otto-red-soft px-3 py-2 text-[12.5px] text-otto-red">
          {error}
        </p>
      )}
      {shares === null && <p className="text-[13px] text-otto-text-dim">Loading…</p>}
      {shares?.length === 0 && !error && (
        <p className="rounded-2xl bg-otto-surface px-4 py-6 text-center text-[13px] text-otto-text-dim">
          Nothing waiting for you. When someone shares items with you, they will appear here.
        </p>
      )}
      <div className="space-y-2">
        {shares?.map((share) => (
          <button
            key={share.id}
            type="button"
            onClick={() => setActive(share)}
            className="w-full rounded-2xl bg-otto-surface px-4 py-3 text-left"
          >
            <span className="block text-[14px] font-semibold">{senderLabel(share)}</span>
            <span className="mt-0.5 block text-[12px] text-otto-text-dim">
              sent you {share.itemCount} {share.itemCount === 1 ? "item" : "items"} ·{" "}
              {formatDate(share.createdAt)}
            </span>
            <span className="mt-1 block text-[11.5px] font-semibold text-otto-green">
              Review and decide
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function ShareStatus({ entry }: { entry?: ShareClassification }) {
  if (!entry || entry.status === "new") {
    return (
      <span className="mt-0.5 block text-[11.5px] font-semibold text-otto-green">New</span>
    );
  }
  if (entry.status === "unchanged") {
    return (
      <span className="mt-0.5 block text-[11.5px] text-otto-text-faint">
        Same as what you already have. Unchecked.
      </span>
    );
  }
  const changes = entry.changes.join(", ");
  if (entry.edit === "edited") {
    return (
      <span className="mt-0.5 block text-[11.5px] font-semibold text-otto-red">
        Update ({changes}). You edited this item yourself, so your changes would be replaced.
      </span>
    );
  }
  if (entry.edit === "unknown") {
    return (
      <span className="mt-0.5 block text-[11.5px] font-semibold text-otto-amber">
        Matches an item you already have ({changes} differ). Unchecked, because we can&apos;t tell
        whether you edited it.
      </span>
    );
  }
  return (
    <span className="mt-0.5 block text-[11.5px] font-semibold text-otto-amber">
      Update to your existing item: {changes}
    </span>
  );
}

function ShareReview({
  share,
  sharing,
  existingItems,
  onBack,
  onAccept,
  onDone,
}: {
  share: IncomingShare;
  sharing: VaultSharing;
  existingItems: VaultItem[];
  onBack: () => void;
  onAccept: (
    payload: SharePayload,
    selections: ShareSelection[],
    senderId: string
  ) => Promise<void>;
  onDone: () => void;
}) {
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [classes, setClasses] = useState<ShareClassification[]>([]);
  const [error, setError] = useState("");
  const [fingerprint, setFingerprint] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    sharing
      .open(share)
      .then(async (opened) => {
        const classified = await classifyShare(opened.items, existingItems, share.senderId);
        if (cancelled) return;
        setPayload(opened);
        setClasses(classified);
        setSelected(
          new Set(
            classified
              .map((entry, index) => (isSelectedByDefault(entry) ? index : -1))
              .filter((index) => index >= 0)
          )
        );
      })
      .catch((cause) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "This share could not be opened.");
        }
      });
    void shareKeyFingerprint(share.senderPublicKey).then((value) => {
      if (!cancelled) setFingerprint(value);
    });
    return () => {
      cancelled = true;
    };
    // existingItems is read once when the share is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [share, sharing]);

  const counts = useMemo(() => {
    let added = 0;
    let updated = 0;
    for (const index of selected) {
      if (classes[index]?.status === "update") updated += 1;
      else added += 1;
    }
    return { added, updated };
  }, [selected, classes]);
  const editedCount = classes.filter(
    (entry) => entry.status === "update" && entry.edit === "edited"
  ).length;

  async function accept() {
    if (!payload || !selected.size) return;
    setBusy(true);
    setError("");
    try {
      const selections = [...selected]
        .sort((a, b) => a - b)
        .flatMap<ShareSelection>((index) => {
          const item = payload.items[index];
          if (!item) return [];
          const entry = classes[index];
          return [entry?.status === "update" ? { item, existing: entry.existing } : { item }];
        });
      await onAccept(payload, selections, share.senderId);
      await sharing.respond(share.id, "accepted");
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add these items.");
    } finally {
      setBusy(false);
    }
  }

  async function decline() {
    if (!window.confirm("Decline this share? The sender's copy is deleted and nothing is added to your vault.")) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      await sharing.respond(share.id, "declined");
      onDone();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not decline this share.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex items-center gap-1.5 text-[13px] font-semibold text-otto-text-dim"
      >
        <ArrowLeft size={15} /> Back to inbox
      </button>

      <div className="rounded-2xl bg-otto-surface px-4 py-3">
        <p className="text-[15px] font-bold">{senderLabel(share)}</p>
        <p className="mt-0.5 text-[12px] text-otto-text-dim">
          wants to share {share.itemCount} {share.itemCount === 1 ? "item" : "items"} with you ·{" "}
          {formatDate(share.createdAt)}
        </p>
        {fingerprint && (
          <p className="mt-2 text-[11.5px] leading-relaxed text-otto-text-faint">
            Sender key fingerprint: <span className="font-mono">{fingerprint}</span>
          </p>
        )}
      </div>

      {error && (
        <p className="rounded-xl bg-otto-red-soft px-3 py-2 text-[12.5px] text-otto-red">{error}</p>
      )}

      {!payload && !error && <p className="text-[13px] text-otto-text-dim">Decrypting on this device…</p>}

      {payload?.message && (
        <div className="rounded-2xl border border-otto-divider px-4 py-3">
          <p className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-otto-text-faint">
            <MessageSquareQuote size={14} /> Message from sender
          </p>
          <p className="whitespace-pre-wrap text-[14px] leading-relaxed">{payload.message}</p>
        </div>
      )}

      {payload && (
        <>
          <div className="rounded-xl border border-otto-amber/35 bg-otto-amber-soft px-3 py-2.5 text-[12px] leading-relaxed text-otto-text-dim">
            <ShieldAlert size={14} className="mr-1 inline text-otto-amber" />
            Only accept items from someone you trust and expect to hear from. New items are added
            to your vault. Items you already have from this sender are shown as updates and
            overwrite the old values. Your own favourites, colours and tags are kept.
          </div>

          {editedCount > 0 && (
            <div className="rounded-xl border border-otto-red/40 bg-otto-red-soft px-3 py-2.5 text-[12.5px] leading-relaxed text-otto-red">
              <b>
                {editedCount} {editedCount === 1 ? "item was" : "items were"} edited by you
              </b>{" "}
              since you last accepted a share. Updating {editedCount === 1 ? "it" : "them"} will
              replace your changes, so {editedCount === 1 ? "it is" : "they are"} unchecked. The
              old values stay in the item&apos;s history.
            </div>
          )}

          <div className="rounded-2xl bg-otto-surface p-1.5">
            <div className="flex items-center justify-between px-2 py-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-otto-text-faint">
                Items in this share
              </p>
              <button
                type="button"
                className="text-[12px] font-semibold text-otto-green"
                onClick={() =>
                  setSelected(
                    selected.size === payload.items.length
                      ? new Set()
                      : new Set(payload.items.map((_, index) => index))
                  )
                }
              >
                {selected.size === payload.items.length ? "Select none" : "Select all"}
              </button>
            </div>
            <ul className="space-y-1">
              {payload.items.map((item, index) => (
                <li key={`${item.name}-${index}`}>
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-otto-bg">
                    <input
                      type="checkbox"
                      checked={selected.has(index)}
                      onChange={() =>
                        setSelected((current) => {
                          const next = new Set(current);
                          if (next.has(index)) next.delete(index);
                          else next.add(index);
                          return next;
                        })
                      }
                      className="mt-0.5 h-4 w-4 shrink-0 accent-otto-green"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium">{item.name}</span>
                      <span className="block truncate text-[11.5px] text-otto-text-faint">
                        {[kindMeta(item.kind).title, item.website, item.tagNames.join(", ")]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      <ShareStatus entry={classes[index]} />
                    
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </div>

          <DataTransferButton onClick={() => void accept()} disabled={busy || !selected.size}>
            {busy
              ? "Working…"
              : counts.updated === 0
                ? `Add ${counts.added} ${counts.added === 1 ? "item" : "items"} to my vault`
                : counts.added === 0
                  ? `Update ${counts.updated} ${counts.updated === 1 ? "item" : "items"}`
                  : `Add ${counts.added}, update ${counts.updated}`}
          </DataTransferButton>
          <DataTransferButton variant="secondary" onClick={() => void decline()} disabled={busy}>
            Decline
          </DataTransferButton>
          <p className="text-center text-[11.5px] leading-relaxed text-otto-text-faint">
            Items you leave unchecked are discarded when you accept.
          </p>
        </>
      )}

      {!payload && error && (
        <DataTransferButton variant="secondary" onClick={() => void decline()} disabled={busy}>
          Decline and delete this share
        </DataTransferButton>
      )}
    </div>
  );
}
