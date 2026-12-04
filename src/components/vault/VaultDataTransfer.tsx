"use client";

import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Download,
  FileUp,
  Lock,
  Share2,
  Upload,
} from "lucide-react";
import { SettingsDetailScreen } from "@/components/settings/SettingsPrimitives";
import { kindMeta } from "@/lib/vaultItemTypes";
import {
  DataTransferButton,
  DataTransferCard,
  DataTransferNotice,
} from "@/components/settings/DataTransferPrimitives";
import { sortVaultTags } from "@/lib/vaultTagSort";
import { saveBlob, canShareFiles, shareFile } from "@/lib/saveFile";
import {
  downloadVaultCsv,
  exportFilename,
  filterItemsForExport,
  parseVaultCsv,
  vaultCsvBlob,
  vaultItemsToCsv,
  vaultKindOptions,
  type VaultCsvImportPreview,
  type VaultCsvImportRowMeta,
  type VaultExportScope,
} from "@/lib/vaultCsv";
import {
  decryptVaultExport,
  encryptedVaultExportBlob,
  encryptVaultExport,
  ENCRYPTED_EXPORT_EXTENSION,
  isEncryptedVaultExport,
} from "@/lib/vault/exportFile";
import { PROTECTED_XLSX_EXTENSION, protectedVaultXlsxBlob } from "@/lib/vault/xlsxExport";
import type { VaultItem, VaultKind, VaultTag } from "@/lib/vaultRepository";

type ExportMode = VaultExportScope["mode"];

