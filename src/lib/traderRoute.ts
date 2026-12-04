/**
 * Trader's screens are real pages (/positions, /log, ...). Every other workspace is just app state shown
 * inside the same shell, so while one is open the address bar sits on "/" instead of a stale Trader path.
 * The last Trader page is remembered so switching back lands where you left off.
 */
const KEY = "otto-last-trader-path";

export const TRADER_ROUTES = [
  "/positions",
  "/brokers",
  "/log",
  "/performance",
  "/notifications",
  "/settings",
  "/risk-analyzer",
] as const;

const DEFAULT_ROUTE = "/positions";

export function rememberTraderPath(pathname: string): void {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (!TRADER_ROUTES.some((route) => path === route)) return;
  try {
    window.sessionStorage.setItem(KEY, path);
  } catch {
    // Private mode or storage blocked: the default page is fine.
  }
}

export function lastTraderPath(): string {
  try {
    const saved = window.sessionStorage.getItem(KEY);
    if (saved && TRADER_ROUTES.some((route) => route === saved)) return saved;
  } catch {
    // fall through
  }
  return DEFAULT_ROUTE;
}
