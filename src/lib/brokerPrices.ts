import type { BrokerAccount, BrokerPosition } from "@/lib/brokerPortfolio";

/** What the shared quote poll knows about one symbol. */
export type PriceQuote = { price: number; ts?: string; stale?: boolean };

const SHARE_KINDS = new Set(["stock", "etf", "adr", "reit", "cef"]);

/** Differences smaller than this are rounding or a few seconds of drift, not worth pointing out. */
const DIFFERS_BY = 0.005;

/** Only listed shares are repriced; options keep the broker's mark and cash funds never move. */
function repriceable(position: BrokerPosition): boolean {
  return SHARE_KINDS.has(position.kind) && position.units !== 0;
}

/**
 * Prices every share position from the shared Alpaca cache and re-derives its value and gain/loss from the
 * broker's own quantity and average cost. Options are left on the broker's mark from the last sync.
 *
 * `settled` says whether the quote poll has had a chance to answer. Until then positions are left exactly as
 * synced; afterwards a share with no quote is marked stale so the screen never shows an old price as live.
 *
 * Account net value moves by the same amount the positions did, so Total $ follows the stock prices.
 */
export function applyLivePrices(
  accounts: BrokerAccount[],
  quotes: Record<string, PriceQuote | undefined>,
  settled: boolean,
  syncedAt: string | null
): BrokerAccount[] {
  if (!settled) return accounts;
  return accounts.map((account) => {
    let delta = 0;
    const positions = account.positions.map((position): BrokerPosition => {
      if (!repriceable(position)) return position;
      const quote = quotes[position.symbol.toUpperCase()];
      if (!quote || !Number.isFinite(quote.price) || quote.price <= 0) {
        return { ...position, priceSource: "broker", priceAsOf: syncedAt, priceStale: true };
      }
      const marketValue = position.units * quote.price;
      const pnl =
        position.costBasis == null ? position.pnl : (quote.price - position.costBasis) * position.units;
      delta += marketValue - (position.marketValue ?? marketValue);
      return {
        ...position,
        price: quote.price,
        marketValue,
        pnl,
        priceSource: "alpaca",
        priceAsOf: quote.ts ?? null,
        priceStale: quote.stale === true,
        brokerPrice: position.price,
      };
    });
    return { ...account, positions, netValue: account.netValue + delta };
  });
}

/** Share symbols worth quoting: listed stocks and ETFs, not options or money-market funds. */
export function quotableSymbols(accounts: BrokerAccount[]): string[] {
  const symbols = new Set<string>();
  for (const account of accounts) {
    for (const position of account.positions) {
      if (repriceable(position) && !/^[A-Z]{5}X$/.test(position.symbol)) symbols.add(position.symbol.toUpperCase());
    }
  }
  return [...symbols].sort();
}

/** True when the Alpaca price and the broker's last price disagree by more than rounding. */
export function priceDiffers(position: BrokerPosition): boolean {
  if (position.priceSource !== "alpaca" || position.brokerPrice == null || position.price == null) return false;
  return Math.abs(position.price - position.brokerPrice) / position.brokerPrice > DIFFERS_BY;
}
