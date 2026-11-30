import { describe, expect, it } from "vitest";
import type { SharedItem } from "@/lib/vault/sharing";
import {
  applyShare,
  changedShareFields,
  classifyShare,
  isSelectedByDefault,
  shareContentHash,
} from "@/lib/vaultShareImport";
import type { VaultItem, VaultTag } from "@/lib/vaultRepository";

const SENDER = "sender-1";

const shared = (overrides: Partial<SharedItem> = {}): SharedItem => ({
  kind: "login",
  name: "Streaming",
  username: "me@example.com",
  password: "pw",
  color: "#426f5b",
  tagNames: [],
  sourceId: "src-1",
  ...overrides,
});

const existingItem = (overrides: Partial<VaultItem> = {}): VaultItem => ({
  id: "existing-1",
  kind: "login",
  name: "streaming ",
  username: "ME@example.com",
  password: "old",
  tags: [],
  favorite: true,
  color: "#000",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

async function received(entry: SharedItem, overrides: Partial<VaultItem> = {}) {
  const { items } = await applyShare({
    selections: [{ item: entry }],
    sharedTags: [],
    existingTags: [],
    senderId: SENDER,
  });
  return { ...items[0], ...overrides };
}

describe("Importing a received share", () => {
  it("adds new items with fresh ids and provenance, and never marks them favourite", async () => {
    const { items, added, updated } = await applyShare({
      selections: [{ item: shared() }, { item: shared({ name: "Bank", sourceId: "src-2" }) }],
      sharedTags: [],
      existingTags: [],
      senderId: SENDER,
    });
    expect(added).toBe(2);
    expect(updated).toBe(0);
    expect(new Set(items.map((item) => item.id)).size).toBe(2);
    expect(items.every((item) => item.favorite === false && !item.deletedAt)).toBe(true);
    expect(items[0].sharedFrom).toMatchObject({ senderId: SENDER, sourceItemId: "src-1" });
    expect(items[0].sharedFrom?.syncedHash).toBe(await shareContentHash(items[0]));
  });

  it("keeps the tags: reuses them by name and creates only the missing ones", async () => {
    const existing: VaultTag[] = [{ id: "t-family", name: "Family", color: "#111" }];
    const { items, newTags } = await applyShare({
      selections: [
        { item: shared({ tagNames: ["family", "Travel"] }) },
        { item: shared({ name: "Other", tagNames: ["Travel"], sourceId: "s2" }) },
      ],
      sharedTags: [{ name: "Travel", color: "#8e67cf" }],
      existingTags: existing,
      senderId: SENDER,
    });
    expect(newTags).toEqual([expect.objectContaining({ name: "Travel", color: "#8e67cf" })]);
    const travel = newTags[0].id;
    expect([...items[0].tags].sort()).toEqual(["t-family", travel].sort());
    expect(items[1].tags).toEqual([travel]);
  });
});

describe("Classifying a share against the recipient's vault", () => {
  it("treats an item with no match as new", async () => {
    expect(await classifyShare([shared()], [], SENDER)).toEqual([{ status: "new" }]);
  });

  it("matches by title and username, ignoring case and spacing, when there is no history", async () => {
    const [result] = await classifyShare([shared()], [existingItem()], SENDER);
    expect(result).toMatchObject({ status: "update", edit: "unknown" });
    expect(isSelectedByDefault(result)).toBe(false);
  });

  it("ignores deleted items", async () => {
    const [result] = await classifyShare(
      [shared()],
      [existingItem({ deletedAt: "2026-02-01" })],
      SENDER
    );
    expect(result.status).toBe("new");
  });

  it("reports identical content as unchanged", async () => {
    const [result] = await classifyShare(
      [shared({ password: "old" })],
      [existingItem({ name: "Streaming", username: "me@example.com" })],
      SENDER
    );
    expect(result.status).toBe("unchanged");
    expect(isSelectedByDefault(result)).toBe(false);
  });

  it("recognises an updated item through its link and pre-selects it when untouched", async () => {
    const mine = await received(shared({ password: "v1" }));
    const [result] = await classifyShare([shared({ password: "v2" })], [mine], SENDER);
    expect(result).toMatchObject({ status: "update", edit: "untouched", changes: ["password"] });
    expect(isSelectedByDefault(result)).toBe(true);
  });

  it("still finds the item after the recipient renamed it", async () => {
    const mine = await received(shared({ password: "v1" }), { name: "My streaming" });
    const [result] = await classifyShare([shared({ password: "v2" })], [mine], SENDER);
    expect(result.status).toBe("update");
  });

  it("flags a hand-edited password and leaves it unselected", async () => {
    const mine = await received(shared({ password: "v1" }), { password: "i-changed-this" });
    const [result] = await classifyShare([shared({ password: "v2" })], [mine], SENDER);
    expect(result).toMatchObject({ status: "update", edit: "edited" });
    expect(isSelectedByDefault(result)).toBe(false);
  });

  it("does not count personal changes like favourite, colour or tags as edits", async () => {
    const mine = await received(shared({ password: "v1" }), {
      favorite: true,
      color: "#123456",
      tags: ["mine"],
    });
    const [result] = await classifyShare([shared({ password: "v2" })], [mine], SENDER);
    expect(result).toMatchObject({ status: "update", edit: "untouched" });
  });

  it("does not link items from a different sender", async () => {
    const mine = await received(shared({ name: "Other thing", username: "x" }));
    const [result] = await classifyShare(
      [shared({ name: "Different", username: "y" })],
      [mine],
      "someone-else"
    );
    expect(result.status).toBe("new");
  });

  it("names the changed fields without exposing values", () => {
    expect(
      changedShareFields(
        { kind: "login", name: "A", password: "1", customFields: { a: "1" } },
        { kind: "login", name: "A", password: "2", customFields: { a: "2" } }
      )
    ).toEqual(["password", "extra fields"]);
  });
});

describe("Updating an existing item from a share", () => {
  it("overwrites the content, keeps id, favourite, colour and created date, and adds tags", async () => {
    const mine = existingItem({
      tags: ["t-mine"],
      barcodeEnabled: true,
      barcodeFormat: "QR",
      barcodeField: "title",
    });
    const { items, added, updated } = await applyShare({
      selections: [
        { item: shared({ password: "new-pw", note: "n", tagNames: ["Family"], barcodeEnabled: false }), existing: mine },
      ],
      sharedTags: [],
      existingTags: [{ id: "t-mine", name: "Mine", color: "#1" }],
      senderId: SENDER,
      now: new Date("2026-03-01T00:00:00.000Z"),
    });
    expect(added).toBe(0);
    expect(updated).toBe(1);
    const [item] = items;
    expect(item).toMatchObject({
      id: "existing-1",
      password: "new-pw",
      note: "n",
      favorite: true,
      color: "#000",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
      barcodeEnabled: true,
      barcodeFormat: "QR",
      barcodeField: "title",
    });
    expect(item.tags).toContain("t-mine");
    expect(item.tags).toHaveLength(2);
    expect(item.sharedFrom?.syncedHash).toBe(await shareContentHash(item));
  });

  it("after an update, the same share is no longer an update", async () => {
    const entry = shared({ password: "v2" });
    const { items } = await applyShare({
      selections: [{ item: entry, existing: existingItem() }],
      sharedTags: [],
      existingTags: [],
      senderId: SENDER,
    });
    const [result] = await classifyShare([entry], items, SENDER);
    expect(result.status).toBe("unchanged");
  });
});
