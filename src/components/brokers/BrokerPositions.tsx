"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpDown, ChevronDown, Link2, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useTrades } from "@/hooks/useTrades";
import { useBrokerPortfolio } from "@/hooks/useBrokerPortfolio";
import { useLiveMarket } from "@/hooks/useLiveMarket";
import { useScreenOption } from "@/hooks/useScreenOption";
import { useNotifications } from "@/hooks/useNotifications";
import { useOptionMarks, type OptionMark } from "@/hooks/useOptionMarks";
import { usePositionEarnings } from "@/hooks/usePositionEarnings";
import { useWatchGroups } from "@/hooks/useWatchGroups";
import { buildStructures, draftFromStructure } from "@/lib/brokerPortfolio";
import {
  BROKER_SORTS,
  buildHoldings,
  filterHoldings,
  groupByAccount,
  groupByExpiry,
  groupByTicker,
  isUnjournaled,
  needsAttention,
  sortHoldings,
  sortTickerGroups,
  type Holding,
  type HoldingScope,
  type StructureHolding,
} from "@/lib/brokerGroups";
import { applyLivePrices, quotableSymbols, type PriceQuote } from "@/lib/brokerPrices";
import { formatCountdown, timeAgo } from "@/lib/brokerSync";
import { journalGaps } from "@/lib/brokerReconcile";
import { toggleHoldingStars } from "@/lib/brokerStars";
import { JournalGaps } from "@/components/brokers/JournalGaps";
import { BrokerSidebar } from "@/components/brokers/BrokerSidebar";
import { PortfolioCorrelationButton } from "@/components/brokers/PortfolioCorrelationModal";
import { StockBehaviorModal } from "@/components/ticker/StockBehaviorModal";
import { AttentionBar, FiltersSheet, SortSheet } from "@/components/brokers/BrokerSheets";
import {
  AccountRow,
  ExpirySection,
  OptionMarksAsOf,
  StockRow,
  StructureRow,
  TickerRow,
  pnlColor,
  signed,
} from "@/components/brokers/BrokerRows";
import { useAccountName } from "@/hooks/useAccountName";
import { AI_TRADE_DRAFT_KEY } from "@/lib/aiTradeDraft";
import { fmtMoney } from "@/lib/pnl";
import {
  buildInsights,
  matchesInsightFilter,
  standInTrade,
  type EarningsFor,
} from "@/lib/brokerJournal";
import { POSITION_FILTERS, positionFilterHint, positionFilterLabel } from "@/lib/positionFilters";
import type { PositionFocusFilter } from "@/lib/positionFocus";
import { DEFAULT_POSITION_RISK_THRESHOLDS } from "@/lib/premiumPace";
import { assignmentDetail } from "@/lib/roi";
import { BrokerJournalContext, type BrokerJournalValue } from "@/components/brokers/BrokerJournal";
import { PositionTickerDrawer } from "@/components/positions/PositionTickerDrawer";
import { AssignmentCashCard } from "@/components/ui/AssignmentCashCard";
import { WatchGroupView } from "@/components/groups/WatchGroupView";
import type { PositionRiskThresholds } from "@/types/notification";
import type { ClosePayload, Trade } from "@/types/trade";

const SCOPES: { id: HoldingScope; label: string }[] = [
  { id: "all", label: "All" },
  { id: "options", label: "Options" },
  { id: "stocks", label: "Stocks" },
  { id: "attention", label: "Needs attention" },
  { id: "unjournaled", label: "Not in journal" },
  { id: "tracked", label: "Tracked" },
];

const GROUPS: { id: "ticker" | "account" | "expiry"; short: string; long: string }[] = [
  { id: "ticker", short: "Ticker", long: "By ticker" },
  { id: "account", short: "Account", long: "By account" },
  { id: "expiry", short: "Expiry", long: "By expiry" },
];

const VALUE_MODES: { id: "total" | "gain"; label: string }[] = [
  { id: "total", label: "Total $" },
  { id: "gain", label: "Gain / loss" },
];

/** What the shared quote poll (the same one Positions uses) knows, handed in so the screen stays testable. */
export type BrokerPrices = {
  quotes: Record<string, PriceQuote | undefined>;
  /** When the last quote response arrived. */
  asOf: string | null;
  /** True once the poll has had long enough to answer, so a missing quote can be called stale. */
  waited: boolean;
  /** Adds these tickers to the shared poll (an empty list removes them). */
  track: (symbols: string[]) => void;
};

