import type { SupabaseClient } from "@supabase/supabase-js";
import { byteaFromDb, byteaToDb, zeroize } from "@/lib/vault/encoding";
import {
  buildSharePayload,
  decryptShare,
  encryptShare,
  generateShareKeyPair,
  unwrapShareSecretKey,
  wrapShareSecretKey,
  type ShareKeyPair,
  type SharePayload,
} from "@/lib/vault/sharing";
import type { VaultItem, VaultTag } from "@/lib/vaultRepository";

export type ShareUser = {
  userId: string;
  displayName: string;
  email: string;
  publicKey: Uint8Array;
  discoverable: boolean;
};

export type IncomingShare = {
  id: string;
  senderId: string;
  /** Null if the sender's directory entry is no longer visible. */
  sender: ShareUser | null;
  senderPublicKey: Uint8Array;
  itemCount: number;
  createdAt: string;
  expiresAt: string;
};

export type SentShareStatus = "pending" | "accepted" | "declined" | "revoked" | "expired";

export type SentShare = {
  id: string;
  recipientId: string;
  recipient: ShareUser | null;
  itemCount: number;
  status: SentShareStatus;
  createdAt: string;
  respondedAt?: string;
};

export interface VaultSharing {
  getProfile(): Promise<ShareUser | null>;
  enable(displayName: string, discoverable: boolean): Promise<ShareUser>;
  updateProfile(patch: { displayName?: string; discoverable?: boolean }): Promise<ShareUser>;
  /** Everyone who opted in to being found, except you. */
  listRecipients(): Promise<ShareUser[]>;
  /** Looks up specific users, for example favorites. Hidden users are omitted. */
  getUsers(ids: string[]): Promise<ShareUser[]>;
  send(input: {
    recipient: ShareUser;
    items: VaultItem[];
    tags: VaultTag[];
    message?: string;
  }): Promise<void>;
  countPending(): Promise<number>;
  listIncoming(): Promise<IncomingShare[]>;
  listSent(): Promise<SentShare[]>;
  /** Decrypts a share on this device so it can be previewed. */
  open(share: IncomingShare): Promise<SharePayload>;
  respond(shareId: string, response: "accepted" | "declined"): Promise<void>;
  revoke(shareId: string): Promise<void>;
  /** Removes a finished share (receipt) from your list. */
  remove(shareId: string): Promise<void>;
  /** Wipes cached key material. Call when the vault locks. */
  destroy(): void;
}

type DirectoryRow = {
  user_id: string;
  display_name: string;
  email: string;
  public_key: unknown;
  discoverable: boolean;
};

type KeyRow = {
  public_key: unknown;
  private_key_ciphertext: unknown;
  private_key_nonce: unknown;
};

type ShareListRow = {
  id: string;
  sender_id: string;
  sender_public_key: unknown;
  item_count: number;
  created_at: string;
  expires_at: string;
};

type SentRow = {
  id: string;
  recipient_id: string;
  item_count: number;
  status: SentShareStatus;
  created_at: string;
  responded_at: string | null;
};

const DIRECTORY_COLUMNS = "user_id, display_name, email, public_key, discoverable";

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

function mapUser(row: DirectoryRow): ShareUser {
  return {
    userId: row.user_id,
    displayName: row.display_name,
    email: row.email,
    publicKey: byteaFromDb(row.public_key),
    discoverable: row.discoverable,
  };
}

function friendlyError(message: string): string {
  if (/ov_directory|ov_shares|ov_user_keys|relation|schema cache|could not find/i.test(message)) {
    return "Sharing tables are not installed in Supabase. Run Design/supabase/vault-sharing.sql, then retry.";
  }
  if (/row-level security|violates/i.test(message)) {
    return "This user is not accepting shares, or has not turned on sharing.";
  }
  if (/too many pending/i.test(message)) {
    return "You already have several unanswered shares waiting for this person.";
  }
  return message || "Sharing is unavailable.";
}

function wrap<T>(task: () => Promise<T>): Promise<T> {
  return task().catch((cause) => {
    throw new Error(friendlyError(cause instanceof Error ? cause.message : ""));
  });
}

