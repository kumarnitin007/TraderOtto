"use client";

import { useCallback, useEffect, useState } from "react";
import { SettingsDetailScreen, SettingsToggleRow } from "@/components/settings/SettingsPrimitives";
import { DataTransferButton } from "@/components/settings/DataTransferPrimitives";
import { VaultShareInbox } from "@/components/vault/VaultShareInbox";
import { VaultShareSend } from "@/components/vault/VaultShareSend";
import type {
  SentShare,
  ShareUser,
  VaultSharing as VaultSharingService,
} from "@/lib/data/supabaseShareRepository";
import { shareKeyFingerprint, type SharePayload } from "@/lib/vault/sharing";
import type { VaultItem, VaultTag } from "@/lib/vaultRepository";
import type { ShareSelection } from "@/lib/vaultShareImport";
import { dueRoutines, type ShareRoutine } from "@/lib/vaultShareRoutines";
import { VaultShareRepeat } from "@/components/vault/VaultShareRepeat";

export type SharingTab = "inbox" | "send" | "repeat" | "sent" | "profile";

const TABS: { id: SharingTab; label: string }[] = [
  { id: "inbox", label: "Inbox" },
  { id: "send", label: "Send" },
  { id: "repeat", label: "Repeat" },
  { id: "sent", label: "Sent" },
  { id: "profile", label: "Profile" },
];

function defaultName(email: string) {
  return email.split("@")[0] ?? "";
}

export function VaultSharing({
  sharing,
  email,
  items,
  tags,
  favorites,
  onFavoritesChange,
  routines,
  onRoutinesChange,
  onImportShared,
  onClose,
  onPendingChange,
  onToast,
  initialTab = "inbox",
  pendingCount,
}: {
  sharing: VaultSharingService;
  email: string;
  items: VaultItem[];
  tags: VaultTag[];
  favorites: string[];
  onFavoritesChange: (ids: string[]) => Promise<void>;
  routines: ShareRoutine[];
  onRoutinesChange: (routines: ShareRoutine[]) => Promise<void>;
  onImportShared: (
    payload: SharePayload,
    selections: ShareSelection[],
    senderId: string
  ) => Promise<void>;
  onClose: () => void;
  onPendingChange: () => void;
  onToast: (message: string) => void;
  initialTab?: SharingTab;
  pendingCount: number;
}) {
  const [profile, setProfile] = useState<ShareUser | null | undefined>(undefined);
  const [tab, setTab] = useState<SharingTab>(initialTab);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    sharing
      .getProfile()
      .then((value) => {
        if (!cancelled) setProfile(value);
      })
      .catch((cause) => {
        if (cancelled) return;
        setProfile(null);
        setError(cause instanceof Error ? cause.message : "Sharing is unavailable.");
      });
    return () => {
      cancelled = true;
    };
  }, [sharing]);

  return (
    <SettingsDetailScreen title="Share with another user" eyebrow="Vault sharing" onClose={onClose}>
      {profile === undefined && <p className="text-[13px] text-otto-text-dim">Loading…</p>}

      {profile === null && (
        <SharingSetup
          defaultName={defaultName(email)}
          error={error}
          onEnable={async (name, discoverable) => {
            setError("");
            try {
              setProfile(await sharing.enable(name, discoverable));
              onToast("Sharing is on");
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : "Could not turn on sharing.");
            }
          }}
        />
      )}

      {profile && (
        <>
          <div role="tablist" className="mb-4 flex gap-1 rounded-full bg-otto-surface p-1">
            {TABS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                role="tab"
                aria-selected={tab === entry.id}
                onClick={() => setTab(entry.id)}
                className={`flex-1 rounded-full px-2 py-2 text-[12px] font-bold ${
                  tab === entry.id ? "bg-otto-text text-otto-bg" : "text-otto-text-dim"
                }`}
              >
                {entry.label}
                {entry.id === "inbox" && pendingCount > 0 && (
                  <span className="ml-1 rounded-full bg-otto-green px-1.5 py-0.5 text-[10px] text-black">
                    {pendingCount}
                  </span>
                )}
                {entry.id === "repeat" && dueRoutines(routines).length > 0 && (
                  <span className="ml-1 rounded-full bg-otto-amber px-1.5 py-0.5 text-[10px] text-black">
                    {dueRoutines(routines).length}
                  </span>
                )}
              </button>
            ))}
          </div>

          {tab === "inbox" && (
            <VaultShareInbox
              sharing={sharing}
              existingItems={items}
              onAccept={onImportShared}
              onChanged={onPendingChange}
            />
          )}
          {tab === "send" && (
            <VaultShareSend
              sharing={sharing}
              items={items}
              tags={tags}
              favorites={favorites}
              onFavoritesChange={onFavoritesChange}
              onSaveRoutine={(routine) => onRoutinesChange([...routines, routine])}
              onSent={(name, count, repeating) => {
                onToast(
                  `Sent ${count} ${count === 1 ? "item" : "items"} to ${name}${
                    repeating ? ". Saved as a repeat share" : ""
                  }`
                );
                setTab(repeating ? "repeat" : "sent");
              }}
            />
          )}
          {tab === "repeat" && (
            <VaultShareRepeat
              sharing={sharing}
              items={items}
              tags={tags}
              routines={routines}
              onChange={onRoutinesChange}
              onSent={(name, count) =>
                onToast(`Sent ${count} ${count === 1 ? "item" : "items"} to ${name}`)
              }
            />
          )}
          {tab === "sent" && <SentList sharing={sharing} />}
          {tab === "profile" && <ProfilePanel sharing={sharing} profile={profile} onChange={setProfile} />}
        </>
      )}
    </SettingsDetailScreen>
  );
}

