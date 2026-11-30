import {
  AES_GCM_KEY_BYTES,
  VaultCryptoError,
  decryptBytes,
  encryptBytes,
} from "@/lib/vault/crypto";
import {
  bytesToHex,
  concatBytes,
  domainAad,
  utf8Decode,
  utf8Encode,
  zeroize,
} from "@/lib/vault/encoding";
import type { VaultItem } from "@/lib/vaultRepository";

/**
 * End-to-end encrypted sharing between two Otto users.
 *
 * Each user has a long-lived ECDH P-256 keypair. The public key is published in
 * the directory; the private key is stored encrypted under the user's vault
 * key, so only an unlocked vault can use it.
 *
 * A share is encrypted with an authenticated ephemeral-static Diffie-Hellman
 * construction (the same idea as HPKE "auth" mode):
 *   ikm = ECDH(ephemeral, recipient) || ECDH(senderStatic, recipient)
 *   key = HKDF-SHA256(ikm, salt = ephPub || senderPub || recipientPub, info = context)
 * The first term gives forward secrecy for the sender's long-term key, and the
 * second binds the message to the sender's key, so the server cannot forge a
 * share that appears to come from someone else.
 */
export const SHARE_PAYLOAD_VERSION = 1;
export const SHARE_PUBLIC_KEY_BYTES = 65;
export const SHARE_MESSAGE_MAX_LENGTH = 280;
export const SHARE_MAX_ITEMS = 200;

const CURVE = { name: "ECDH", namedCurve: "P-256" } as const;

export type ShareKeyPair = {
  publicKey: Uint8Array;
  /** PKCS#8 private key. Keep in memory only, or wrapped by the vault key. */
  privateKey: Uint8Array;
};

/** An item as it travels in a share: no ids, deletion state or timestamps. */
export type SharedItem = Pick<
  VaultItem,
  | "kind"
  | "name"
  | "username"
  | "password"
  | "website"
  | "note"
  | "customFields"
  | "barcodeEnabled"
  | "barcodeFormat"
  | "barcodeField"
  | "color"
> & {
  tagNames: string[];
  /**
   * The sender's id for this item. Lets a later share of the same item be
   * recognised as an update. Absent in shares made by older versions.
   */
  sourceId?: string;
};

export type SharedTag = { name: string; color: string };

export type SharePayload = {
  version: typeof SHARE_PAYLOAD_VERSION;
  message?: string;
  items: SharedItem[];
  tags: SharedTag[];
};

export type ShareContext = {
  shareId: string;
  senderId: string;
  recipientId: string;
};

function buffer(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(bytes);
}

function shareAad(context: ShareContext): Uint8Array {
  return domainAad(
    "otto-vault:v1:share",
    context.shareId,
    context.senderId,
    context.recipientId
  );
}

export function shareKeyAad(userId: string): Uint8Array {
  return domainAad("otto-vault:v1:share-private-key", userId);
}

export async function generateShareKeyPair(): Promise<ShareKeyPair> {
  const pair = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]);
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const privateKey = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  return { publicKey, privateKey };
}

function assertPublicKey(publicKey: Uint8Array): void {
  if (publicKey.length !== SHARE_PUBLIC_KEY_BYTES || publicKey[0] !== 0x04) {
    throw new VaultCryptoError("INVALID_KEY", "Invalid sharing public key");
  }
}

function importPublicKey(publicKey: Uint8Array): Promise<CryptoKey> {
  assertPublicKey(publicKey);
  return crypto.subtle.importKey("raw", buffer(publicKey), CURVE, false, []);
}

function importPrivateKey(privateKey: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("pkcs8", buffer(privateKey), CURVE, false, ["deriveBits"]);
}

async function dh(privateKey: CryptoKey, publicKey: CryptoKey): Promise<Uint8Array> {
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: publicKey }, privateKey, 256)
  );
}

async function deriveShareKey(
  dhEphemeral: Uint8Array,
  dhStatic: Uint8Array,
  ephemeralPublic: Uint8Array,
  senderPublic: Uint8Array,
  recipientPublic: Uint8Array,
  context: ShareContext
): Promise<Uint8Array> {
  const ikm = concatBytes(dhEphemeral, dhStatic);
  try {
    const material = await crypto.subtle.importKey("raw", buffer(ikm), "HKDF", false, [
      "deriveBits",
    ]);
    const bits = await crypto.subtle.deriveBits(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt: buffer(concatBytes(ephemeralPublic, senderPublic, recipientPublic)),
        info: buffer(shareAad(context)),
      },
      material,
      AES_GCM_KEY_BYTES * 8
    );
    return new Uint8Array(bits);
  } finally {
    zeroize(ikm);
    zeroize(dhEphemeral);
    zeroize(dhStatic);
  }
}

export type EncryptedShare = {
  ephemeralPublicKey: Uint8Array;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
};

export function validateSharePayload(payload: SharePayload): void {
  if (!payload.items.length) {
    throw new VaultCryptoError("INVALID_SHARE", "Select at least one item to share");
  }
  if (payload.items.length > SHARE_MAX_ITEMS) {
    throw new VaultCryptoError(
      "INVALID_SHARE",
      `You can share up to ${SHARE_MAX_ITEMS} items at a time`
    );
  }
  if ((payload.message ?? "").length > SHARE_MESSAGE_MAX_LENGTH) {
    throw new VaultCryptoError(
      "INVALID_SHARE",
      `The message can be up to ${SHARE_MESSAGE_MAX_LENGTH} characters`
    );
  }
}