/** "3:41 PM", or "Dec 2, 3:41 PM" when it wasn't today. */
function asOfText(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString()
    ? time
    : `${date.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

/** Re-renders once a second until `until` (epoch ms), so a countdown can tick. */
function useNow(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (until <= Date.now()) return;
    const id = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= until) window.clearInterval(id);
    }, 1000);
    return () => window.clearInterval(id);
  }, [until]);
  return now;
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-otto-divider px-3 py-2.5">
      <div className="text-[11px] text-otto-text-faint">{label}</div>
      <div className={`mt-0.5 text-[15px] font-bold ${tone ?? ""}`}>{value}</div>
    </div>
  );
}

export function BrokerPositions() {
  const { trades, setTradeTracked, closeTrade, deleteTrade } = useTrades();
  const portfolio = useBrokerPortfolio();
  const { preferences } = useNotifications();
  const { groups } = useWatchGroups();
  const marks = useOptionMarks(trades);
  // Earnings are looked up for every option underlying at the brokers, not just the journal's.
  const brokerTrades = useMemo(
    () =>
      (portfolio.data?.accounts ?? [])
        .filter((account) => !account.skipped)
        .flatMap((account) => buildStructures(account).map((s) => standInTrade(s)))
        .filter((trade): trade is Trade => trade != null),
    [portfolio.data]
  );
  const earningsTrades = useMemo(() => [...trades, ...brokerTrades], [trades, brokerTrades]);
  const earnings = usePositionEarnings(earningsTrades);
  const journal = useMemo<BrokerJournalInputs>(
    () => ({
      marks,
      earnings,
      thresholds: preferences.positionRiskThresholds,
      closeTrade,
      deleteTrade,
      lists: groups.map((group) => ({ id: group.id, name: group.name })),
      renderList: (id) => {
        const group = groups.find((g) => g.id === id);
        return group ? <WatchGroupView group={group} /> : null;
      },
    }),
    [marks, earnings, preferences.positionRiskThresholds, closeTrade, deleteTrade, groups]
  );
  const { quotes, lastQuoteAt, trackSymbols } = useLiveMarket();
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), 6000);
    return () => window.clearTimeout(timer);
  }, []);
  const track = useCallback((symbols: string[]) => trackSymbols("brokers", symbols), [trackSymbols]);
  const prices = useMemo<BrokerPrices>(
    () => ({ quotes, asOf: lastQuoteAt, waited, track }),
    [quotes, lastQuoteAt, waited, track]
  );
  return (
    <BrokerScreen trades={trades} setTradeTracked={setTradeTracked} prices={prices} journal={journal} {...portfolio} />
  );
}

/** What the journal contributes to this screen; all optional so the screen still renders with sample data. */
export type BrokerJournalInputs = {
  marks?: Record<string, OptionMark | undefined>;
  earnings?: Record<string, EarningsFor | undefined>;
  thresholds?: PositionRiskThresholds;
  closeTrade?: (id: string, payload: ClosePayload) => Promise<unknown>;
  deleteTrade?: (id: string) => Promise<void>;
  /** Watch lists, shown as extra tabs beside the positions. */
  lists?: { id: string; name: string }[];
  renderList?: (id: string) => ReactNode;
};

/** The Brokers screen for a given portfolio; split from the data hooks so it can be rendered with sample data. */
export function BrokerScreen({
  trades,
  setTradeTracked,
  data,
  loaded,
  syncing,
  error,
  sync,
  nextSyncAt = 0,
  prices,
  journal,
}: Omit<ReturnType<typeof useBrokerPortfolio>, "nextSyncAt"> & {
  trades: Trade[];
  setTradeTracked: (id: string, tracked: boolean) => Promise<void>;
  /** Epoch ms before which Fetch trades stays disabled. */
  nextSyncAt?: number;
  prices?: BrokerPrices;
  journal?: BrokerJournalInputs;
}) {
  const router = useRouter();
  const accountName = useAccountName();
  const [starIds, setStarIds] = useScreenOption("brokerStars");
  const stars = useMemo(() => new Set(starIds), [starIds]);
  const [scope, setScope] = useState<HoldingScope>("all");
  const [group, setGroup] = useScreenOption("brokerGroup");
  const [valueMode, setValueMode] = useScreenOption("brokerValue");
  const [sortMode, setSortMode] = useScreenOption("brokerSort");
  const [accountId, setAccountId] = useState("all");
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [openStructure, setOpenStructure] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"sort" | "filters" | null>(null);
  const [chartTicker, setChartTicker] = useState<string | null>(null);
  const [filterPrefs] = useScreenOption("positionFilters");
  const [focus, setFocus] = useState<PositionFocusFilter>("all");
  const [listId, setListId] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<{ trade: Trade; mark: OptionMark | null } | null>(null);

  const now = useNow(nextSyncAt);
  const syncWaitMs = nextSyncAt - now;
  const syncLocked = syncWaitMs > 0;

  const needsSetup = error ? ["not_connected", "not_configured"].includes(error.code) : false;
  const syncedAccounts = useMemo(() => (data?.accounts ?? []).filter((a) => !a.skipped), [data]);

  // Stocks are repriced from the shared Alpaca cache; options keep the broker's mark from the last sync.
  const symbols = useMemo(() => quotableSymbols(syncedAccounts), [syncedAccounts]);
  // The risk score and strike distance need each option's underlying price too, so those are polled as well.
  const underlyings = useMemo(
    () => [...new Set(syncedAccounts.flatMap((a) => buildStructures(a).map((s) => s.ticker.toUpperCase())))].sort(),
    [syncedAccounts]
  );
  const trackedSymbols = useMemo(() => [...new Set([...symbols, ...underlyings])].sort(), [symbols, underlyings]);
  const track = prices?.track;
  useEffect(() => {
    if (!track) return;
    track(trackedSymbols);
    return () => track([]);
  }, [track, trackedSymbols]);
  const quotes = prices?.quotes;
  const settled = Boolean(prices && (prices.waited || symbols.some((symbol) => quotes?.[symbol])));
  const accounts = useMemo(
    () => (quotes ? applyLivePrices(syncedAccounts, quotes, settled, data?.fetchedAt ?? null) : syncedAccounts),
    [syncedAccounts, quotes, settled, data?.fetchedAt]
  );
  const stockPricesAsOf = useMemo(() => {
    const times = symbols
      .map((symbol) => quotes?.[symbol]?.ts)
      .filter((ts): ts is string => Boolean(ts))
      .sort();
    return times.length ? times[times.length - 1] : (prices?.asOf ?? null);
  }, [symbols, quotes, prices?.asOf]);
  const anyStale = accounts.some((a) => a.positions.some((p) => p.priceStale));

  const failedAccounts = useMemo(() => accounts.filter((a) => a.error), [accounts]);
  // If any account couldn't refresh, its positions are old, so don't accuse the journal of being wrong.
  const gaps = useMemo(
    () => (data && failedAccounts.length === 0 ? journalGaps(trades, data.accounts) : []),
    [data, failedAccounts.length, trades]
  );
  const selected = useMemo(
    () => (accountId === "all" ? accounts : accounts.filter((a) => a.id === accountId)),
    [accounts, accountId]
  );

  const allHoldings = useMemo(() => buildHoldings(accounts, trades, new Date(), stars), [accounts, trades, stars]);
  const holdings = useMemo(
    () => (accountId === "all" ? allHoldings : allHoldings.filter((h) => h.account.id === accountId)),
    [allHoldings, accountId]
  );

  // Risk score, pace, earnings and the focus filters, judged across every account so concentration is whole.
  const thresholds = journal?.thresholds ?? DEFAULT_POSITION_RISK_THRESHOLDS;
  const insights = useMemo(
    () =>
      buildInsights(
        allHoldings.filter((h): h is StructureHolding => h.kind === "structure"),
        {
          spots: Object.fromEntries(underlyings.map((ticker) => [ticker, quotes?.[ticker]?.price])),
          marks: journal?.marks ?? {},
          earnings: journal?.earnings ?? {},
          thresholds,
          filterPrefs,
        }
      ),
    [allHoldings, underlyings, quotes, journal?.marks, journal?.earnings, thresholds, filterPrefs]
  );
  const journalValue = useMemo<BrokerJournalValue>(
    () => ({
      insights,
      thresholds,
      closeTrade: journal?.closeTrade,
      deleteTrade: journal?.deleteTrade,
      openTicker: (trade, mark) => setDrawer({ trade, mark }),
    }),
    [insights, thresholds, journal?.closeTrade, journal?.deleteTrade]
  );
  const focusOptions = useMemo(
    () => POSITION_FILTERS.filter((f) => f.id !== "all" && filterPrefs.enabled.includes(f.id)),
    [filterPrefs.enabled]
  );
  const activeFocus: PositionFocusFilter = focusOptions.some((f) => f.id === focus) ? focus : "all";
  const scoped = useMemo(() => filterHoldings(holdings, scope), [holdings, scope]);
  const focusCounts = useMemo(
    () =>
      Object.fromEntries(
        focusOptions.map((option) => [
          option.id,
          scoped.filter((h) => h.kind === "structure" && matchesInsightFilter(insights.get(h.id), option.id, filterPrefs))
            .length,
        ])
      ) as Partial<Record<PositionFocusFilter, number>>,
    [focusOptions, scoped, insights, filterPrefs]
  );
  const visible = useMemo(
    () =>
      activeFocus === "all"
        ? scoped
        : scoped.filter(
            (h) => h.kind === "structure" && matchesInsightFilter(insights.get(h.id), activeFocus, filterPrefs)
          ),
    [scoped, activeFocus, insights, filterPrefs]
  );
  const journalTrades = useMemo(() => trades.filter((trade) => trade.status === "open"), [trades]);
  const assignment = useMemo(() => assignmentDetail(journalTrades), [journalTrades]);
  const unjournaled = useMemo(() => holdings.filter(isUnjournaled), [holdings]);
  const expirySummary = useMemo(() => groupByExpiry(holdings), [holdings]);

  const tickerGroups = useMemo(
    () => (group === "ticker" ? sortTickerGroups(groupByTicker(visible), sortMode) : []),
    [group, visible, sortMode]
  );
  const accountGroups = useMemo(
    () => (group === "account" ? groupByAccount(sortHoldings(visible, sortMode), selected, scope === "all") : []),
    [group, visible, selected, scope, sortMode]
  );
  const expiryGroups = useMemo(
    () =>
      group === "expiry"
        ? groupByExpiry(visible).map((g) => ({ ...g, structures: sortHoldings(g.structures, sortMode) }))
        : [],
    [group, visible, sortMode]
  );

  const counts = useMemo(
    () =>
      Object.fromEntries(SCOPES.map((option) => [option.id, filterHoldings(holdings, option.id).length])) as Record<
        HoldingScope,
        number
      >,
    [holdings]
  );

  const totalValue = selected.reduce((sum, a) => sum + a.netValue, 0);
  const openPnl = holdings.reduce((sum, h) => sum + h.pnl, 0);
  const optionTrades = holdings.filter((h) => h.kind === "structure");
  const expiringSoon = optionTrades.filter((h) => h.kind === "structure" && h.structure.dte >= 0 && h.structure.dte <= 7).length;
  const reviewCount = holdings.filter(
    (h) =>
      h.kind === "structure" &&
      ((!h.match && h.structure.strategy != null) || needsAttention(h.structure))
  ).length;
  const exposures = useMemo(() => {
    const byTicker = new Map<string, number>();
    for (const h of holdings) {
      if (h.kind === "stock" && h.cash) continue;
      const sym = h.ticker.toUpperCase().trim();
      // Exclude CUSIPs / Treasury bills / bond IDs (which contain digits)
      if (!/^[A-Z]{1,5}([.-][A-Z])?$/.test(sym)) continue;
      byTicker.set(sym, (byTicker.get(sym) ?? 0) + h.value);
    }
    return [...byTicker.entries()]
      .map(([ticker, netValue]) => ({ ticker, netValue }))
      .sort((a, b) => Math.abs(b.netValue) - Math.abs(a.netValue));
  }, [holdings]);

  const showAccount = selected.length > 1;
  const listed = group === "ticker" ? tickerGroups.length : group === "account" ? accountGroups.length : expiryGroups.length;
  const sortLabel = BROKER_SORTS.find((option) => option.id === sortMode)?.label ?? "Attention first";
  const activeFilters = (accountId !== "all" ? 1 : 0) + (group !== "ticker" ? 1 : 0) + (activeFocus !== "all" ? 1 : 0);

  function changeGroup(next: "ticker" | "account" | "expiry") {
    setGroup(next);
    setOpenGroup(null);
    setOpenStructure(null);
  }

  function changeScope(next: HoldingScope) {
    setScope(next);
    setOpenGroup(null);
    setOpenStructure(null);
  }

  function changeFocus(next: PositionFocusFilter) {
    setFocus(next);
    setOpenGroup(null);
    setOpenStructure(null);
  }

  const lists = journal?.lists ?? [];
  const activeList = journal?.renderList && lists.some((list) => list.id === listId) ? listId : null;

  function changeAccount(next: string) {
    setAccountId(next);
    setOpenGroup(null);
    setOpenStructure(null);
  }

  function resetFilters() {
    changeScope("all");
    changeAccount("all");
    changeGroup("ticker");
    setFocus("all");
  }

  function toggleStar(targets: Holding[]) {
    const change = toggleHoldingStars(targets, starIds);
    setStarIds(change.stars);
    for (const { id, tracked } of change.track) void setTradeTracked(id, tracked).catch(() => undefined);
  }

  function addToJournal(holding: StructureHolding) {
    window.sessionStorage.setItem(
      AI_TRADE_DRAFT_KEY,
      JSON.stringify(draftFromStructure(holding.structure, holding.account))
    );
    router.push("/log?draft=ai");
  }

  const toggleGroup = (id: string) => setOpenGroup((current) => (current === id ? null : id));
  const toggleStructure = (id: string) => setOpenStructure((current) => (current === id ? null : id));

  function renderStructure(holding: StructureHolding) {
    return (
      <StructureRow
        key={holding.id}
        holding={holding}
        mode={valueMode}
        showAccount={group === "expiry" && showAccount}
        open={openStructure === holding.id}
        onToggle={() => toggleStructure(holding.id)}
        onAddToJournal={() => addToJournal(holding)}
        onToggleStar={toggleStar}
      />
    );
  }

  const bannerParts = [
    expiringSoon > 0 && `${expiringSoon} expiring within 7 days`,
    unjournaled.length > 0 && `${unjournaled.length} ${unjournaled.length === 1 ? "trade" : "trades"} not in journal`,
  ].filter(Boolean);

  const chipBase = "flex min-h-[44px] shrink-0 items-center bg-transparent";

  return (
    <OptionMarksAsOf.Provider value={data?.fetchedAt ?? null}>
      <BrokerJournalContext.Provider value={journalValue}>
      <div>
        <div className="mb-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[22px] font-extrabold tracking-[-0.4px] desk:text-[26px]">Brokers</h1>
            <p className="text-[12px] text-otto-text-dim desk:text-[12.5px]">
              {data
                ? `${accounts.length} ${accounts.length === 1 ? "account" : "accounts"} · fetched ${timeAgo(data.fetchedAt)}`
                : "Positions from Robinhood, Fidelity and more"}
              {data && <span className="hidden desk:inline"> · read-only</span>}
            </p>
            {data && (
              <p className="text-[11px] text-otto-text-faint">
                Stocks {stockPricesAsOf ? asOfText(stockPricesAsOf) : "at fetch"} · options {asOfText(data.fetchedAt)}
                {anyStale && <span className="font-semibold text-otto-amber"> · some stale</span>}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void sync()}
            disabled={syncing || !loaded || syncLocked}
            title={
              syncLocked
                ? "Brokers can be pulled once every 10 minutes. Stock prices keep updating in the meantime."
                : "Fetch current positions from your brokers"
            }
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-otto-text px-4 text-[12.5px] font-semibold text-otto-bg disabled:opacity-60"
          >
            <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
            {syncing ? "Fetching…" : syncLocked ? `Fetch in ${formatCountdown(syncWaitMs)}` : "Fetch trades"}
          </button>
        </div>

        {lists.length > 0 && journal?.renderList && (
          <div className="-mx-1 mb-2 overflow-x-auto px-1" role="tablist" aria-label="Positions and watch lists">
            <div className="flex min-w-max items-center gap-1.5">
              {[{ id: null as string | null, name: "Positions" }, ...lists].map((tab) => {
                const active = activeList === tab.id;
                return (
                  <button
                    key={tab.id ?? "positions"}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setListId(tab.id)}
                    className={`flex h-8 items-center whitespace-nowrap rounded-full px-3 text-[12px] font-semibold ${
                      active ? "bg-otto-text text-otto-bg" : "border border-otto-divider text-otto-text-dim"
                    }`}
                  >
                    {tab.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {activeList && journal?.renderList?.(activeList)}

        {!activeList && error && (
          <div className="mb-3 rounded-xl border border-otto-amber/30 bg-otto-amber-soft px-3 py-2.5 text-xs text-otto-amber">
            <div className="flex items-center gap-1.5 font-semibold">
              <Link2 size={13} />
              {needsSetup ? "Connect your brokerage" : data ? "Couldn't fetch trades" : "Couldn't load broker positions"}
            </div>
            <p className="mt-1 text-otto-text-dim">
              {needsSetup
                ? "Link Robinhood, Fidelity or another broker in Settings to see your real positions here."
                : error.message}
            </p>
            {needsSetup && (
              <Link
                href="/settings/#brokers"
                className="mt-2 inline-block rounded-full bg-otto-text px-3 py-1.5 text-[11.5px] font-semibold text-otto-bg"
              >
                Open brokerage settings
              </Link>
            )}
          </div>
        )}

        {!activeList && failedAccounts.length > 0 && (
          <div className="mb-3 rounded-xl border border-otto-amber/30 bg-otto-amber-soft px-3 py-2 text-xs text-otto-amber">
            Couldn&apos;t refresh {failedAccounts.map(accountName).join(", ")}, so its last saved positions are shown. Tap
            Fetch trades to retry.
          </div>
        )}

        {!activeList && !loaded && (
          <div className="px-1 py-10 text-center text-sm text-otto-text-faint">Loading saved positions…</div>
        )}

        {!activeList && loaded && !data && !error && (
          <div className="rounded-2xl bg-otto-surface px-4 py-8 text-center">
            <p className="text-[15px] font-bold">No positions saved yet</p>
            <p className="mx-auto mt-1 max-w-[320px] text-[13px] leading-relaxed text-otto-text-dim">
              Tap Fetch trades to pull your current positions from your brokers. They&apos;re saved, so this screen opens with
              them next time.
            </p>
          </div>
        )}

        {!activeList && data && (
          <>
            {/* Phones: one compact line. Desktop: the full set of cards. */}
            <div className="mb-2 flex items-baseline justify-between gap-3 text-[12px] text-otto-text-faint desk:hidden">
              <span>
                Net value <b className="text-[14px] font-bold text-otto-text">{fmtMoney(totalValue)}</b>
              </span>
              <span title="Open P&L across every position at your brokers, shares included. The header's Unrealized covers option trades in your journal only.">
                Open P&amp;L{" "}
                <b className={`text-[14px] font-bold ${pnlColor(openPnl)}`}>{signed(openPnl)}</b>
              </span>
            </div>
            <div className="mb-3 hidden grid-cols-5 gap-2 desk:grid">
              <Stat label="Net value" value={fmtMoney(totalValue)} />
              <Stat label="Open P&L (brokers)" value={signed(openPnl)} tone={pnlColor(openPnl)} />
              <Stat label="Option trades" value={String(optionTrades.length)} />
              <Stat
                label="Expiring in 7 days"
                value={String(expiringSoon)}
                tone={expiringSoon > 0 ? "text-otto-amber" : undefined}
              />
              <Stat
                label="Not in journal"
                value={String(unjournaled.length)}
                tone={unjournaled.length > 0 ? "text-otto-amber" : undefined}
              />
            </div>

            {(reviewCount > 0 || gaps.length > 0) && (
              <div className={gaps.length === 0 ? "desk:hidden" : undefined}>
                <AttentionBar
                  review={reviewCount}
                  notAtBroker={gaps.length}
                  reviewPanel={
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-[12.5px] font-semibold text-otto-amber">
                        {bannerParts.map((part, index) => (
                          <div key={index}>{part}</div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => changeScope(expiringSoon > 0 ? "attention" : "unjournaled")}
                        className="min-h-[44px] shrink-0 rounded-full bg-otto-text px-4 text-[12px] font-semibold text-otto-bg"
                      >
                        Show in list
                      </button>
                    </div>
                  }
                  gapsPanel={<JournalGaps gaps={gaps} savedAgo={timeAgo(data.fetchedAt)} />}
                />
              </div>
            )}

            <div className="mb-1 flex items-center gap-2 desk:flex-wrap">
              <div className="hidden w-full shrink-0 rounded-full border border-otto-divider p-0.5 desk:inline-flex desk:w-auto">
                {GROUPS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => changeGroup(option.id)}
                    className={`flex-none whitespace-nowrap rounded-full px-4 py-1.5 text-[11.5px] font-semibold ${
                      group === option.id ? "bg-otto-text text-otto-bg" : "text-otto-text-dim"
                    }`}
                  >
                    {option.long}
                  </button>
                ))}
              </div>
              <div className="-mx-1 min-w-0 flex-1 overflow-x-auto px-1 desk:mx-0 desk:flex-none desk:overflow-visible desk:px-0">
                <div className="flex items-center gap-1.5 desk:flex-wrap">
                  {SCOPES.map((option) => {
                    const active = scope === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => changeScope(option.id)}
                        aria-pressed={active}
                        className={`${chipBase} gap-1`}
                      >
                        <span
                          className={`flex h-8 items-center whitespace-nowrap rounded-full px-3 text-[12px] font-semibold ${
                            active ? "bg-otto-text text-otto-bg" : "border border-otto-divider text-otto-text-dim"
                          }`}
                        >
                          {option.label} {counts[option.id]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {accounts.length > 1 && (
                <div className="relative hidden shrink-0 desk:ml-auto desk:block">
                  <select
                    value={accountId}
                    onChange={(event) => changeAccount(event.target.value)}
                    aria-label="Account"
                    className="w-auto max-w-[210px] appearance-none truncate rounded-full border border-otto-divider bg-otto-bg py-1.5 pl-3 pr-7 text-[11px] font-semibold text-otto-text-dim"
                  >
                    <option value="all">All accounts</option>
                    {accounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {accountName(account)} · {account.name.replace(/^Robinhood /, "")}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={13}
                    className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-otto-text-faint"
                  />
                </div>
              )}
              <button
                type="button"
                onClick={() => setSheet("filters")}
                aria-label={activeFilters ? `Filters, ${activeFilters} active` : "Filters"}
                className="relative -mr-1 flex h-11 w-11 shrink-0 items-center justify-center bg-transparent text-otto-text-dim desk:hidden"
              >
                <SlidersHorizontal size={18} />
                {activeFilters > 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-otto-green" />}
              </button>
            </div>

            {focusOptions.length > 0 && (
              <div className="-mx-1 overflow-x-auto px-1">
                <div className="flex items-center gap-1.5" role="group" aria-label="Risk filters for option positions">
                  {[{ id: "all" as PositionFocusFilter, name: "All options" }, ...focusOptions].map((option) => {
                    const active = activeFocus === option.id;
                    const count = option.id === "all" ? null : (focusCounts[option.id] ?? 0);
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => changeFocus(option.id)}
                        aria-pressed={active}
                        title={option.id === "all" ? undefined : positionFilterHint(option.id, filterPrefs, thresholds)}
                        className={`${chipBase} gap-1`}
                      >
                        <span
                          className={`flex h-8 items-center whitespace-nowrap rounded-full px-3 text-[12px] font-semibold ${
                            active ? "bg-otto-text text-otto-bg" : "border border-otto-divider text-otto-text-dim"
                          }`}
                        >
                          {option.id === "all" ? option.name : positionFilterLabel(option.id, filterPrefs)}
                          {count != null && ` ${count}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSheet("sort")}
                  className="-ml-1 flex min-h-[44px] items-center gap-1.5 bg-transparent px-1 text-[12px] font-semibold text-otto-text-dim"
                >
                  <ArrowUpDown size={14} />
                  Sort: {sortLabel}
                </button>
                <PortfolioCorrelationButton exposures={exposures} />
                {exposures[0] && (
                  <button
                    type="button"
                    onClick={() => setChartTicker(exposures[0].ticker)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-otto-surface px-3 py-1.5 text-[12px] font-bold text-otto-text-dim transition-colors hover:bg-otto-surface-raise hover:text-otto-text"
                  >
                    <span>Pro chart</span>
                  </button>
                )}
              </div>
              <div className="inline-flex shrink-0 rounded-full border border-otto-divider p-0.5">
                {VALUE_MODES.map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setValueMode(mode.id)}
                    className={`min-h-[34px] whitespace-nowrap rounded-full px-3 text-[11px] font-semibold ${
                      valueMode === mode.id ? "bg-otto-text text-otto-bg" : "text-otto-text-dim"
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="desk:grid desk:grid-cols-[minmax(0,1fr)_280px] desk:items-start desk:gap-4">
              <div>
                <div className="overflow-hidden rounded-2xl border border-otto-divider">
                  <div className="hidden items-center justify-between gap-3 border-b border-otto-divider px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[0.4px] text-otto-text-faint desk:flex">
                    <span>
                      {group === "ticker"
                        ? `Combined across accounts · ${sortLabel.toLowerCase()}`
                        : group === "account"
                          ? "By account · largest first"
                          : "By expiry · soonest first"}
                    </span>
                    <span className="flex gap-4 normal-case tracking-normal">
                      <span className="w-[104px] text-right">Total</span>
                      <span className="w-[96px] text-right">Gain / loss</span>
                      <span className="w-[15px]" />
                    </span>
                  </div>

                  {listed === 0 && (
                    <div className="px-3 py-10 text-center text-sm text-otto-text-faint">
                      No {scope === "all" && activeFocus === "all" ? "positions" : "matching positions"} here.
                    </div>
                  )}

                  {group === "ticker" &&
                    tickerGroups.map((tickerGroup) => (
                      <TickerRow
                        key={tickerGroup.ticker}
                        group={tickerGroup}
                        mode={valueMode}
                        open={openGroup === tickerGroup.ticker}
                        onToggle={() => toggleGroup(tickerGroup.ticker)}
                        openStructure={openStructure}
                        onToggleStructure={toggleStructure}
                        onAddToJournal={addToJournal}
                        onToggleStar={toggleStar}
                      />
                    ))}

                  {group === "account" &&
                    accountGroups.map((accountGroup) => (
                      <AccountRow
                        key={accountGroup.account.id}
                        group={accountGroup}
                        mode={valueMode}
                        useNetValue={scope === "all"}
                        open={openGroup === accountGroup.account.id}
                        onToggle={() => toggleGroup(accountGroup.account.id)}
                      >
                        {accountGroup.holdings.length === 0 && (
                          <div className="px-3 py-4 text-center text-[12px] text-otto-text-faint">
                            No positions in this account.
                          </div>
                        )}
                        {accountGroup.structures.map(renderStructure)}
                        {accountGroup.stocks.map((holding) => (
                          <StockRow
                            key={holding.id}
                            holding={holding}
                            mode={valueMode}
                            showAccount={false}
                            onToggleStar={toggleStar}
                          />
                        ))}
                      </AccountRow>
                    ))}

                  {group === "expiry" &&
                    expiryGroups.map((expiryGroup) => (
                      <ExpirySection key={expiryGroup.expiry} group={expiryGroup} mode={valueMode}>
                        {expiryGroup.structures.map(renderStructure)}
                      </ExpirySection>
                    ))}
                </div>

                <AssignmentCashCard detail={assignment} className="mb-1 mt-4" />

                <p className="mt-3 px-1 text-[11px] leading-relaxed text-otto-text-faint">
                  Read-only from your brokers via SnapTrade. Positions, quantities, average cost and option marks come
                  from the last fetch ({new Date(data.fetchedAt).toLocaleString()}); Fetch trades is available every 10
                  minutes. Stock prices update live from Alpaca between syncs, so a stock can differ from what the broker
                  last showed. Option values only change when you fetch trades. Options you sold show what it would cost to
                  close them.
                </p>
              </div>

              <BrokerSidebar
                expiryGroups={expirySummary}
                accounts={accounts}
                unjournaled={unjournaled}
                onReview={() => changeScope("unjournaled")}
              />
            </div>
          </>
        )}

        {sheet === "sort" && (
          <SortSheet value={sortMode} onChange={setSortMode} onClose={() => setSheet(null)} />
        )}
        {sheet === "filters" && (
          <FiltersSheet
            group={group}
            onGroup={changeGroup}
            accounts={accounts.map((account) => ({
              id: account.id,
              label: `${accountName(account)} · ${account.name.replace(/^Robinhood /, "")}`,
            }))}
            accountId={accountId}
            onAccount={changeAccount}
            onReset={resetFilters}
            count={visible.length}
            onClose={() => setSheet(null)}
          />
        )}
        {drawer && (
          <PositionTickerDrawer
            trade={drawer.trade}
            optionMark={drawer.mark ?? undefined}
            onClose={() => setDrawer(null)}
          />
        )}
      </div>
        {chartTicker && (
          <StockBehaviorModal
            symbol={chartTicker}
            spotPrice={null}
            onClose={() => setChartTicker(null)}
          />
        )}
      </BrokerJournalContext.Provider>
    </OptionMarksAsOf.Provider>
  );
}