function SharingSetup({
  defaultName,
  error,
  onEnable,
}: {
  defaultName: string;
  error: string;
  onEnable: (name: string, discoverable: boolean) => Promise<void>;
}) {
  const [name, setName] = useState(defaultName);
  const [discoverable, setDiscoverable] = useState(true);
  const [busy, setBusy] = useState(false);

  return (
    <div className="space-y-4">
      <p className="text-[13px] leading-relaxed text-otto-text-dim">
        Share selected items with another Otto user. Everything is encrypted on your device for the
        recipient, so the server cannot read it. Turning on sharing creates a key for you. It is
        protected by your vault and takes a moment.
      </p>
      <label className="block">
        <span className="mb-1 block text-[12px] font-semibold text-otto-text-dim">
          Name others will see
        </span>
        <input
          value={name}
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          className="rounded-[10px] border border-otto-divider bg-otto-surface px-3 py-2.5 !text-[15px]"
        />
      </label>
      <div className="overflow-hidden rounded-2xl bg-otto-surface">
        <SettingsToggleRow
          label="Let other Otto users find me"
          detail="Your name and email appear in other people's recipient lists, and you can receive shares. You can turn this off any time."
          checked={discoverable}
          onChange={setDiscoverable}
        />
      </div>
      {error && (
        <p className="rounded-xl bg-otto-red-soft px-3 py-2 text-[12.5px] text-otto-red">{error}</p>
      )}
      <DataTransferButton
        disabled={busy || !name.trim()}
        onClick={() => {
          setBusy(true);
          void onEnable(name, discoverable).finally(() => setBusy(false));
        }}
      >
        {busy ? "Setting up…" : "Turn on sharing"}
      </DataTransferButton>
    </div>
  );
}

