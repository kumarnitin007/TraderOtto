// Pure SnapTrade helpers (no Deno or Node globals) so they can run in the Edge Function
// and be unit tested with vitest. Request signing mirrors the official SDK:
// HMAC-SHA256 over {content, path, query} with sorted keys, keyed by encodeURI(consumerKey).

export const SNAPTRADE_BASE = "https://api.snaptrade.com";

export type SnapTradeUser = { userId: string; userSecret: string };

/** JSON.stringify with keys sorted at every level, exactly as SnapTrade verifies signatures. */
export function sortedStringify(value: unknown): string {
  const keys: string[] = [];
  const seen = new Set<string>();
  JSON.stringify(value, (key, v) => {
    if (!seen.has(key)) {
      seen.add(key);
      keys.push(key);
    }
    return v;
  });
  keys.sort();
  return JSON.stringify(value, keys);
}

async function hmacSha256Base64(message: string, key: string): Promise<string> {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message)));
  let binary = "";
  for (const byte of signature) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export type SignInput = {
  clientId: string;
  consumerKey: string;
  method: "GET" | "POST" | "DELETE";
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  /** Present for registered SnapTrade users; omitted for personal API keys. */
  user?: SnapTradeUser | null;
  /** Milliseconds since epoch; injectable for tests. */
  now?: number;
};

/** Builds a signed request: URL (with clientId/timestamp), headers, and JSON body. */
export async function signRequest(input: SignInput) {
  const params = new URLSearchParams();
  params.set("clientId", input.clientId);
  if (input.user) {
    params.set("userId", input.user.userId);
    params.set("userSecret", input.user.userSecret);
  }
  for (const [name, value] of Object.entries(input.query ?? {})) params.set(name, value);
  params.set("timestamp", String(Math.round((input.now ?? Date.now()) / 1000)));
  const query = params.toString();

  const content = input.body === undefined ? null : input.body;
  const signature = await hmacSha256Base64(
    sortedStringify({ content, path: input.path, query }),
    encodeURI(input.consumerKey),
  );

  return {
    url: `${SNAPTRADE_BASE}${input.path}?${query}`,
    init: {
      method: input.method,
      headers: {
        Signature: signature,
        Accept: "application/json",
        ...(input.body === undefined ? {} : { "Content-Type": "application/json" }),
      } as Record<string, string>,
      body: input.body === undefined ? undefined : JSON.stringify(input.body),
    },
  };
}

// ---------------------------------------------------------------------------
// Normalized shapes returned to the app (kept in sync with src/lib/brokerPortfolio.ts).
// ---------------------------------------------------------------------------

export type NormalizedPosition = {
  kind: string;
  symbol: string;
  description: string | null;
  optionType: string | null;
  strike: number | null;
  expiration: string | null;
  units: number;
  price: number | null;
  costBasis: number | null;
  marketValue: number | null;
  pnl: number | null;
  currency: string;
};

export type NormalizedAccount = {
  id: string;
  connectionId: string;
  broker: string;
  name: string;
  masked: string;
  type: string;
  netValue: number;
  currency: string;
  lastSync: string | null;
  positions: NormalizedPosition[];
  skipped: boolean;
  /** Set when this account's positions could not be loaded (the rest of the portfolio still returns). */
  error?: string;
};

export type NormalizedConnection = { id: string; name: string; disabled: boolean };

type Json = Record<string, any>; // deno-lint-ignore no-explicit-any

const num = (value: unknown): number | null => {
  const n = Number(value);
  return value !== null && value !== undefined && value !== "" && Number.isFinite(n) ? n : null;
};

/** SnapTrade list endpoints return `{ results: [...] }`, older ones a bare array. */
export function asList(data: unknown): Json[] {
  if (Array.isArray(data)) return data as Json[];
  const wrapped = data as Json | null;
  return (wrapped?.results ?? wrapped?.accounts ?? []) as Json[];
}

export function normalizeConnection(raw: Json): NormalizedConnection {
  return {
    id: String(raw.id ?? ""),
    name: String(raw.brokerage?.display_name ?? raw.brokerage?.name ?? raw.name ?? "Broker"),
    disabled: Boolean(raw.disabled),
  };
}

export function normalizePosition(raw: Json): NormalizedPosition {
  const instrument: Json = raw.instrument ?? {};
  const isOption = instrument.kind === "option";
  const units = num(raw.units) ?? 0;
  const price = num(raw.price);
  const cost = num(raw.cost_basis);
  const multiplier = isOption ? (num(instrument.multiplier) ?? 100) : 1;
  return {
    kind: String(instrument.kind ?? "unknown"),
    symbol: String(isOption ? (instrument.underlying?.symbol ?? instrument.symbol) : instrument.symbol),
    description: (isOption ? instrument.underlying?.description : instrument.description) ?? null,
    optionType: instrument.option_type ?? null,
    strike: num(instrument.strike_price),
    expiration: instrument.expiration_date ?? null,
    units,
    price,
    costBasis: cost,
    marketValue: price == null ? null : units * price * multiplier,
    pnl: price == null || cost == null ? null : (price - cost) * units * multiplier,
    currency: String(raw.currency ?? "USD"),
  };
}

export function normalizeAccount(raw: Json, brokerByConnection: Map<string, string>): NormalizedAccount {
  return {
    id: String(raw.id),
    connectionId: String(raw.connection_id ?? ""),
    broker: brokerByConnection.get(String(raw.connection_id)) ?? "Broker",
    name: String(raw.display_name ?? raw.raw_type ?? "Account"),
    masked: String(raw.masked_account_number ?? ""),
    type: String(raw.raw_type ?? ""),
    netValue: num(raw.net_value?.amount) ?? 0,
    currency: String(raw.net_value?.currency ?? "USD"),
    // When the broker last delivered holdings to SnapTrade; older than our own pull means the broker data lags.
    lastSync: raw.sync_status?.holdings?.last_successful_sync ?? raw.sync_status?.positions ?? null,
    positions: [],
    skipped: false,
  };
}

/** Accounts below this value are listed but their positions are not fetched (saves rate limit). */
export const MIN_FETCH_VALUE = 1;

export function maskUserId(userId: string): string {
  return userId.length <= 8 ? "••••" : `${userId.slice(0, 4)}…${userId.slice(-4)}`;
}
