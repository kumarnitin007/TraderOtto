import { apiUrl } from "@/lib/apiUrl";
import type { DailyBar, HistoricalEarning } from "@/lib/stockBehavior";

export type BehaviorPayload = {
  symbol: string;
  bars: DailyBar[];
  earnings: HistoricalEarning[];
  source: "yahoo" | "alpaca" | "unavailable";
};

const cache = new Map<string, BehaviorPayload>();
const inflight = new Map<string, Promise<BehaviorPayload>>();

export function peekStockBehavior(symbol: string): BehaviorPayload | null {
  return cache.get(symbol.toUpperCase()) ?? null;
}

export async function fetchStockBehavior(symbol: string): Promise<BehaviorPayload> {
  const upper = symbol.toUpperCase();
  const cached = cache.get(upper);
  if (cached) return cached;

  const existing = inflight.get(upper);
  if (existing) return existing;

  const promise = fetch(apiUrl(`/api/ticker/${encodeURIComponent(upper)}?behavior=1`), {
    cache: "no-store",
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      const payload = (await res.json()) as BehaviorPayload;
      cache.set(upper, payload);
      return payload;
    })
    .finally(() => {
      inflight.delete(upper);
    });

  inflight.set(upper, promise);
  return promise;
}
