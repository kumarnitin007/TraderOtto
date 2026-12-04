import { createSHA512 } from "hash-wasm";

/**
 * Password-protects an .xlsx file the way Excel does ("Encrypt with Password").
 *
 * An .xlsx is a zip. To protect it, Excel wraps the whole zip in a small Compound File (CFB)
 * holding two streams: `EncryptionInfo` (an XML description of the keys) and `EncryptedPackage`
 * (the zip, encrypted with AES-256-CBC). This follows the "Agile Encryption" scheme from
 * MS-OFFCRYPTO 2.3.4: SHA-512, 100,000 password hash rounds and a random 256-bit file key that is
 * itself encrypted under the password. Excel, LibreOffice and Numbers open the result with a
 * password prompt.
 *
 * Nothing here leaves the device: it uses the browser's built-in Web Crypto plus the `xlsx`
 * package's bundled CFB writer.
 */

const SPIN_COUNT = 100_000;
const KEY_BYTES = 32;
const BLOCK_BYTES = 16;
const HASH_BYTES = 64;
const CHUNK_BYTES = 4096;

const BLOCK_KEY = {
  hmacKey: [0x5f, 0xb2, 0xad, 0x01, 0x0c, 0xb9, 0xe1, 0xf6],
  hmacValue: [0xa0, 0x67, 0x7f, 0x02, 0xb2, 0x2c, 0x84, 0x33],
  encryptedKey: [0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6],
  verifierInput: [0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79],
  verifierValue: [0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e],
} as const;

type Bytes = Uint8Array<ArrayBuffer>;

function bytes(length: number): Bytes {
  return new Uint8Array(new ArrayBuffer(length));
}

function concat(...parts: ArrayLike<number>[]): Bytes {
  const out = bytes(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function random(length: number): Bytes {
  const out = bytes(length);
  crypto.getRandomValues(out);
  return out;
}

function uint32le(value: number, size = 4): Bytes {
  const out = bytes(size);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

function toBase64(data: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < data.length; i += 0x8000) {
    binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function sha512(...parts: ArrayLike<number>[]): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.digest("SHA-512", concat(...parts))) as Bytes;
}

/** Truncates, or pads with 0x36, to `length` bytes as the specification requires. */
function fit(data: Uint8Array, length: number): Bytes {
  const out = bytes(length);
  out.fill(0x36);
  out.set(data.subarray(0, length));
  return out;
}

/** AES-CBC with no padding. Web Crypto always pads, so the extra final block is dropped. */
async function aesCbc(key: Bytes, iv: Bytes, data: Bytes): Promise<Bytes> {
  if (data.length % BLOCK_BYTES) throw new Error("AES input must be block aligned");
  const cryptoKey = await crypto.subtle.importKey("raw", key, "AES-CBC", false, ["encrypt"]);
  const padded = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv }, cryptoKey, data));
  return padded.slice(0, data.length) as Bytes;
}

async function hmacSha512(key: Bytes, data: Bytes): Promise<Bytes> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, data)) as Bytes;
}

/** The slow, deliberately expensive step that turns a password into a hash (SHA-512 x 100,000). */
async function stretchPassword(password: string, salt: Bytes): Promise<Bytes> {
  const utf16 = bytes(password.length * 2);
  const view = new DataView(utf16.buffer);
  for (let i = 0; i < password.length; i++) view.setUint16(i * 2, password.charCodeAt(i), true);

  const hasher = await createSHA512();
  hasher.init().update(concat(salt, utf16));
  let hash = hasher.digest("binary") as Bytes;
  for (let i = 0; i < SPIN_COUNT; i++) {
    hasher.init().update(uint32le(i)).update(hash);
    hash = hasher.digest("binary") as Bytes;
  }
  return hash;
}

async function chunkIv(salt: Bytes, blockKey: ArrayLike<number>): Promise<Bytes> {
  return fit(await sha512(salt, blockKey), BLOCK_BYTES);
}

/** Encrypts the zip in 4 KiB segments, each with its own IV, behind an 8 byte length prefix. */
async function encryptPackage(zip: Bytes, key: Bytes, salt: Bytes): Promise<Bytes> {
  const segments: Bytes[] = [uint32le(zip.length, 8)];
  for (let index = 0, start = 0; start < zip.length; index++, start += CHUNK_BYTES) {
    const chunk = zip.subarray(start, start + CHUNK_BYTES);
    const aligned = bytes(Math.ceil(chunk.length / BLOCK_BYTES) * BLOCK_BYTES);
    aligned.set(chunk);
    segments.push(await aesCbc(key, await chunkIv(salt, uint32le(index)), aligned));
  }
  return concat(...segments);
}

