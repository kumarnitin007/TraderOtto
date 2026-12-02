"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Link2, RefreshCw } from "lucide-react";
import { useTrades } from "@/hooks/useTrades";
import { useBrokerPortfolio } from "@/hooks/useBrokerPortfolio";
import { useScreenOption } from "@/hooks/useScreenOption";
import { draftFromStructure } from "@/lib/brokerPortfolio";
import {
  buildHoldings,
  filterHoldings,
  groupByAccount,
  groupByExpiry,
  groupByTicker,
  isUnjournaled,
  type Holding,
  type HoldingScope,
  type StructureHolding,
} from "@/lib/brokerGroups";
import { journalGaps } from "@/lib/brokerReconcile";
import { toggleHoldingStars } from "@/lib/brokerStars";
import { JournalGaps } from "@/components/brokers/JournalGaps";
import { BrokerSidebar } from "@/components/brokers/BrokerSidebar";
import { ReviewCallout } from "@/components/brokers/ReviewCallout";
import {
  AccountRow,
  ExpirySection,
  StockRow,
  StructureRow,
  TickerRow,
  pnlColor,
  signed,
} from "@/components/brokers/BrokerRows";
import { useAccountName } from "@/hooks/useAccountName";
import { AI_TRADE_DRAFT_KEY } from "@/lib/aiTradeDraft";
import { fmtMoney } from "@/lib/pnl";
import type { Trade } from "@/types/trade";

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

const HEADINGS = {
  ticker: "Combined across accounts · sorted by attention",
  account: "By account · largest first",
  expiry: "By expiry · soonest first",
} as const;