/** Creates the sharing service for an unlocked vault. */
export function createVaultSharing(
  supabase: SupabaseClient,
  user: { id: string; email: string },
  session: { vaultKey: Uint8Array }
): VaultSharing {
  const userId = user.id;
  let keysCache: ShareKeyPair | null | undefined;

  async function loadKeys(): Promise<ShareKeyPair | null> {
    if (keysCache !== undefined) return keysCache;
    const { data, error } = await supabase
      .from("ov_user_keys")
      .select("public_key, private_key_ciphertext, private_key_nonce")
      .eq("user_id", userId)
      .maybeSingle();
    fail(error);
    if (!data) {
      keysCache = null;
      return null;
    }
    const row = data as KeyRow;
    const privateKey = await unwrapShareSecretKey(
      session.vaultKey,
      userId,
      byteaFromDb(row.private_key_ciphertext),
      byteaFromDb(row.private_key_nonce)
    );
    keysCache = { publicKey: byteaFromDb(row.public_key), privateKey };
    return keysCache;
  }

  async function requireKeys(): Promise<ShareKeyPair> {
    const keys = await loadKeys();
    if (!keys) throw new Error("Turn on sharing in Vault settings first.");
    return keys;
  }

  async function fetchUsers(ids: string[]): Promise<Map<string, ShareUser>> {
    const map = new Map<string, ShareUser>();
    const unique = [...new Set(ids)];
    for (let i = 0; i < unique.length; i += 100) {
      const { data, error } = await supabase
        .from("ov_directory")
        .select(DIRECTORY_COLUMNS)
        .in("user_id", unique.slice(i, i + 100));
      fail(error);
      for (const row of (data ?? []) as DirectoryRow[]) map.set(row.user_id, mapUser(row));
    }
    return map;
  }

  async function getProfile(): Promise<ShareUser | null> {
    const { data, error } = await supabase
      .from("ov_directory")
      .select(DIRECTORY_COLUMNS)
      .eq("user_id", userId)
      .maybeSingle();
    fail(error);
    return data ? mapUser(data as DirectoryRow) : null;
  }

  async function saveProfile(
    displayName: string,
    discoverable: boolean,
    publicKey: Uint8Array
  ): Promise<ShareUser> {
    const name = displayName.trim();
    if (!name) throw new Error("Enter a name others will recognize.");
    const { data, error } = await supabase
      .from("ov_directory")
      .upsert({
        user_id: userId,
        display_name: name.slice(0, 80),
        email: user.email,
        public_key: byteaToDb(publicKey),
        discoverable,
      })
      .select(DIRECTORY_COLUMNS)
      .single();
    fail(error);
    return mapUser(data as DirectoryRow);
  }

  return {
    getProfile: () => wrap(getProfile),

    enable: (displayName, discoverable) =>
      wrap(async () => {
        let keys = await loadKeys();
        if (!keys) {
          const pair = await generateShareKeyPair();
          const wrapped = await wrapShareSecretKey(session.vaultKey, userId, pair.privateKey);
          const { error } = await supabase.from("ov_user_keys").insert({
            user_id: userId,
            public_key: byteaToDb(pair.publicKey),
            private_key_ciphertext: byteaToDb(wrapped.ciphertext),
            private_key_nonce: byteaToDb(wrapped.nonce),
          });
          fail(error);
          keys = pair;
          keysCache = pair;
        }
        return saveProfile(displayName, discoverable, keys.publicKey);
      }),

    updateProfile: (patch) =>
      wrap(async () => {
        const current = await getProfile();
        const keys = await loadKeys();
        if (!current || !keys) throw new Error("Turn on sharing first.");
        return saveProfile(
          patch.displayName ?? current.displayName,
          patch.discoverable ?? current.discoverable,
          keys.publicKey
        );
      }),

    listRecipients: () =>
      wrap(async () => {
        const { data, error } = await supabase
          .from("ov_directory")
          .select(DIRECTORY_COLUMNS)
          .eq("discoverable", true)
          .neq("user_id", userId)
          .order("display_name", { ascending: true })
          .limit(500);
        fail(error);
        return ((data ?? []) as DirectoryRow[]).map(mapUser);
      }),

    getUsers: (ids) =>
      wrap(async () => {
        const users = await fetchUsers(ids.filter((id) => id !== userId));
        return [...users.values()];
      }),

    send: ({ recipient, items, tags, message }) =>
      wrap(async () => {
        const keys = await requireKeys();
        const profile = await getProfile();
        if (!profile) throw new Error("Turn on sharing in Vault settings first.");
        const tagsById = new Map(tags.map((tag) => [tag.id, tag]));
        const payload = buildSharePayload(items, tagsById, message);
        const shareId = crypto.randomUUID();
        const encrypted = await encryptShare({
          context: { shareId, senderId: userId, recipientId: recipient.userId },
          senderKeys: keys,
          recipientPublicKey: recipient.publicKey,
          payload,
        });
        const { error } = await supabase.from("ov_shares").insert({
          id: shareId,
          sender_id: userId,
          recipient_id: recipient.userId,
          sender_public_key: byteaToDb(keys.publicKey),
          ephemeral_public_key: byteaToDb(encrypted.ephemeralPublicKey),
          ciphertext: byteaToDb(encrypted.ciphertext),
          nonce: byteaToDb(encrypted.nonce),
          item_count: items.length,
        });
        fail(error);
      }),

    countPending: () =>
      wrap(async () => {
        const { count, error } = await supabase
          .from("ov_shares")
          .select("id", { count: "exact", head: true })
          .eq("recipient_id", userId)
          .eq("status", "pending")
          .gt("expires_at", new Date().toISOString());
        fail(error);
        return count ?? 0;
      }),

    listIncoming: () =>
      wrap(async () => {
        const { data, error } = await supabase
          .from("ov_shares")
          .select("id, sender_id, sender_public_key, item_count, created_at, expires_at")
          .eq("recipient_id", userId)
          .eq("status", "pending")
          .order("created_at", { ascending: false });
        fail(error);
        const rows = (data ?? []) as ShareListRow[];
        const now = Date.now();
        const live = rows.filter((row) => Date.parse(row.expires_at) > now);
        // Best effort: wipe shares that expired while unanswered.
        const expired = rows.filter((row) => Date.parse(row.expires_at) <= now);
        await Promise.all(
          expired.map((row) =>
            supabase
              .from("ov_shares")
              .update({ status: "expired", ciphertext: null, nonce: null })
              .eq("id", row.id)
              .then(() => undefined)
          )
        );
        const senders = await fetchUsers(live.map((row) => row.sender_id));
        return live.map<IncomingShare>((row) => ({
          id: row.id,
          senderId: row.sender_id,
          sender: senders.get(row.sender_id) ?? null,
          senderPublicKey: byteaFromDb(row.sender_public_key),
          itemCount: row.item_count,
          createdAt: row.created_at,
          expiresAt: row.expires_at,
        }));
      }),

    listSent: () =>
      wrap(async () => {
        const { data, error } = await supabase
          .from("ov_shares")
          .select("id, recipient_id, item_count, status, created_at, responded_at")
          .eq("sender_id", userId)
          .order("created_at", { ascending: false })
          .limit(100);
        fail(error);
        const rows = (data ?? []) as SentRow[];
        const recipients = await fetchUsers(rows.map((row) => row.recipient_id));
        return rows.map<SentShare>((row) => ({
          id: row.id,
          recipientId: row.recipient_id,
          recipient: recipients.get(row.recipient_id) ?? null,
          itemCount: row.item_count,
          status: row.status,
          createdAt: row.created_at,
          respondedAt: row.responded_at ?? undefined,
        }));
      }),

    open: (share) =>
      wrap(async () => {
        const keys = await requireKeys();
        const { data, error } = await supabase
          .from("ov_shares")
          .select("ephemeral_public_key, ciphertext, nonce, status")
          .eq("id", share.id)
          .eq("recipient_id", userId)
          .maybeSingle();
        fail(error);
        const row = data as
          | {
              ephemeral_public_key: unknown;
              ciphertext: unknown;
              nonce: unknown;
              status: SentShareStatus;
            }
          | null;
        if (!row || row.status !== "pending" || !row.ciphertext || !row.nonce) {
          throw new Error("This share is no longer available.");
        }
        return decryptShare({
          context: { shareId: share.id, senderId: share.senderId, recipientId: userId },
          recipientKeys: keys,
          senderPublicKey: share.senderPublicKey,
          encrypted: {
            ephemeralPublicKey: byteaFromDb(row.ephemeral_public_key),
            ciphertext: byteaFromDb(row.ciphertext),
            nonce: byteaFromDb(row.nonce),
          },
        });
      }),

    respond: (shareId, response) =>
      wrap(async () => {
        const { error } = await supabase
          .from("ov_shares")
          .update({ status: response, ciphertext: null, nonce: null })
          .eq("id", shareId)
          .eq("recipient_id", userId)
          .eq("status", "pending");
        fail(error);
      }),

    revoke: (shareId) =>
      wrap(async () => {
        const { error } = await supabase
          .from("ov_shares")
          .update({ status: "revoked", ciphertext: null, nonce: null })
          .eq("id", shareId)
          .eq("sender_id", userId)
          .eq("status", "pending");
        fail(error);
      }),

    remove: (shareId) =>
      wrap(async () => {
        const { error } = await supabase.from("ov_shares").delete().eq("id", shareId);
        fail(error);
      }),

    destroy() {
      if (keysCache) zeroize(keysCache.privateKey);
      keysCache = undefined;
    },
  };
}