function buildEncryptionInfo(fields: {
  keyDataSalt: Bytes;
  encryptedHmacKey: Bytes;
  encryptedHmacValue: Bytes;
  passwordSalt: Bytes;
  encryptedVerifierInput: Bytes;
  encryptedVerifierValue: Bytes;
  encryptedKey: Bytes;
}): Bytes {
  const cipher =
    `blockSize="${BLOCK_BYTES}" keyBits="${KEY_BYTES * 8}" hashSize="${HASH_BYTES}" ` +
    `cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512"`;
  const xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n` +
    `<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" ` +
    `xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password" ` +
    `xmlns:c="http://schemas.microsoft.com/office/2006/keyEncryptor/certificate">` +
    `<keyData saltSize="${BLOCK_BYTES}" ${cipher} saltValue="${toBase64(fields.keyDataSalt)}"/>` +
    `<dataIntegrity encryptedHmacKey="${toBase64(fields.encryptedHmacKey)}" ` +
    `encryptedHmacValue="${toBase64(fields.encryptedHmacValue)}"/>` +
    `<keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password">` +
    `<p:encryptedKey spinCount="${SPIN_COUNT}" saltSize="${BLOCK_BYTES}" ${cipher} ` +
    `saltValue="${toBase64(fields.passwordSalt)}" ` +
    `encryptedVerifierHashInput="${toBase64(fields.encryptedVerifierInput)}" ` +
    `encryptedVerifierHashValue="${toBase64(fields.encryptedVerifierValue)}" ` +
    `encryptedKeyValue="${toBase64(fields.encryptedKey)}"/>` +
    `</keyEncryptor></keyEncryptors></encryption>`;
  // Version 4.4 and the "agile" flag word, then the XML.
  return concat([0x04, 0x00, 0x04, 0x00, 0x40, 0x00, 0x00, 0x00], new TextEncoder().encode(xml));
}

/** Returns an Excel file that asks for `password` before it opens. */
export async function encryptXlsx(xlsx: Uint8Array, password: string): Promise<Uint8Array> {
  if (!password) throw new Error("A password is required.");
  const zip = concat(xlsx);

  const fileKey = random(KEY_BYTES);
  const keyDataSalt = random(BLOCK_BYTES);
  const passwordSalt = random(BLOCK_BYTES);

  const encryptedPackage = await encryptPackage(zip, fileKey, keyDataSalt);

  // Integrity: an HMAC over the encrypted package, with both key and value encrypted by the file key.
  const hmacKey = random(HASH_BYTES);
  const encryptedHmacKey = await aesCbc(
    fileKey,
    await chunkIv(keyDataSalt, BLOCK_KEY.hmacKey),
    hmacKey
  );
  const hmacValue = await hmacSha512(hmacKey, encryptedPackage);
  const encryptedHmacValue = await aesCbc(
    fileKey,
    await chunkIv(keyDataSalt, BLOCK_KEY.hmacValue),
    hmacValue
  );

  // The file key and a password check value are each encrypted under a key derived from the password.
  const stretched = await stretchPassword(password, passwordSalt);
  const derive = async (blockKey: ArrayLike<number>) =>
    fit(await sha512(stretched, blockKey), KEY_BYTES);

  const verifierInput = random(BLOCK_BYTES);
  const encryptedVerifierInput = await aesCbc(
    await derive(BLOCK_KEY.verifierInput),
    passwordSalt,
    verifierInput
  );
  const encryptedVerifierValue = await aesCbc(
    await derive(BLOCK_KEY.verifierValue),
    passwordSalt,
    await sha512(verifierInput)
  );
  const encryptedKey = await aesCbc(await derive(BLOCK_KEY.encryptedKey), passwordSalt, fileKey);

  const encryptionInfo = buildEncryptionInfo({
    keyDataSalt,
    encryptedHmacKey,
    encryptedHmacValue,
    passwordSalt,
    encryptedVerifierInput,
    encryptedVerifierValue,
    encryptedKey,
  });

  const { CFB } = await import("xlsx");
  const container = CFB.utils.cfb_new();
  CFB.utils.cfb_add(container, "EncryptionInfo", encryptionInfo);
  CFB.utils.cfb_add(container, "EncryptedPackage", encryptedPackage);
  // The writer adds a placeholder entry for itself; Excel's files don't have one.
  CFB.utils.cfb_del(container, "\u0001Sh33tJ5");
  return CFB.write(container, { type: "array" }) as Uint8Array;
}

/* ---------------------------------------------------------------- opening protected files */

type Container = { content: ArrayLike<number> | undefined };

