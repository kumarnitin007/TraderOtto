import { describe, expect, it } from "vitest";
import {
  VAULT_CSV_HEADERS,
  exportFilename,
  filterItemsForExport,
  parseVaultCsv,
  vaultItemsToCsv,
} from "@/lib/vaultCsv";
import type { VaultItem, VaultTag } from "@/lib/vaultRepository";

const TAGS: VaultTag[] = [{ id: "tag-1", name: "Family", color: "#3b82f6" }];

function item(overrides: Partial<VaultItem> = {}): VaultItem {
  return {
    id: "item-1",
    kind: "login",
    name: 'Bank, "Main"',
    username: "me@example.com",
    password: "p@ss,word",
    website: "https://bank.example",
    note: "line one\nline two",
    tags: ["tag-1"],
    favorite: true,
    color: "#22c55e",
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-02-03T00:00:00.000Z",
    ...overrides,
  };
}

describe("vault CSV export", () => {
  it("round-trips an item into an empty vault, including barcode settings and custom fields", () => {
    const original = item({
      kind: "gift_card",
      barcodeEnabled: true,
      barcodeFormat: "QR",
      barcodeField: "pin",
      customFields: { PIN: "1234" },
    });
    const csv = vaultItemsToCsv([original], TAGS);
    const preview = parseVaultCsv(csv, [], TAGS);
    expect(preview.rows[0].action).toBe("create");
    const restored = preview.items[0];
    expect(restored).toMatchObject({
      name: original.name,
      username: original.username,
      password: original.password,
      note: original.note,
      favorite: true,
      barcodeEnabled: true,
      barcodeFormat: "QR",
      barcodeField: "pin",
      customFields: { PIN: "1234" },
      tags: ["tag-1"],
    });
  });

  it("treats re-importing the same export as duplicates, not updates", () => {
    const original = item({ barcodeEnabled: true, barcodeFormat: "CODE39" });
    const preview = parseVaultCsv(vaultItemsToCsv([original], TAGS), [original], TAGS);
    expect(preview.rows[0]).toMatchObject({ action: "duplicate", changedFields: [] });
  });

  it("keeps an item's barcode format when the cell is blank and ignores an unknown one", () => {
    const existing = item({ barcodeEnabled: true, barcodeFormat: "CODABAR" });
    const header = VAULT_CSV_HEADERS.join(",");
    const blank = `${header}\r\nitem-1,login,Bank,,,,,,false,true,,,,,2026-03-01T00:00:00.000Z`;
    expect(parseVaultCsv(blank, [existing], TAGS).items[0].barcodeFormat).toBe("CODABAR");

    const bad = blank.replace(",true,,,", ",true,NOPE,,");
    const preview = parseVaultCsv(bad, [existing], TAGS);
    expect(preview.items[0].barcodeFormat).toBe("CODABAR");
    expect(preview.issues.some((issue) => issue.field === "barcode_format")).toBe(true);
  });

  it("does not count a missing barcode flag as a change", () => {
    const legacy = item();
    delete (legacy as Partial<VaultItem>).barcodeEnabled;
    const preview = parseVaultCsv(vaultItemsToCsv([legacy], TAGS), [legacy], TAGS);
    expect(preview.rows[0].action).toBe("duplicate");
  });

  it("exports only active items in scope and names the file after it", () => {
    const items = [
      item({ id: "a", kind: "login", tags: ["tag-1"] }),
      item({ id: "b", kind: "card", tags: [] }),
      item({ id: "c", kind: "login", tags: ["tag-1"], deletedAt: "2026-03-01T00:00:00.000Z" }),
    ];
    expect(filterItemsForExport(items, { mode: "all" }).map((i) => i.id)).toEqual(["a", "b"]);
    expect(filterItemsForExport(items, { mode: "kind", kind: "card" }).map((i) => i.id)).toEqual(["b"]);
    expect(filterItemsForExport(items, { mode: "tag", tagIds: ["tag-1"] }).map((i) => i.id)).toEqual(["a"]);
    expect(exportFilename({ mode: "all" }, "ottovault")).toMatch(/^otto-vault-export-\d{4}-\d{2}-\d{2}\.ottovault$/);
    expect(exportFilename({ mode: "kind", kind: "card" })).toMatch(/^otto-vault-card-.*\.csv$/);
  });

  it("writes the template with every header", () => {
    expect(vaultItemsToCsv([], TAGS).split("\r\n")[0]).toBe(VAULT_CSV_HEADERS.join(","));
  });
});
