"use client";

import { useEffect, useMemo, useState } from "react";
import { useScreenOption } from "@/hooks/useScreenOption";
import { ChevronDown } from "lucide-react";
import { useTrades } from "@/hooks/useTrades";
import { useWatchGroups } from "@/hooks/useWatchGroups";
import { useLiveQuotes } from "@/hooks/useLiveQuotes";
import { useOptionMarks } from "@/hooks/useOptionMarks";
import { Tabs } from "@/components/ui/Tabs";
import { AssignmentCashCard } from "@/components/ui/AssignmentCashCard";
import { TradeScopeToggle } from "@/components/ui/TradeScopeToggle";
import { TradeRow } from "@/components/positions/TradeRow";
import { PositionTickerDrawer } from "@/components/positions/PositionTickerDrawer";
import { PositionsScreenshotImport } from "@/components/positions/PositionsScreenshotImport";
import { BrokerPositions } from "@/components/positions/BrokerPositions";
import { brokerPortfolioAvailable } from "@/hooks/useBrokerPortfolio";
import type { ClosePayload } from "@/types/trade";
import { WatchGroupView } from "@/components/groups/WatchGroupView";
import {
  matchesPositionFocus,
  positionFocus,
  type PositionFocusFilter,
} from "@/lib/positionFocus";
import { assignmentDetail } from "@/lib/roi";
import { analyzeTradeRisk } from "@/lib/riskAnalyzer";
import { crossesEarnings } from "@/lib/earningsCache";
import {
  POSITION_FILTERS,
  positionFilterHint,
  positionFilterLabel,
} from "@/lib/positionFilters";
import { tradesInScope } from "@/lib/tradeScope";
import { useNotifications } from "@/hooks/useNotifications";
import { usePositionEarnings } from "@/hooks/usePositionEarnings";

/** 10 letters keeps Open, Tracked, and two list names readable on a phone row. */
const LIST_TAB_CHARS = 10;
const TRACKED_VIEW = "tracked";
const BROKERS_VIEW = "brokers";
// The Brokers tab takes one slot in the tab row, so one fewer list is pinned.
const PINNED_LISTS = brokerPortfolioAvailable ? 1 : 2;
function tabLabel(name: string) {
  const trimmed = name.trim();
  if (trimmed.length <= LIST_TAB_CHARS) return trimmed;
  return `${trimmed.slice(0, LIST_TAB_CHARS).trimEnd()}…`;
}

function MoreLists({
  extraGroups,
  selectedView,
  onChange,
}: {
  extraGroups: { id: string; name: string }[];
  selectedView: string;
  onChange: (value: string) => void;
}) {
  if (extraGroups.length === 0) return null;
  const extraSelected = extraGroups.some((group) => group.id === selectedView);
  return (
    <div className="relative">
      <select
        value={extraSelected ? selectedView : ""}
        onChange={(event) => {
          if (event.target.value) onChange(event.target.value);
        }}
        className={`appearance-none rounded-none border-none bg-transparent py-0 pr-5 text-sm font-semibold ${
          extraSelected ? "text-otto-text" : "text-otto-text-faint"
        }`}
        aria-label="More lists"
      >
        <option value="" disabled>
          More
        </option>
        {extraGroups.map((group) => (
          <option key={group.id} value={group.id}>
            {group.name}
          </option>
        ))}
      </select>
      <ChevronDown
        size={13}
        className="pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 text-otto-text-faint"
      />
    </div>
  );
}

