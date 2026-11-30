import { describe, expect, it } from "vitest";
import { VaultCryptoError } from "@/lib/vault/crypto";
import {
  buildSharePayload,
  decryptShare,
  encryptShare,
  generateShareKeyPair,
  shareKeyFingerprint,
  unwrapShareSecretKey,
  wrapShareSecretKey,
  type ShareContext,
} from "@/lib/vault/sharing";
import type { VaultItem } from "@/lib/vaultRepository";

const CONTEXT: ShareContext = {
  shareId: "0d6c1c6e-7b6e-4b36-a8c5-9a0d2b9f4a11",
  senderId: "4b8396b9-b79b-49be-9ad3-a431b487a109",
  recipientId: "c1b7c5aa-5e57-4a77-9d0b-3f6fd8f3a2d0",
};

function item(overrides: Partial<VaultItem> = {}): VaultItem {
  return {
    id: crypto.randomUUID(),
    kind: "login",
    name: "Streaming",
    username: "me@example.com",
    password: "s3cret-value",
    tags: ["tag-1"],
    favorite: true,
    color: "#426f5b",
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

async function setup() {
  const sender = await generateShareKeyPair();
  const recipient = await generateShareKeyPair();
  const payload = buildSharePayload(
    [item()],
    new Map([["tag-1", { name: "Family", color: "#8e67cf" }]]),
    "  Here are the logins you asked for  "
  );
  return { sender, recipient, payload };
}

describe("Vault sharing cryptography", () => {
  it("delivers a share only the recipient can open, and hides the plaintext", async () => {
    const { sender, recipient, payload } = await setup();
    const encrypted = await encryptShare({
      context: CONTEXT,
      senderKeys: sender,
      recipientPublicKey: recipient.publicKey,
      payload,
    });
    expect(new TextDecoder().decode(encrypted.ciphertext)).not.toContain("s3cret-value");

    const opened = await decryptShare({
      context: CONTEXT,
      recipientKeys: recipient,
      senderPublicKey: sender.publicKey,
      encrypted,
    });
    expect(opened.message).toBe("Here are the logins you asked for");
    expect(opened.items[0]).toMatchObject({
      name: "Streaming",
      password: "s3cret-value",
      tagNames: ["Family"],
    });
    expect(opened.tags).toEqual([{ name: "Family", color: "#8e67cf" }]);
    expect(opened.items[0]).not.toHaveProperty("id");
  });

  it("rejects the wrong recipient, a forged sender and a swapped context", async () => {
    const { sender, recipient, payload } = await setup();
    const stranger = await generateShareKeyPair();
    const encrypted = await encryptShare({
      context: CONTEXT,
      senderKeys: sender,
      recipientPublicKey: recipient.publicKey,
      payload,
    });
    const base = { context: CONTEXT, recipientKeys: recipient, senderPublicKey: sender.publicKey, encrypted };

    await expect(decryptShare({ ...base, recipientKeys: stranger })).rejects.toThrow(
      VaultCryptoError
    );
    // Claiming the share came from someone else fails authentication.
    await expect(
      decryptShare({ ...base, senderPublicKey: stranger.publicKey })
    ).rejects.toThrow(VaultCryptoError);
    // The same bytes cannot be replayed as a different share or recipient.
    await expect(
      decryptShare({ ...base, context: { ...CONTEXT, shareId: crypto.randomUUID() } })
    ).rejects.toThrow(VaultCryptoError);
    await expect(
      decryptShare({ ...base, context: { ...CONTEXT, senderId: crypto.randomUUID() } })
    ).rejects.toThrow(VaultCryptoError);
  });

  it("detects tampering with the ciphertext", async () => {
    const { sender, recipient, payload } = await setup();
    const encrypted = await encryptShare({
      context: CONTEXT,
      senderKeys: sender,
      recipientPublicKey: recipient.publicKey,
      payload,
    });
    const tampered = new Uint8Array(encrypted.ciphertext);
    tampered[0] ^= 1;
    await expect(
      decryptShare({
        context: CONTEXT,
        recipientKeys: recipient,
        senderPublicKey: sender.publicKey,
        encrypted: { ...encrypted, ciphertext: tampered },
      })
    ).rejects.toThrow(VaultCryptoError);
  });

  it("uses a fresh ephemeral key and nonce for every share", async () => {
    const { sender, recipient, payload } = await setup();
    const input = {
      context: CONTEXT,
      senderKeys: sender,
      recipientPublicKey: recipient.publicKey,
      payload,
    };
    const a = await encryptShare(input);
    const b = await encryptShare(input);
    expect(a.ephemeralPublicKey).not.toEqual(b.ephemeralPublicKey);
    expect(a.nonce).not.toEqual(b.nonce);
  });

  it("validates the payload before encrypting", async () => {
    const { sender, recipient } = await setup();
    const base = { context: CONTEXT, senderKeys: sender, recipientPublicKey: recipient.publicKey };
    await expect(
      encryptShare({ ...base, payload: buildSharePayload([], new Map()) })
    ).rejects.toThrow(/at least one item/);
    await expect(
      encryptShare({
        ...base,
        payload: buildSharePayload([item()], new Map(), "x".repeat(281)),
      })
    ).rejects.toThrow(/280 characters/);
  });

  it("wraps the private key under the vault key, bound to the user", async () => {
    const vaultKey = crypto.getRandomValues(new Uint8Array(32));
    const pair = await generateShareKeyPair();
    const wrapped = await wrapShareSecretKey(vaultKey, CONTEXT.senderId, pair.privateKey);
    await expect(
      unwrapShareSecretKey(vaultKey, CONTEXT.senderId, wrapped.ciphertext, wrapped.nonce)
    ).resolves.toEqual(pair.privateKey);
    await expect(
      unwrapShareSecretKey(vaultKey, CONTEXT.recipientId, wrapped.ciphertext, wrapped.nonce)
    ).rejects.toThrow(VaultCryptoError);
  });

  it("produces a stable, readable fingerprint per key", async () => {
    const a = await generateShareKeyPair();
    const b = await generateShareKeyPair();
    const fingerprint = await shareKeyFingerprint(a.publicKey);
    expect(fingerprint).toMatch(/^([0-9A-F]{4} ){5}[0-9A-F]{4}$/);
    expect(await shareKeyFingerprint(a.publicKey)).toBe(fingerprint);
    expect(await shareKeyFingerprint(b.publicKey)).not.toBe(fingerprint);
  });
});
