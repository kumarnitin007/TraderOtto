import type { LiveQuote } from "@/hooks/useLiveQuotes";
import type { OptionMark } from "@/hooks/useOptionMarks";
import { buildHoldings } from "@/lib/brokerGroups";
import { standInTrade } from "@/lib/brokerJournal";
import { strikesLabel, type BrokerAccount } from "@/lib/brokerPortfolio";
import type { BookExtras, ShareLine } from "@/lib/positionsPrompt";
import type { Trade } from "@/types/trade";

/** What the portfolio summary reads: the broker's current positions, shaped like the journal's open trades. */
export type BrokerBook = {
  trades: Trade[];
  marks: Record<string, OptionMark>;
  extras: BookExtras;
  /** Every ticker in the book, options and shares, for quote polling. */
  tickers: string[];
};

/**
 * Turns the Brokers screen's data into what the summary prompt expects. Every option structure the
 * brokers report becomes an open trade priced from the broker's own average and mark, so the summary sees
 * the real book rather than only what was journaled. A journal trade only lends its open date, since
 * brokers don't report one. Accounts are labelled A1, A2… so no account names or numbers leave the app.
 */
export function brokerBook(accounts: BrokerAccount[], journal: Trade[]): BrokerBook {
  const labels = new Map(accounts.map((account, index) => [account.id, `A${index + 1}`]));
  const holdings = buildHoldings(accounts, journal);

  const trades: Trade[] = [];
  const marks: Record<string, OptionMark> = {};
  const accountOf: Record<string, string> = {};
  const shares: ShareLine[] = [];
  const other: string[] = [];

  for (const holding of holdings) {
    const label = labels.get(holding.account.id) ?? "";
    if (holding.kind === "structure") {
      const s = holding.structure;
      const base = standInTrade(s);
      if (!base) {
        other.push(
          `${s.ticker} ${s.label} ${strikesLabel(s)} exp ${s.expiry} x${s.contracts} (${label}), ` +
            `mark ${s.markPremium == null ? "unknown" : s.markPremium.toFixed(2)}`
        );
        continue;
      }
      // Blank means unknown in the prompt, which is true when the journal has no record of the trade.
      const trade: Trade = { ...base, id: holding.id, openDate: holding.match?.openDate ?? "" };
      trades.push(trade);
      accountOf[trade.id] = label;
      if (s.markPremium != null) marks[trade.id] = { mark: s.markPremium };
    } else if (!holding.cash && holding.position.units !== 0) {
      const { position } = holding;
      shares.push({
        ticker: position.symbol.toUpperCase(),
        account: label,
        qty: position.units,
        price: position.price,
        avgCost: position.costBasis,
      });
    }
  }

  const tickers = [
    ...new Set([...trades.map((t) => t.ticker.toUpperCase()), ...shares.map((s) => s.ticker)]),
  ].sort();
  return { trades, marks, extras: { source: "brokers", accountOf, shares, other }, tickers };
}

/**
 * Share prices from the live feed in place of the broker's last price. Only the share lines change, so
 * `trades` keeps its identity and a price tick doesn't restart per-ticker lookups.
 */
export function withLiveSharePrices(
  book: BrokerBook,
  quotes: Record<string, LiveQuote | undefined>
): BrokerBook {
  const shares = book.extras.shares;
  if (!shares?.length) return book;
  return {
    ...book,
    extras: {
      ...book.extras,
      shares: shares.map((line) => ({ ...line, price: quotes[line.ticker]?.price || line.price })),
    },
  };
}