export function PositionsView() {
  const { trades, closeTrade, deleteTrade, setTradeTracked, loading } = useTrades();
  const { groups, loading: groupsLoading } = useWatchGroups();
  const { preferences } = useNotifications();
  const live = useLiveQuotes(trades);
  const optionMarks = useOptionMarks(trades);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [selectedTradeId, setSelectedTradeId] = useState<string | null>(null);
  const [focusFilter, setFocusFilter] = useScreenOption("positionsFocus");
  const [trackedFilter, setTrackedFilter] = useScreenOption("trackedFocus");
  const [selectedView, setSelectedView] = useScreenOption("positionsView");
  const [tradeScope] = useScreenOption("tradeScope");
  const [filterPrefs] = useScreenOption("positionFilters");
  const scopedTrades = useMemo(
    () => tradesInScope(trades, tradeScope),
    [tradeScope, trades]
  );
  const earningsByTicker = usePositionEarnings(scopedTrades);

  const pinnedGroups = groups.slice(0, PINNED_LISTS);
  const extraGroups = groups.slice(PINNED_LISTS);

  useEffect(() => {
    if (
      groupsLoading ||
      selectedView === "positions" ||
      selectedView === TRACKED_VIEW ||
      (selectedView === BROKERS_VIEW && brokerPortfolioAvailable)
    ) {
      return;
    }
    if (!groups.some((group) => group.id === selectedView)) {
      setSelectedView("positions");
    }
  }, [groups, groupsLoading, selectedView, setSelectedView]);

  const selectedGroup = groups.find((group) => group.id === selectedView);
  const assignment = useMemo(
    () => assignmentDetail(scopedTrades),
    [scopedTrades]
  );

  function changeView(value: string) {
    setSelectedView(value);
    setExpanded(null);
    setClosingId(null);
    setSelectedTradeId(null);
  }

  const openWithFocus = useMemo(() => {
    const open = scopedTrades.filter((trade) => trade.status === "open");
    const perTicker = new Map<string, number>();
    for (const trade of open) {
      perTicker.set(trade.ticker, (perTicker.get(trade.ticker) ?? 0) + 1);
    }
    return open
      .map((trade) => {
        const earningsDate =
          earningsByTicker[trade.ticker.toUpperCase()]?.earningsDate ?? null;
        return {
          trade,
          focus: positionFocus(
            trade,
            live[trade.ticker],
            optionMarks[trade.id],
            preferences.positionRiskThresholds
          ),
          riskScore: analyzeTradeRisk(trade, {
            spot: live[trade.ticker]?.price,
            earningsDate,
            sameTickerOpenTrades: perTicker.get(trade.ticker) ?? 1,
          }).score,
          earnings: crossesEarnings(trade.expiry, earningsDate),
        };
      })
      .sort(
        (a, b) =>
          a.trade.expiry.localeCompare(b.trade.expiry) ||
          a.trade.ticker.localeCompare(b.trade.ticker)
      );
  }, [
    scopedTrades,
    live,
    optionMarks,
    earningsByTicker,
    preferences.positionRiskThresholds,
  ]);

  // Only the filters turned on in settings are shown. If the saved choice was
  // turned off, fall back to the first one still on.
  const filterOptions = useMemo(
    () => POSITION_FILTERS.filter((filter) => filterPrefs.enabled.includes(filter.id)),
    [filterPrefs.enabled]
  );
  // Open and Tracked each remember their own selected filter.
  const trackedView = selectedView === TRACKED_VIEW;
  const selectedFilter = trackedView ? trackedFilter : focusFilter;
  const activeFilter = filterOptions.some((filter) => filter.id === selectedFilter)
    ? selectedFilter
    : (filterOptions[0]?.id ?? "all");

  const matchesFilter = useMemo(
    () =>
      (
        item: (typeof openWithFocus)[number],
        filter: PositionFocusFilter
      ) =>
        matchesPositionFocus(item.focus, filter, {
          riskScore: item.riskScore,
          crossesEarnings: item.earnings,
          riskMin: filterPrefs.riskMin,
          expiringDays: filterPrefs.expiringDays,
        }),
    [filterPrefs.riskMin, filterPrefs.expiringDays]
  );
  // The filters run over every open trade on Open, and over starred trades on Tracked.
  const pool = useMemo(
    () =>
      trackedView
        ? openWithFocus.filter(({ trade }) => trade.tracked)
        : openWithFocus,
    [openWithFocus, trackedView]
  );
  const listed = useMemo(
    () =>
      pool
        .filter((item) => matchesFilter(item, activeFilter))
        .map(({ trade }) => trade),
    [activeFilter, matchesFilter, pool]
  );
  const focusCounts = useMemo(
    () =>
      Object.fromEntries(
        filterOptions.map((option) => [
          option.id,
          pool.filter((item) => matchesFilter(item, option.id)).length,
        ])
      ) as Partial<Record<PositionFocusFilter, number>>,
    [filterOptions, matchesFilter, pool]
  );

  async function onConfirmClose(id: string, payload: ClosePayload) {
    await closeTrade(id, payload);
    setClosingId(null);
    setExpanded(null);
  }

  async function onDelete(id: string) {
    await deleteTrade(id);
    if (selectedTradeId === id) setSelectedTradeId(null);
    setClosingId(null);
    setExpanded(null);
  }

  return (
    <div>
      <div className="mb-3.5">
        <Tabs
          value={selectedView}
          onChange={changeView}
          end={
            extraGroups.length > 0 ? (
              <MoreLists
                extraGroups={extraGroups}
                selectedView={selectedView}
                onChange={changeView}
              />
            ) : undefined
          }
          options={[
            { value: "positions", label: "Open", title: "Open positions" },
            {
              value: TRACKED_VIEW,
              label: "Tracked",
              title: "Trades you starred to follow closely",
            },
            ...(brokerPortfolioAvailable
              ? [
                  {
                    value: BROKERS_VIEW,
                    label: "Brokers",
                    title: "Live positions from your connected brokers",
                  },
                ]
              : []),
            ...pinnedGroups.map((group) => ({
              value: group.id,
              label: tabLabel(group.name),
              title: group.name,
            })),
          ]}
        />
      </div>

      {selectedView === BROKERS_VIEW && brokerPortfolioAvailable ? (
        <BrokerPositions />
      ) : selectedGroup ? (
        <WatchGroupView group={selectedGroup} />
      ) : (
        <>
          <div className="mb-2 overflow-x-auto pb-1">
            <div className="flex min-w-max items-center gap-2">
              <TradeScopeToggle className="shrink-0" compact />
              <div className="inline-flex shrink-0 rounded-full border border-otto-divider p-0.5">
              {filterOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => {
                    if (trackedView) setTrackedFilter(option.id);
                    else setFocusFilter(option.id);
                    setExpanded(null);
                    setClosingId(null);
                  }}
                  className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ${
                    activeFilter === option.id
                      ? "bg-otto-text text-otto-bg"
                      : "text-otto-text-dim"
                  }`}
                >
                  {positionFilterLabel(option.id, filterPrefs)}{" "}
                  {focusCounts[option.id] ?? 0}
                </button>
              ))}
              </div>
            </div>
          </div>
          <div className="mb-2 px-1 text-[11px] text-otto-text-faint">
            {trackedView && "Trades you starred. "}
            {positionFilterHint(
              activeFilter,
              filterPrefs,
              preferences.positionRiskThresholds
            )}
          </div>

          {!loading && openWithFocus.length === 0 && (
            <div className="px-1 py-10 text-center text-sm text-otto-text-faint">
              No open trades. Closed trades stay on Performance.
            </div>
          )}
          {!loading && trackedView && openWithFocus.length > 0 && pool.length === 0 && (
            <div className="px-1 py-8 text-center text-sm text-otto-text-faint">
              Nothing tracked here yet. Tap the star on an open position to
              follow it closely.
            </div>
          )}
          {!loading && pool.length > 0 && listed.length === 0 && (
            <div className="px-1 py-8 text-center text-sm text-otto-text-faint">
              {trackedView ? "No tracked trades match" : "No positions match"} this
              filter. Try another one above.
            </div>
          )}

          <div>
            {listed.map((t) => (
              <TradeRow
                key={t.id}
                t={t}
                open={expanded === t.id}
                onToggle={() => setExpanded(expanded === t.id ? null : t.id)}
                closing={closingId === t.id}
                onStartClose={() => setClosingId(t.id)}
                onCancelClose={() => setClosingId(null)}
                onConfirmClose={(payload) => onConfirmClose(t.id, payload)}
                onDelete={() => void onDelete(t.id)}
                onTickerClick={() => setSelectedTradeId(t.id)}
                onToggleTracked={() =>
                  void setTradeTracked(t.id, !t.tracked).catch(() => undefined)
                }
                live={live[t.ticker]}
                optionMark={optionMarks[t.id]}
                riskThresholds={preferences.positionRiskThresholds}
                earningsDate={earningsByTicker[t.ticker.toUpperCase()]?.earningsDate}
                earningsTiming={earningsByTicker[t.ticker.toUpperCase()]?.earningsTiming}
                sameTickerOpenTrades={
                  openWithFocus.filter((item) => item.trade.ticker === t.ticker).length
                }
              />
            ))}
          </div>
          {!trackedView && (
            <>
              <AssignmentCashCard detail={assignment} className="mb-3 mt-5" />
              <PositionsScreenshotImport quotes={live} marks={optionMarks} />
            </>
          )}
          {selectedTradeId &&
            trades.find((trade) => trade.id === selectedTradeId) && (
              <PositionTickerDrawer
                trade={trades.find((trade) => trade.id === selectedTradeId)!}
                optionMark={optionMarks[selectedTradeId]}
                onClose={() => setSelectedTradeId(null)}
              />
            )}
        </>
      )}
    </div>
  );
}
