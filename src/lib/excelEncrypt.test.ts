import { createDecipheriv, createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import {
  WrongExcelPasswordError,
  decryptXlsx,
  encryptXlsx,
  isEncryptedXlsx,
} from "@/lib/excelEncrypt";
import { csvToXlsx } from "@/lib/vault/xlsxExport";

const CSV = "name,username,password\r\nBank,me@example.com,00123\r\nMail,\"a,b\",s3cret-value\r\n";

const BLOCK = {
  hmacKey: Buffer.from("5fb2ad010cb9e1f6", "hex"),
  hmacValue: Buffer.from("a0677f02b22c8433", "hex"),
  key: Buffer.from("146e0be7abacd0d6", "hex"),
  verifierInput: Buffer.from("fea7d2763b4b9e79", "hex"),
  verifierValue: Buffer.from("d7aa0f6d3061344e", "hex"),
};

const sha = (...parts: Buffer[]) => createHash("sha512").update(Buffer.concat(parts)).digest();
const aes = (key: Buffer, iv: Buffer, data: Buffer) => {
  const decipher = createDecipheriv("aes-256-cbc", key, iv);
  decipher.setAutoPadding(false);
  return Buffer.concat([decipher.update(data), decipher.final()]);
};
const u32 = (n: number) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(n);
  return buffer;
};

/** A separate, spec-following decryptor built on node:crypto, so the test doesn't just echo the encryptor. */
async function decrypt(file: Uint8Array, password: string): Promise<Buffer> {
  const { CFB } = XLSX;
  const container = CFB.read(Buffer.from(file), { type: "buffer" });
  const info = Buffer.from(CFB.find(container, "EncryptionInfo")!.content as Uint8Array);
  const pkg = Buffer.from(CFB.find(container, "EncryptedPackage")!.content as Uint8Array);
  const xml = info.subarray(8).toString("utf8");
  const attr = (tag: string, name: string) =>
    Buffer.from(new RegExp(`<${tag}[^>]*\\s${name}="([^"]+)"`).exec(xml)![1], "base64");
  const keyDataSalt = attr("keyData", "saltValue");
  const salt = attr("p:encryptedKey", "saltValue");

  let hash = sha(salt, Buffer.from(password, "utf16le"));
  for (let i = 0; i < 100_000; i++) hash = sha(u32(i), hash);
  const derive = (block: Buffer) => sha(hash, block).subarray(0, 32);

  const verifierInput = aes(derive(BLOCK.verifierInput), salt, attr("p:encryptedKey", "encryptedVerifierHashInput"));
  const verifierValue = aes(derive(BLOCK.verifierValue), salt, attr("p:encryptedKey", "encryptedVerifierHashValue"));
  expect(sha(verifierInput).equals(verifierValue)).toBe(true);

  const fileKey = aes(derive(BLOCK.key), salt, attr("p:encryptedKey", "encryptedKeyValue"));
  const iv = (block: Buffer) => sha(keyDataSalt, block).subarray(0, 16);

  const hmacKey = aes(fileKey, iv(BLOCK.hmacKey), attr("dataIntegrity", "encryptedHmacKey"));
  const hmacValue = aes(fileKey, iv(BLOCK.hmacValue), attr("dataIntegrity", "encryptedHmacValue"));
  expect(createHmac("sha512", hmacKey).update(pkg).digest().equals(hmacValue)).toBe(true);

  const size = Number(pkg.readBigUInt64LE(0));
  const parts: Buffer[] = [];
  for (let index = 0, start = 8; start < pkg.length; index++, start += 4096) {
    parts.push(aes(fileKey, iv(u32(index)), pkg.subarray(start, start + 4096)));
  }
  return Buffer.concat(parts).subarray(0, size);
}

describe("Password-protected Excel", () => {
  it("decrypts with the password back to the original workbook", async () => {
    const plain = await csvToXlsx(CSV);
    const file = await encryptXlsx(plain, "open sesame");
    expect(Buffer.from(file).subarray(0, 8).toString("hex")).toBe("d0cf11e0a1b11ae1");
    expect(Buffer.from(file).includes(Buffer.from("s3cret-value"))).toBe(false);

    const decrypted = await decrypt(file, "open sesame");
    expect(decrypted.equals(Buffer.from(plain))).toBe(true);

    const book = XLSX.read(decrypted, { type: "buffer", raw: true });
    const rows = XLSX.utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]], { header: 1 });
    expect(rows[1]).toEqual(["Bank", "me@example.com", "00123"]);
    expect(rows[2]).toEqual(["Mail", "a,b", "s3cret-value"]);
  }, 30_000);

  it("rejects a wrong password and uses fresh salts each time", async () => {
    const plain = await csvToXlsx(CSV);
    const a = await encryptXlsx(plain, "right");
    const b = await encryptXlsx(plain, "right");
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
    await expect(decrypt(a, "wrong")).rejects.toThrow();
  }, 30_000);

  it("handles a workbook larger than one 4 KiB segment", async () => {
    const big = `a,b\r\n${Array.from({ length: 800 }, (_, i) => `row ${i},${"x".repeat(40)}`).join("\r\n")}\r\n`;
    const plain = await csvToXlsx(big);
    expect(plain.length).toBeGreaterThan(4096);
    const decrypted = await decrypt(await encryptXlsx(plain, "pw"), "pw");
    expect(decrypted.equals(Buffer.from(plain))).toBe(true);
  }, 30_000);

  it("requires a password", async () => {
    await expect(encryptXlsx(await csvToXlsx(CSV), "")).rejects.toThrow();
  });

  it("opens its own files again with the right password only", async () => {
    const plain = await csvToXlsx(CSV);
    const protectedFile = await encryptXlsx(plain, "open sesame");
    expect(await isEncryptedXlsx(protectedFile)).toBe(true);
    expect(await isEncryptedXlsx(plain)).toBe(false);
    expect(Buffer.from(await decryptXlsx(protectedFile, "open sesame")).equals(Buffer.from(plain))).toBe(true);
    await expect(decryptXlsx(protectedFile, "nope")).rejects.toBeInstanceOf(WrongExcelPasswordError);
  }, 30_000);
});