function ProfilePanel({
  sharing,
  profile,
  onChange,
}: {
  sharing: VaultSharingService;
  profile: ShareUser;
  onChange: (profile: ShareUser) => void;
}) {
  const [name, setName] = useState(profile.displayName);
  const [fingerprint, setFingerprint] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void shareKeyFingerprint(profile.publicKey).then(setFingerprint);
  }, [profile.publicKey]);

  async function update(patch: { displayName?: string; discoverable?: boolean }) {
    setBusy(true);
    setError("");
    try {
      onChange(await sharing.updateProfile(patch));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="mb-1 block text-[12px] font-semibold text-otto-text-dim">
          Name others will see
        </span>
        <div className="flex gap-2">
          <input
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            className="rounded-[10px] border border-otto-divider bg-otto-surface px-3 py-2.5 !text-[15px]"
          />
          <button
            type="button"
            disabled={busy || !name.trim() || name.trim() === profile.displayName}
            onClick={() => void update({ displayName: name })}
            className="shrink-0 rounded-[10px] bg-otto-text px-4 text-[13px] font-bold text-otto-bg disabled:opacity-40"
          >
            Save
          </button>
        </div>
      </label>

      <div className="overflow-hidden rounded-2xl bg-otto-surface">
        <SettingsToggleRow
          label="Let other Otto users find me"
          detail="When off, you do not appear in recipient lists and cannot be sent new shares. Shares already waiting for you stay available."
          checked={profile.discoverable}
          onChange={(checked) => void update({ discoverable: checked })}
        />
      </div>

      <div className="rounded-2xl bg-otto-surface px-4 py-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-otto-text-faint">
          Your key fingerprint
        </p>
        <p className="mt-1 font-mono text-[14px] tracking-wide">{fingerprint || "…"}</p>
        <p className="mt-2 text-[11.5px] leading-relaxed text-otto-text-faint">
          Read this to the person you share with, in person or by phone, and have them compare it
          with the fingerprint they see for you. If they match, nobody can be impersonating you.
        </p>
      </div>
      <p className="text-[11.5px] text-otto-text-faint">Signed in as {profile.email}</p>
      {error && (
        <p className="rounded-xl bg-otto-red-soft px-3 py-2 text-[12.5px] text-otto-red">{error}</p>
      )}
    </div>
  );
}

const STATUS_LABEL: Record<SentShare["status"], string> = {
  pending: "Waiting",
  accepted: "Accepted",
  declined: "Declined",
  revoked: "Revoked",
  expired: "Expired",
};

function SentList({ sharing }: { sharing: VaultSharingService }) {
  const [shares, setShares] = useState<SentShare[] | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setShares(await sharing.listSent());
      setError("");
    } catch (cause) {
      setShares([]);
      setError(cause instanceof Error ? cause.message : "Could not load sent shares.");
    }
  }, [sharing]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(task: () => Promise<void>) {
    try {
      await task();
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That did not work.");
    }
  }

  return (
    <div>
      {error && (
        <p className="mb-3 rounded-xl bg-otto-red-soft px-3 py-2 text-[12.5px] text-otto-red">{error}</p>
      )}
      {shares === null && <p className="text-[13px] text-otto-text-dim">Loading…</p>}
      {shares?.length === 0 && !error && (
        <p className="rounded-2xl bg-otto-surface px-4 py-6 text-center text-[13px] text-otto-text-dim">
          You have not sent anything yet.
        </p>
      )}
      <div className="space-y-2">
        {shares?.map((share) => (
          <div key={share.id} className="rounded-2xl bg-otto-surface px-4 py-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-[14px] font-semibold">
                  {share.recipient
                    ? `${share.recipient.displayName} (${share.recipient.email})`
                    : "Unknown user"}
                </p>
                <p className="mt-0.5 text-[12px] text-otto-text-dim">
                  {share.itemCount} {share.itemCount === 1 ? "item" : "items"} ·{" "}
                  {new Date(share.createdAt).toLocaleDateString()}
                </p>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                  share.status === "accepted"
                    ? "bg-otto-green-soft text-otto-green"
                    : share.status === "pending"
                      ? "bg-otto-amber-soft text-otto-amber"
                      : "bg-otto-bg text-otto-text-dim"
                }`}
              >
                {STATUS_LABEL[share.status]}
              </span>
            </div>
            <div className="mt-2 flex gap-3">
              {share.status === "pending" ? (
                <button
                  type="button"
                  className="text-[12px] font-semibold text-otto-red"
                  onClick={() => {
                    if (window.confirm("Revoke this share? The recipient will no longer be able to open it.")) {
                      void act(() => sharing.revoke(share.id));
                    }
                  }}
                >
                  Revoke
                </button>
              ) : (
                <button
                  type="button"
                  className="text-[12px] font-semibold text-otto-text-dim"
                  onClick={() => void act(() => sharing.remove(share.id))}
                >
                  Remove from list
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
