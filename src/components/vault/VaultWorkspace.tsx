"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Repeat, ShieldCheck, Users } from "lucide-react";
import { dueRoutines } from "@/lib/vaultShareRoutines";
import { SettingsDetailScreen } from "@/components/settings/SettingsPrimitives";
import { ItemEditor } from "@/components/vault/ItemEditor";
import { ItemSheet } from "@/components/vault/ItemSheet";
import { PasswordGenerator } from "@/components/vault/PasswordGenerator";
import { RecentlyDeleted } from "@/components/vault/RecentlyDeleted";
import { canRestoreVaultItem } from "@/lib/vaultTrash";
import { SecurityScreen } from "@/components/vault/SecurityScreen";
import { SettingsScreen } from "@/components/vault/SettingsScreen";
import { TagManager } from "@/components/vault/TagManager";
import { VaultDataTransfer } from "@/components/vault/VaultDataTransfer";
import { VaultSharing, type SharingTab } from "@/components/vault/VaultSharing";
import { useAuth } from "@/hooks/useAuth";
import type { SharePayload } from "@/lib/vault/sharing";
import { applyShare, type ShareSelection } from "@/lib/vaultShareImport";
import { VaultMigrationPrompt } from "@/components/vault/VaultMigrationPrompt";
import {
  VaultSecuritySettings,
  type VaultSecuritySection,
} from "@/components/vault/VaultSecuritySettings";
import { VaultUnlockScreen } from "@/components/vault/VaultUnlockScreen";
import { VaultBottomNav, type VaultTab } from "@/components/vault/VaultBottomNav";
import { VaultScreen, type VaultFilter } from "@/components/vault/VaultScreen";
import { tagPalette } from "@/lib/vaultItemTypes";
import {
  saveVaultItems,
  vaultBarcodeFormat,
  type VaultBarcodeFormat,
  type VaultItem,
  type VaultTag,
} from "@/lib/vaultRepository";
import { analyzeVaultSecurity } from "@/lib/vaultSecurity";
import {
  clearVaultRecents,
  readVaultRecents,
  rememberVaultRecent,
} from "@/lib/vaultRecents";
import {
  hideHealthBanner,
  readHealthBannerHide,
  showHealthBanner,
} from "@/lib/vaultHealthBanner";
import { useEncryptedVault } from "@/hooks/useEncryptedVault";

type Editor = { mode: "create" } | { mode: "edit"; item: VaultItem };

