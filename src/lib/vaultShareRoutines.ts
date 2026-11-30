import { decryptJson, encryptJson } from "@/lib/vault/crypto";
import { base64Decode, base64Encode, domainAad } from "@/lib/vault/encoding";
import type { VaultItem } from "@/lib/vaultRepository";

/**
 * A saved "send this again" recipe: the same tags to the same person on a
 * schedule. Which items match is worked out when it is sent, so passwords
 * added to those tags later are included automatically.
 *
 * A routine can only remind you. Sending needs the unlocked vault (the items
 * are encrypted on this device), so nothing can be sent while you are away.
 */
export type ShareRoutine = {
  id: string;
  name: string;
  recipient: { userId: string; displayName: string; email: string };
  /** Fingerprint of the recipient's key when the routine was saved. */
  recipientFingerprint?: string;
  tagIds: string[];
  message?: string;
  intervalDays: number;
  lastSentAt?: string;
  createdAt: string;
};

export const ROUTINE_INTERVAL_OPTIONS = [7, 15, 30, 60, 90] as const;
export const ROUTINE_MAX = 50;

const DAY_MS = 24 * 60 * 60 * 1000;

export type EncryptedRoutines = { ciphertext: string; nonce: string };

function routinesAad(userId: string) {
  return domainAad("otto-vault:v1:share-routines", userId);
}

export async function encryptRoutines(
  vaultKey: Uint8Array,
  userId: string,
  routines: ShareRoutine[]
): Promise<EncryptedRoutines> {
  const sealed = await encryptJson(vaultKey, routines, routinesAad(userId));
  return { ciphertext: base64Encode(sealed.ciphertext), nonce: base64Encode(sealed.nonce) };
}

function isRoutine(value: unknown): value is ShareRoutine {
  if (!value || typeof value !== "object") return false;
  const routine = value as Partial<ShareRoutine>;
  return (
    typeof routine.id === "string" &&
    typeof routine.name === "string" &&
    typeof routine.intervalDays === "number" &&
    Array.isArray(routine.tagIds) &&
    typeof routine.recipient?.userId === "string"
  );
}

/** Returns an empty list when nothing is stored or the stored data cannot be read. */
export async function decryptRoutines(
  vaultKey: Uint8Array,
  userId: string,
  stored: unknown
): Promise<ShareRoutine[]> {
  if (!stored || typeof stored !== "object") return [];
  const blob = stored as Partial<EncryptedRoutines>;
  if (typeof blob.ciphertext !== "string" || typeof blob.nonce !== "string") return [];
  try {
    const value = await decryptJson<unknown>(
      vaultKey,
      base64Decode(blob.ciphertext),
      base64Decode(blob.nonce),
      routinesAad(userId)
    );
    return Array.isArray(value) ? value.filter(isRoutine) : [];
  } catch {
    return [];
  }
}

export type RoutineStatus = {
  /** True once the interval since the last send has passed. */
  due: boolean;
  /** Whole days until it is due; negative when overdue. */
  daysUntilDue: number;
  dueAt: Date;
};

export function routineStatus(routine: ShareRoutine, now = new Date()): RoutineStatus {
  const base = new Date(routine.lastSentAt ?? routine.createdAt).getTime();
  const dueAt = new Date(base + routine.intervalDays * DAY_MS);
  const remaining = dueAt.getTime() - now.getTime();
  return {
    due: remaining <= 0,
    daysUntilDue: remaining <= 0 ? -Math.floor(-remaining / DAY_MS) : Math.ceil(remaining / DAY_MS),
    dueAt,
  };
}

export function dueRoutines(routines: ShareRoutine[], now = new Date()): ShareRoutine[] {
  return routines.filter((routine) => routineStatus(routine, now).due);
}

export function describeRoutineStatus(status: RoutineStatus): string {
  if (!status.due) {
    return status.daysUntilDue === 1 ? "Due tomorrow" : `Due in ${status.daysUntilDue} days`;
  }
  const overdue = -status.daysUntilDue;
  return overdue === 0 ? "Due today" : `Overdue by ${overdue} ${overdue === 1 ? "day" : "days"}`;
}

/** The current items that carry any of the routine's tags, and tags that no longer exist. */
export function resolveRoutineItems(
  routine: ShareRoutine,
  items: VaultItem[],
  existingTagIds: string[]
): { items: VaultItem[]; missingTagIds: string[] } {
  const known = new Set(existingTagIds);
  return {
    items: items.filter(
      (item) => !item.deletedAt && item.tags.some((tag) => routine.tagIds.includes(tag))
    ),
    missingTagIds: routine.tagIds.filter((id) => !known.has(id)),
  };
}

export function markRoutineSent(
  routines: ShareRoutine[],
  id: string,
  now = new Date()
): ShareRoutine[] {
  return routines.map((routine) =>
    routine.id === id ? { ...routine, lastSentAt: now.toISOString() } : routine
  );
}
