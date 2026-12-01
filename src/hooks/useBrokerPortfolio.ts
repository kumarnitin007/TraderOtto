"use client";

import { useCallback, useEffect, useState } from "react";
import type { BrokerPortfolio } from "@/lib/brokerPortfolio";

/**
 * Where broker positions come from. In local dev this is the SnapTrade proxy
 * (scripts/snaptrade-poc-server.mjs). In production it will be an Edge Function
 * URL set with NEXT_PUBLIC_BROKER_PORTFOLIO_URL. Empty means the Brokers tab is hidden.
 */
export const BROKER_PORTFOLIO_URL =
  process.env.NEXT_PUBLIC_BROKER_PORTFOLIO_URL ||
  (process.env.NODE_ENV === "development" ? "http://127.0.0.1:8787/api/portfolio" : "");

export const brokerPortfolioAvailable = Boolean(BROKER_PORTFOLIO_URL);

const STALE_MS = 60_000;
let cache: { at: number; data: BrokerPortfolio } | null = null;

export type BrokerPortfolioError = { kind: "offline" | "failed"; message: string };

/** Loads broker positions when `active`, reusing a recent result when switching tabs. */
export function useBrokerPortfolio(active: boolean) {
  const [data, setData] = useState<BrokerPortfolio | null>(cache?.data ?? null);
  const [error, setError] = useState<BrokerPortfolioError | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (force = false) => {
    if (!BROKER_PORTFOLIO_URL) return;
    if (!force && cache && Date.now() - cache.at < STALE_MS) {
      setData(cache.data);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const url = force
        ? `${BROKER_PORTFOLIO_URL}${BROKER_PORTFOLIO_URL.includes("?") ? "&" : "?"}refresh=1`
        : BROKER_PORTFOLIO_URL;
      const response = await fetch(url, { cache: "no-store" });
      const body = (await response.json()) as BrokerPortfolio & { error?: string };
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
      cache = { at: Date.now(), data: body };
      setData(body);
    } catch (e) {
      // fetch() rejects with a TypeError when nothing is listening at the URL.
      setError(
        e instanceof TypeError
          ? { kind: "offline", message: "The broker connection is not running." }
          : { kind: "failed", message: e instanceof Error ? e.message : "Request failed" }
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  return { data, error, loading, refresh: () => load(true) };
}