export async function encryptShare(input: {
  context: ShareContext;
  senderKeys: ShareKeyPair;
  recipientPublicKey: Uint8Array;
  payload: SharePayload;
}): Promise<EncryptedShare> {
  validateSharePayload(input.payload);
  const recipientKey = await importPublicKey(input.recipientPublicKey);
  const senderStatic = await importPrivateKey(input.senderKeys.privateKey);
  const ephemeral = await crypto.subtle.generateKey(CURVE, true, ["deriveBits"]);
  const ephemeralPublic = new Uint8Array(
    await crypto.subtle.exportKey("raw", ephemeral.publicKey)
  );

  const key = await deriveShareKey(
    await dh(ephemeral.privateKey, recipientKey),
    await dh(senderStatic, recipientKey),
    ephemeralPublic,
    input.senderKeys.publicKey,
    input.recipientPublicKey,
    input.context
  );
  const plaintext = utf8Encode(JSON.stringify(input.payload));
  try {
    const { ciphertext, nonce } = await encryptBytes(key, plaintext, shareAad(input.context));
    return { ephemeralPublicKey: ephemeralPublic, nonce, ciphertext };
  } finally {
    zeroize(key);
    zeroize(plaintext);
  }
}

export async function decryptShare(input: {
  context: ShareContext;
  recipientKeys: ShareKeyPair;
  senderPublicKey: Uint8Array;
  encrypted: EncryptedShare;
}): Promise<SharePayload> {
  const ephemeralKey = await importPublicKey(input.encrypted.ephemeralPublicKey);
  const senderKey = await importPublicKey(input.senderPublicKey);
  const recipientPrivate = await importPrivateKey(input.recipientKeys.privateKey);

  const key = await deriveShareKey(
    await dh(recipientPrivate, ephemeralKey),
    await dh(recipientPrivate, senderKey),
    input.encrypted.ephemeralPublicKey,
    input.senderPublicKey,
    input.recipientKeys.publicKey,
    input.context
  );
  let plaintext: Uint8Array | undefined;
  try {
    plaintext = await decryptBytes(
      key,
      input.encrypted.ciphertext,
      input.encrypted.nonce,
      shareAad(input.context)
    );
    const payload = JSON.parse(utf8Decode(plaintext)) as SharePayload;
    if (payload.version !== SHARE_PAYLOAD_VERSION || !Array.isArray(payload.items)) {
      throw new Error("Unsupported share format");
    }
    return {
      version: SHARE_PAYLOAD_VERSION,
      message: typeof payload.message === "string" ? payload.message : undefined,
      items: payload.items,
      tags: Array.isArray(payload.tags) ? payload.tags : [],
    };
  } catch {
    throw new VaultCryptoError(
      "DECRYPT_FAILED",
      "This share could not be opened. It may be damaged or not meant for you."
    );
  } finally {
    zeroize(key);
    if (plaintext) zeroize(plaintext);
  }
}

/** Wraps a private key under the vault key for storage. */
export async function wrapShareSecretKey(
  vaultKey: Uint8Array,
  userId: string,
  privateKey: Uint8Array
): Promise<{ ciphertext: Uint8Array; nonce: Uint8Array }> {
  return encryptBytes(vaultKey, privateKey, shareKeyAad(userId));
}

export async function unwrapShareSecretKey(
  vaultKey: Uint8Array,
  userId: string,
  ciphertext: Uint8Array,
  nonce: Uint8Array
): Promise<Uint8Array> {
  return decryptBytes(vaultKey, ciphertext, nonce, shareKeyAad(userId));
}

/**
 * Short, human-comparable fingerprint of a public key, for verifying a contact
 * over another channel (for example a phone call).
 */
export async function shareKeyFingerprint(publicKey: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer(publicKey)));
  const hex = bytesToHex(digest.slice(0, 12)).toUpperCase();
  return hex.match(/.{1,4}/g)!.join(" ");
}

/** Builds the shared representation of selected items, keeping tags by name. */
export function buildSharePayload(
  items: VaultItem[],
  tagsById: Map<string, { name: string; color: string }>,
  message?: string
): SharePayload {
  const usedTags = new Map<string, SharedTag>();
  const sharedItems = items.map<SharedItem>((item) => {
    const tagNames: string[] = [];
    for (const tagId of item.tags) {
      const tag = tagsById.get(tagId);
      if (!tag) continue;
      tagNames.push(tag.name);
      usedTags.set(tag.name.toLowerCase(), { name: tag.name, color: tag.color });
    }
    return {
      kind: item.kind,
      name: item.name,
      username: item.username,
      password: item.password,
      website: item.website,
      note: item.note,
      customFields: item.customFields,
      barcodeEnabled: item.barcodeEnabled,
      barcodeFormat: item.barcodeFormat,
      barcodeField: item.barcodeField,
      color: item.color,
      tagNames,
      sourceId: item.id,
    };
  });
  const trimmed = message?.trim();
  return {
    version: SHARE_PAYLOAD_VERSION,
    ...(trimmed ? { message: trimmed } : {}),
    items: sharedItems,
    tags: [...usedTags.values()],
  };
}
