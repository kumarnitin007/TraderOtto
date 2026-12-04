import type { BrokerPortfolio } from "@/lib/brokerPortfolio";

/** SnapTrade wants at most one pull per account every 10 minutes; the server enforces the same gap. */
export const SYNC_MIN_INTERVAL_MS = 10 * 60 * 1000;

/**
 * When the next pull is allowed, in epoch ms (0 = now). The server's `nextSyncAt` wins; for the copy
 * read straight from the database it is the pull time plus ten minutes. A just-linked brokerage unlocks it.
 */
export function nextSyncAtMs(data: Pick<BrokerPortfolio, "fetchedAt" | "nextSyncAt" | "syncUnlocked"> | null): number {
  if (!data || data.syncUnlocked) return 0;
  const server = data.nextSyncAt ? Date.parse(data.nextSyncAt) : Number.NaN;
  if (Number.isFinite(server)) return server;
  const fetched = Date.parse(data.fetchedAt);
  return Number.isFinite(fetched) ? fetched + SYNC_MIN_INTERVAL_MS : 0;
}

/** "9:41" for minutes, "45s" under a minute. */
export function formatCountdown(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** "just now", "4 min ago", "3 hr ago", "2 d ago". */
export function timeAgo(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} d ago`;
}
