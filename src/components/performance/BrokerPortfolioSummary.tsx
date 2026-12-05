"use client";

import { useEffect, useMemo } from "react";
import { PositionsSummary } from "@/components/positions/PositionsSummary";
import { brokerPortfolioAvailable, useBrokerPortfolio } from "@/hooks/useBrokerPortfolio";
import { useLiveMarket } from "@/hooks/useLiveMarket";
import { useLiveQuotes } from "@/hooks/useLiveQuotes";
import { useOptionMarks } from "@/hooks/useOptionMarks";
import { usePositionEarnings } from "@/hooks/usePositionEarnings";
import { useTrades } from "@/hooks/useTrades";
import { useWatchGroups } from "@/hooks/useWatchGroups";
import { brokerBook, withLiveSharePrices } from "@/lib/brokerSummary";
import { timeAgo } from "@/lib/brokerSync";
import { tickerContextFromGroups, type TickerContext } from "@/lib/positionsPrompt";
import type { Trade } from "@/types/trade";

const NO_TRADES: Trade[] = [];

/**
 * Otto's summary of what you hold right now. It reads the same saved broker snapshot as the Brokers screen,
 * so the summary sees every position at your brokers (stocks too), not only what was journaled. With no
 * broker connection it falls back to the journal's open trades.
 */
export function BrokerPortfolioSummary() {
  const { trades } = useTrades();
  const portfolio = useBrokerPortfolio();
  const { groups } = useWatchGroups();
  const { quotes: marketQuotes, trackSymbols } = useLiveMarket();

  const accounts = useMemo(
    () => (portfolio.data?.accounts ?? []).filter((account) => !account.skipped),
    [portfolio.data]
  );
  const fromBrokers = accounts.length > 0;

  const baseBook = useMemo(
    () => (fromBrokers ? brokerBook(accounts, trades) : null),
    [fromBrokers, accounts, trades]
  );
  const book = useMemo(
    () => (baseBook ? withLiveSharePrices(baseBook, marketQuotes) : null),
    [baseBook, marketQuotes]
  );

  // Brokers: poll every ticker in the book. Journal fallback: the usual per-trade hooks do it.
  const tickers = baseBook?.tickers;
  useEffect(() => {
    if (!tickers?.length) return;
    trackSymbols("portfolio-summary", tickers);
    return () => trackSymbols("portfolio-summary", []);
  }, [tickers, trackSymbols]);

  const journalQuotes = useLiveQuotes(fromBrokers ? NO_TRADES : trades);
  const journalMarks = useOptionMarks(fromBrokers ? NO_TRADES : trades);

  const earnings = usePositionEarnings(baseBook?.trades ?? NO_TRADES);
  const groupContext = useMemo(() => tickerContextFromGroups(groups), [groups]);
  const context = useMemo(() => {
    const merged: Record<string, TickerContext> = { ...groupContext };
    for (const [ticker, found] of Object.entries(earnings)) {
      merged[ticker] = {
        earningsDate: found.earningsDate ?? groupContext[ticker]?.earningsDate ?? null,
        earningsTiming: found.earningsTiming ?? groupContext[ticker]?.earningsTiming ?? null,
        sector: groupContext[ticker]?.sector ?? null,
      };
    }
    return merged;
  }, [groupContext, earnings]);

  // Wait for the saved snapshot so the summary doesn't briefly describe the journal instead.
  if (brokerPortfolioAvailable && !portfolio.loaded) return null;

  if (!book || !portfolio.data) {
    return (
      <PositionsSummary
        quotes={journalQuotes}
        marks={journalMarks}
        label="Portfolio summary"
        sourceNote="Based on your journal's open trades. Connect a broker in Settings to summarize your real positions."
      />
    );
  }

  const sharesCount = book.extras.shares?.length ?? 0;
  return (
    <PositionsSummary
      quotes={marketQuotes}
      marks={book.marks}
      book={book}
      context={context}
      label="Portfolio summary"
      sourceNote={`From your brokers (fetched ${timeAgo(portfolio.data.fetchedAt)}): ${book.trades.length} option ${
        book.trades.length === 1 ? "position" : "positions"
      } and ${sharesCount} stock ${sharesCount === 1 ? "holding" : "holdings"}. Stock prices are live; option marks are from that fetch.`}
    />
  );
}
