"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useScreenOption } from "@/hooks/useScreenOption";
import { lastTraderPath } from "@/lib/traderRoute";

/**
 * "/" is where the address bar rests while a non-Trader workspace (Vault, Books, ...) is open, so it shows
 * nothing for those. Opening it in Trader sends you to your last Trader page.
 */
export default function Home() {
  const router = useRouter();
  const [workspace] = useScreenOption("appWorkspace");
  useEffect(() => {
    if (workspace === "trader") router.replace(lastTraderPath());
  }, [router, workspace]);
  return null;
}
