import { describe, expect, it } from "vitest";
import {
  barcodeFieldOptions,
  barcodeValue,
  resolveBarcodeField,
  type BarcodeSource,
} from "@/lib/vaultBarcodeField";

const card: BarcodeSource = {
  kind: "card",
  name: "Visa",
  username: " 4111 1111 1111 1111 ",
  password: "123",
  website: "bank.example.com",
  customFields: {
    "Online username": "me@example.com",
    "Online password": "hunter2",
    "Member tier": "Gold",
    Balance: "$5",
  },
};

describe("Barcode field selection", () => {
  it("defaults to the category's main detail field, with its own name", () => {
    expect(resolveBarcodeField(card)).toMatchObject({
      id: "detail",
      label: "Card number",
      value: "4111 1111 1111 1111",
    });
    expect(barcodeValue(card)).toBe("4111 1111 1111 1111");
  });

  it("offers the other fields, flags secrets, and hides internal custom fields", () => {
    const options = barcodeFieldOptions(card);
    expect(options.map((option) => option.id)).toEqual([
      "detail",
      "secret",
      "onlineUsername",
      "onlinePassword",
      "website",
      "title",
      "custom:Member tier",
    ]);
    expect(options.filter((option) => option.sensitive).map((option) => option.id)).toEqual([
      "secret",
      "onlinePassword",
    ]);
  });

  it("encodes the chosen field", () => {
    expect(barcodeValue(card, "onlineUsername")).toBe("me@example.com");
    expect(barcodeValue(card, "custom:Member tier")).toBe("Gold");
    expect(barcodeValue(card, "title")).toBe("Visa");
  });

  it("falls back to the detail field when the chosen one no longer exists", () => {
    expect(barcodeValue(card, "custom:Removed")).toBe("4111 1111 1111 1111");
    expect(barcodeValue({ ...card, kind: "login" }, "onlineUsername")).toBe(
      "4111 1111 1111 1111"
    );
  });

  it("returns an empty value when the field is blank", () => {
    expect(barcodeValue({ ...card, website: "" }, "website")).toBe("");
  });
});
