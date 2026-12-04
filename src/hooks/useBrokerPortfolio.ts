"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BrokerApiError, brokerApi } from "@/lib/brokerApi";
import type { BrokerPortfolio } from "@/lib/brokerPortfolio";
import { nextSyncAtMs } from "@/lib/brokerSync";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";

/** The Brokers screen needs the Supabase backend; the Edge Function holds the SnapTrade keys. */
export const brokerPortfolioAvailable = isSupabaseConfigured();

export type BrokerPortfolioError = { code: string; message: string };

const TABLE_MISSING = ["42P01", "PGRST205"];

/** Reads the positions saved by the last sync. RLS limits this to the signed-in user's own row. */
async function readSaved(): Promise<BrokerPortfolio | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("br_portfolio_snapshots")
    .select("payload")
    .maybeSingle();
  if (error) {
    throw new BrokerApiError(
      TABLE_MISSING.includes(error.code) ? "schema_missing" : "load_failed",
      TABLE_MISSING.includes(error.code)
        ? "The broker database tables are missing. Run Design/supabase/broker-schema.sql in Supabase."
        : "Could not load your saved positions.",
    );
  }
  return (data?.payload as BrokerPortfolio | undefined) ?? null;
}

/**
 * Brokerage positions: opens instantly from the copy saved in the database, and `sync()` fetches
 * fresh data from the brokers on demand (and saves it for next time).
 */
export function useBrokerPortfolio() {
  const [data, setData] = useState<BrokerPortfolio | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<BrokerPortfolioError | null>(null);
  /** After a 429 from SnapTrade, no pull before this time (epoch ms). */
  const [blockedUntil, setBlockedUntil] = useState(0);

  const toError = (e: unknown): BrokerPortfolioError =>
    e instanceof BrokerApiError
      ? { code: e.code, message: e.message }
      : { code: "failed", message: e instanceof Error ? e.message : "Request failed" };

  useEffect(() => {
    if (!brokerPortfolioAvailable) return;
    let cancelled = false;
    readSaved()
      .then((saved) => {
        if (!cancelled) setData(saved);
      })
      .catch((e) => {
        if (!cancelled) setError(toError(e));
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const sync = useCallback(async () => {
    setSyncing(true);
    setError(null);
    try {
      setData(await brokerApi.sync());
    } catch (e) {
      // Keep showing the saved positions; the error appears as a banner above them.
      setError(toError(e));
      if (e instanceof BrokerApiError && e.code === "rate_limited") {
        setBlockedUntil(Date.now() + (e.retryAfterSeconds ?? 60) * 1000);
      }
    } finally {
      setSyncing(false);
    }
  }, []);

  // Open the screen on the saved copy, then refresh it once if it is older than the 10-minute minimum.
  const autoSynced = useRef(false);
  useEffect(() => {
    if (!loaded || !data || autoSynced.current) return;
    autoSynced.current = true;
    if (Date.now() >= nextSyncAtMs(data)) void sync();
  }, [loaded, data, sync]);

  const nextSyncAt = Math.max(nextSyncAtMs(data), blockedUntil);

  return { data, loaded, syncing, error, sync, nextSyncAt };
}