async function readStreams(file: Uint8Array): Promise<{ info: Bytes; pkg: Bytes } | null> {
  // Compound files (and old .xls) start with this signature; a plain .xlsx is a zip ("PK").
  const signature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (file.length < 8 || signature.some((byte, i) => file[i] !== byte)) return null;
  const { CFB } = await import("xlsx");
  try {
    const container = CFB.read(file, { type: "array" });
    const info = CFB.find(container, "EncryptionInfo") as Container | null;
    const pkg = CFB.find(container, "EncryptedPackage") as Container | null;
    if (!info?.content || !pkg?.content) return null;
    return { info: concat(info.content), pkg: concat(pkg.content) };
  } catch {
    return null;
  }
}

/** True for an Excel file that is password protected (as opposed to a normal .xlsx, .xls or CSV). */
export async function isEncryptedXlsx(file: Uint8Array): Promise<boolean> {
  return (await readStreams(file)) !== null;
}

function fromBase64(value: string): Bytes {
  const binary = atob(value);
  const out = bytes(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/**
 * AES-CBC decryption with no padding. Web Crypto insists on PKCS#7, so one extra block that
 * decrypts to valid padding is appended, and then discarded.
 */
async function aesCbcDecrypt(key: Bytes, iv: Bytes, data: Bytes): Promise<Bytes> {
  if (data.length % BLOCK_BYTES || !data.length) throw new Error("Corrupt protected file.");
  const encryptKey = await crypto.subtle.importKey("raw", key, "AES-CBC", false, ["encrypt"]);
  const lastBlock = data.slice(data.length - BLOCK_BYTES);
  const padding = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-CBC", iv: lastBlock },
      encryptKey,
      new Uint8Array(BLOCK_BYTES).fill(BLOCK_BYTES)
    )
  ).slice(0, BLOCK_BYTES);
  const decryptKey = await crypto.subtle.importKey("raw", key, "AES-CBC", false, ["decrypt"]);
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-CBC", iv }, decryptKey, concat(data, padding))
  ) as Bytes;
}

export class WrongExcelPasswordError extends Error {
  constructor() {
    super("Incorrect password.");
    this.name = "WrongExcelPasswordError";
  }
}

/** Opens a file made by `encryptXlsx` (or by Excel's "Encrypt with Password") and returns the .xlsx inside. */
export async function decryptXlsx(file: Uint8Array, password: string): Promise<Uint8Array> {
  const streams = await readStreams(file);
  if (!streams) throw new Error("This is not a password-protected Excel file.");
  const { info, pkg } = streams;

  const xml = new TextDecoder().decode(info.subarray(8));
  const attribute = (tag: string, name: string) => {
    const match = new RegExp(`<${tag}\\b[^>]*\\s${name}="([^"]+)"`).exec(xml);
    if (!match) throw new Error("Unsupported protected file.");
    return fromBase64(match[1]);
  };
  const spin = Number(/<p:encryptedKey\b[^>]*\sspinCount="(\d+)"/.exec(xml)?.[1]);
  if (spin !== SPIN_COUNT || !/hashAlgorithm="SHA512"/.test(xml) || !/keyBits="256"/.test(xml)) {
    throw new Error("This protected file uses an unsupported setting. Re-save it from Excel with the default encryption.");
  }

  const keyDataSalt = attribute("keyData", "saltValue");
  const passwordSalt = attribute("p:encryptedKey", "saltValue");
  const stretched = await stretchPassword(password, passwordSalt);
  const derive = async (blockKey: ArrayLike<number>) =>
    fit(await sha512(stretched, blockKey), KEY_BYTES);

  const verifierInput = await aesCbcDecrypt(
    await derive(BLOCK_KEY.verifierInput),
    passwordSalt,
    attribute("p:encryptedKey", "encryptedVerifierHashInput")
  );
  const verifierValue = await aesCbcDecrypt(
    await derive(BLOCK_KEY.verifierValue),
    passwordSalt,
    attribute("p:encryptedKey", "encryptedVerifierHashValue")
  );
  if (!same(await sha512(verifierInput), verifierValue.subarray(0, HASH_BYTES))) {
    throw new WrongExcelPasswordError();
  }

  const fileKey = await aesCbcDecrypt(
    await derive(BLOCK_KEY.encryptedKey),
    passwordSalt,
    attribute("p:encryptedKey", "encryptedKeyValue")
  );

  const size = Number(new DataView(pkg.buffer, pkg.byteOffset).getBigUint64(0, true));
  const parts: Bytes[] = [];
  for (let index = 0, start = 8; start < pkg.length; index++, start += CHUNK_BYTES) {
    parts.push(
      await aesCbcDecrypt(
        fileKey,
        await chunkIv(keyDataSalt, uint32le(index)),
        pkg.slice(start, start + CHUNK_BYTES)
      )
    );
  }
  return concat(...parts).slice(0, size);
}