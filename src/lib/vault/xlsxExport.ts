import { encryptXlsx } from "@/lib/excelEncrypt";

export const PROTECTED_XLSX_EXTENSION = "xlsx";
export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The vault CSV as a plain (unprotected) .xlsx file. Every cell is kept as text, exactly as exported. */
export async function csvToXlsx(csv: string, sheetName = "Vault"): Promise<Uint8Array> {
  const XLSX = await import("xlsx");
  // `raw` keeps values as written, so "00123" or "1E5" in a password never turns into a number.
  const sheet = XLSX.read(csv, { type: "string", raw: true }).Sheets.Sheet1;
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, sheetName);
  return new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
}

/** An Excel workbook of the vault CSV that asks for `password` when opened. */
export async function protectedVaultXlsxBlob(csv: string, password: string): Promise<Blob> {
  const encrypted = await encryptXlsx(await csvToXlsx(csv), password);
  return new Blob([encrypted as BlobPart], { type: XLSX_MIME });
}
