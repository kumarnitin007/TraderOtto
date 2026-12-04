import {
  DEFAULT_ARGON2_PARAMS,
  KDF_SALT_BYTES,
  VaultCryptoError,
  decryptBytes,
  deriveKekFromPassword,
  encryptBytes,
  type Argon2Params,
} from "@/lib/vault/crypto";
import { saveBlob } from "@/lib/saveFile";
import {
  base64Decode,
  base64Encode,
  domainAad,
  randomBytes,
  utf8Decode,
  utf8Encode,
  zeroize,
} from "@/lib/vault/encoding";

/**
 * Password-protected vault export.
 *
 * The CSV is encrypted with AES-256-GCM under a key derived from the vault's
 * master password with Argon2id and a fresh random salt. The file is
 * self-describing, so it can be decrypted on any device with only the master
 * password. It does not depend on the server or on the vault key.
 */
export const ENCRYPTED_EXPORT_FORMAT = "otto-vault-export";
export const ENCRYPTED_EXPORT_VERSION = 1;
export const ENCRYPTED_EXPORT_EXTENSION = "ottovault";

const EXPORT_AAD = domainAad("otto-vault:v1:export");

export type EncryptedVaultExport = {
  format: typeof ENCRYPTED_EXPORT_FORMAT;
  version: typeof ENCRYPTED_EXPORT_VERSION;
  kdf: { algorithm: "argon2id"; salt: string; params: Argon2Params };
  cipher: "aes-256-gcm";
  nonce: string;
  ciphertext: string;
};

function parseEnvelope(text: string): EncryptedVaultExport | null {
  try {
    const value = JSON.parse(text.replace(/^\uFEFF/, "")) as Partial<EncryptedVaultExport>;
    if (
      value?.format === ENCRYPTED_EXPORT_FORMAT &&
      typeof value.version === "number" &&
      value.kdf?.algorithm === "argon2id" &&
      typeof value.kdf.salt === "string" &&
      typeof value.nonce === "string" &&
      typeof value.ciphertext === "string"
    ) {
      return value as EncryptedVaultExport;
    }
  } catch {
    // Not JSON, so it is a plain CSV.
  }
  return null;
}

/** True when the file text is an Otto password-protected export. */
export function isEncryptedVaultExport(text: string): boolean {
  return parseEnvelope(text) !== null;
}

export async function encryptVaultExport(
  csv: string,
  masterPassword: string,
  params: Argon2Params = DEFAULT_ARGON2_PARAMS
): Promise<string> {
  const salt = randomBytes(KDF_SALT_BYTES);
  const key = await deriveKekFromPassword(masterPassword, salt, params);
  const plaintext = utf8Encode(csv);
  try {
    const { ciphertext, nonce } = await encryptBytes(key, plaintext, EXPORT_AAD);
    const envelope: EncryptedVaultExport = {
      format: ENCRYPTED_EXPORT_FORMAT,
      version: ENCRYPTED_EXPORT_VERSION,
      kdf: { algorithm: "argon2id", salt: base64Encode(salt), params },
      cipher: "aes-256-gcm",
      nonce: base64Encode(nonce),
      ciphertext: base64Encode(ciphertext),
    };
    return JSON.stringify(envelope);
  } finally {
    zeroize(key);
    zeroize(plaintext);
  }
}

export async function decryptVaultExport(
  fileText: string,
  masterPassword: string
): Promise<string> {
  const envelope = parseEnvelope(fileText);
  if (!envelope) {
    throw new VaultCryptoError("INVALID_EXPORT", "This is not an Otto Vault export.");
  }
  if (envelope.version !== ENCRYPTED_EXPORT_VERSION) {
    throw new VaultCryptoError(
      "UNSUPPORTED_EXPORT",
      "This export was created by a newer version of Otto."
    );
  }
  let key: Uint8Array | undefined;
  let plaintext: Uint8Array | undefined;
  try {
    key = await deriveKekFromPassword(
      masterPassword,
      base64Decode(envelope.kdf.salt),
      envelope.kdf.params
    );
    plaintext = await decryptBytes(
      key,
      base64Decode(envelope.ciphertext),
      base64Decode(envelope.nonce),
      EXPORT_AAD
    );
    return utf8Decode(plaintext);
  } catch {
    throw new VaultCryptoError(
      "DECRYPT_FAILED",
      "Could not decrypt. Check the master password used when the file was exported."
    );
  } finally {
    if (key) zeroize(key);
    if (plaintext) zeroize(plaintext);
  }
}

/** The encrypted envelope as a file. */
export function encryptedVaultExportBlob(contents: string): Blob {
  return new Blob([contents], { type: "application/json;charset=utf-8" });
}

export function downloadEncryptedVaultExport(filename: string, contents: string): void {
  saveBlob(filename, encryptedVaultExportBlob(contents));
}
