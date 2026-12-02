"use client";

import { useCallback } from "react";
import { useScreenOption } from "@/hooks/useScreenOption";
import { accountDisplayName } from "@/lib/brokerNames";
import type { BrokerAccount } from "@/lib/brokerPortfolio";

type Nameable = Pick<BrokerAccount, "id" | "broker" | "masked">;

/** Returns a function giving each broker account's display name (the user's short name or the fetched label). */
export function useAccountName() {
  const [nicknames] = useScreenOption("brokerNicknames");
  return useCallback((account: Nameable) => accountDisplayName(account, nicknames), [nicknames]);
}