function timeAgo(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} d ago`;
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
  const { trades, setTradeTracked } = useTrades();
  const portfolio = useBrokerPortfolio();
  return <BrokerScreen trades={trades} setTradeTracked={setTradeTracked} {...portfolio} />;
}

/** The Brokers screen for a given portfolio; split from the data hooks so it can be rendered with sample data. */
export function BrokerScreen({
  trades,
  setTradeTracked,
  data,
  loaded,
  syncing,
  error,
  sync,
}: ReturnType<typeof useBrokerPortfolio> & {
  trades: Trade[];
  setTradeTracked: (id: string, tracked: boolean) => Promise<void>;
}) {
  const router = useRouter();
  const accountName = useAccountName();
  const [starIds, setStarIds] = useScreenOption("brokerStars");
  const stars = useMemo(() => new Set(starIds), [starIds]);
  const [scope, setScope] = useState<HoldingScope>("all");
  const [group, setGroup] = useScreenOption("brokerGroup");
  const [valueMode, setValueMode] = useScreenOption("brokerValue");
  const [accountId, setAccountId] = useState("all");
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [openStructure, setOpenStructure] = useState<string | null>(null);

  const needsSetup = error ? ["not_connected", "not_configured"].includes(error.code) : false;
  const accounts = useMemo(() => (data?.accounts ?? []).filter((a) => !a.skipped), [data]);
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

  const holdings = useMemo(() => buildHoldings(selected, trades, new Date(), stars), [selected, trades, stars]);
  const visible = useMemo(() => filterHoldings(holdings, scope), [holdings, scope]);
  const unjournaled = useMemo(() => holdings.filter(isUnjournaled), [holdings]);
  const expirySummary = useMemo(() => groupByExpiry(holdings), [holdings]);

  const tickerGroups = useMemo(() => (group === "ticker" ? groupByTicker(visible) : []), [group, visible]);
  const accountGroups = useMemo(
    () => (group === "account" ? groupByAccount(visible, selected, scope === "all") : []),
    [group, visible, selected, scope]
  );
  const expiryGroups = useMemo(() => (group === "expiry" ? groupByExpiry(visible) : []), [group, visible]);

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
  const showAccount = selected.length > 1;
  const listed = group === "ticker" ? tickerGroups.length : group === "account" ? accountGroups.length : expiryGroups.length;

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

  return (
    <div>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[26px] font-extrabold tracking-[-0.4px]">Brokers</h1>
          <p className="text-[12.5px] text-otto-text-dim">
            {data
              ? `${accounts.length} ${accounts.length === 1 ? "account" : "accounts"} · synced ${timeAgo(data.fetchedAt)} · read-only`
              : "Positions from Robinhood, Fidelity and more"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void sync()}
          disabled={syncing || !loaded}
          className="flex shrink-0 items-center gap-1.5 rounded-full bg-otto-text px-3.5 py-2 text-[12.5px] font-semibold text-otto-bg disabled:opacity-60"
        >
          <RefreshCw size={14} className={syncing ? "animate-spin" : ""} />
          {syncing ? "Syncing…" : "Sync now"}
        </button>
      </div>

      {error && (
        <div className="mb-3 rounded-xl border border-otto-amber/30 bg-otto-amber-soft px-3 py-2.5 text-xs text-otto-amber">
          <div className="flex items-center gap-1.5 font-semibold">
            <Link2 size={13} />
            {needsSetup ? "Connect your brokerage" : data ? "Couldn't sync" : "Couldn't load broker positions"}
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

      {failedAccounts.length > 0 && (
        <div className="mb-3 rounded-xl border border-otto-amber/30 bg-otto-amber-soft px-3 py-2 text-xs text-otto-amber">
          Couldn&apos;t refresh {failedAccounts.map(accountName).join(", ")}, so its last saved positions are shown. Tap
          Sync now to retry.
        </div>
      )}

      {!loaded && <div className="px-1 py-10 text-center text-sm text-otto-text-faint">Loading saved positions…</div>}

      {loaded && !data && !error && (
        <div className="rounded-2xl bg-otto-surface px-4 py-8 text-center">
          <p className="text-[15px] font-bold">No positions saved yet</p>
          <p className="mx-auto mt-1 max-w-[320px] text-[13px] leading-relaxed text-otto-text-dim">
            Tap Sync now to fetch your current positions from your brokers. They&apos;re saved, so this screen opens with
            them next time.
          </p>
        </div>
      )}

      {data && (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 desk:grid-cols-5">
            <Stat label="Net value" value={fmtMoney(totalValue)} />
            <Stat label="Open P&L" value={signed(openPnl)} tone={pnlColor(openPnl)} />
            <div className="hidden desk:block">
              <Stat label="Option trades" value={String(optionTrades.length)} />
            </div>
            <div className="hidden desk:block">
              <Stat
                label="Expiring in 7 days"
                value={String(expiringSoon)}
                tone={expiringSoon > 0 ? "text-otto-amber" : undefined}
              />
            </div>
            <div className="hidden desk:block">
              <Stat
                label="Not in journal"
                value={String(unjournaled.length)}
                tone={unjournaled.length > 0 ? "text-otto-amber" : undefined}
              />
            </div>
          </div>

          {bannerParts.length > 0 && (
            <ReviewCallout count={unjournaled.length || expiringSoon} className="mb-3 desk:hidden">
              <div className="flex items-center justify-between gap-3">
                <div className="text-[12.5px] font-semibold text-otto-amber">
                  {bannerParts.map((part, index) => (
                    <div key={index}>{part}</div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => changeScope(expiringSoon > 0 ? "attention" : "unjournaled")}
                  className="shrink-0 rounded-full bg-otto-text px-3.5 py-1.5 text-[12px] font-semibold text-otto-bg"
                >
                  Show in list
                </button>
              </div>
            </ReviewCallout>
          )}

          {gaps.length > 0 && <JournalGaps gaps={gaps} savedAgo={timeAgo(data.fetchedAt)} />}

          <div className="mb-2 flex flex-wrap items-center gap-2">
            <div className="flex w-full rounded-full border border-otto-divider p-0.5 desk:inline-flex desk:w-auto">
              {GROUPS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => changeGroup(option.id)}
                  className={`flex-1 whitespace-nowrap rounded-full px-4 py-1.5 text-[11.5px] font-semibold desk:flex-none ${
                    group === option.id ? "bg-otto-text text-otto-bg" : "text-otto-text-dim"
                  }`}
                >
                  <span className="desk:hidden">{option.short}</span>
                  <span className="hidden desk:inline">{option.long}</span>
                </button>
              ))}
            </div>
            <div className="-mx-1 max-w-full overflow-x-auto px-1 pb-0.5">
              <div className="inline-flex shrink-0 rounded-full border border-otto-divider p-0.5">
                {SCOPES.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => changeScope(option.id)}
                    className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ${
                      scope === option.id ? "bg-otto-text text-otto-bg" : "text-otto-text-dim"
                    }`}
                  >
                    {option.label} {counts[option.id]}
                  </button>
                ))}
              </div>
            </div>
            {accounts.length > 1 && (
              <div className="relative min-w-0">
                <select
                  value={accountId}
                  onChange={(event) => {
                    setAccountId(event.target.value);
                    setOpenGroup(null);
                    setOpenStructure(null);
                  }}
                  aria-label="Account"
                  className="max-w-[210px] appearance-none truncate rounded-full border border-otto-divider bg-transparent py-1.5 pl-3 pr-7 text-[11px] font-semibold text-otto-text-dim"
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
            <div className="ml-auto inline-flex shrink-0 rounded-full border border-otto-divider p-0.5">
              {VALUE_MODES.map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setValueMode(mode.id)}
                  className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ${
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
                <div className="flex items-center justify-between gap-3 border-b border-otto-divider px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[0.4px] text-otto-text-faint">
                  <span>{HEADINGS[group]}</span>
                  <span className="hidden gap-4 normal-case tracking-normal desk:flex">
                    <span className="w-[104px] text-right">Total</span>
                    <span className="w-[96px] text-right">Gain / loss</span>
                    <span className="w-[15px]" />
                  </span>
                </div>

                {listed === 0 && (
                  <div className="px-3 py-10 text-center text-sm text-otto-text-faint">
                    No {scope === "all" ? "positions" : "matching positions"} here.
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

              <p className="mt-3 px-1 text-[11px] leading-relaxed text-otto-text-faint">
                Read-only from your brokers via SnapTrade. Last synced {new Date(data.fetchedAt).toLocaleString()}; tap
                Sync now for current positions. Prices can lag the broker by a few minutes. Total $ is market value;
                options you sold show what it would cost to close them.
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
    </div>
  );
}
