"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Search, Send, Star } from "lucide-react";
import { DataTransferButton } from "@/components/settings/DataTransferPrimitives";
import type { ShareUser, VaultSharing } from "@/lib/data/supabaseShareRepository";
import {
  SHARE_MAX_ITEMS,
  SHARE_MESSAGE_MAX_LENGTH,
  shareKeyFingerprint,
} from "@/lib/vault/sharing";
import { kindMeta } from "@/lib/vaultItemTypes";
import type { VaultItem, VaultTag } from "@/lib/vaultRepository";
import { sortVaultTags, tagUsageCount } from "@/lib/vaultTagSort";
import { ROUTINE_INTERVAL_OPTIONS, type ShareRoutine } from "@/lib/vaultShareRoutines";

type Mode = "tag" | "items";

function byName(a: ShareUser, b: ShareUser) {
  return a.displayName.localeCompare(b.displayName) || a.email.localeCompare(b.email);
}

export function VaultShareSend({
  sharing,
  items,
  tags,
  favorites,
  onFavoritesChange,
  onSaveRoutine,
  onSent,
}: {
  sharing: VaultSharing;
  items: VaultItem[];
  tags: VaultTag[];
  favorites: string[];
  onFavoritesChange: (ids: string[]) => Promise<void>;
  onSaveRoutine: (routine: ShareRoutine) => Promise<void>;
  onSent: (recipientName: string, count: number, repeating: boolean) => void;
}) {
  const [repeat, setRepeat] = useState(false);
  const [intervalDays, setIntervalDays] = useState(15);
  const [mode, setMode] = useState<Mode>("tag");
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [itemIds, setItemIds] = useState<string[]>([]);
  const [itemQuery, setItemQuery] = useState("");
  const [favoriteUsers, setFavoriteUsers] = useState<ShareUser[]>([]);
  const [allUsers, setAllUsers] = useState<ShareUser[] | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userQuery, setUserQuery] = useState("");
  const [recipient, setRecipient] = useState<ShareUser | null>(null);
  const [fingerprint, setFingerprint] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const sortedTags = useMemo(() => sortVaultTags(tags, items, "name-asc"), [tags, items]);
  const sortedItems = useMemo(
    () =>
      [...items]
        .filter((item) => !item.deletedAt)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [items]
  );
  const visibleItems = useMemo(() => {
    const query = itemQuery.trim().toLowerCase();
    return query
      ? sortedItems.filter((item) => `${item.name} ${item.username ?? ""}`.toLowerCase().includes(query))
      : sortedItems;
  }, [sortedItems, itemQuery]);

  const selectedItems = useMemo(() => {
    if (mode === "tag") {
      return sortedItems.filter((item) => item.tags.some((tag) => tagIds.includes(tag)));
    }
    return sortedItems.filter((item) => itemIds.includes(item.id));
  }, [mode, sortedItems, tagIds, itemIds]);

  useEffect(() => {
    let cancelled = false;
    if (!favorites.length) {
      setFavoriteUsers([]);
      return;
    }
    sharing
      .getUsers(favorites)
      .then((users) => {
        if (!cancelled) setFavoriteUsers(users.sort(byName));
      })
      .catch(() => {
        if (!cancelled) setFavoriteUsers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [sharing, favorites]);

  useEffect(() => {
    let cancelled = false;
    if (!recipient) {
      setFingerprint("");
      return;
    }
    void shareKeyFingerprint(recipient.publicKey).then((value) => {
      if (!cancelled) setFingerprint(value);
    });
    return () => {
      cancelled = true;
    };
  }, [recipient]);

  async function revealAll() {
    const next = !showAll;
    setShowAll(next);
    if (!next || allUsers) return;
    setLoadingUsers(true);
    setError("");
    try {
      setAllUsers((await sharing.listRecipients()).sort(byName));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load users.");
      setShowAll(false);
    } finally {
      setLoadingUsers(false);
    }
  }

  async function toggleFavorite(user: ShareUser) {
    const next = favorites.includes(user.userId)
      ? favorites.filter((id) => id !== user.userId)
      : [...favorites, user.userId];
    try {
      await onFavoritesChange(next);
    } catch {
      setError("Favorites could not be saved.");
    }
  }

  const query = userQuery.trim().toLowerCase();
  const matchesQuery = (user: ShareUser) =>
    !query || `${user.displayName} ${user.email}`.toLowerCase().includes(query);
  const shownFavorites = favoriteUsers.filter(matchesQuery);
  const otherUsers = (allUsers ?? []).filter(
    (user) => !favorites.includes(user.userId) && matchesQuery(user)
  );

  const tooMany = selectedItems.length > SHARE_MAX_ITEMS;
  const canSend = Boolean(recipient) && selectedItems.length > 0 && !tooMany && !sending;

  async function send() {
    if (!recipient || !canSend) return;
    const confirmed = window.confirm(
      `Send ${selectedItems.length} ${selectedItems.length === 1 ? "item" : "items"}, including their passwords, to ${recipient.displayName} (${recipient.email})? They choose whether to accept.`
    );
    if (!confirmed) return;
    setSending(true);
    setError("");
    try {
      await sharing.send({ recipient, items: selectedItems, tags, message });
      let repeating = false;
      if (repeat && mode === "tag" && tagIds.length) {
        const names = tagIds
          .map((id) => tags.find((tag) => tag.id === id)?.name)
          .filter((name): name is string => Boolean(name));
        try {
          await onSaveRoutine({
            id: crypto.randomUUID(),
            name: `${names.join(", ")} to ${recipient.displayName}`,
            recipient: {
              userId: recipient.userId,
              displayName: recipient.displayName,
              email: recipient.email,
            },
            recipientFingerprint: fingerprint || undefined,
            tagIds: [...tagIds],
            message: message.trim() || undefined,
            intervalDays,
            lastSentAt: new Date().toISOString(),
            createdAt: new Date().toISOString(),
          });
          repeating = true;
        } catch {
          window.alert("The share was sent, but it could not be saved as a repeat share.");
        }
      }
      onSent(recipient.displayName, selectedItems.length, repeating);
      setRepeat(false);
      setTagIds([]);
      setItemIds([]);
      setMessage("");
      setRecipient(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The share could not be sent.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-5">
      <section>
        <h2 className="mb-2 text-[13px] font-bold">1. What to share</h2>
        <div className="mb-3 flex gap-2">
          <ModeButton active={mode === "tag"} onClick={() => setMode("tag")}>
            By tag
          </ModeButton>
          <ModeButton active={mode === "items"} onClick={() => setMode("items")}>
            Pick items
          </ModeButton>
        </div>

        {mode === "tag" ? (
          sortedTags.length ? (
            <div className="max-h-52 space-y-1 overflow-y-auto rounded-xl bg-otto-surface p-1.5">
              {sortedTags.map((tag) => (
                <label
                  key={tag.id}
                  className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-otto-bg"
                >
                  <input
                    type="checkbox"
                    checked={tagIds.includes(tag.id)}
                    onChange={() =>
                      setTagIds((current) =>
                        current.includes(tag.id)
                          ? current.filter((id) => id !== tag.id)
                          : [...current, tag.id]
                      )
                    }
                    className="h-4 w-4 accent-otto-green"
                  />
                  <i
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tag.color }}
                  />
                  <span className="flex-1 text-[14px]">{tag.name}</span>
                  <small className="text-[12px] text-otto-text-faint">
                    {tagUsageCount(items, tag.id)}
                  </small>
                </label>
              ))}
            </div>
          ) : (
            <p className="rounded-xl bg-otto-surface px-3 py-2.5 text-[13px] text-otto-text-dim">
              You have no tags yet. Pick items instead.
            </p>
          )
        ) : (
          <>
            <label className="mb-2 flex items-center gap-2 rounded-xl bg-otto-surface px-3 py-2">
              <Search size={15} className="text-otto-text-faint" />
              <input
                value={itemQuery}
                onChange={(event) => setItemQuery(event.target.value)}
                placeholder="Search your items"
                className="!border-0 bg-transparent !text-[14px]"
              />
            </label>
            <div className="max-h-60 space-y-1 overflow-y-auto rounded-xl bg-otto-surface p-1.5">
              {visibleItems.map((item) => (
                <label
                  key={item.id}
                  className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-otto-bg"
                >
                  <input
                    type="checkbox"
                    checked={itemIds.includes(item.id)}
                    onChange={() =>
                      setItemIds((current) =>
                        current.includes(item.id)
                          ? current.filter((id) => id !== item.id)
                          : [...current, item.id]
                      )
                    }
                    className="h-4 w-4 accent-otto-green"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px]">{item.name}</span>
                    <span className="block truncate text-[11.5px] text-otto-text-faint">
                      {kindMeta(item.kind).title}
                    </span>
                  </span>
                </label>
              ))}
              {!visibleItems.length && (
                <p className="px-2 py-2 text-[13px] text-otto-text-dim">No matching items</p>
              )}
            </div>
          </>
        )}
        <p className="mt-2 text-[12px] text-otto-text-dim">
          {selectedItems.length
            ? `${selectedItems.length} ${selectedItems.length === 1 ? "item" : "items"} selected${
                mode === "tag" ? " (items with any selected tag)" : ""
              }. Their passwords are included.`
            : "Nothing selected yet."}
        </p>
        {tooMany && (
          <p className="mt-1 text-[12px] font-medium text-otto-red">
            You can share up to {SHARE_MAX_ITEMS} items at a time.
          </p>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-[13px] font-bold">2. Send to</h2>
        <label className="mb-2 flex items-center gap-2 rounded-xl bg-otto-surface px-3 py-2">
          <Search size={15} className="text-otto-text-faint" />
          <input
            value={userQuery}
            onChange={(event) => setUserQuery(event.target.value)}
            placeholder="Search by name or email"
            className="!border-0 bg-transparent !text-[14px]"
          />
        </label>

        <p className="mb-1 px-1 text-[10px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
          Favorites
        </p>
        <div className="space-y-1 rounded-xl bg-otto-surface p-1.5">
          {shownFavorites.map((user) => (
            <UserRow
              key={user.userId}
              user={user}
              selected={recipient?.userId === user.userId}
              favorite
              onSelect={() => setRecipient(user)}
              onToggleFavorite={() => void toggleFavorite(user)}
            />
          ))}
          {!shownFavorites.length && (
            <p className="px-2 py-2 text-[13px] text-otto-text-dim">
              {favorites.length
                ? "No favorites match your search."
                : "No favorites yet. Show all users, then tap the star next to someone to add them."}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => void revealAll()}
          className="mt-2 w-full rounded-xl border border-dashed border-otto-divider px-3 py-2 text-[13px] font-semibold text-otto-text-dim"
        >
          {showAll ? "Hide other users" : "Show all users"}
        </button>

        {showAll && (
          <div className="mt-2 space-y-1 rounded-xl bg-otto-surface p-1.5">
            {loadingUsers && <p className="px-2 py-2 text-[13px] text-otto-text-dim">Loading…</p>}
            {otherUsers.map((user) => (
              <UserRow
                key={user.userId}
                user={user}
                selected={recipient?.userId === user.userId}
                favorite={false}
                onSelect={() => setRecipient(user)}
                onToggleFavorite={() => void toggleFavorite(user)}
              />
            ))}
            {!loadingUsers && !otherUsers.length && (
              <p className="px-2 py-2 text-[13px] text-otto-text-dim">
                {allUsers?.length
                  ? "No other users match."
                  : "Nobody else has turned on sharing yet."}
              </p>
            )}
          </div>
        )}

        {recipient && (
          <p className="mt-2 text-[11.5px] leading-relaxed text-otto-text-faint">
            Sending to <b className="text-otto-text-dim">{recipient.displayName}</b> ·{" "}
            {recipient.email}
            {fingerprint && (
              <>
                <br />
                Key fingerprint: <span className="font-mono">{fingerprint}</span>. Confirm it with
                them once to be sure it is really them.
              </>
            )}
          </p>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-[13px] font-bold">3. Message (optional)</h2>
        <textarea
          value={message}
          onChange={(event) => setMessage(event.target.value.slice(0, SHARE_MESSAGE_MAX_LENGTH))}
          rows={3}
          placeholder="Say what this is. They see it before choosing to accept or decline."
          className="w-full resize-none rounded-[10px] border border-otto-divider bg-otto-surface px-3 py-2.5 text-[15px]"
        />
        <p className="mt-1 text-right text-[11.5px] text-otto-text-faint">
          {message.length}/{SHARE_MESSAGE_MAX_LENGTH}
        </p>
      </section>

      {mode === "tag" && tagIds.length > 0 && (
        <section className="rounded-2xl bg-otto-surface px-4 py-3">
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              checked={repeat}
              onChange={(event) => setRepeat(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-otto-green"
            />
            <span>
              <span className="block text-[13px] font-semibold">Repeat this share</span>
              <span className="mt-0.5 block text-[11.5px] leading-relaxed text-otto-text-dim">
                Saves these tags and this person so you can send again in one tap. Passwords added
                to the tags later are included.
              </span>
            </span>
          </label>
          {repeat && (
            <label className="mt-3 flex items-center gap-2 text-[12.5px] text-otto-text-dim">
              Remind me every
              <select
                value={intervalDays}
                onChange={(event) => setIntervalDays(Number(event.target.value))}
                className="rounded-lg border border-otto-divider bg-otto-bg px-2 py-1.5 text-[13px]"
              >
                {ROUTINE_INTERVAL_OPTIONS.map((days) => (
                  <option key={days} value={days}>
                    {days} days
                  </option>
                ))}
              </select>
            </label>
          )}
        </section>
      )}

      {error && (
        <p className="rounded-xl bg-otto-red-soft px-3 py-2 text-[12.5px] text-otto-red">{error}</p>
      )}

      <DataTransferButton onClick={() => void send()} disabled={!canSend}>
        <Send size={14} />
        {sending
          ? "Encrypting and sending…"
          : recipient
            ? selectedItems.length
              ? `Send ${selectedItems.length} to ${recipient.displayName}`
              : `Send to ${recipient.displayName}`
            : "Choose who to send to"}
      </DataTransferButton>
      <p className="text-center text-[11.5px] leading-relaxed text-otto-text-faint">
        Items are encrypted on this device for the recipient. The server cannot read them, and you
        can revoke a share until it is accepted.
      </p>
    </div>
  );
}

function ModeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full px-3 py-2 text-[12px] font-bold ${
        active ? "bg-otto-text text-otto-bg" : "bg-otto-surface text-otto-text-dim"
      }`}
    >
      {children}
    </button>
  );
}

function UserRow({
  user,
  selected,
  favorite,
  onSelect,
  onToggleFavorite,
}: {
  user: ShareUser;
  selected: boolean;
  favorite: boolean;
  onSelect: () => void;
  onToggleFavorite: () => void;
}) {
  return (
    <div
      className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${
        selected ? "bg-otto-green-soft" : "hover:bg-otto-bg"
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="flex min-w-0 flex-1 items-center gap-2 text-left"
      >
        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-otto-divider">
          {selected && <Check size={12} className="text-otto-green" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium">{user.displayName}</span>
          <span className="block truncate text-[11.5px] text-otto-text-faint">{user.email}</span>
        </span>
      </button>
      <button
        type="button"
        onClick={onToggleFavorite}
        aria-label={favorite ? `Remove ${user.displayName} from favorites` : `Add ${user.displayName} to favorites`}
        className="p-1.5"
      >
        <Star
          size={17}
          fill={favorite ? "currentColor" : "none"}
          className={favorite ? "text-otto-amber" : "text-otto-text-faint"}
        />
      </button>
    </div>
  );
}
