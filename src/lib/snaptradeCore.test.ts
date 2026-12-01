import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  asList,
  maskUserId,
  normalizeAccount,
  normalizeConnection,
  normalizePosition,
  signRequest,
  sortedStringify,
} from "../../supabase/functions/_shared/snaptradeCore";

describe("sortedStringify", () => {
  it("sorts keys at every depth", () => {
    expect(sortedStringify({ b: 1, a: { d: [{ z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[{"y":2,"z":1}]},"b":1}',
    );
  });
});

describe("signRequest", () => {
  const now = 1_700_000_000_000;
  const base = { clientId: "CLIENT", consumerKey: "a key/with spaces", now };

  it("signs {content, path, query} with HMAC-SHA256 keyed by encodeURI(consumerKey)", async () => {
    const { url, init } = await signRequest({ ...base, method: "GET", path: "/accounts/all" });
    const query = "clientId=CLIENT&timestamp=1700000000";
    expect(url).toBe(`https://api.snaptrade.com/accounts/all?${query}`);
    const expected = createHmac("sha256", encodeURI(base.consumerKey))
      .update('{"content":null,"path":"/accounts/all","query":"' + query + '"}')
      .digest("base64");
    expect(init.headers.Signature).toBe(expected);
    expect(init.body).toBeUndefined();
  });

  it("adds the user pair to the query and signs the JSON body", async () => {
    const body = { connectionType: "read" };
    const { url, init } = await signRequest({
      ...base,
      method: "POST",
      path: "/snapTrade/login",
      user: { userId: "u 1", userSecret: "s&1" },
      body,
    });
    const query = "clientId=CLIENT&userId=u+1&userSecret=s%261&timestamp=1700000000";
    expect(url).toContain(`?${query}`);
    const expected = createHmac("sha256", encodeURI(base.consumerKey))
      .update(`{"content":{"connectionType":"read"},"path":"/snapTrade/login","query":"${query}"}`)
      .digest("base64");
    expect(init.headers.Signature).toBe(expected);
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(init.body).toBe(JSON.stringify(body));
  });

  it("changes the signature when the key changes", async () => {
    const a = await signRequest({ ...base, method: "GET", path: "/x" });
    const b = await signRequest({ ...base, consumerKey: "other", method: "GET", path: "/x" });
    expect(a.init.headers.Signature).not.toBe(b.init.headers.Signature);
  });
});

describe("normalizers", () => {
  it("unwraps list responses", () => {
    expect(asList([1, 2])).toEqual([1, 2]);
    expect(asList({ results: [3] })).toEqual([3]);
    expect(asList(null)).toEqual([]);
  });

  it("normalizes an option position with the 100x multiplier", () => {
    const position = normalizePosition({
      instrument: {
        kind: "option",
        option_type: "PUT",
        strike_price: 100,
        expiration_date: "2026-12-18",
        underlying: { symbol: "SPY", description: "S&P" },
      },
      units: -2,
      price: 1.5,
      cost_basis: 2,
    });
    expect(position).toMatchObject({ kind: "option", symbol: "SPY", strike: 100, units: -2 });
    expect(position.marketValue).toBe(-300);
    expect(position.pnl).toBe(100); // sold at 2, now 1.5, 2 contracts => +$100
  });

  it("normalizes a stock position without a multiplier", () => {
    const position = normalizePosition({ instrument: { kind: "equity", symbol: "AAPL" }, units: 10, price: 5, cost_basis: 4 });
    expect(position.marketValue).toBe(50);
    expect(position.pnl).toBe(10);
  });

  it("maps accounts to their broker via the connection id", () => {
    const connection = normalizeConnection({ id: "c1", brokerage: { display_name: "Robinhood" } });
    const account = normalizeAccount(
      { id: "a1", connection_id: "c1", masked_account_number: "****1234", net_value: { amount: "42.5", currency: "USD" } },
      new Map([[connection.id, connection.name]]),
    );
    expect(account).toMatchObject({ broker: "Robinhood", masked: "****1234", netValue: 42.5, skipped: false });
  });
});

describe("maskUserId", () => {
  it("never reveals a whole id", () => {
    expect(maskUserId("0123456789abcdef")).toBe("0123…cdef");
    expect(maskUserId("short")).toBe("••••");
  });
});
