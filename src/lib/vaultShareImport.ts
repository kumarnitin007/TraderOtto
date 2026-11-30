import { tagPalette } from "@/lib/vaultItemTypes";
import type { SharedItem, SharedTag } from "@/lib/vault/sharing";
import type { VaultItem, VaultSharedFrom, VaultTag } from "@/lib/vaultRepository";

function normalize(value: string | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function duplicateKey(name: string, username: string | undefined): string {
  return `${normalize(name)}\u001e${normalize(username)}`;
}

/**
 * The part of an item that a share carries and that counts as "its content".
 * Colour, favourite, tags and barcode preferences are personal to each user,
 * so changing them never counts as editing a received item.
 */
type ShareContent = Pick<
  VaultItem,
  "kind" | "name" | "username" | "password" | "website" | "note" | "customFields"
>;

const CONTENT_FIELDS: { key: keyof ShareContent; label: string }[] = [
  { key: "kind", label: "category" },
  { key: "name", label: "title" },
  { key: "username", label: "username or number" },
  { key: "password", label: "password" },
  { key: "website", label: "website" },
  { key: "note", label: "notes" },
  { key: "customFields", label: "extra fields" },
];

function canonicalField(content: ShareContent, key: keyof ShareContent): string {
  if (key === "customFields") {
    const entries = Object.entries(content.customFields ?? {}).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    return JSON.stringify(entries);
  }
  return content[key] ?? "";
}

/** SHA-256 over the item's shared content, used to detect edits since the last sync. */
export async function shareContentHash(content: ShareContent): Promise<string> {
  const canonical = JSON.stringify(CONTENT_FIELDS.map(({ key }) => canonicalField(content, key)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Human-readable names of the fields that differ. Never includes the values. */
export function changedShareFields(current: ShareContent, incoming: ShareContent): string[] {
  return CONTENT_FIELDS.filter(
    ({ key }) => canonicalField(current, key) !== canonicalField(incoming, key)
  ).map(({ label }) => label);
}

/**
 * `untouched`: unchanged since the last share was accepted.
 * `edited`: the recipient changed it by hand since then.
 * `unknown`: matched only by title and username, so there is no record to compare.
 */
export type ShareEditState = "untouched" | "edited" | "unknown";

export type ShareClassification =
  | { status: "new" }
  | { status: "unchanged"; existing: VaultItem }
  | {
      status: "update";
      existing: VaultItem;
      edit: ShareEditState;
      /** What the share would change on the existing item. */
      changes: string[];
    };

/**
 * Decides, for each received item, whether it is new, identical to what the
 * recipient already has, or an update to an existing item. Items are linked
 * to the sender's original through `sharedFrom` once accepted, so later
 * shares of the same item are recognised even if it is renamed.
 */
export async function classifyShare(
  shared: SharedItem[],
  existing: VaultItem[],
  senderId: string
): Promise<ShareClassification[]> {
  const active = existing.filter((item) => !item.deletedAt);
  return Promise.all(
    shared.map(async (entry): Promise<ShareClassification> => {
      const linked = entry.sourceId
        ? active.find(
            (item) =>
              item.sharedFrom?.senderId === senderId &&
              item.sharedFrom.sourceItemId === entry.sourceId
          )
        : undefined;
      const match =
        linked ??
        active.find(
          (item) => duplicateKey(item.name, item.username) === duplicateKey(entry.name, entry.username)
        );
      if (!match) return { status: "new" };

      const changes = changedShareFields(match, entry);
      if (!changes.length) return { status: "unchanged", existing: match };

      let edit: ShareEditState = "unknown";
      if (linked?.sharedFrom) {
        edit =
          (await shareContentHash(linked)) === linked.sharedFrom.syncedHash
            ? "untouched"
            : "edited";
      }
      return { status: "update", existing: match, edit, changes };
    })
  );
}

/** Safe items are pre-selected; anything the recipient may have edited is left for them to decide. */
export function isSelectedByDefault(classification: ShareClassification): boolean {
  if (classification.status === "new") return true;
  return classification.status === "update" && classification.edit === "untouched";
}

export type ShareSelection = {
  item: SharedItem;
  /** Set when this selection updates an existing item instead of adding a new one. */
  existing?: VaultItem;
};

/**
 * Turns the chosen received items into items to save. New items get a fresh id,
 * so a share can only overwrite an item the recipient explicitly chose to
 * update. Tags are matched to the recipient's existing tags by name (missing
 * ones are created), and an update adds tags without removing any.
 */
export async function applyShare({
  selections,
  sharedTags,
  existingTags,
  senderId,
  now = new Date(),
}: {
  selections: ShareSelection[];
  sharedTags: SharedTag[];
  existingTags: VaultTag[];
  senderId: string;
  now?: Date;
}): Promise<{ items: VaultItem[]; newTags: VaultTag[]; added: number; updated: number }> {
  const byName = new Map(existingTags.map((tag) => [normalize(tag.name), tag]));
  const newTags: VaultTag[] = [];
  const colors = new Map(sharedTags.map((tag) => [normalize(tag.name), tag.color]));

  function tagFor(name: string): VaultTag | null {
    const key = normalize(name);
    if (!key) return null;
    const known = byName.get(key);
    if (known) return known;
    const created: VaultTag = {
      id: crypto.randomUUID(),
      name: name.trim(),
      color:
        colors.get(key) ?? tagPalette[(existingTags.length + newTags.length) % tagPalette.length],
    };
    byName.set(key, created);
    newTags.push(created);
    return created;
  }

  const timestamp = now.toISOString();
  let added = 0;
  let updated = 0;
  const items: VaultItem[] = [];

  for (const { item: entry, existing } of selections) {
    const tagIds = new Set(existing?.tags ?? []);
    for (const name of entry.tagNames ?? []) {
      const tag = tagFor(name);
      if (tag) tagIds.add(tag.id);
    }
    const sharedFrom: VaultSharedFrom | undefined = entry.sourceId
      ? {
          senderId,
          sourceItemId: entry.sourceId,
          syncedHash: await shareContentHash(entry),
          receivedAt: timestamp,
        }
      : existing?.sharedFrom;

    if (existing) {
      // Keep the recipient's own barcode preferences if they already set one up.
      const keepBarcode = existing.barcodeEnabled;
      items.push({
        ...existing,
        kind: entry.kind,
        name: entry.name,
        username: entry.username,
        password: entry.password,
        website: entry.website,
        note: entry.note,
        customFields: entry.customFields,
        barcodeEnabled: keepBarcode || entry.barcodeEnabled,
        barcodeFormat: keepBarcode ? existing.barcodeFormat : entry.barcodeFormat,
        barcodeField: keepBarcode ? existing.barcodeField : entry.barcodeField,
        tags: [...tagIds],
        sharedFrom,
        updatedAt: timestamp,
      });
      updated += 1;
    } else {
      items.push({
        id: crypto.randomUUID(),
        kind: entry.kind,
        name: entry.name,
        username: entry.username,
        password: entry.password,
        website: entry.website,
        note: entry.note,
        customFields: entry.customFields,
        barcodeEnabled: entry.barcodeEnabled,
        barcodeFormat: entry.barcodeFormat,
        barcodeField: entry.barcodeField,
        tags: [...tagIds],
        favorite: false,
        color: entry.color,
        sharedFrom,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      added += 1;
    }
  }
  return { items, newTags, added, updated };
}
