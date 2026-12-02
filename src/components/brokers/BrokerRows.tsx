"use client";

import type { MouseEvent, ReactNode } from "react";
import { ChevronDown, Star } from "lucide-react";
import { fmtDate, fmtMoney, tickerAvatarColor } from "@/lib/pnl";
import { useAccountName } from "@/hooks/useAccountName";
import { strikesLabel, type BrokerPosition, type BrokerStructure } from "@/lib/brokerPortfolio";
import {
  type AccountGroup,
  type ExpiryGroup,
  type Holding,
  type StockHolding,
  type StructureHolding,
  type TickerGroup,
} from "@/lib/brokerGroups";

export type ValueMode = "total" | "gain";

/** Stars or unstars these holdings together. */
export type ToggleStar = (holdings: Holding[]) => void;

const starTitle = (starred: boolean) => (starred ? "Tracked closely. Tap to untrack." : "Tap to track closely.");

/** A star inside a clickable row: the row's click handler spots it through `data-star-toggle`. */
function StarMark({ starred, label }: { starred: boolean; label: string }) {
  return (
    <span
      data-star-toggle
      role="img"
      aria-label={`${label}: ${starred ? "tracked" : "not tracked"}`}
      title={starTitle(starred)}
      className="-mx-1 shrink-0 p-1"
    >
      <Star
        size={15}
        className={starred ? "text-otto-amber" : "text-otto-text-faint"}
        fill={starred ? "currentColor" : "none"}
      />
    </span>
  );
}

/** A star on a row that isn't itself a button. */
function StarButton({ starred, label, onToggle }: { starred: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={starred}
      aria-label={`Track ${label} closely`}
      title={starTitle(starred)}
      className="-mx-1 shrink-0 bg-transparent p-1"
    >
      <Star
        size={15}
        className={starred ? "text-otto-amber" : "text-otto-text-faint"}
        fill={starred ? "currentColor" : "none"}
      />
    </button>
  );
}

/** Click handler for a row button that holds a `StarMark`. */
function rowClick(onStar: () => void, onRow: () => void) {
  return (event: MouseEvent) => {
    if ((event.target as HTMLElement).closest("[data-star-toggle]")) {
      onStar();
      return;
    }
    onRow();
  };
}

export const signed = (n: number) => `${n >= 0 ? "+" : ""}${fmtMoney(n)}`;
export const pnlColor = (n: number | null) =>
  n == null || n === 0 ? "text-otto-text-dim" : n > 0 ? "text-otto-green" : "text-otto-red";

const units = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3))));

export function Avatar({ ticker }: { ticker: string }) {
  return (
    <div
      className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full text-[12.5px] font-bold"
      style={{ background: tickerAvatarColor(ticker) }}
    >
      {ticker.slice(0, 2)}
    </div>
  );
}

const CHIP_TONES = {
  shares: "bg-otto-green-soft text-otto-green",
  strategy: "bg-otto-amber-soft text-otto-amber",
  journal: "border border-otto-green text-otto-green",
  plain: "bg-otto-surface-raise text-otto-text-dim",
} as const;

