import { describe, expect, it } from "vitest";
import { accountDisplayName, normalizeBrokerNicknames, withNickname } from "@/lib/brokerNames";

const account = { id: "a1", broker: "Robinhood", masked: "****4230" };

describe("broker account nicknames", () => {
  it("falls back to the fetched label when no short name is set", () => {
    expect(accountDisplayName(account, {})).toBe("Robinhood ·4230");
  });

  it("uses the short name when set", () => {
    expect(accountDisplayName(account, { a1: "Main" })).toBe("Main");
  });

  it("sets, trims, and clears names", () => {
    const named = withNickname({}, "a1", "  Roth   IRA ");
    expect(named).toEqual({ a1: "Roth IRA" });
    expect(withNickname(named, "a1", "   ")).toEqual({});
  });

  it("limits length and drops junk when reading saved data", () => {
    const long = "x".repeat(60);
    expect(normalizeBrokerNicknames({ a: long, b: "", c: 5, d: " Ok " })).toEqual({ a: "x".repeat(24), d: "Ok" });
    expect(normalizeBrokerNicknames(null)).toEqual({});
    expect(normalizeBrokerNicknames(["x"])).toEqual({});
  });
});
