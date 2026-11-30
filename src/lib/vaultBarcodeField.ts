import {
  kindMeta,
  ONLINE_PASSWORD_FIELD,
  ONLINE_USERNAME_FIELD,
  usesOnlineLogin,
} from "@/lib/vaultItemTypes";
import type { VaultKind } from "@/lib/vaultRepository";

/** The default: the category's main detail field (card number, policy number, ...). */
export const BARCODE_FIELD_DETAIL = "detail";

/** Custom fields managed by dedicated UI, not offered as a barcode source. */
const RESERVED_CUSTOM_FIELDS = new Set([
  ONLINE_USERNAME_FIELD,
  ONLINE_PASSWORD_FIELD,
  "Balance",
  "Gift card category",
]);

export type BarcodeSource = {
  kind: VaultKind;
  name: string;
  username?: string;
  password?: string;
  website?: string;
  customFields?: Record<string, string>;
};

export type BarcodeFieldOption = {
  id: string;
  label: string;
  value: string;
  /** Secrets are flagged so the UI can warn before encoding them. */
  sensitive: boolean;
};

/** Every field of an item that can be turned into a barcode, in a stable order. */
export function barcodeFieldOptions(source: BarcodeSource): BarcodeFieldOption[] {
  const meta = kindMeta(source.kind);
  const options: BarcodeFieldOption[] = [
    {
      id: BARCODE_FIELD_DETAIL,
      label: meta.detailLabel,
      value: source.username?.trim() ?? "",
      sensitive: false,
    },
  ];
  if (meta.secretLabel || source.password?.trim()) {
    options.push({
      id: "secret",
      label: meta.secretLabel ?? "Password",
      value: source.password?.trim() ?? "",
      sensitive: true,
    });
  }
  if (usesOnlineLogin(source.kind)) {
    options.push(
      {
        id: "onlineUsername",
        label: "Online username",
        value: source.customFields?.[ONLINE_USERNAME_FIELD]?.trim() ?? "",
        sensitive: false,
      },
      {
        id: "onlinePassword",
        label: "Online password",
        value: source.customFields?.[ONLINE_PASSWORD_FIELD]?.trim() ?? "",
        sensitive: true,
      }
    );
  }
  options.push({
    id: "website",
    label: "Website",
    value: source.website?.trim() ?? "",
    sensitive: false,
  });
  options.push({ id: "title", label: "Title", value: source.name.trim(), sensitive: false });
  for (const [key, value] of Object.entries(source.customFields ?? {})) {
    if (RESERVED_CUSTOM_FIELDS.has(key)) continue;
    options.push({ id: `custom:${key}`, label: key, value: value.trim(), sensitive: false });
  }
  return options;
}

/** The option for a stored field id, falling back to the detail field if it is gone. */
export function resolveBarcodeField(
  source: BarcodeSource,
  fieldId?: string
): BarcodeFieldOption {
  const options = barcodeFieldOptions(source);
  return (
    options.find((option) => option.id === (fieldId ?? BARCODE_FIELD_DETAIL)) ?? options[0]
  );
}

/** Text to encode for an item, or an empty string when the field has no value. */
export function barcodeValue(source: BarcodeSource, fieldId?: string): string {
  return resolveBarcodeField(source, fieldId).value;
}
