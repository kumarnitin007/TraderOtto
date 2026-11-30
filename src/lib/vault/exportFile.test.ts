import { describe, expect, it } from "vitest";
import {
  decryptVaultExport,
  encryptVaultExport,
  isEncryptedVaultExport,
} from "@/lib/vault/exportFile";

const FAST_KDF = { memoryKiB: 16_384, iterations: 1, parallelism: 1 };
const PASSWORD = "correct horse battery staple";
const CSV = "name,username,password\nBank,me@example.com,s3cret-value\n";

describe("Password-protected vault export", () => {
  it("round-trips and never contains the plaintext", async () => {
    const file = await encryptVaultExport(CSV, PASSWORD, FAST_KDF);
    expect(file).not.toContain("s3cret-value");
    expect(file).not.toContain("me@example.com");
    expect(isEncryptedVaultExport(file)).toBe(true);
    await expect(decryptVaultExport(file, PASSWORD)).resolves.toBe(CSV);
  });

  it("uses a fresh salt and nonce for every export", async () => {
    const a = JSON.parse(await encryptVaultExport(CSV, PASSWORD, FAST_KDF));
    const b = JSON.parse(await encryptVaultExport(CSV, PASSWORD, FAST_KDF));
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.nonce).not.toBe(b.nonce);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it("rejects a wrong password and tampered ciphertext", async () => {
    const file = await encryptVaultExport(CSV, PASSWORD, FAST_KDF);
    await expect(decryptVaultExport(file, "not the password")).rejects.toThrow(
      /could not decrypt/i
    );
    const parsed = JSON.parse(file);
    const bytes = atob(parsed.ciphertext).split("");
    bytes[0] = String.fromCharCode(bytes[0].charCodeAt(0) ^ 1);
    parsed.ciphertext = btoa(bytes.join(""));
    await expect(decryptVaultExport(JSON.stringify(parsed), PASSWORD)).rejects.toThrow(
      /could not decrypt/i
    );
  });

  it("does not mistake a plain CSV for a protected export", () => {
    expect(isEncryptedVaultExport(CSV)).toBe(false);
    expect(isEncryptedVaultExport("")).toBe(false);
  });
});
