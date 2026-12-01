// Shared SnapTrade POC logic (read-only). Used by snaptrade-poc.mjs and snaptrade-poc-server.mjs.
// Credentials come from .env (SNAPTRADE_CLIENT_ID / SNAPTRADE_CONSUMER_KEY) and never leave this machine.

import { readFileSync } from "node:fs";
import { Snaptrade, SnaptradeAuth } from "snaptrade-typescript-sdk";

function loadEnv(url) {
  const out = {};
  try {
    for (const line of readFileSync(url, "utf8").split(/\r?\n/)) {
      const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    // no .env file; fall back to process.env
  }
  return out;
}

export function createClient() {
  const env = { ...loadEnv(new URL("../.env", import.meta.url)), ...process.env };
  const clientId = env.SNAPTRADE_CLIENT_ID;
  const consumerKey = env.SNAPTRADE_CONSUMER_KEY;
  if (!clientId || !consumerKey) {
    throw new Error("Missing SNAPTRADE_CLIENT_ID / SNAPTRADE_CONSUMER_KEY in .env");
  }
  // Personal API key mode: no SnapTrade userId/userSecret needed.
  return new Snaptrade({ auth: SnaptradeAuth.personalApiKey({ clientId, consumerKey }) });
}

const asList = (data) => (Array.isArray(data) ? data : (data?.results ?? data?.accounts ?? []));
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function normalizePosition(p) {
  const instrument = p.instrument ?? {};
  const isOption = instrument.kind === "option";
  const units = num(p.units) ?? 0;
  const price = num(p.price);
  const cost = num(p.cost_basis);
  const multiplier = isOption ? (num(instrument.multiplier) ?? 100) : 1;
  const marketValue = price == null ? null : units * price * multiplier;
  const pnl = price == null || cost == null ? null : (price - cost) * units * multiplier;
  return {
    kind: instrument.kind ?? "unknown",
    symbol: isOption ? (instrument.underlying?.symbol ?? instrument.symbol) : instrument.symbol,
    description: isOption ? instrument.underlying?.description : instrument.description,
    optionSymbol: isOption ? instrument.symbol : null,
    optionType: instrument.option_type ?? null,
    strike: num(instrument.strike_price),
    expiration: instrument.expiration_date ?? null,
    units,
    price,
    costBasis: cost,
    marketValue,
    pnl,
    currency: p.currency ?? "USD",
  };
}

/**
 * Fetches every connected account with its positions. Accounts with no value are
 * listed but their positions are skipped to stay inside SnapTrade's rate limit.
 */
export async function fetchPortfolio(snaptrade = createClient()) {
  const [{ data: accountsData }, { data: connectionsData }] = await Promise.all([
    snaptrade.accountInformation.listAllUserAccounts(),
    snaptrade.connections.listBrokerageAuthorizations(),
  ]);
  const brokerByConnection = new Map(
    asList(connectionsData).map((c) => [c.id, c.brokerage?.display_name ?? c.brokerage?.name ?? c.name ?? "Broker"]),
  );

  const accounts = [];
  for (const a of asList(accountsData)) {
    const netValue = num(a.net_value?.amount) ?? 0;
    const base = {
      id: a.id,
      broker: brokerByConnection.get(a.connection_id) ?? "Broker",
      name: a.display_name ?? a.raw_type ?? "Account",
      masked: a.masked_account_number ?? "",
      type: a.raw_type ?? "",
      netValue,
      currency: a.net_value?.currency ?? "USD",
      lastSync: a.sync_status?.positions ?? null,
      positions: [],
      skipped: false,
    };
    if (netValue < 1) {
      accounts.push({ ...base, skipped: true });
      continue;
    }
    const { data } = await snaptrade.accountInformation.getAllAccountPositions({ accountId: a.id });
    accounts.push({ ...base, positions: asList(data).map(normalizePosition) });
  }
  return { fetchedAt: new Date().toISOString(), accounts };
}