export function VaultDataTransfer({
  items,
  tags,
  onClose,
  onImport,
  onVerifyPassword,
}: {
  items: VaultItem[];
  tags: VaultTag[];
  onClose: () => void;
  onImport: (items: VaultItem[], newTags: VaultTag[]) => void | Promise<void>;
  onVerifyPassword: (password: string) => Promise<boolean>;
}) {
  const [protectExport, setProtectExport] = useState(false);
  const [protectedFormat, setProtectedFormat] = useState<"encrypted" | "xlsx" | "csv">(
    "encrypted"
  );
  const [exportPassword, setExportPassword] = useState("");
  /** Optional separate password for the Excel file; the master password is used when left blank. */
  const [filePassword, setFilePassword] = useState("");
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState("");
  // Checked after mount: the share sheet only exists in the browser, not during static rendering.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(canShareFiles()), []);
  const [encryptedFileText, setEncryptedFileText] = useState<string | null>(null);
  const [importPassword, setImportPassword] = useState("");
  const [decrypting, setDecrypting] = useState(false);
  const [importError, setImportError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [exportMode, setExportMode] = useState<ExportMode>("all");
  const [exportKind, setExportKind] = useState<VaultKind>("login");
  const [exportTagIds, setExportTagIds] = useState<string[]>([]);
  const [preview, setPreview] = useState<VaultCsvImportPreview | null>(null);
  const [fileLabel, setFileLabel] = useState("");
  const [importing, setImporting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const exportScope = useMemo((): VaultExportScope => {
    if (exportMode === "kind") return { mode: "kind", kind: exportKind };
    if (exportMode === "tag") return { mode: "tag", tagIds: exportTagIds };
    return { mode: "all" };
  }, [exportMode, exportKind, exportTagIds]);

  const sortedTags = useMemo(
    () => sortVaultTags(tags, items, "name-asc"),
    [tags, items]
  );

  const exportCount = useMemo(
    () => filterItemsForExport(items, exportScope).length,
    [items, exportScope]
  );

  const blockingErrors = useMemo(
    () => preview?.issues.filter((issue) => issue.severity === "error") ?? [],
    [preview]
  );

  const warnings = useMemo(
    () => preview?.issues.filter((issue) => issue.severity === "warning") ?? [],
    [preview]
  );

  /**
   * Builds the export and either downloads it or opens the share sheet (so the user can pick Drive,
   * Dropbox, Files and so on). Both go through the same password and format checks.
   */
  async function handleExport(delivery: "download" | "share") {
    const subset = filterItemsForExport(items, exportScope);
    const csv = vaultItemsToCsv(subset, tags);
    const confirmReadable = () =>
      window.confirm(
        "This CSV will contain readable passwords and secrets. Store it securely and delete it when finished. Continue?"
      );

    /** Returns false when the user dismissed the share sheet, so nothing was sent. */
    const deliver = async (filename: string, blob: Blob): Promise<boolean> => {
      if (delivery === "download") {
        saveBlob(filename, blob);
        return true;
      }
      return (await shareFile(filename, blob)) === "shared";
    };

    setExportBusy(true);
    setExportError("");
    try {
      if (!protectExport) {
        if (!confirmReadable()) return;
        await deliver(exportFilename(exportScope), vaultCsvBlob(csv));
        return;
      }

      if (!exportPassword) {
        setExportError("Enter your vault master password.");
        return;
      }
      if (!(await onVerifyPassword(exportPassword))) {
        setExportError("Incorrect master password.");
        return;
      }
      if (protectedFormat === "xlsx") {
        const sent = await deliver(
          exportFilename(exportScope, PROTECTED_XLSX_EXTENSION),
          await protectedVaultXlsxBlob(csv, filePassword || exportPassword)
        );
        if (!sent) return;
      } else if (protectedFormat === "csv") {
        // The password only proves it is you; the file itself is a normal, readable CSV.
        if (!confirmReadable()) return;
        if (!(await deliver(exportFilename(exportScope), vaultCsvBlob(csv)))) return;
      } else {
        const encrypted = await encryptVaultExport(csv, exportPassword);
        const sent = await deliver(
          exportFilename(exportScope, ENCRYPTED_EXPORT_EXTENSION),
          encryptedVaultExportBlob(encrypted)
        );
        if (!sent) return;
      }
      setExportPassword("");
      setFilePassword("");
    } catch (cause) {
      setExportError(
        cause instanceof Error ? cause.message : "Could not create the protected export."
      );
    } finally {
      setExportBusy(false);
    }
  }

  function showCsvPreview(text: string) {
    const nextPreview = parseVaultCsv(text, items, tags);
    setPreview(nextPreview);
    setSelectedIds(
      new Set(
        nextPreview.items
          .filter((_, index) => nextPreview.rows[index]?.action !== "duplicate")
          .map((item) => item.id)
      )
    );
  }

  async function decryptSelectedFile() {
    if (!encryptedFileText || !importPassword) return;
    setDecrypting(true);
    setImportError("");
    try {
      const csv = await decryptVaultExport(encryptedFileText, importPassword);
      showCsvPreview(csv);
      setEncryptedFileText(null);
      setImportPassword("");
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : "Could not decrypt the file.");
    } finally {
      setDecrypting(false);
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setFileLabel(file.name);
    setPreview(null);
    setEncryptedFileText(null);
    setImportError("");
    setImportPassword("");
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      if (isEncryptedVaultExport(text)) {
        setEncryptedFileText(text);
        return;
      }
      showCsvPreview(text);
    };
    reader.onerror = () => {
      setPreview({
        items: [],
        rows: [],
        newTags: [],
        issues: [{ message: "Could not read the selected file.", severity: "error" }],
        stats: {
          dataRows: 0,
          importable: 0,
          creates: 0,
          updates: 0,
          duplicates: 0,
          skipped: 0,
        },
      });
    };
    reader.readAsText(file);
  }

  async function confirmImport() {
    if (!preview || blockingErrors.length || !selectedIds.size) return;
    const selectedItems = preview.items.filter((item) => selectedIds.has(item.id));
    const usedTagIds = new Set(selectedItems.flatMap((item) => item.tags));
    const selectedNewTags = preview.newTags.filter((tag) => usedTagIds.has(tag.id));
    setImporting(true);
    try {
      await onImport(selectedItems, selectedNewTags);
      setPreview(null);
      setFileLabel("");
      onClose();
    } finally {
      setImporting(false);
    }
  }

  return (
    <SettingsDetailScreen title="Import & export" eyebrow="Vault data" onClose={onClose}>
        <p className="mb-4 text-[13px] leading-relaxed text-otto-text-dim">
          Export a subset of your vault or import items from a vault-format CSV or a
          password-protected export.
        </p>
        <DataTransferNotice tone="warning">
          CSV exports are plaintext and include readable secrets. For a file that is safe to store
          or send, choose the encrypted file or the password-protected Excel file. The first needs your master
          password; the Excel file asks for the password you set. Keep it safe, as neither can be
          recovered.
        </DataTransferNotice>

        <DataTransferCard
          icon={Download}
          title="Export vault"
          description="Choose all items, one category, or one tag. Download a readable CSV, a password-protected Excel file, or an encrypted file that needs your master password."
          className="mt-3"
        >
          <fieldset className="space-y-2">
            <legend className="sr-only">Export scope</legend>
            <ScopeOption
              checked={exportMode === "all"}
              onChange={() => setExportMode("all")}
              label="All items"
              detail={`${items.length} total`}
            />
            <ScopeOption
              checked={exportMode === "kind"}
              onChange={() => setExportMode("kind")}
              label="By category"
              detail="One vault kind"
            />
            <ScopeOption
              checked={exportMode === "tag"}
              onChange={() => setExportMode("tag")}
              label="By tag"
              detail="Items with selected tags"
            />
          </fieldset>

          {exportMode === "kind" && (
            <label className="mt-3 block">
              <span className="mb-1 block text-[12px] font-medium text-otto-text-dim">
                Category
              </span>
              <select
                value={exportKind}
                onChange={(event) => setExportKind(event.target.value as VaultKind)}
                className="w-full rounded-[10px] border border-otto-divider bg-otto-bg px-3 py-2.5 text-[15px]"
              >
                {vaultKindOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          {exportMode === "tag" && (
            <fieldset className="mt-3">
              <legend className="mb-1 block text-[12px] font-medium text-otto-text-dim">
                Tags
                <span className="ml-1 font-normal text-otto-text-faint">
                  {exportTagIds.length
                    ? `${exportTagIds.length} selected · items with any of them`
                    : "Select one or more"}
                </span>
              </legend>
              {sortedTags.length ? (
                <div className="max-h-52 space-y-1 overflow-y-auto rounded-xl bg-otto-bg p-1.5">
                  {sortedTags.map((tag) => (
                    <label
                      key={tag.id}
                      className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-otto-surface"
                    >
                      <input
                        type="checkbox"
                        checked={exportTagIds.includes(tag.id)}
                        onChange={() =>
                          setExportTagIds((current) =>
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
                    </label>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl bg-otto-bg px-3 py-2.5 text-[13px] text-otto-text-dim">
                  No tags yet
                </p>
              )}
            </fieldset>
          )}

          <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-otto-bg px-3 py-2.5">
            <input
              type="checkbox"
              checked={protectExport}
              onChange={(event) => {
                setProtectExport(event.target.checked);
                setExportError("");
              }}
              className="mt-0.5 h-4 w-4 accent-otto-green"
            />
            <span>
              <span className="flex items-center gap-1.5 text-[14px] font-medium">
                <Lock size={14} />
                Ask for master password (optional)
              </span>
              <span className="mt-0.5 block text-[11.5px] leading-relaxed text-otto-text-faint">
                Re-checks your master password before the file is made. You then choose an encrypted
                file, a password-protected Excel file, or a readable CSV.
              </span>
            </span>
          </label>

          {protectExport && (
            <fieldset className="mt-3 space-y-2">
              <legend className="sr-only">File type</legend>
              <ScopeOption
                name="export-format"
                checked={protectedFormat === "encrypted"}
                onChange={() => setProtectedFormat("encrypted")}
                label="Encrypted file (.ottovault)"
                detail="AES-256, needs the password"
              />
              <ScopeOption
                name="export-format"
                checked={protectedFormat === "xlsx"}
                onChange={() => setProtectedFormat("xlsx")}
                label="Excel file (.xlsx)"
                detail="Password to open, AES-256"
              />
              <ScopeOption
                name="export-format"
                checked={protectedFormat === "csv"}
                onChange={() => setProtectedFormat("csv")}
                label="Readable CSV"
                detail="Opens in Excel, not encrypted"
              />
            </fieldset>
          )}

          {protectExport && (
            <label className="mt-3 block">
              <span className="mb-1 block text-[12px] font-medium text-otto-text-dim">
                Master password
              </span>
              <input
                type="password"
                value={exportPassword}
                onChange={(event) => {
                  setExportPassword(event.target.value);
                  setExportError("");
                }}
                autoComplete="current-password"
                placeholder="Enter your vault master password"
                className="w-full rounded-[10px] border border-otto-divider bg-otto-bg px-3 py-2.5 !text-[15px]"
              />
            </label>
          )}

          {protectExport && protectedFormat === "xlsx" && (
            <label className="mt-3 block">
              <span className="mb-1 block text-[12px] font-medium text-otto-text-dim">
                Excel file password
                <span className="ml-1 font-normal text-otto-text-faint">
                  optional · blank uses your master password
                </span>
              </span>
              <input
                type="password"
                value={filePassword}
                onChange={(event) => setFilePassword(event.target.value)}
                autoComplete="new-password"
                placeholder="Password Excel will ask for"
                className="w-full rounded-[10px] border border-otto-divider bg-otto-bg px-3 py-2.5 !text-[15px]"
              />
            </label>
          )}

          {exportError && (
            <p className="mt-2 text-[12px] font-medium text-otto-red">{exportError}</p>
          )}

          <div className="mt-4 space-y-2">
            <DataTransferButton
              onClick={() => void handleExport("download")}
              disabled={exportCount === 0 || exportBusy}
            >
              {protectExport ? <Lock size={14} /> : <Download size={14} />}
              {exportBusy
                ? protectedFormat === "csv"
                  ? "Checking password…"
                  : "Encrypting…"
                : protectExport && protectedFormat === "encrypted"
                  ? `Download protected file (${exportCount})`
                  : protectExport && protectedFormat === "xlsx"
                    ? `Download Excel file (${exportCount})`
                    : `Download CSV (${exportCount})`}
            </DataTransferButton>
            {canShare && (
              <DataTransferButton
                variant="secondary"
                onClick={() => void handleExport("share")}
                disabled={exportCount === 0 || exportBusy}
              >
                <Share2 size={14} />
                Share file… (Drive, Dropbox, Files)
              </DataTransferButton>
            )}
          </div>
        </DataTransferCard>

        <DataTransferCard
          icon={Upload}
          title="Import vault"
          description="Choose an Otto Vault CSV or a password-protected export. Review new, updated, duplicate, and skipped rows before saving."
          tone="accent"
          className="mt-3"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.ottovault,text/csv,application/json"
            className="sr-only"
            onChange={handleFileChange}
          />
          <DataTransferButton
            variant="dashed"
            onClick={() => fileInputRef.current?.click()}
          >
            <FileUp size={14} />
            {fileLabel ? fileLabel : "Choose CSV or protected file"}
          </DataTransferButton>

          {encryptedFileText && (
            <div className="mt-3 space-y-2 rounded-xl bg-otto-bg px-3 py-3">
              <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                <Lock size={14} />
                This file is password protected
              </p>
              <input
                type="password"
                value={importPassword}
                onChange={(event) => {
                  setImportPassword(event.target.value);
                  setImportError("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void decryptSelectedFile();
                }}
                autoComplete="current-password"
                placeholder="Master password used for the export"
                className="w-full rounded-[10px] border border-otto-divider bg-otto-surface px-3 py-2.5 !text-[15px]"
              />
              {importError && (
                <p className="text-[12px] font-medium text-otto-red">{importError}</p>
              )}
              <DataTransferButton
                onClick={() => void decryptSelectedFile()}
                disabled={!importPassword || decrypting}
              >
                {decrypting ? "Decrypting…" : "Decrypt and preview"}
              </DataTransferButton>
            </div>
          )}
          <button
            type="button"
            onClick={() =>
              downloadVaultCsv(
                "otto-vault-import-template.csv",
                vaultItemsToCsv([], tags)
              )
            }
            className="mt-2 w-full py-2 text-[13px] font-semibold text-otto-green"
          >
            Download import template
          </button>

          {preview && (
            <div className="mt-4 space-y-3">
              <ImportSummary preview={preview} />

              {blockingErrors.length > 0 && (
                <IssueList title="Errors" issues={blockingErrors} tone="error" />
              )}

              {warnings.length > 0 && (
                <IssueList title="Warnings" issues={warnings} tone="warning" />
              )}

              {preview.items.length > 0 && (
                <div className="rounded-xl bg-otto-bg px-3 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[12px] font-semibold uppercase tracking-wide text-otto-text-faint">
                      Select items
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds(
                          selectedIds.size === preview.items.length
                            ? new Set()
                            : new Set(preview.items.map((item) => item.id))
                        )
                      }
                      className="text-[12px] font-semibold text-otto-green"
                    >
                      {selectedIds.size === preview.items.length ? "Select none" : "Select all"}
                    </button>
                  </div>
                  <ul className="mt-2 max-h-80 space-y-2 overflow-y-auto">
                    {preview.items.map((item, index) => {
                      const meta = preview.rows[index];
                      return (
                        <li
                          key={`${item.id}-${item.name}-${meta?.row ?? index}`}
                          className="rounded-lg bg-otto-surface/80 text-[13px]"
                        >
                          <label className="flex cursor-pointer items-start gap-2 px-2 py-2 hover:bg-otto-surface">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(item.id)}
                              onChange={() =>
                                setSelectedIds((current) => {
                                  const next = new Set(current);
                                  if (next.has(item.id)) next.delete(item.id);
                                  else next.add(item.id);
                                  return next;
                                })
                              }
                              className="mt-0.5 h-4 w-4 shrink-0 accent-otto-green"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <i
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: item.color }}
                                  aria-hidden
                                />
                                <span className="font-medium">{item.name}</span>
                                <span className="text-otto-text-faint">
                                  {kindMeta(item.kind).title}
                                </span>
                              </span>
                              {meta && (
                                <ImportRowDetails meta={meta} />
                              )}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <DataTransferButton
                onClick={() => void confirmImport()}
                disabled={
                  importing || blockingErrors.length > 0 || selectedIds.size === 0
                }
              >
                {importing
                  ? "Importing…"
                  : `Confirm import (${selectedIds.size} item${
                      selectedIds.size === 1 ? "" : "s"
                    })`}
              </DataTransferButton>
            </div>
          )}
        </DataTransferCard>
    </SettingsDetailScreen>
  );
}

function ScopeOption({
  checked,
  onChange,
  label,
  detail,
  name = "export-scope",
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
  detail: string;
  name?: string;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl bg-otto-bg px-3 py-2.5">
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="h-4 w-4 accent-otto-green"
      />
      <span className="flex-1 text-[14px] font-medium">{label}</span>
      <small className="text-[12px] text-otto-text-faint">{detail}</small>
    </label>
  );
}

function ImportSummary({ preview }: { preview: VaultCsvImportPreview }) {
  const { stats } = preview;
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <Stat label="Rows" value={stats.dataRows} />
      <Stat label="Import" value={stats.importable} />
      <Stat label="New" value={stats.creates} />
      <Stat label="Update" value={stats.updates} />
      <Stat label="Duplicate" value={stats.duplicates} />
      {stats.skipped > 0 && (
        <div className="col-span-2 sm:col-span-4">
          <Stat label="Skipped" value={stats.skipped} muted />
        </div>
      )}
      {preview.newTags.length > 0 && (
        <div className="col-span-2 sm:col-span-4 text-[13px] text-otto-text-dim">
          {preview.newTags.length} new tag{preview.newTags.length === 1 ? "" : "s"} will be
          created.
        </div>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  muted,
}: {
  label: string;
  value: number;
  muted?: boolean;
}) {
  return (
    <div
      className={`rounded-lg px-3 py-2 ${muted ? "bg-otto-bg/60" : "bg-otto-bg"}`}
    >
      <p className="text-[11px] uppercase tracking-wide text-otto-text-faint">{label}</p>
      <p className="text-[18px] font-bold tabular-nums">{value}</p>
    </div>
  );
}

function ImportRowDetails({ meta }: { meta: VaultCsvImportRowMeta }) {
  const actionLabel =
    meta.action === "create"
      ? "New"
      : meta.action === "duplicate"
        ? "Duplicate"
        : "Update";
  const matchLabel =
    meta.action !== "create" && meta.matchBy === "id"
      ? "matched by ID"
      : meta.action !== "create" && meta.matchBy === "name_username"
        ? "matched by name + username"
        : null;
  const customEntries = Object.entries(meta.customFields);

  return (
    <span className="mt-1 block space-y-0.5 text-[12px] leading-snug text-otto-text-dim">
      <span>
        <span
          className={
            meta.action === "create"
              ? "font-semibold text-otto-green"
              : meta.action === "duplicate"
                ? "font-semibold text-otto-text-faint"
              : "font-semibold text-otto-amber"
          }
        >
          {actionLabel}
        </span>
        {matchLabel ? ` · ${matchLabel}` : null}
        {meta.row ? ` · row ${meta.row}` : null}
      </span>
      {meta.action === "update" && meta.changedFields.length > 0 && (
        <span className="block">
          Changes: {meta.changedFields.join(", ")}
        </span>
      )}
      {meta.action === "update" && meta.changedFields.length === 0 && (
        <span className="block text-otto-text-faint">No field changes detected.</span>
      )}
      {meta.action === "duplicate" && (
        <span className="block text-otto-text-faint">
          Same data already exists · skipped by default.
        </span>
      )}
      {customEntries.length > 0 && (
        <span className="block">
          Additional fields:{" "}
          {customEntries
            .map(([key, value]) => `${key}=${value}`)
            .join("; ")}
        </span>
      )}
    </span>
  );
}

function IssueList({
  title,
  issues,
  tone,
}: {
  title: string;
  issues: { row?: number; field?: string; message: string }[];
  tone: "error" | "warning";
}) {
  const isError = tone === "error";
  return (
    <div
      className={`rounded-xl px-3 py-3 ${
        isError
          ? "bg-otto-red/10 text-otto-red"
          : "border border-otto-amber/35 bg-otto-amber-soft text-otto-amber"
      }`}
    >
      <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold">
        <AlertTriangle size={16} />
        {title}
      </div>
      <ul className="space-y-1 text-[13px] leading-snug">
        {issues.slice(0, 12).map((issue, index) => (
          <li key={`${issue.row}-${issue.message}-${index}`}>
            {issue.row != null && <span className="font-medium">Row {issue.row}: </span>}
            {issue.message}
          </li>
        ))}
      </ul>
      {issues.length > 12 && (
        <p className="mt-2 text-[12px] opacity-80">+ {issues.length - 12} more</p>
      )}
    </div>
  );
}