export function VaultWorkspace() {
  const vault = useEncryptedVault();
  const { user } = useAuth();
  const repository = vault.repository;
  const sharing = vault.sharing;
  const [sharingTab, setSharingTab] = useState<SharingTab | null>(null);
  const [pendingShares, setPendingShares] = useState(0);
  const [tab, setTab] = useState<VaultTab>("vault");
  const [items, setItems] = useState<VaultItem[]>([]);
  const [tags, setTags] = useState<VaultTag[]>([]);
  const [deletedItems, setDeletedItems] = useState<VaultItem[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<VaultFilter>("all");
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [browsingTags, setBrowsingTags] = useState(false);
  const [selected, setSelected] = useState<VaultItem | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [generator, setGenerator] = useState(false);
  const [tagManager, setTagManager] = useState(false);
  const [dataTransfer, setDataTransfer] = useState(false);
  const [recentlyDeleted, setRecentlyDeleted] = useState(false);
  const [healthHiddenUntil, setHealthHiddenUntil] = useState<number | "forever" | null>(null);
  const [securitySettings, setSecuritySettings] = useState<VaultSecuritySection | null>(null);
  const [toast, setToast] = useState("");
  const [dataError, setDataError] = useState("");
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const clipboardValueRef = useRef("");

  const loadVaultData = useCallback(async () => {
    if (!repository) return;
    try {
      const [nextItems, nextDeleted, nextTags] = await Promise.all([
        repository.list(),
        repository.listDeleted(),
        repository.listTags(),
      ]);
      const restorable = nextDeleted.filter((item) => canRestoreVaultItem(item.deletedAt));
      setItems(nextItems);
      setDeletedItems(restorable);
      setTags(nextTags);
      void Promise.all(
        nextDeleted
          .filter((item) => !canRestoreVaultItem(item.deletedAt))
          .map((item) => repository.purge(item.id).catch(() => undefined))
      );
      setDataError("");
    } catch {
      setItems([]);
      setDeletedItems([]);
      setTags([]);
      setDataError(
        "Vault data could not be decrypted or synced. Lock the vault and verify your connection before retrying."
      );
    }
  }, [repository]);

  useEffect(() => {
    if (!repository) {
      setItems([]);
      setDeletedItems([]);
      setTags([]);
      return;
    }
    void loadVaultData();
  }, [repository, loadVaultData]);

  useEffect(() => {
    setRecentIds(readVaultRecents());
    setHealthHiddenUntil(readHealthBannerHide()?.until ?? null);
  }, []);

  const refreshPendingShares = useCallback(async () => {
    if (!sharing) {
      setPendingShares(0);
      return;
    }
    try {
      setPendingShares(await sharing.countPending());
    } catch {
      // Sharing may not be installed yet; the Sharing screen explains why.
      setPendingShares(0);
    }
  }, [sharing]);

  useEffect(() => {
    void refreshPendingShares();
    if (!sharing) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshPendingShares();
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [sharing, refreshPendingShares]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 1800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const security = useMemo(() => analyzeVaultSecurity(items), [items]);
  const dueShares = useMemo(() => dueRoutines(vault.shareRoutines), [vault.shareRoutines]);

  const filtered = useMemo(
    () =>
      items.filter((item) => {
        const matchesText = `${item.name} ${item.username ?? ""}`
          .toLowerCase()
          .includes(query.toLowerCase());
        const matchesType =
          filter === "all" ||
          filter === "recent" ||
          (filter === "favorites" ? item.favorite : item.kind === filter);
        const matchesTag = !tagFilter || item.tags.includes(tagFilter);
        return matchesText && matchesType && matchesTag;
      }),
    [items, query, filter, tagFilter]
  );

  function openItem(item: VaultItem) {
    setSelected(item);
    setRecentIds(rememberVaultRecent(item.id));
  }

  function clearRecents() {
    clearVaultRecents();
    setRecentIds([]);
    setToast("Recent list cleared");
  }

  async function copy(value: string, label = "Copied", itemId?: string) {
    if (itemId) setRecentIds(rememberVaultRecent(itemId));
    if (!value) return;
    await navigator.clipboard?.writeText(value);
    clipboardValueRef.current = value;
    window.setTimeout(async () => {
      if (clipboardValueRef.current !== value) return;
      try {
        const current = await navigator.clipboard.readText();
        if (current === value) await navigator.clipboard.writeText("");
      } catch {
        // Clipboard read permission is browser-controlled; fail closed without
        // replacing content the user may have copied elsewhere.
      }
      if (clipboardValueRef.current === value) clipboardValueRef.current = "";
    }, 30_000);
    setToast(label);
  }

  async function saveItem(item: VaultItem) {
    if (!repository) return;
    const saved = { ...item, updatedAt: new Date().toISOString() };
    try {
      await repository.save(saved);
    } catch {
      setDataError("The encrypted item could not be saved. No local UI changes were applied.");
      return;
    }
    setItems((current) => {
      const exists = current.some((candidate) => candidate.id === saved.id);
      return exists
        ? current.map((candidate) => (candidate.id === saved.id ? saved : candidate))
        : [saved, ...current];
    });
    setEditor(null);
    setSelected(null);
    setToast("Saved locally");
  }

  async function saveBarcodeFormat(format: VaultBarcodeFormat) {
    if (!repository || !selected) return;
    const saved = {
      ...selected,
      barcodeFormat: vaultBarcodeFormat(format),
      updatedAt: new Date().toISOString(),
    };
    try {
      await repository.save(saved);
    } catch {
      setDataError("The barcode type could not be saved.");
      return;
    }
    setItems((current) => current.map((item) => (item.id === saved.id ? saved : item)));
    setSelected(saved);
  }

  async function saveBarcodeField(fieldId: string) {
    if (!repository || !selected) return;
    const saved: VaultItem = {
      ...selected,
      barcodeField: fieldId === "detail" ? undefined : fieldId,
      updatedAt: new Date().toISOString(),
    };
    try {
      await repository.save(saved);
    } catch {
      setDataError("The barcode field could not be saved.");
      return;
    }
    setItems((current) => current.map((item) => (item.id === saved.id ? saved : item)));
    setSelected(saved);
  }

  async function removeItem(id: string) {
    if (!repository) return;
    try {
      await repository.remove(id);
    } catch {
      setDataError("The item could not be moved to Recently deleted.");
      return;
    }
    const removed = items.find((item) => item.id === id);
    setItems((current) => current.filter((item) => item.id !== id));
    if (removed) {
      setDeletedItems((current) => [
        { ...removed, deletedAt: new Date().toISOString() },
        ...current,
      ]);
    }
    setSelected(null);
    setToast("Deleted. You can restore it for 30 days.");
  }

  async function createTag(name: string): Promise<VaultTag> {
    if (!repository) throw new Error("Vault is locked.");
    const tag: VaultTag = {
      id: crypto.randomUUID(),
      name: name.trim(),
      color: tagPalette[tags.length % tagPalette.length],
    };
    try {
      await repository.saveTag(tag);
    } catch {
      setDataError("The encrypted tag could not be saved.");
      throw new Error("The encrypted tag could not be saved.");
    }
    setTags((current) => [...current, tag]);
    return tag;
  }

  async function removeTag(id: string): Promise<boolean> {
    if (!repository) return false;
    try {
      await repository.removeTag(id);
    } catch {
      setDataError("The tag could not be deleted.");
      return false;
    }
    const orphaned = items.filter((item) => item.tags.includes(id));
    const cleaned = orphaned.map((item) => ({
      ...item,
      tags: item.tags.filter((tag) => tag !== id),
    }));
    try {
      await Promise.all(cleaned.map((item) => repository.save(item)));
    } catch {
      setDataError("The tag was deleted, but some item links could not be updated.");
      await loadVaultData();
      return false;
    }
    setItems((current) =>
      current.map((item) => cleaned.find((candidate) => candidate.id === item.id) ?? item)
    );
    setTags((current) => current.filter((tag) => tag.id !== id));
    if (tagFilter === id) setTagFilter(null);
    setToast("Tag deleted");
    return true;
  }

  async function importSharedItems(
    payload: SharePayload,
    selections: ShareSelection[],
    senderId: string
  ) {
    if (!repository) throw new Error("The vault is locked.");
    const { items: received, newTags, added, updated } = await applyShare({
      selections,
      sharedTags: payload.tags,
      existingTags: tags,
      senderId,
    });
    try {
      for (const tag of newTags) await repository.saveTag(tag);
      await saveVaultItems(repository, received, "import");
    } catch {
      await loadVaultData();
      throw new Error("The items could not be saved. Nothing was marked as accepted, so you can retry.");
    }
    applyImported(
      received,
      newTags,
      updated === 0
        ? undefined
        : `${added ? `Added ${added}, ` : ""}${added ? "updated" : "Updated"} ${updated}`
    );
  }

  async function importData(importedItems: VaultItem[], newTags: VaultTag[]) {
    if (!repository) return;
    try {
      for (const tag of newTags) await repository.saveTag(tag);
      await saveVaultItems(repository, importedItems, "import");
    } catch {
      setDataError("Import stopped because encrypted sync failed. Review before retrying.");
      await loadVaultData();
      return;
    }
    applyImported(importedItems, newTags);
  }

  function applyImported(importedItems: VaultItem[], newTags: VaultTag[], message?: string) {
    setTags((current) => {
      const merged = new Map(current.map((tag) => [tag.id, tag]));
      newTags.forEach((tag) => merged.set(tag.id, tag));
      return [...merged.values()];
    });
    setItems((current) => {
      const merged = new Map(current.map((item) => [item.id, item]));
      importedItems.forEach((item) => merged.set(item.id, item));
      return [...merged.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    });
    setToast(
      message ??
        `Imported ${importedItems.length} ${importedItems.length === 1 ? "item" : "items"}`
    );
  }

  async function restoreItem(item: VaultItem) {
    if (!repository) return;
    if (!canRestoreVaultItem(item.deletedAt)) {
      setDeletedItems((current) => current.filter((candidate) => candidate.id !== item.id));
      setDataError("This item has been deleted for more than 30 days and can no longer be restored.");
      return;
    }
    let restored: VaultItem | undefined;
    try {
      restored = await repository.restore(item.id);
    } catch {
      setDataError("The item could not be restored.");
      return;
    }
    if (!restored) return;
    setDeletedItems((current) => current.filter((candidate) => candidate.id !== item.id));
    setItems((current) => [restored, ...current]);
    setToast("Item restored");
  }

  async function purgeItem(item: VaultItem) {
    if (!repository) return;
    try {
      await repository.purge(item.id);
    } catch {
      setDataError("The item could not be permanently deleted.");
      return;
    }
    setDeletedItems((current) => current.filter((candidate) => candidate.id !== item.id));
    setToast("Item permanently deleted");
  }

  if (vault.status === "loading") {
    return (
      <VaultUnlockScreen
        mode="unlock"
        loading
        onSetup={vault.setup}
        onUnlock={vault.unlock}
      />
    );
  }

  if (vault.status === "setup") {
    return (
      <VaultUnlockScreen
        mode="setup"
        loading={vault.busy}
        error={vault.error}
        localItemCount={vault.localCounts.items}
        onSetup={vault.setup}
        onUnlock={vault.unlock}
      />
    );
  }

  if (vault.status === "locked") {
    return (
      <VaultUnlockScreen
        mode="unlock"
        loading={vault.busy}
        error={vault.error}
        localItemCount={vault.localCounts.items}
        onSetup={vault.setup}
        onUnlock={vault.unlock}
      />
    );
  }

  if (vault.status === "unavailable" || !repository) {
    return (
      <VaultUnlockScreen
        mode="unavailable"
        error={vault.error}
        localItemCount={vault.localCounts.items}
        onSetup={vault.setup}
        onUnlock={vault.unlock}
        onRetry={vault.retry}
      />
    );
  }

  if (vault.migrationPending) {
    return (
      <VaultMigrationPrompt
        counts={vault.localCounts}
        busy={vault.busy}
        error={vault.error}
        onMigrate={() => {
          void vault.migrate().then(loadVaultData);
        }}
        onSkip={vault.lock}
        onDiscard={() => void vault.discardPlaintext()}
      />
    );
  }

  return (
    <div className="mx-auto max-w-[720px] pb-28">
      {dataError && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-otto-red/30 bg-otto-red-soft px-3.5 py-3 text-[13px] text-otto-red"
        >
          {dataError}
        </div>
      )}
      {pendingShares > 0 && sharingTab === null && (
        <button
          type="button"
          onClick={() => setSharingTab("inbox")}
          className="mb-4 flex w-full items-center gap-3 rounded-xl border border-otto-green/40 bg-otto-green-soft px-3.5 py-3 text-left"
        >
          <Users size={18} className="shrink-0 text-otto-green" />
          <span className="flex-1 text-[13px] font-semibold">
            {pendingShares === 1
              ? "Someone shared items with you"
              : `${pendingShares} people shared items with you`}
          </span>
          <span className="text-[12px] font-bold text-otto-green">Review</span>
        </button>
      )}
      {dueShares.length > 0 && sharingTab === null && (
        <button
          type="button"
          onClick={() => setSharingTab("repeat")}
          className="mb-4 flex w-full items-center gap-3 rounded-xl border border-otto-amber/40 bg-otto-amber-soft px-3.5 py-3 text-left"
        >
          <Repeat size={18} className="shrink-0 text-otto-amber" />
          <span className="flex-1 text-[13px] font-semibold">
            {dueShares.length === 1
              ? `Time to resend "${dueShares[0].name}"`
              : `${dueShares.length} repeat shares are due`}
          </span>
          <span className="text-[12px] font-bold text-otto-amber">Open</span>
        </button>
      )}
      {(tab === "vault" || tab === "favorites") && (
        <VaultScreen
          items={filtered}
          allItems={items}
          query={query}
          setQuery={setQuery}
          filter={tab === "favorites" ? "favorites" : filter}
          setFilter={(next) => {
            setFilter(next);
            setTab(next === "favorites" ? "favorites" : "vault");
          }}
          tags={tags}
          tagFilter={tagFilter}
          setTagFilter={setTagFilter}
          browsingTags={browsingTags}
          setBrowsingTags={setBrowsingTags}
          security={security}
          recentIds={recentIds}
          onClearRecents={clearRecents}
          showHealth={healthHiddenUntil == null}
          onSelect={openItem}
          onCopy={copy}
          onAdd={() => setEditor({ mode: "create" })}
          onOpenHealth={() => setTab("security")}
        />
      )}
      {tab === "security" && (
        <SecurityScreen
          security={security}
          onGenerate={() => setGenerator(true)}
          healthHiddenUntil={healthHiddenUntil}
          onHideHealth={(days) => setHealthHiddenUntil(hideHealthBanner(days).until)}
          onShowHealth={() => {
            showHealthBanner();
            setHealthHiddenUntil(null);
          }}
        />
      )}
      {tab === "settings" && (
        <SettingsScreen
          tagCount={tags.length}
          onManageTags={() => setTagManager(true)}
          onDataTransfer={() => setDataTransfer(true)}
          deletedCount={deletedItems.length}
          onRecentlyDeleted={() => setRecentlyDeleted(true)}
          recentCount={recentIds.length}
          onClearRecents={() => {
            if (!recentIds.length) return;
            if (window.confirm("Clear the list of recently opened entries on this device?")) {
              clearRecents();
            }
          }}
          onSecurity={setSecuritySettings}
          autoLockMinutes={vault.autoLockMinutes}
          pendingShares={pendingShares}
          onSharing={() => setSharingTab(pendingShares ? "inbox" : "send")}
        />
      )}

      <VaultBottomNav
        tab={tab}
        onTab={(next) => {
          if (next === "add") {
            setEditor({ mode: "create" });
            setTab("vault");
            return;
          }
          if (next === "favorites") {
            setFilter("favorites");
            setBrowsingTags(false);
          }
          if (next === "vault") setFilter("all");
          setTab(next);
        }}
        securityBadge={security.weakCount}
      />

      {selected && (
        <ItemSheet
          item={selected}
          tags={tags}
          repository={repository}
          onClose={() => setSelected(null)}
          onCopy={copy}
          onEdit={() => {
            setEditor({ mode: "edit", item: selected });
            setSelected(null);
          }}
          onDelete={() => void removeItem(selected.id)}
          onFavorite={() => void saveItem({ ...selected, favorite: !selected.favorite })}
          onBarcodeFormat={(format) => void saveBarcodeFormat(format)}
          onBarcodeField={(fieldId) => void saveBarcodeField(fieldId)}
        />
      )}
      {editor && (
        <ItemEditor
          item={editor.mode === "edit" ? editor.item : undefined}
          tags={tags}
          onClose={() => setEditor(null)}
          onSave={(item) => void saveItem(item)}
        />
      )}
      {generator && (
        <PasswordGenerator onClose={() => setGenerator(false)} onCopy={copy} />
      )}
      {tagManager && (
        <TagManager
          tags={tags}
          items={items}
          onCreate={createTag}
          onRemove={removeTag}
          onClose={() => setTagManager(false)}
        />
      )}
      {dataTransfer && (
        <VaultDataTransfer
          items={items}
          tags={tags}
          onClose={() => setDataTransfer(false)}
          onImport={importData}
          onVerifyPassword={vault.verifyMasterPassword}
        />
      )}
      {sharingTab && sharing && user && (
        <VaultSharing
          sharing={sharing}
          email={user.email}
          items={items}
          tags={tags}
          favorites={vault.shareFavorites}
          onFavoritesChange={vault.updateShareFavorites}
          routines={vault.shareRoutines}
          onRoutinesChange={vault.updateShareRoutines}
          onImportShared={importSharedItems}
          onClose={() => {
            setSharingTab(null);
            void refreshPendingShares();
          }}
          onPendingChange={() => void refreshPendingShares()}
          onToast={setToast}
          initialTab={sharingTab}
          pendingCount={pendingShares}
        />
      )}
      {recentlyDeleted && (
        <RecentlyDeleted
          items={deletedItems}
          onClose={() => setRecentlyDeleted(false)}
          onRestore={restoreItem}
          onDeleteForever={purgeItem}
        />
      )}
      {securitySettings && (
        <SettingsDetailScreen
          title={securitySettings === "lock" ? "Auto-lock" : "Change master password"}
          eyebrow="Vault security"
          onClose={() => setSecuritySettings(null)}
        >
          <VaultSecuritySettings
            section={securitySettings}
            autoLockMinutes={vault.autoLockMinutes}
            onAutoLockChange={(minutes) => void vault.updateAutoLock(minutes)}
            onLock={vault.lock}
            onChangePassword={(current, next) => {
              void vault.changePassword(current, next).then((changed) => {
                if (changed) setToast("Master password updated");
              });
            }}
            busy={vault.busy}
            error={vault.error}
          />
        </SettingsDetailScreen>
      )}
      {toast && (
        <div className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-otto-surface px-4 py-2 text-[13px] font-semibold shadow-lg desk:bottom-8">
          <ShieldCheck size={18} className="text-otto-green" />
          {toast}
        </div>
      )}
    </div>
  );
}