export function Chip({ tone, children }: { tone: keyof typeof CHIP_TONES; children: ReactNode }) {
  return (
    <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${CHIP_TONES[tone]}`}>
      {children}
    </span>
  );
}

/** "Put Credit Spread" -> "Put credit spread"; with a count: "2 put credit spreads". */
function strategyChip(label: string, count: number): string {
  const lower = label.toLowerCase();
  return count > 1 ? `${count} ${lower}s` : lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * The main figure on a row. On a phone the chosen metric is large with the other beneath it; on a desktop
 * both sit in fixed columns (Total, then Gain/loss) and the chosen one is emphasized.
 */
export function Values({ value, pnl, mode }: { value: number | null; pnl: number | null; mode: ValueMode }) {
  const total = mode === "total";
  const totalCls = total
    ? "order-1 text-[14.5px] font-bold desk:order-1 desk:text-[14px]"
    : "order-2 mt-0.5 text-[11.5px] text-otto-text-faint desk:order-1 desk:mt-0 desk:text-[14px] desk:font-medium desk:text-otto-text-dim";
  const gainCls = total
    ? `order-2 mt-0.5 text-[11.5px] desk:order-2 desk:mt-0 desk:text-[14px] desk:font-medium ${pnlColor(pnl)}`
    : `order-1 text-[14.5px] font-bold desk:order-2 desk:text-[14px] ${pnlColor(pnl)}`;
  return (
    <div className="flex shrink-0 flex-col items-end whitespace-nowrap text-right desk:flex-row desk:items-baseline desk:gap-4">
      <div className={`${totalCls} desk:w-[104px]`}>{value == null ? "—" : fmtMoney(value)}</div>
      <div className={`${gainCls} desk:w-[96px]`}>{pnl == null ? "—" : signed(pnl)}</div>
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

/** Everything about one option structure: prices, max profit/loss, legs, and the add-to-journal action. */
export function StructureDetail({
  holding,
  onAddToJournal,
}: {
  holding: StructureHolding;
  onAddToJournal: () => void;
}) {
  const accountName = useAccountName();
  const s = holding.structure;
  const perContract = s.openPremium == null ? null : s.openPremium * 100 * s.contracts;
  return (
    <div className="px-1 pb-[18px] pl-3 pt-0.5">
      <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 pt-2.5 desk:grid-cols-4">
        <Detail
          label={s.debit ? "Opening debit" : "Opening credit"}
          value={s.openPremium == null ? "—" : `$${s.openPremium.toFixed(2)} · ${fmtMoney(perContract ?? 0)}`}
        />
        <Detail label="Mark now" value={s.markPremium == null ? "—" : `$${s.markPremium.toFixed(2)}`} />
        <Detail
          label="Max profit"
          value={s.maxProfit == null ? "Unlimited" : fmtMoney(s.maxProfit)}
          tone="text-otto-green"
        />
        <Detail label="Max loss" value={s.maxLoss == null ? "Unlimited" : fmtMoney(s.maxLoss)} tone="text-otto-red" />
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
        <span className="text-[11.5px] text-otto-text-faint">
          {accountName(holding.account)} · {holding.account.name}
        </span>
        {holding.match ? (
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
          <span className="text-[11.5px] text-otto-text-faint">Uncovered short calls aren&apos;t a journal strategy.</span>
        )}
      </div>
    </div>
  );
}

/** "480/460P · Dec 11 · 3d left · 66% of max" */
function StructureLine({ s }: { s: BrokerStructure }) {
  const dteText = s.dte < 0 ? "expired" : s.dte <= 7 ? `${s.dte}d left` : `${s.dte}d`;
  const dteTone = s.dte <= 2 ? "font-semibold text-otto-red" : s.dte <= 7 ? "font-semibold text-otto-amber" : "";
  const losing = s.pnl < 0 && s.maxLoss != null && s.maxLoss > 0;
  return (
    <>
      {strikesLabel(s)} · {fmtDate(s.expiry)} · <span className={dteTone}>{dteText}</span>
      {losing ? (
        <>
          {" · "}
          <span className="font-semibold text-otto-red">{Math.round((-s.pnl / (s.maxLoss ?? 1)) * 100)}% of max loss</span>
        </>
      ) : s.captured != null ? (
        ` · ${Math.round(s.captured * 100)}% of max`
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// By ticker
// ---------------------------------------------------------------------------

function tickerDetail(group: TickerGroup): ReactNode {
  const { structures } = group;
  if (structures.length === 1) return <StructureLine s={structures[0].structure} />;
  if (structures.length > 1) {
    const shown = structures.slice(0, 2).map((h) => `${strikesLabel(h.structure)} ${fmtDate(h.structure.expiry)}`);
    const more = structures.length > 2 ? ` · +${structures.length - 2} more` : "";
    return `${shown.join(" · ")}${more}`;
  }
  if (group.cash) return "Money market fund";
  if (group.avgCost != null) {
    return `Avg cost ${fmtMoney(group.avgCost)}${group.accountCount > 1 ? " · combined" : ""}`;
  }
  return null;
}

function tickerSubtitle(group: TickerGroup): string {
  if (group.cash) return "Cash fund";
  if (group.accountCount > 1) return `${group.accountCount} accounts`;
  if (group.holdings.length > 1) return `${group.holdings.length} positions`;
  return "1 account";
}

function strategyCounts(structures: StructureHolding[]): { label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { structure } of structures) counts.set(structure.label, (counts.get(structure.label) ?? 0) + 1);
  return [...counts.entries()].map(([label, count]) => ({ label, count }));
}

/** One ticker across every account, expandable into per-account sub-rows. */
export function TickerRow({
  group,
  mode,
  open,
  onToggle,
  openStructure,
  onToggleStructure,
  onAddToJournal,
  onToggleStar,
}: {
  group: TickerGroup;
  mode: ValueMode;
  open: boolean;
  onToggle: () => void;
  openStructure: string | null;
  onToggleStructure: (id: string) => void;
  onAddToJournal: (holding: StructureHolding) => void;
  onToggleStar: ToggleStar;
}) {
  return (
    <div className="border-b border-otto-divider last:border-b-0">
      <button
        type="button"
        onClick={rowClick(() => onToggleStar(group.holdings), onToggle)}
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 bg-transparent px-3 py-[13px] text-left"
      >
        <Avatar ticker={group.ticker} />
        <div className="min-w-0 flex-1 desk:flex desk:items-center desk:gap-4">
          <div className="shrink-0 desk:w-[118px]">
            <div className="text-[15px] font-bold">{group.ticker}</div>
            <div className="text-[11.5px] text-otto-text-faint">{tickerSubtitle(group)}</div>
          </div>
          <div className="mt-1 min-w-0 flex-1 desk:mt-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {group.cash && <Chip tone="plain">Cash sweep</Chip>}
              {!group.cash && group.shares > 0 && <Chip tone="shares">Shares {units(group.shares)}</Chip>}
              {strategyCounts(group.structures).map(({ label, count }) => (
                <Chip key={label} tone="strategy">
                  {strategyChip(label, count)}
                </Chip>
              ))}
              {group.journaled && <Chip tone="journal">In journal</Chip>}
            </div>
            <div className="mt-1 line-clamp-2 text-[11.5px] text-otto-text-faint">{tickerDetail(group)}</div>
          </div>
        </div>
        <Values value={group.value} pnl={group.pnl} mode={mode} />
        <StarMark starred={group.starred} label={group.ticker} />
        <ChevronDown
          size={15}
          className={`shrink-0 text-otto-text-faint transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open && (
        <div className="mx-2 mb-3 rounded-xl bg-otto-surface">
          {group.holdings.map((holding, index) => (
            <div key={holding.id} className={index > 0 ? "border-t border-otto-divider" : undefined}>
              {holding.kind === "stock" ? (
                <SubStockRow holding={holding} mode={mode} onToggleStar={() => onToggleStar([holding])} />
              ) : (
                <SubStructureRow
                  holding={holding}
                  mode={mode}
                  onToggleStar={() => onToggleStar([holding])}
                  open={openStructure === holding.id}
                  onToggle={() => onToggleStructure(holding.id)}
                  onAddToJournal={() => onAddToJournal(holding)}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function SubStockRow({
  holding,
  mode,
  onToggleStar,
}: {
  holding: StockHolding;
  mode: ValueMode;
  onToggleStar: () => void;
}) {
  const accountName = useAccountName();
  const { position } = holding;
  return (
    <div className="flex items-center gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1 desk:flex desk:items-center desk:gap-4">
        <div className="truncate text-[12.5px] font-semibold desk:w-[150px] desk:shrink-0">
          {accountName(holding.account)}
        </div>
        <div className="truncate text-[11.5px] text-otto-text-faint">
          {units(position.units)} @ ${position.price?.toFixed(2) ?? "—"}
        </div>
      </div>
      <Values value={holding.value} pnl={position.pnl} mode={mode} />
      <StarButton starred={holding.starred} label={`${position.symbol} in ${accountName(holding.account)}`} onToggle={onToggleStar} />
    </div>
  );
}

function SubStructureRow({
  holding,
  mode,
  open,
  onToggle,
  onAddToJournal,
  onToggleStar,
}: {
  holding: StructureHolding;
  mode: ValueMode;
  open: boolean;
  onToggle: () => void;
  onAddToJournal: () => void;
  onToggleStar: () => void;
}) {
  const accountName = useAccountName();
  const s = holding.structure;
  return (
    <div>
      <button type="button" onClick={rowClick(onToggleStar, onToggle)} aria-expanded={open} className="flex w-full items-center gap-3 px-3 py-2.5 text-left">
        <div className="min-w-0 flex-1 desk:flex desk:items-center desk:gap-4">
          <div className="truncate text-[12.5px] font-semibold desk:w-[150px] desk:shrink-0">
            {accountName(holding.account)}
          </div>
          <div className="truncate text-[11.5px] text-otto-text-faint">
            {s.label} · <StructureLine s={s} />
          </div>
        </div>
        <Values value={holding.value} pnl={holding.pnl} mode={mode} />
        <StarMark starred={holding.starred} label={`${s.ticker} ${s.label} in ${accountName(holding.account)}`} />
        <ChevronDown
          size={14}
          className={`shrink-0 text-otto-text-faint transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && <StructureDetail holding={holding} onAddToJournal={onAddToJournal} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rows used inside By account and By expiry (one position per row)
// ---------------------------------------------------------------------------

export function StructureRow({
  holding,
  mode,
  showAccount,
  open,
  onToggle,
  onAddToJournal,
  onToggleStar,
}: {
  holding: StructureHolding;
  mode: ValueMode;
  showAccount: boolean;
  open: boolean;
  onToggle: () => void;
  onAddToJournal: () => void;
  onToggleStar: ToggleStar;
}) {
  const accountName = useAccountName();
  const s = holding.structure;
  return (
    <div className="border-b border-otto-divider last:border-b-0">
      <button type="button" onClick={rowClick(() => onToggleStar([holding]), onToggle)} aria-expanded={open} className="flex w-full items-center gap-2.5 bg-transparent px-3 py-[13px] text-left">
        <Avatar ticker={s.ticker} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="shrink-0 text-[15px] font-bold">{s.ticker}</span>
            <Chip tone="strategy">{strategyChip(s.label, 1)}</Chip>
            {holding.match && <Chip tone="journal">In journal</Chip>}
          </div>
          <div className="mt-1 truncate text-[11.5px] text-otto-text-faint">
            <StructureLine s={s} /> · {s.contracts}x{showAccount && ` · ${accountName(holding.account)}`}
          </div>
        </div>
        <Values value={holding.value} pnl={holding.pnl} mode={mode} />
        <StarMark starred={holding.starred} label={`${s.ticker} ${s.label}`} />
        <ChevronDown
          size={15}
          className={`shrink-0 text-otto-text-faint transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && <StructureDetail holding={holding} onAddToJournal={onAddToJournal} />}
    </div>
  );
}

export function StockRow({
  holding,
  mode,
  showAccount,
  onToggleStar,
}: {
  holding: StockHolding;
  mode: ValueMode;
  showAccount: boolean;
  onToggleStar: ToggleStar;
}) {
  const accountName = useAccountName();
  const { position } = holding;
  const kind = position.kind === "stock" ? null : position.kind === "mutualfund" ? "fund" : position.kind;
  return (
    <div className="flex items-center gap-2.5 border-b border-otto-divider px-3 py-[13px] last:border-b-0">
      <Avatar ticker={position.symbol} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="shrink-0 text-[15px] font-bold">{position.symbol}</span>
          {holding.cash ? <Chip tone="plain">Cash sweep</Chip> : <Chip tone="shares">Shares {units(position.units)}</Chip>}
          {kind && !holding.cash && <span className="text-[10.5px] font-semibold uppercase text-otto-text-faint">{kind}</span>}
        </div>
        <div className="mt-1 truncate text-[11.5px] text-otto-text-faint">
          {units(position.units)} @ ${position.price?.toFixed(2) ?? "—"}
          {showAccount && ` · ${accountName(holding.account)}`}
        </div>
      </div>
      <Values value={holding.value} pnl={position.pnl} mode={mode} />
      <StarButton starred={holding.starred} label={position.symbol} onToggle={() => onToggleStar([holding])} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// By account
// ---------------------------------------------------------------------------

export function AccountRow({
  group,
  mode,
  useNetValue,
  open,
  onToggle,
  children,
}: {
  group: AccountGroup;
  mode: ValueMode;
  /** Show the account's full net value (including cash) rather than the sum of the listed positions. */
  useNetValue: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const accountName = useAccountName();
  const { account } = group;
  return (
    <div className="border-b border-otto-divider last:border-b-0">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-2.5 bg-transparent px-3 py-[13px] text-left">
        <Avatar ticker={account.broker} />
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-bold">{accountName(account)}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="text-[11.5px] text-otto-text-faint">{account.name}</span>
            {group.structures.length > 0 && <Chip tone="strategy">{group.structures.length} options</Chip>}
            {group.stocks.length > 0 && <Chip tone="shares">{group.stocks.length} stocks</Chip>}
          </div>
        </div>
        <Values value={useNetValue ? account.netValue : group.value} pnl={group.pnl} mode={mode} />
        <ChevronDown
          size={15}
          className={`shrink-0 text-otto-text-faint transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && <div className="mx-2 mb-3 rounded-xl bg-otto-surface">{children}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// By expiry
// ---------------------------------------------------------------------------

export function ExpirySection({ group, mode, children }: { group: ExpiryGroup; mode: ValueMode; children: ReactNode }) {
  const dteText = group.dte < 0 ? "expired" : group.dte === 0 ? "today" : `${group.dte}d`;
  const tone = group.dte <= 2 ? "font-semibold text-otto-red" : group.dte <= 7 ? "font-semibold text-otto-amber" : "";
  return (
    <section className="border-b border-otto-divider last:border-b-0">
      <div className="flex items-center gap-3 bg-otto-surface px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <span className="text-[13.5px] font-bold">{fmtDate(group.expiry)}</span>
          <span className="ml-2 text-[11.5px] text-otto-text-faint">
            {group.structures.length} {group.structures.length === 1 ? "trade" : "trades"} ·{" "}
            <span className={tone}>{dteText}</span>
          </span>
        </div>
        <Values value={group.value} pnl={group.pnl} mode={mode} />
        <span className="w-[15px] shrink-0" />
      </div>
      {children}
    </section>
  );
}