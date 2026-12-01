"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Link2, RefreshCw } from "lucide-react";
import { useTrades } from "@/hooks/useTrades";
import { useBrokerPortfolio } from "@/hooks/useBrokerPortfolio";
import {
  buildStructures,
  draftFromStructure,
  journalMatch,
  stockLines,
  strikesLabel,
  type BrokerAccount,
  type BrokerPosition,
  type BrokerStructure,
} from "@/lib/brokerPortfolio";
import { AI_TRADE_DRAFT_KEY } from "@/lib/aiTradeDraft";
import { fmtDate, fmtMoney, tickerAvatarColor } from "@/lib/pnl";

type Scope = "all" | "options" | "stocks";

const SCOPES: { id: Scope; label: string }[] = [
  { id: "all", label: "All" },
  { id: "options", label: "Options" },
  { id: "stocks", label: "Stocks" },
];

function timeAgo(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.round(hours / 24)} d ago`;
}

const signed = (n: number) => `${n >= 0 ? "+" : ""}${fmtMoney(n)}`;
const pnlColor = (n: number | null) =>
  n == null || n === 0 ? "text-otto-text-dim" : n > 0 ? "text-otto-green" : "text-otto-red";
const shortAccount = (a: BrokerAccount) => `${a.broker} ${a.masked.replace("****", "·")}`;

function Avatar({ ticker }: { ticker: string }) {
  return (
    <div
      className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full text-[12.5px] font-bold"
      style={{ background: tickerAvatarColor(ticker) }}
    >
      {ticker.slice(0, 2)}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-otto-divider px-3 py-2.5">
      <div className="text-[11px] text-otto-text-faint">{label}</div>
      <div className={`mt-0.5 text-[15px] font-bold ${tone ?? ""}`}>{value}</div>
    </div>
  );
}

function Detail({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <div className="mb-[3px] text-[10.5px] text-otto-text-faint">{label}</div>
      <div className={`text-[13px] font-semibold ${tone ?? ""}`}>{value}</div>
    </div>
  );
}

function legText(leg: BrokerPosition) {
  const side = leg.units < 0 ? "Sold" : "Bought";
  const right = leg.optionType === "CALL" ? "C" : "P";
  return `${side} ${Math.abs(leg.units)}× ${leg.strike}${right}`;
}

function StructureRow({
  structure,
  account,
  showAccount,
  open,
  onToggle,
  journaled,
  onAddToJournal,
}: {
  structure: BrokerStructure;
  account: BrokerAccount;
  showAccount: boolean;
  open: boolean;
  onToggle: () => void;
  journaled: boolean;
  onAddToJournal: () => void;
}) {
  const s = structure;
  const dteTone = s.dte <= 2 ? "text-otto-red" : s.dte <= 7 ? "text-otto-amber" : "text-otto-text-faint";
  const perContract = s.openPremium == null ? null : s.openPremium * 100 * s.contracts;

  return (
    <div className="border-b border-otto-divider last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-2.5 bg-transparent px-1 py-[13px] text-left"
      >
        <Avatar ticker={s.ticker} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-[7px]">
            <span className="shrink-0 text-[15px] font-bold">{s.ticker}</span>
            <span className="truncate text-xs font-semibold text-otto-text-faint">{s.label}</span>
            {journaled && (
              <span className="shrink-0 rounded-full bg-otto-green-soft px-1.5 py-0.5 text-[10px] font-semibold text-otto-green">
                In journal
              </span>
            )}
          </div>
          <div className="mt-0.5 truncate text-xs text-otto-text-faint">
            {strikesLabel(s)} · exp {fmtDate(s.expiry)} · {s.contracts}x ·{" "}
            <span className={dteTone}>{s.dte < 0 ? "expired" : `${s.dte}d`}</span>
            {showAccount && ` · ${shortAccount(account)}`}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className={`text-[14.5px] font-bold ${pnlColor(s.pnl)}`}>{signed(s.pnl)}</div>
          <div className="mt-0.5 whitespace-nowrap text-[11.5px] text-otto-text-faint">
            {s.captured != null ? `${Math.round(s.captured * 100)}% of max` : fmtMoney(s.marketValue)}
          </div>
        </div>
        <ChevronDown
          size={15}
          className={`shrink-0 text-otto-text-faint transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="px-1 pb-[18px] pl-3 pt-0.5">
          <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 pt-2.5 desk:grid-cols-4">
            <Detail
              label={s.debit ? "Opening debit" : "Opening credit"}
              value={
                s.openPremium == null
                  ? "—"
                  : `$${s.openPremium.toFixed(2)} · ${fmtMoney(perContract ?? 0)}`
              }
            />
            <Detail label="Mark now" value={s.markPremium == null ? "—" : `$${s.markPremium.toFixed(2)}`} />
            <Detail
              label="Max profit"
              value={s.maxProfit == null ? "Unlimited" : fmtMoney(s.maxProfit)}
              tone="text-otto-green"
            />
            <Detail
              label="Max loss"
              value={s.maxLoss == null ? "Unlimited" : fmtMoney(s.maxLoss)}
              tone="text-otto-red"
            />
          </div>

          <div className="mt-3.5 overflow-x-auto rounded-xl border border-otto-divider">
            <table className="w-full text-[12px]">
              <thead className="text-left text-otto-text-faint">
                <tr>
                  <th className="px-2.5 py-1.5 font-medium">Leg</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Avg</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">Now</th>
                  <th className="px-2.5 py-1.5 text-right font-medium">P&amp;L</th>
                </tr>
              </thead>
              <tbody>
                {s.legs.map((leg) => (
                  <tr key={`${leg.optionType}-${leg.strike}-${leg.units}`} className="border-t border-otto-divider">
                    <td className="px-2.5 py-1.5 font-medium">{legText(leg)}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">${leg.costBasis?.toFixed(2) ?? "—"}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums">${leg.price?.toFixed(2) ?? "—"}</td>
                    <td className={`px-2.5 py-1.5 text-right tabular-nums ${pnlColor(leg.pnl)}`}>
                      {leg.pnl == null ? "—" : signed(leg.pnl)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11.5px] text-otto-text-faint">{shortAccount(account)} · {account.name}</span>
            {journaled ? (
              <span className="text-[12px] font-semibold text-otto-green">Already in your journal</span>
            ) : s.strategy ? (
              <button
                type="button"
                onClick={onAddToJournal}
                className="rounded-full border border-otto-green px-4 py-2 text-[12.5px] font-bold text-otto-green"
              >
                Add to journal
              </button>
            ) : (
              <span className="text-[11.5px] text-otto-text-faint">
                Uncovered short calls aren&apos;t a journal strategy.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function StockRow({
  position,
  account,
  showAccount,
}: {
  position: BrokerPosition;
  account: BrokerAccount;
  showAccount: boolean;
}) {
  const kind = position.kind === "stock" ? null : position.kind === "mutualfund" ? "fund" : position.kind;
  const units = Number.isInteger(position.units) ? position.units : Number(position.units.toFixed(3));
  return (
    <div className="flex items-center gap-2.5 border-b border-otto-divider px-1 py-[13px] last:border-b-0">
      <Avatar ticker={position.symbol} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-baseline gap-[7px]">
          <span className="shrink-0 text-[15px] font-bold">{position.symbol}</span>
          {kind && <span className="truncate text-xs font-semibold uppercase text-otto-text-faint">{kind}</span>}
        </div>
        <div className="mt-0.5 truncate text-xs text-otto-text-faint">
          {units} @ ${position.price?.toFixed(2) ?? "—"}
          {showAccount && ` · ${shortAccount(account)}`}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className="text-[14.5px] font-bold">{fmtMoney(position.marketValue ?? 0)}</div>
        <div className={`mt-0.5 whitespace-nowrap text-[11.5px] ${pnlColor(position.pnl)}`}>
          {position.pnl == null ? "—" : signed(position.pnl)}
        </div>
      </div>
    </div>
  );
}

export function BrokerPositions() {
  const router = useRouter();
  const { trades } = useTrades();
  const { data, loaded, syncing, error, sync } = useBrokerPortfolio();
  const [scope, setScope] = useState<Scope>("all");
  const [accountId, setAccountId] = useState("all");
  const [expanded, setExpanded] = useState<string | null>(null);

  const needsSetup = error ? ["not_connected", "not_configured"].includes(error.code) : false;
  const accounts = useMemo(() => (data?.accounts ?? []).filter((a) => !a.skipped), [data]);
  const failedAccounts = useMemo(() => accounts.filter((a) => a.error), [accounts]);
  const selected = useMemo(
    () => (accountId === "all" ? accounts : accounts.filter((a) => a.id === accountId)),
    [accounts, accountId]
  );

  const rows = useMemo(
    () => ({
      structures: selected.flatMap((account) =>
        buildStructures(account).map((structure) => ({ structure, account }))
      ),
      stocks: selected.flatMap((account) => stockLines(account).map((position) => ({ position, account }))),
    }),
    [selected]
  );
  const structures = useMemo(
    () =>
      rows.structures
        .map((row) => ({ ...row, match: journalMatch(row.structure, trades) }))
        .sort(
          (a, b) =>
            a.structure.expiry.localeCompare(b.structure.expiry) ||
            a.structure.ticker.localeCompare(b.structure.ticker)
        ),
    [rows.structures, trades]
  );

  const totalValue = selected.reduce((sum, a) => sum + a.netValue, 0);
  const openPnl =
    structures.reduce((sum, row) => sum + row.structure.pnl, 0) +
    rows.stocks.reduce((sum, row) => sum + (row.position.pnl ?? 0), 0);
  const notJournaled = structures.filter((row) => !row.match && row.structure.strategy).length;
  const showAccount = selected.length > 1;

  function addToJournal(structure: BrokerStructure, account: BrokerAccount) {
    window.sessionStorage.setItem(AI_TRADE_DRAFT_KEY, JSON.stringify(draftFromStructure(structure, account)));
    router.push("/log?draft=ai");
  }

  const showOptions = scope !== "stocks" && structures.length > 0;
  const showStocks = scope !== "options" && rows.stocks.length > 0;

  return (
    <div>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[26px] font-extrabold tracking-[-0.4px]">Brokers</h1>
          <p className="text-[12.5px] text-otto-text-dim">
            {data
              ? `Saved ${timeAgo(data.fetchedAt)} · read-only`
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

      <div className={`mb-2 flex flex-wrap items-center gap-2 ${data ? "" : "hidden"}`}>
        <div className="inline-flex shrink-0 rounded-full border border-otto-divider p-0.5">
          {SCOPES.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => setScope(option.id)}
              className={`whitespace-nowrap rounded-full px-3 py-1.5 text-[11px] font-semibold ${
                scope === option.id ? "bg-otto-text text-otto-bg" : "text-otto-text-dim"
              }`}
            >
              {option.label}{" "}
              {option.id === "all"
                ? structures.length + rows.stocks.length
                : option.id === "options"
                  ? structures.length
                  : rows.stocks.length}
            </button>
          ))}
        </div>
        {accounts.length > 1 && (
          <div className="relative min-w-0">
            <select
              value={accountId}
              onChange={(event) => {
                setAccountId(event.target.value);
                setExpanded(null);
              }}
              aria-label="Account"
              className="max-w-[210px] appearance-none truncate rounded-full border border-otto-divider bg-transparent py-1.5 pl-3 pr-7 text-[11px] font-semibold text-otto-text-dim"
            >
              <option value="all">All accounts</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {shortAccount(account)} · {account.name.replace(/^Robinhood /, "")}
                </option>
              ))}
            </select>
            <ChevronDown
              size={13}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-otto-text-faint"
            />
          </div>
        )}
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
          Couldn&apos;t refresh {failedAccounts.map(shortAccount).join(", ")}, so its last saved positions are shown.
          Tap Sync now to retry.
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
          <div className="mb-3 grid grid-cols-2 gap-2 desk:grid-cols-4">
            <Stat label="Account value" value={fmtMoney(totalValue)} />
            <Stat label="Open P&L" value={signed(openPnl)} tone={pnlColor(openPnl)} />
            <Stat label="Option trades" value={String(structures.length)} />
            <Stat
              label="Not in journal"
              value={String(notJournaled)}
              tone={notJournaled > 0 ? "text-otto-amber" : undefined}
            />
          </div>

          {showOptions && (
            <section className="mb-5">
              <div className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-[0.4px] text-otto-text-faint">
                Options · soonest expiry first
              </div>
              {structures.map(({ structure, account, match }) => (
                <StructureRow
                  key={structure.id}
                  structure={structure}
                  account={account}
                  showAccount={showAccount}
                  open={expanded === structure.id}
                  onToggle={() => setExpanded(expanded === structure.id ? null : structure.id)}
                  journaled={Boolean(match)}
                  onAddToJournal={() => addToJournal(structure, account)}
                />
              ))}
            </section>
          )}

          {showStocks && (
            <section className="mb-5">
              <div className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-[0.4px] text-otto-text-faint">
                Stocks, funds &amp; crypto
              </div>
              {rows.stocks.map(({ position, account }, index) => (
                <StockRow
                  key={`${account.id}-${position.symbol}-${index}`}
                  position={position}
                  account={account}
                  showAccount={showAccount}
                />
              ))}
            </section>
          )}

          {!showOptions && !showStocks && (
            <div className="px-1 py-10 text-center text-sm text-otto-text-faint">
              No {scope === "all" ? "positions" : scope} in {accountId === "all" ? "your accounts" : "this account"}.
            </div>
          )}

          <p className="px-1 text-[11px] text-otto-text-faint">
            Read-only from your brokers via SnapTrade. Last synced {new Date(data.fetchedAt).toLocaleString()}; tap Sync
            now for current positions. Prices can lag the broker by a few minutes.
          </p>
        </>
      )}
    </div>
  );
}
