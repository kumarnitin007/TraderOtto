/**
 * Saves a blob as a file download.
 *
 * The link is attached to the page while it is clicked and the object URL is released later, not
 * immediately: Firefox and Safari can drop a download whose URL is revoked in the same tick, or whose link
 * was never in the document.
 */
export function saveBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Result of handing a file to the system share sheet. */
export type ShareOutcome = "shared" | "cancelled";

function makeFile(filename: string, blob: Blob): File {
  return new File([blob], filename, { type: blob.type });
}

/**
 * True when this browser can share a file through the system share sheet (phones and some
 * desktops). From there the user can send it to Drive, Dropbox, Files, Mail and so on.
 */
export function canShareFiles(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
  if (typeof navigator.canShare !== "function") return false;
  try {
    return navigator.canShare({ files: [makeFile("otto-share-check.txt", new Blob(["x"]))] });
  } catch {
    return false;
  }
}

/**
 * Opens the system share sheet with the file attached. Resolves `"cancelled"` if the user dismisses
 * the sheet; rejects if sharing is unavailable or fails.
 */
export async function shareFile(filename: string, blob: Blob): Promise<ShareOutcome> {
  const file = makeFile(filename, blob);
  if (typeof navigator === "undefined" || !navigator.canShare?.({ files: [file] })) {
    throw new Error("Sharing files isn't available on this device. Use Download instead.");
  }
  try {
    await navigator.share({ files: [file], title: filename });
    return "shared";
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === "AbortError") return "cancelled";
    throw new Error("Could not open the share sheet. Use Download instead.");
  }
}
