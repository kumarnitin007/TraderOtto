import { accountLabel } from "@/lib/brokerGroups";
import type { BrokerAccount } from "@/lib/brokerPortfolio";

/** Short names the user gave their broker accounts, keyed by the broker account id. */
export type BrokerNicknames = Record<string, string>;

export const MAX_NICKNAME_LENGTH = 24;

export function cleanNickname(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, MAX_NICKNAME_LENGTH) : "";
}

export function normalizeBrokerNicknames(value: unknown): BrokerNicknames {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: BrokerNicknames = {};
  for (const [id, name] of Object.entries(value as Record<string, unknown>)) {
    const clean = cleanNickname(name);
    if (id && clean) result[id] = clean;
  }
  return result;
}

/** Sets or (with a blank name) clears one account's short name. */
export function withNickname(nicknames: BrokerNicknames, accountId: string, name: string): BrokerNicknames {
  const next = { ...nicknames };
  const clean = cleanNickname(name);
  if (clean) next[accountId] = clean;
  else delete next[accountId];
  return next;
}

type Nameable = Pick<BrokerAccount, "id" | "broker" | "masked">;

/** The short name if the user set one, otherwise the fetched "Broker ·1234" label. */
export function accountDisplayName(account: Nameable, nicknames: BrokerNicknames): string {
  return nicknames[account.id] || accountLabel(account);
}
