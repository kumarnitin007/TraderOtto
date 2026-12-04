"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Banknote,
  BarChart3,
  Bell,
  Check,
  Copy,
  Download,
  Lock,
  Info,
  Landmark,
  Maximize2,
  MoreHorizontal,
  Pencil,
  Receipt,
  Settings,
  Trash2,
  Upload,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { AddButton, EYEBROW, FallbackRateNote, HoldingHistoryCard } from "@/components/banks/BanksCards";
import { BanksActivity, BanksPerformance } from "@/components/banks/BanksInsights";
import { BanksBills, BanksOverview } from "@/components/banks/BanksOverview";
import { OttoPreferencesEntry } from "@/components/settings/OttoPreferences";
import {
  SettingsDetailScreen,
  SettingsPageHeader,
  SettingsRow,
} from "@/components/settings/SettingsPrimitives";
import {
  DataTransferButton,
  DataTransferCard,
  DataTransferNotice,
  DataTransferRow,
} from "@/components/settings/DataTransferPrimitives";
import { ActionSheet, SheetAction } from "@/components/ui/ActionSheet";
import { useBanks } from "@/hooks/useBanks";
import { useBills } from "@/hooks/useBills";
import { ModuleNav } from "@/components/nav/ModuleNav";
import { useScreenOption } from "@/hooks/useScreenOption";
import {
  ACCOUNT_KIND_LABEL,
  DEPOSIT_TREATMENT,
  accountBucket,
  countryFromCurrency,
  daysUntil,
  depositReference,
  depositWhen,
  displayCurrency,
  duplicateHoldingIds,
  FALLBACK_INR_PER_USD,
  fetchApproxInrPerUsd,
  HOLDING_SORTS,
  maturityOutlook,
  money,
  moneyWhole,
  netWorth,
  notesWithDepositReference,
  sortHoldings,
  toHome,
  totalsRate,
  usesMultipleCurrencies,
  type HoldingSort,
} from "@/lib/banks";
import {
  BANKS_PREFERENCES_EVENT,
  readBanksPreferences,
  writeBanksPreferences,
  type BanksPreferences,
} from "@/lib/banksPreferences";
import { accountMatchKey, depositMatchKey, ottoSheets, parseBankSheets, planBankImport, type ParsedTransfer } from "@/lib/banksTransfer";
import { holdingHistory } from "@/lib/banksHistory";
import { WrongExcelPasswordError, decryptXlsx, encryptXlsx, isEncryptedXlsx } from "@/lib/excelEncrypt";
import { saveBlob } from "@/lib/saveFile";
import { XLSX_MIME } from "@/lib/vault/xlsxExport";
import { billStatus, billWhen, monthKey, pendingBills } from "@/lib/bills";
import { fmtDate } from "@/lib/pnl";
import {
  ACCOUNT_KINDS,
  BANK_CURRENCIES,
  DEPOSIT_KINDS,
  DEPOSIT_PAYOUTS,
  DEPOSIT_RENEWS,
  type BankAccount,
  type BankAccountInput,
  type BankCurrency,
  type BankDeposit,
  type BankDepositInput,
  type BankSnapshot,
  type DepositPayout,
  type DepositRenew,
} from "@/types/bank";

type BanksTab = "overview" | "holdings" | "bills" | "activity" | "performance" | "settings";
type HoldingRef = { kind: "account"; id: string } | { kind: "deposit"; id: string };
type EditorState = { kind: "account" | "deposit"; id?: string };

const TABS: { id: BanksTab; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Overview", icon: Wallet },
  { id: "holdings", label: "Holdings", icon: Landmark },
  { id: "bills", label: "Bills", icon: Receipt },
  { id: "activity", label: "Activity", icon: Bell },
  { id: "performance", label: "Performance", icon: BarChart3 },
  { id: "settings", label: "Settings", icon: Settings },
];

const PAYOUT_LABEL: Record<DepositPayout, string> = {
  maturity: "At maturity",
  monthly: "Monthly",
  quarterly: "Quarterly",
};

const RENEW_LABEL: Record<DepositRenew, string> = {
  close: "Close at maturity",
  auto: "Auto renew",
};

const EMPTY_ACCOUNT: BankAccountInput = {
  country: "us",
  kind: "checking",
  institution: "",
  nickname: "",
  owner: "",
  currency: "USD",
  balance: 0,
  last4: "",
  accountNumber: "",
  routing: "",
  nominee: "",
  notes: "",
};

const EMPTY_DEPOSIT: BankDepositInput = {
  country: "in",
  kind: "fd",
  institution: "",
  nickname: "",
  owner: "",
  currency: "INR",
  principal: 0,
  rate: null,
  payout: "maturity",
  startedOn: null,
  maturesOn: null,
  renew: "close",
  nominee: "",
  notes: "",
  closed: false,
};

export function BanksWorkspace() {
  const banks = useBanks();
  const lifeBills = useBills();
  const [tab, setTab] = useScreenOption("banksTab");
  const [prefs, setPrefs] = useState<BanksPreferences>({ home: "USD", inrPerUsd: null });
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [sheet, setSheet] = useState<HoldingRef | null>(null);
  const [detail, setDetail] = useState<HoldingRef | null>(null);
  const [amountEdit, setAmountEdit] = useState<HoldingRef | null>(null);
  const [info, setInfo] = useState<HoldingRef | null>(null);
  const [notice, setNotice] = useState("");
  const multi = usesMultipleCurrencies(banks.accounts, banks.deposits);
  const entryCurrency = displayCurrency(banks.accounts, banks.deposits, prefs.home);

  useEffect(() => {
    const sync = () => setPrefs(readBanksPreferences());
    sync();
    window.addEventListener(BANKS_PREFERENCES_EVENT, sync);
    return () => window.removeEventListener(BANKS_PREFERENCES_EVENT, sync);
  }, []);

  function savePrefs(next: BanksPreferences) {
    setPrefs(next);
    writeBanksPreferences(next);
  }

  const today = new Date();
  const pending = pendingBills(lifeBills.bills, today);
  const paidBills = lifeBills.bills.filter((bill) => {
    const status = billStatus(bill, today);
    return status.active && status.paid;
  });
  const laterBills = lifeBills.bills
    .filter((bill) => !billStatus(bill, today).active)
    .map((bill) => ({ id: bill.id, name: bill.name, amount: bill.amount, note: billWhen(bill) }));

  async function setBillPaid(id: string, paid: boolean) {
    const bill = lifeBills.bills.find((item) => item.id === id);
    if (!bill) return;
    setNotice("");
    try {
      await lifeBills.save({ ...bill, paidMonth: paid ? monthKey(today) : null }, bill.id);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not update this bill.");
    }
  }

  function openDetail(ref: HoldingRef) {
    setSheet(null);
    setDetail(ref);
  }

  function openEditor(next: EditorState) {
    setSheet(null);
    setDetail(null);
    setEditor(next);
  }

  async function onSaveAccount(input: BankAccountInput) {
    setNotice("");
    try {
      await banks.saveAccount(input, editor?.kind === "account" ? editor.id : undefined);
      setEditor(null);
      setTab("holdings");
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not save this account.");
    }
  }

  async function onSaveDeposit(input: BankDepositInput) {
    setNotice("");
    try {
      await banks.saveDeposit(input, editor?.kind === "deposit" ? editor.id : undefined);
      setEditor(null);
      setTab("holdings");
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not save this deposit.");
    }
  }

  const sheetAccount = sheet?.kind === "account" ? banks.accounts.find((item) => item.id === sheet.id) : undefined;
  const sheetDeposit = sheet?.kind === "deposit" ? banks.deposits.find((item) => item.id === sheet.id) : undefined;
  const detailAccount = detail?.kind === "account" ? banks.accounts.find((item) => item.id === detail.id) : undefined;
  const detailDeposit = detail?.kind === "deposit" ? banks.deposits.find((item) => item.id === detail.id) : undefined;
  const amountAccount = amountEdit?.kind === "account" ? banks.accounts.find((item) => item.id === amountEdit.id) : undefined;
  const amountDeposit = amountEdit?.kind === "deposit" ? banks.deposits.find((item) => item.id === amountEdit.id) : undefined;
  const infoAccount = info?.kind === "account" ? banks.accounts.find((item) => item.id === info.id) : undefined;
  const infoDeposit = info?.kind === "deposit" ? banks.deposits.find((item) => item.id === info.id) : undefined;
  const editingAccount = editor?.kind === "account" && editor.id ? banks.accounts.find((item) => item.id === editor.id) ?? null : null;
  const editingDeposit = editor?.kind === "deposit" && editor.id ? banks.deposits.find((item) => item.id === editor.id) ?? null : null;

  return (
    <div className="mx-auto max-w-[720px] pb-28 desk:max-w-none">
      {banks.error && <p className="mb-3 rounded-xl bg-otto-red-soft px-3.5 py-3 text-[12px] text-otto-red">{banks.error}</p>}
      {notice && <p className="mb-3 rounded-xl bg-otto-red-soft px-3.5 py-3 text-[12px] text-otto-red">{notice}</p>}
      {tab === "overview" && (
        <BanksOverview
          accounts={banks.accounts}
          deposits={banks.deposits}
          snapshots={banks.snapshots}
          prefs={prefs}
          loading={banks.loading}
          pending={pending}
          billsError={lifeBills.error}
          onPrefs={savePrefs}
          onAdd={() => openEditor({ kind: "account" })}
          onOpenAccount={(id) => setSheet({ kind: "account", id })}
          onOpenDeposit={(id) => openDetail({ kind: "deposit", id })}
          onOpenSettings={() => setTab("settings")}
          onOpenBills={() => setTab("bills")}
          onPayBill={(id) => void setBillPaid(id, true)}
        />
      )}
      {tab === "bills" && (
        <BanksBills
          pending={pending.filter((row) => row.bill.dueSet)}
          noDue={pending.filter((row) => !row.bill.dueSet)}
          paid={paidBills.map((bill) => ({ id: bill.id, name: bill.name, amount: bill.amount }))}
          later={laterBills}
          loading={lifeBills.loading}
          error={lifeBills.error}
          readonly={lifeBills.readonly}
          onPayBill={(id) => void setBillPaid(id, true)}
          onUndoBill={(id) => void setBillPaid(id, false)}
        />
      )}
      {tab === "holdings" && (
        <Holdings
          accounts={banks.accounts}
          deposits={banks.deposits}
          prefs={prefs}
          loading={banks.loading}
          onAdd={() => openEditor({ kind: "account" })}
          onOpenAccount={(id) => setSheet({ kind: "account", id })}
          onOpenDeposit={(id) => setSheet({ kind: "deposit", id })}
          onOpenSettings={() => setTab("settings")}
        />
      )}
      {tab === "activity" && (
        <BanksActivity
          accounts={banks.accounts}
          deposits={banks.deposits}
          snapshots={banks.snapshots}
          prefs={prefs}
          loading={banks.loading}
          readonly={banks.readonly}
          onOpenDeposit={(id) => openDetail({ kind: "deposit", id })}
          onOpenAccount={(id) => setSheet({ kind: "account", id })}
          onMarkMatured={(id) => {
            const deposit = banks.deposits.find((item) => item.id === id);
            if (deposit) void banks.saveDeposit({ ...deposit, closed: true }, id).catch((cause) => setNotice(cause instanceof Error ? cause.message : "Could not update this deposit."));
          }}
          onUpdateDeposit={(id) => setAmountEdit({ kind: "deposit", id })}
        />
      )}
      {tab === "performance" && (
        <BanksPerformance
          accounts={banks.accounts}
          deposits={banks.deposits}
          snapshots={banks.snapshots}
          prefs={prefs}
          historyNote={banks.historyNote}
          onPrefs={savePrefs}
          onOpenSettings={() => setTab("settings")}
        />
      )}
      {tab === "settings" && (
        <BanksSettings
          prefs={prefs}
          multi={multi}
          accounts={banks.accounts}
          deposits={banks.deposits}
          readonly={banks.readonly}
          onPrefs={savePrefs}
          onClear={() => banks.clearAll()}
          onImport={async (parsed) => {
            for (const account of parsed.accounts) {
              const existing = banks.accounts.find((item) => accountMatchKey(item) === accountMatchKey(account));
              await banks.saveAccount(account, existing?.id);
            }
            for (const deposit of parsed.deposits) {
              const existing = banks.deposits.find((item) => depositMatchKey(item) === depositMatchKey(deposit));
              await banks.saveDeposit(deposit, existing?.id);
            }
          }}
        />
      )}
      <ModuleNav workspace="banks" label="Banks navigation" items={TABS.map((item) => (item.id === "bills" ? { ...item, badge: pending.length } : item))} active={tab} onSelect={setTab} />

      {sheetAccount && (
        <ActionSheet
          title={sheetAccount.nickname || sheetAccount.institution}
          subtitle={`${ACCOUNT_KIND_LABEL[sheetAccount.kind]} · ${sheetAccount.currency} · ${money(sheetAccount.balance, sheetAccount.currency)}`}
          icon={Landmark}
          onClose={() => setSheet(null)}
        >
          <SheetAction
            icon={Banknote}
            label="Update balance"
            onClick={() => {
              setAmountEdit({ kind: "account", id: sheetAccount.id });
              setSheet(null);
            }}
          />
          <SheetAction
            icon={Info}
            label="Account info"
            onClick={() => {
              setInfo({ kind: "account", id: sheetAccount.id });
              setSheet(null);
            }}
          />
          <SheetAction icon={Maximize2} label="View" onClick={() => openDetail({ kind: "account", id: sheetAccount.id })} />
          <SheetAction icon={Pencil} label="Edit" onClick={() => openEditor({ kind: "account", id: sheetAccount.id })} />
          <SheetAction
            icon={Trash2}
            label="Remove"
            tone="danger"
            onClick={() => {
              void banks.removeAccount(sheetAccount.id);
              setSheet(null);
            }}
          />
        </ActionSheet>
      )}
      {sheetDeposit && (
        <ActionSheet
          title={sheetDeposit.nickname || sheetDeposit.institution}
          subtitle={`${DEPOSIT_TREATMENT[sheetDeposit.kind].label} · ${sheetDeposit.currency} · ${money(sheetDeposit.principal, sheetDeposit.currency)}`}
          icon={Landmark}
          onClose={() => setSheet(null)}
        >
          <SheetAction
            icon={Banknote}
            label="Update balance"
            onClick={() => {
              setAmountEdit({ kind: "deposit", id: sheetDeposit.id });
              setSheet(null);
            }}
          />
          <SheetAction
            icon={Info}
            label="Deposit info"
            onClick={() => {
              setInfo({ kind: "deposit", id: sheetDeposit.id });
              setSheet(null);
            }}
          />
          <SheetAction icon={Maximize2} label="View" onClick={() => openDetail({ kind: "deposit", id: sheetDeposit.id })} />
          <SheetAction icon={Pencil} label="Edit" onClick={() => openEditor({ kind: "deposit", id: sheetDeposit.id })} />
          <SheetAction
            icon={Check}
            label={sheetDeposit.closed ? "Mark open" : "Mark matured"}
            onClick={() => {
              void banks.saveDeposit({ ...sheetDeposit, closed: !sheetDeposit.closed }, sheetDeposit.id);
              setSheet(null);
            }}
          />
          <SheetAction
            icon={Trash2}
            label="Remove"
            tone="danger"
            onClick={() => {
              void banks.removeDeposit(sheetDeposit.id);
              setSheet(null);
            }}
          />
        </ActionSheet>
      )}

      {amountAccount && (
        <AmountUpdate
          title={amountAccount.nickname || amountAccount.institution}
          label="Balance"
          hint={accountBucket(amountAccount.kind) === "liabilities" ? "Enter the amount still owed." : "This replaces the saved balance."}
          currency={amountAccount.currency}
          initial={String(amountAccount.balance)}
          readonly={banks.readonly}
          onClose={() => setAmountEdit(null)}
          onSave={async (balance) => {
            const { id, ...input } = amountAccount;
            await banks.saveAccount({ ...input, balance }, id);
            setAmountEdit(null);
          }}
        />
      )}
      {amountDeposit && (
        <AmountUpdate
          title={amountDeposit.nickname || amountDeposit.institution}
          label="Principal"
          hint="This replaces the saved principal."
          currency={amountDeposit.currency}
          initial={String(amountDeposit.principal)}
          readonly={banks.readonly}
          onClose={() => setAmountEdit(null)}
          onSave={async (principal) => {
            const { id, ...input } = amountDeposit;
            await banks.saveDeposit({ ...input, principal }, id);
            setAmountEdit(null);
          }}
        />
      )}
      {infoAccount && <AccountInfo account={infoAccount} onClose={() => setInfo(null)} onEdit={() => openEditor({ kind: "account", id: infoAccount.id })} />}
      {infoDeposit && <DepositInfo deposit={infoDeposit} onClose={() => setInfo(null)} onEdit={() => openEditor({ kind: "deposit", id: infoDeposit.id })} />}
      {detailAccount && (
        <AccountDetail
          account={detailAccount}
          snapshots={banks.snapshots}
          onClose={() => setDetail(null)}
          onEdit={() => openEditor({ kind: "account", id: detailAccount.id })}
        />
      )}
      {detailDeposit && (
        <DepositDetail
          deposit={detailDeposit}
          snapshots={banks.snapshots}
          onClose={() => setDetail(null)}
          onEdit={() => openEditor({ kind: "deposit", id: detailDeposit.id })}
        />
      )}
      {editor && (
        <Editor
          initialKind={editor.kind}
          account={editingAccount}
          deposit={editingDeposit}
          currency={entryCurrency}
          multi={multi}
          readonly={banks.readonly}
          onClose={() => setEditor(null)}
          onSaveAccount={(input) => void onSaveAccount(input)}
          onSaveDeposit={(input) => void onSaveDeposit(input)}
        />
      )}
    </div>
  );
}

const GROUP_LIMIT = 6;

function Holdings({
  accounts,
  deposits,
  prefs,
  loading,
  onAdd,
  onOpenAccount,
  onOpenDeposit,
  onOpenSettings,
}: {
  accounts: BankAccount[];
  deposits: BankDeposit[];
  prefs: BanksPreferences;
  loading: boolean;
  onAdd: () => void;
  onOpenAccount: (id: string) => void;
  onOpenDeposit: (id: string) => void;
  onOpenSettings: () => void;
}) {
  const today = new Date();
  const openDeposits = deposits
    .filter((item) => !item.closed)
    .sort((left, right) => (daysUntil(left.maturesOn, today) ?? 9_999) - (daysUntil(right.maturesOn, today) ?? 9_999));
  const groups = [
    { id: "cash", label: "Cash", accounts: accounts.filter((item) => accountBucket(item.kind) === "cash"), deposits: [] as BankDeposit[] },
    { id: "deposits", label: "Deposits", accounts: [] as BankAccount[], deposits: [...openDeposits, ...deposits.filter((item) => item.closed)] },
    { id: "trading", label: "Trading", accounts: accounts.filter((item) => item.kind === "trading"), deposits: [] as BankDeposit[] },
    { id: "owed", label: "Cards and loans", accounts: accounts.filter((item) => accountBucket(item.kind) === "liabilities"), deposits: [] as BankDeposit[] },
  ].filter((group) => group.accounts.length || group.deposits.length);
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState<HoldingSort>("group");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const shown = filter === "all" ? groups : groups.filter((group) => group.id === filter);
  const shownAccounts = shown.flatMap((group) => group.accounts);
  const shownDeposits = shown.flatMap((group) => group.deposits);
  const { rate, fallback } = totalsRate(accounts, deposits, prefs.inrPerUsd);
  const duplicates = duplicateHoldingIds(accounts, deposits);
  const flat = sortHoldings(shownAccounts, shownDeposits, sort, prefs.home, rate);
  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[26px] font-extrabold tracking-[-0.4px]">Holdings</h1>
        <AddButton onClick={onAdd} />
      </div>
      {groups.length > 0 && (
        <div className="mt-4 flex flex-col gap-3 rounded-2xl bg-otto-surface px-5 py-4 desk:flex-row desk:items-center desk:justify-between">
          <HoldingsTotal
            accounts={shownAccounts}
            deposits={shownDeposits}
            prefs={prefs}
            rate={rate}
            fallback={fallback}
            onOpenSettings={onOpenSettings}
          />
          <div className="flex min-w-0 items-center gap-2">
            {groups.length > 1 && (
              <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1 desk:pb-0">
                <FilterChip label="All" active={filter === "all"} onClick={() => setFilter("all")} />
                {groups.map((group) => (
                  <FilterChip key={group.id} label={group.label} active={filter === group.id} onClick={() => setFilter(group.id)} />
                ))}
              </div>
            )}
            <div className="ml-auto shrink-0">
              <HoldingSortMenu sort={sort} onSort={setSort} />
            </div>
          </div>
        </div>
      )}
      {groups.length === 0 && (
        <p className="mt-4 rounded-2xl bg-otto-surface px-4 py-5 text-[13px] text-otto-text-dim">
          {loading ? "Loading accounts…" : "Checking, deposits, trading balances, cards, and loans go here."}
        </p>
      )}
      {sort === "group" ? (
        <div className="mt-3 space-y-3 desk:columns-2 desk:gap-3 desk:space-y-0">
          {shown.map((group) => {
            const rows = [
              ...group.accounts.map((item) => (
                <AccountHolding key={item.id} item={item} prefs={prefs} rate={rate} duplicate={duplicates.has(item.id)} onOpen={onOpenAccount} />
              )),
              ...group.deposits.map((item) => (
                <DepositHolding key={item.id} item={item} prefs={prefs} rate={rate} duplicate={duplicates.has(item.id)} onOpen={onOpenDeposit} />
              )),
            ];
            const collapsible = filter === "all" && rows.length > GROUP_LIMIT;
            const open = expanded[group.id] || !collapsible;
            return (
              <div key={group.id} className="overflow-hidden rounded-2xl bg-otto-surface desk:mb-3 desk:break-inside-avoid">
                <GroupHeading label={group.label} accounts={group.accounts} deposits={group.deposits} prefs={prefs} rate={rate} />
                <div className="divide-y divide-otto-divider">{open ? rows : rows.slice(0, GROUP_LIMIT)}</div>
                {collapsible && (
                  <button
                    type="button"
                    onClick={() => setExpanded((current) => ({ ...current, [group.id]: !open }))}
                    className="w-full border-t border-otto-divider py-2.5 text-[12px] font-bold text-otto-text-dim hover:bg-otto-surface-raise/60"
                  >
                    {open ? "Show fewer" : `Show ${rows.length - GROUP_LIMIT} more`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        flat.length > 0 && (
          <div className="mt-3 divide-y divide-otto-divider overflow-hidden rounded-2xl bg-otto-surface">
            {flat.map((row) =>
              row.kind === "account" ? (
                <AccountHolding key={row.account.id} item={row.account} prefs={prefs} rate={rate} duplicate={duplicates.has(row.account.id)} onOpen={onOpenAccount} />
              ) : (
                <DepositHolding key={row.deposit.id} item={row.deposit} prefs={prefs} rate={rate} duplicate={duplicates.has(row.deposit.id)} onOpen={onOpenDeposit} />
              )
            )}
          </div>
        )
      )}
    </section>
  );
}

function HoldingsTotal({
  accounts,
  deposits,
  prefs,
  rate,
  fallback,
  onOpenSettings,
}: {
  accounts: BankAccount[];
  deposits: BankDeposit[];
  prefs: BanksPreferences;
  rate: number | null;
  fallback: boolean;
  onOpenSettings: () => void;
}) {
  const shown = rate ? prefs.home : displayCurrency(accounts, deposits, prefs.home);
  const worth = netWorth(accounts, deposits, shown, rate);
  const count = accounts.length + deposits.filter((item) => !item.closed).length;
  return (
    <div>
      <div className={EYEBROW}>Total</div>
      <div className="mt-0.5 text-[28px] font-black leading-tight">{worth.total == null ? "—" : moneyWhole(worth.total, shown)}</div>
      <p className="text-[12px] text-otto-text-dim">
        {count} open {count === 1 ? "holding" : "holdings"}
      </p>
      <FallbackRateNote show={fallback} onOpen={onOpenSettings} />
    </div>
  );
}
function GroupHeading({
  label,
  accounts,
  deposits,
  prefs,
  rate,
}: {
  label: string;
  accounts: BankAccount[];
  deposits: BankDeposit[];
  prefs: BanksPreferences;
  rate: number | null;
}) {
  const shown = rate ? prefs.home : displayCurrency(accounts, deposits, prefs.home);
  const worth = netWorth(accounts, deposits, shown, rate);
  const owed = accounts.some((item) => accountBucket(item.kind) === "liabilities");
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 pb-2 pt-4">
      <p className="text-[15px] font-extrabold">{label}</p>
      <p className={`text-[13px] font-bold tabular-nums ${owed ? "text-otto-red" : ""}`}>
        {worth.total == null ? "—" : moneyWhole(worth.total, shown)}
      </p>
    </div>
  );
}

function AccountHolding({
  item,
  prefs,
  rate,
  duplicate,
  onOpen,
}: {
  item: BankAccount;
  prefs: BanksPreferences;
  rate: number | null;
  duplicate: boolean;
  onOpen: (id: string) => void;
}) {
  const title = item.nickname || item.institution;
  const named = item.nickname.trim().toLowerCase() !== item.institution.trim().toLowerCase() && item.nickname.trim();
  const detail = [named ? item.institution : ACCOUNT_KIND_LABEL[item.kind], item.last4 ? `··${item.last4}` : ""]
    .filter((part, index, parts) => part && parts.indexOf(part) === index)
    .join(" · ");
  const owed = accountBucket(item.kind) === "liabilities";
  return (
    <HoldingRow
      title={title}
      detail={detail || ACCOUNT_KIND_LABEL[item.kind]}
      mark={title}
      tone={owed ? "liabilities" : item.kind === "trading" ? "trading" : "cash"}
      amount={owed ? -Math.abs(item.balance) : item.balance}
      currency={item.currency}
      prefs={prefs}
      rate={rate}
      duplicate={duplicate}
      negative={owed}
      onClick={() => onOpen(item.id)}
    />
  );
}

function DepositHolding({
  item,
  prefs,
  rate,
  duplicate,
  onOpen,
}: {
  item: BankDeposit;
  prefs: BanksPreferences;
  rate: number | null;
  duplicate: boolean;
  onOpen: (id: string) => void;
}) {
  const title = item.nickname || item.institution || shortDepositKind(item.kind);
  const named = item.nickname.trim().toLowerCase() !== item.institution.trim().toLowerCase() && item.nickname.trim();
  const number = depositReference(item.notes);
  const detail = [named ? item.institution : "", shortDepositKind(item.kind), number ? `No. ${number}` : "", item.closed ? "Closed" : depositWhen(item)]
    .filter((part, index, parts) => part && parts.indexOf(part) === index)
    .join(" · ");
  return (
    <HoldingRow
      title={title}
      detail={detail}
      mark={title}
      tone="deposits"
      amount={item.principal}
      currency={item.currency}
      prefs={prefs}
      rate={rate}
      duplicate={duplicate}
      onClick={() => onOpen(item.id)}
    />
  );
}

function shortDepositKind(kind: BankDeposit["kind"]) {
  if (kind === "fd") return "FD";
  if (kind === "cd") return "CD";
  if (kind === "rd") return "RD";
  if (kind === "ppf") return "PPF";
  if (kind === "scss") return "SCSS";
  if (kind === "po") return "PO";
  return DEPOSIT_TREATMENT[kind].label;
}

function HoldingRow({
  title,
  detail,
  mark,
  tone,
  amount,
  currency,
  prefs,
  rate,
  duplicate,
  negative,
  onClick,
}: {
  title: string;
  detail: string;
  mark: string;
  tone: HoldingTone;
  amount: number;
  currency: BankCurrency;
  prefs: BanksPreferences;
  rate: number | null;
  duplicate: boolean;
  negative?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-otto-surface-raise/60">
      <HoldingMark label={mark} tone={tone} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-extrabold">{title}</span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[12px] text-otto-text-dim">{detail}</span>
          {duplicate && (
            <span className="shrink-0 rounded-full bg-otto-amber-soft px-1.5 py-0.5 text-[10px] font-bold text-otto-amber">
              Looks like a duplicate
            </span>
          )}
        </span>
      </span>
      <HoldingAmount amount={amount} currency={currency} prefs={prefs} rate={rate} negative={negative} />
    </button>
  );
}

type HoldingTone = "cash" | "deposits" | "trading" | "liabilities";

function HoldingMark({ label, tone }: { label: string; tone: HoldingTone }) {
  const letter = (label.trim()[0] || "?").toUpperCase();
  const toneClass = {
    cash: "bg-otto-green-soft text-otto-green",
    deposits: "bg-otto-amber-soft text-otto-amber",
    trading: "bg-otto-surface-raise text-otto-text",
    liabilities: "bg-otto-red-soft text-otto-red",
  }[tone];
  return (
    <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[15px] font-black ${toneClass}`}>
      {letter}
    </span>
  );
}

function HoldingAmount({
  amount,
  currency,
  prefs,
  rate,
  negative,
}: {
  amount: number;
  currency: BankCurrency;
  prefs: BanksPreferences;
  rate: number | null;
  negative?: boolean;
}) {
  const converted = currency === prefs.home ? amount : toHome(amount, currency, prefs.home, rate);
  const shown = converted == null ? amount : converted;
  const shownCurrency = converted == null ? currency : prefs.home;
  return (
    <span className={`shrink-0 text-[15px] font-bold tabular-nums ${negative || shown < 0 ? "text-otto-red" : ""}`}>
      {moneyWhole(shown, shownCurrency)}
    </span>
  );
}

function HoldingSortMenu({ sort, onSort }: { sort: HoldingSort; onSort: (sort: HoldingSort) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex h-9 w-9 items-center justify-center rounded-full text-otto-text-faint hover:bg-otto-surface"
        aria-label="Sort holdings"
        aria-expanded={open}
      >
        <MoreHorizontal size={20} />
      </button>
      {open && (
        <>
          <button type="button" aria-label="Close sort menu" className="fixed inset-0 z-10 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-10 z-20 w-52 overflow-hidden rounded-xl border border-otto-divider bg-otto-bg p-1.5 shadow-xl">
            <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-otto-text-faint">Sort by</p>
            {HOLDING_SORTS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onSort(id);
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] font-medium hover:bg-otto-surface"
              >
                <span className="flex-1">{label}</span>
                {sort === id && <Check size={15} className="text-otto-green" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function FilterChip({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`shrink-0 rounded-full px-3 py-1.5 text-[12px] font-bold ${active ? "bg-otto-text text-otto-bg" : "bg-otto-surface text-otto-text-dim"}`}
    >
      {label}
    </button>
  );
}

function BanksSettings({
  prefs,
  multi,
  accounts,
  deposits,
  readonly,
  onPrefs,
  onClear,
  onImport,
}: {
  prefs: BanksPreferences;
  multi: boolean;
  accounts: BankAccount[];
  deposits: BankDeposit[];
  readonly: boolean;
  onPrefs: (next: BanksPreferences) => void;
  onClear: () => Promise<void>;
  onImport: (parsed: ParsedTransfer) => Promise<void>;
}) {
  const [rate, setRate] = useState(prefs.inrPerUsd ? String(prefs.inrPerUsd) : "");
  const [rateNote, setRateNote] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const parsedRate = Number(rate);
  const rateValid = Number.isFinite(parsedRate) && parsedRate > 0;
  useEffect(() => {
    setRate(prefs.inrPerUsd ? String(prefs.inrPerUsd) : "");
  }, [prefs.inrPerUsd]);
  useEffect(() => {
    if (!multi || prefs.inrPerUsd) return;
    let cancel = false;
    setLookingUp(true);
    void fetchApproxInrPerUsd()
      .then((next) => {
        if (cancel || next == null) return;
        setRate((current) => (current.trim() ? current : String(next)));
        setRateNote("Today's approximate rate. Save it to use it.");
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancel) setLookingUp(false);
      });
    return () => {
      cancel = true;
    };
  }, [multi, prefs.inrPerUsd]);
  const [transferOpen, setTransferOpen] = useState(false);
  const [preview, setPreview] = useState<ParsedTransfer | null>(null);
  const [transferNote, setTransferNote] = useState("");
  const [protectExport, setProtectExport] = useState(false);
  const [exportPassword, setExportPassword] = useState("");
  const [exportConfirm, setExportConfirm] = useState("");
  const [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false);
  /** A password-protected workbook the user picked; held until they enter its password. */
  const [lockedFile, setLockedFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [openPassword, setOpenPassword] = useState("");
  const [openError, setOpenError] = useState("");
  const [opening, setOpening] = useState(false);
  const [clearNote, setClearNote] = useState("");
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <section>
      <SettingsPageHeader
        eyebrow="Banks preferences"
        description="Choose display currency, transfer data, and manage saved accounts."
      />
      <div className="mt-5 grid items-start gap-5 desk:grid-cols-2">
        <div>
          <p className={`mb-2 px-1 ${EYEBROW}`}>Currency</p>
        <div className="rounded-2xl bg-otto-surface p-4">
          <ChoiceRow
            label="Preferred currency"
            value={prefs.home}
            options={[["USD", "US dollar"], ["INR", "Indian rupee"]] as const}
            onChange={(home) => onPrefs({ ...prefs, home })}
          />
          <p className="mt-2 text-[11.5px] leading-relaxed text-otto-text-faint">
            {multi
              ? "Totals use this currency. Each entry can still be dollars or rupees."
              : "Totals stay in the currency you actually hold. The exchange rate appears once an entry uses the other one."}
          </p>
          {multi && (
            <form
              className="mt-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (!rateValid || readonly) return;
                onPrefs({ ...prefs, inrPerUsd: parsedRate });
                setRateNote("Exchange rate saved.");
              }}
            >
              <label className="block text-[13px] font-semibold">
                Exchange rate
                <span className="mt-0.5 block text-[11.5px] font-normal text-otto-text-faint">
                  1 US dollar equals this many rupees. Until you save one, totals use 1 USD = {FALLBACK_INR_PER_USD} INR.
                </span>
                <input
                  value={rate}
                  inputMode="decimal"
                  placeholder="For example 83"
                  aria-label="Rupees per US dollar"
                  required
                  onChange={(event) => {
                    setRate(event.target.value);
                    setRateNote("");
                  }}
                  className="mt-2 w-full rounded-xl bg-otto-bg px-3 py-2.5 text-[14px] font-normal"
                />
              </label>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={lookingUp}
                  onClick={() => {
                    setLookingUp(true);
                    setRateNote("");
                    void fetchApproxInrPerUsd()
                      .then((next) => {
                        if (next == null) {
                          setRateNote("Today's rate is unavailable. Type one and save it.");
                          return;
                        }
                        setRate(String(next));
                        setRateNote("Today's approximate rate. Save it to use it.");
                      })
                      .catch(() => setRateNote("Today's rate is unavailable. Type one and save it."))
                      .finally(() => setLookingUp(false));
                  }}
                  className="flex-1 rounded-full border border-otto-divider py-2.5 text-[13px] font-bold text-otto-text-dim disabled:opacity-40"
                >
                  {lookingUp ? "Looking up…" : "Use today's rate"}
                </button>
                <button
                  type="submit"
                  disabled={readonly || !rateValid}
                  className="flex-1 rounded-full bg-otto-green py-2.5 text-[13px] font-bold text-black disabled:opacity-40"
                >
                  Save exchange rate
                </button>
              </div>
              {prefs.inrPerUsd == null && (
                <p className="mt-2 text-[12px] text-otto-text-dim">Totals are using the standby rate of 1 USD = {FALLBACK_INR_PER_USD} INR.</p>
              )}
              {rateNote && <p className="mt-2 text-[12px] text-otto-text-dim">{rateNote}</p>}
            </form>
          )}
        </div>
        </div>
        <div className="space-y-5">
          <div>
            <p className={`mb-2 px-1 ${EYEBROW}`}>Display and security</p>
            <div className="[&>div]:mb-0">
              <OttoPreferencesEntry />
            </div>
          </div>
          <div>
            <p className={`mb-2 px-1 ${EYEBROW}`}>Data</p>
            <div className="space-y-3">
        <div className="overflow-hidden rounded-2xl bg-otto-surface">
          <DataTransferRow detail="Workbook or CSV" onClick={() => setTransferOpen(true)} />
        </div>
        <DataTransferCard
          icon={Trash2}
          title="Delete all bank data"
          description="Removes every account, deposit, and saved balance change. Use this to clear a test import and start again."
        >
          <DataTransferButton
            variant={confirmingClear ? "danger" : "secondary"}
            disabled={busy || readonly || (accounts.length === 0 && deposits.length === 0)}
            onClick={() => {
              if (!confirmingClear) {
                setConfirmingClear(true);
                setClearNote("");
                return;
              }
              setBusy(true);
              setClearNote("");
              void onClear()
                .then(() => {
                  setClearNote("All bank data was deleted.");
                  setConfirmingClear(false);
                })
                .catch((cause) => setClearNote(cause instanceof Error ? cause.message : "Could not delete bank data."))
                .finally(() => setBusy(false));
            }}
          >
            <Trash2 size={14} />
            {busy
              ? "Deleting bank data…"
              : confirmingClear
                ? `Delete ${accounts.length} accounts and ${deposits.length} deposits now`
                : "Delete all bank data"}
          </DataTransferButton>
          {confirmingClear && (
            <button
              type="button"
              onClick={() => setConfirmingClear(false)}
              className="mt-2 w-full py-2 text-xs font-semibold text-otto-text-faint"
            >
              Cancel
            </button>
          )}
        </DataTransferCard>
        {clearNote && <p className="text-[13px] text-otto-text-dim">{clearNote}</p>}
            </div>
          </div>
        </div>
      </div>
      {transferOpen && (
        <SettingsDetailScreen title="Import & export" eyebrow="Banks data" onClose={() => setTransferOpen(false)}>
          <div className="space-y-3">
        <DataTransferCard
          icon={Upload}
          title="Import accounts"
          description="Choose an Otto workbook, Otto CSV, or a household Banks, Deposits, or post office sheet. Nothing is saved until you confirm the preview."
          tone="accent"
        >
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv,text/csv"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              setTransferNote("");
              setPreview(null);
              setLockedFile(null);
              setOpenPassword("");
              setOpenError("");
              void file
                .arrayBuffer()
                .then(async (buffer) => {
                  const bytes = new Uint8Array(buffer);
                  if (await isEncryptedXlsx(bytes)) {
                    setLockedFile({ name: file.name, bytes });
                    return;
                  }
                  setPreview(await parseTransferBytes(bytes));
                })
                .catch(() => setTransferNote("Could not read that file."));
            }}
          />
          <DataTransferButton variant="secondary" onClick={() => fileRef.current?.click()}>
            <Upload size={14} />
            Choose file
          </DataTransferButton>
          {lockedFile && (
            <div className="mt-3 space-y-2 rounded-xl bg-otto-bg px-3 py-3">
              <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                <Lock size={14} />
                {lockedFile.name} is password protected
              </p>
              <input
                type="password"
                value={openPassword}
                autoFocus
                onChange={(event) => {
                  setOpenPassword(event.target.value);
                  setOpenError("");
                }}
                autoComplete="off"
                placeholder="Password for this file"
                className="w-full rounded-[10px] border border-otto-divider bg-otto-surface px-3 py-2.5 !text-[15px]"
              />
              {openError && <p className="text-[12px] font-medium text-otto-red">{openError}</p>}
              <DataTransferButton
                disabled={!openPassword || opening}
                onClick={() => {
                  setOpening(true);
                  setOpenError("");
                  void decryptXlsx(lockedFile.bytes, openPassword)
                    .then(parseTransferBytes)
                    .then((parsed) => {
                      setPreview(parsed);
                      setLockedFile(null);
                      setOpenPassword("");
                    })
                    .catch((cause) =>
                      setOpenError(
                        cause instanceof WrongExcelPasswordError
                          ? "Incorrect password."
                          : cause instanceof Error
                            ? cause.message
                            : "Could not open the file."
                      )
                    )
                    .finally(() => setOpening(false));
                }}
              >
                {opening ? "Opening…" : "Unlock and preview"}
              </DataTransferButton>
            </div>
          )}
          {preview && (
            <ImportPreview
              preview={preview}
              accounts={accounts}
              deposits={deposits}
              busy={busy}
              onImport={() => {
                setBusy(true);
                setTransferNote("");
                void onImport(preview)
                  .then(() => {
                    setTransferNote("Import saved.");
                    setPreview(null);
                  })
                  .catch((cause) => setTransferNote(cause instanceof Error ? cause.message : "Could not import."))
                  .finally(() => setBusy(false));
              }}
            />
          )}
        </DataTransferCard>
        <DataTransferCard
          icon={Download}
          title="Export accounts"
          description="Download a workbook or CSV. Either file can be imported back into Banks. The workbook can be password protected."
        >
          <label className="mb-3 flex cursor-pointer items-start gap-3 rounded-xl bg-otto-bg px-3 py-2.5">
            <input
              type="checkbox"
              checked={protectExport}
              onChange={(event) => {
                setProtectExport(event.target.checked);
                setExportError("");
              }}
              className="mt-0.5 h-4 w-4 accent-otto-green"
            />
            <span>
              <span className="flex items-center gap-1.5 text-[14px] font-medium">
                <Lock size={14} />
                Password protect the workbook
              </span>
              <span className="mt-0.5 block text-[11.5px] leading-relaxed text-otto-text-faint">
                Excel asks for the password when the file is opened. Leave this off for a normal
                workbook. It does not apply to the CSV.
              </span>
            </span>
          </label>
          {protectExport && (
            <div className="mb-3 space-y-2">
              <input
                type="password"
                value={exportPassword}
                onChange={(event) => {
                  setExportPassword(event.target.value);
                  setExportError("");
                }}
                autoComplete="new-password"
                placeholder="Choose a password"
                className="w-full rounded-[10px] border border-otto-divider bg-otto-bg px-3 py-2.5 !text-[15px]"
              />
              <input
                type="password"
                value={exportConfirm}
                onChange={(event) => {
                  setExportConfirm(event.target.value);
                  setExportError("");
                }}
                autoComplete="new-password"
                placeholder="Confirm password"
                className="w-full rounded-[10px] border border-otto-divider bg-otto-bg px-3 py-2.5 !text-[15px]"
              />
              <p className="text-[11.5px] leading-relaxed text-otto-text-faint">
                The password cannot be recovered. If you forget it, the file cannot be opened.
              </p>
            </div>
          )}
          {exportError && (
            <p className="mb-2 text-[12px] font-medium text-otto-red">{exportError}</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <DataTransferButton
              disabled={exporting}
              onClick={() => {
                if (protectExport) {
                  if (!exportPassword) return setExportError("Choose a password.");
                  if (exportPassword !== exportConfirm) return setExportError("The passwords don't match.");
                }
                setExporting(true);
                setExportError("");
                void exportWorkbook(accounts, deposits, protectExport ? exportPassword : undefined)
                  .then(() => {
                    setExportPassword("");
                    setExportConfirm("");
                  })
                  .catch((cause) =>
                    setExportError(cause instanceof Error ? cause.message : "Could not export.")
                  )
                  .finally(() => setExporting(false));
              }}
            >
              {protectExport ? <Lock size={14} /> : <Download size={14} />}
              {exporting ? "Exporting…" : protectExport ? "Export protected" : "Export workbook"}
            </DataTransferButton>
            <DataTransferButton variant="secondary" onClick={() => downloadBanksCsv(accounts, deposits)}>
              <Download size={14} />
              Export CSV
            </DataTransferButton>
          </div>
        </DataTransferCard>
        <DataTransferNotice>
          Files stay on this device. Household sheets are read when a row has a type and an amount. Trading balances here are approximate totals for net worth.
        </DataTransferNotice>
        {transferNote && <p className="text-[13px] text-otto-text-dim">{transferNote}</p>}
          </div>
        </SettingsDetailScreen>
      )}
    </section>
  );
}

function ImportPreview({
  preview,
  accounts,
  deposits,
  busy,
  onImport,
}: {
  preview: ParsedTransfer;
  accounts: BankAccount[];
  deposits: BankDeposit[];
  busy: boolean;
  onImport: () => void;
}) {
  const plan = planBankImport(preview, accounts, deposits);
  return (
    <div className="mt-3">
      <p className="text-[13px] font-bold">
        {plan.created.length} new, {plan.updated.length} updated, {plan.skipped.length} skipped
      </p>
      <p className="mt-1 text-[11.5px] leading-relaxed text-otto-text-faint">
        Matching rows update. New rows are added. An account number and routing number are saved with the account. The list still shows the last 4.
      </p>
      <PreviewGroup title="New" rows={plan.created} />
      <PreviewGroup title="Updated" rows={plan.updated} />
      {plan.unchanged.length > 0 && (
        <p className="mt-3 text-[12px] text-otto-text-dim">{plan.unchanged.length} already saved with no changes.</p>
      )}
      <PreviewGroup title="Skipped" rows={plan.skipped.map((row) => ({ label: row.label, detail: row.reason }))} />
      <div className="mt-3">
        <DataTransferButton disabled={busy || (plan.created.length === 0 && plan.updated.length === 0)} onClick={onImport}>
          {busy ? "Importing…" : "Import these rows"}
        </DataTransferButton>
      </div>
    </div>
  );
}

function PreviewGroup({ title, rows }: { title: string; rows: { label: string; detail: string }[] }) {
  if (!rows.length) return null;
  return (
    <div className="mt-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-otto-text-faint">
        {title} · {rows.length}
      </p>
      <ul className="mt-1 max-h-48 overflow-y-auto rounded-xl bg-otto-bg">
        {rows.map((row, index) => (
          <li key={`${row.label}-${index}`} className="border-t border-otto-divider px-3 py-2 first:border-t-0">
            <span className="block text-[12.5px] font-bold">{row.label}</span>
            <span className="block text-[11px] text-otto-text-faint">{row.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Editor({
  initialKind,
  account,
  deposit,
  currency,
  multi,
  readonly,
  onClose,
  onSaveAccount,
  onSaveDeposit,
}: {
  initialKind: "account" | "deposit";
  account: BankAccount | null;
  deposit: BankDeposit | null;
  currency: BankCurrency;
  multi: boolean;
  readonly: boolean;
  onClose: () => void;
  onSaveAccount: (input: BankAccountInput) => void;
  onSaveDeposit: (input: BankDepositInput) => void;
}) {
  const editing = Boolean(account || deposit);
  const [mode, setMode] = useState(deposit ? "deposit" : initialKind);
  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-otto-bg">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-otto-divider bg-otto-bg/95 px-3 py-3 backdrop-blur">
        <button type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-otto-surface" aria-label="Close">
          <X size={18} />
        </button>
        <b className="text-[15px]">{editing ? "Edit" : "Add"}</b>
        <button type="submit" form={`bank-editor-${mode}`} disabled={readonly} className="px-2 text-[14px] font-bold text-otto-green disabled:opacity-40">
          Save
        </button>
      </header>
      <main className="mx-auto w-full max-w-[720px] px-[18px] py-5 pb-12">
        {!editing && (
          <div className="mb-3 grid grid-cols-2 gap-2 rounded-2xl bg-otto-surface p-1.5">
            {(["account", "deposit"] as const).map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setMode(item)}
                className={`rounded-xl py-2.5 text-[13px] font-bold ${mode === item ? "bg-otto-text text-otto-bg" : "text-otto-text-dim"}`}
              >
                {item === "account" ? "Account" : "Deposit"}
              </button>
            ))}
          </div>
        )}
        {mode === "account" ? (
          <AccountForm formId="bank-editor-account" preferred={currency} multi={multi} initial={account} readonly={readonly} onSave={onSaveAccount} />
        ) : (
          <DepositForm formId="bank-editor-deposit" preferred={currency} multi={multi} initial={deposit} readonly={readonly} onSave={onSaveDeposit} />
        )}
      </main>
    </div>
  );
}

function AccountForm({
  formId,
  preferred,
  multi,
  initial,
  readonly,
  onSave,
}: {
  formId: string;
  preferred: BankCurrency;
  multi: boolean;
  initial: BankAccount | null;
  readonly: boolean;
  onSave: (input: BankAccountInput) => void;
}) {
  const [draft, setDraft] = useState<BankAccountInput>(
    initial ?? { ...EMPTY_ACCOUNT, currency: preferred, country: countryFromCurrency(preferred) }
  );
  const [balance, setBalance] = useState(initial ? String(initial.balance) : "");
  const [more, setMore] = useState(
    Boolean(initial && (initial.owner || initial.last4 || initial.accountNumber || initial.routing || initial.nominee || initial.notes || (!multi && initial.currency !== preferred)))
  );
  return (
    <form
      id={formId}
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!draft.institution.trim()) return;
        onSave({ ...draft, balance: Number(balance) || 0, country: countryFromCurrency(draft.currency) });
      }}
    >
      <ChoiceRow
        label="Type"
        value={draft.kind}
        options={ACCOUNT_KINDS.map((id) => [id, ACCOUNT_KIND_LABEL[id]] as const)}
        onChange={(kind) => setDraft({ ...draft, kind })}
      />
      {draft.kind === "trading" && (
        <p className="px-1 text-[12px] text-otto-text-dim">An approximate total for net worth. Day-to-day trades stay in Trader.</p>
      )}
      <Field label="Institution" value={draft.institution} onChange={(institution) => setDraft({ ...draft, institution })} placeholder="Bank or broker" />
      <Field label="Nickname" value={draft.nickname} onChange={(nickname) => setDraft({ ...draft, nickname })} placeholder="Optional" />
      <Field label="Balance" value={balance} onChange={setBalance} placeholder="0.00" numeric />
      {multi && (
        <ChoiceRow
          label="Currency"
          value={draft.currency}
          options={BANK_CURRENCIES.map((id) => [id, id] as const)}
          onChange={(currency) => setDraft({ ...draft, currency })}
        />
      )}
      <MoreToggle open={more} onToggle={() => setMore((current) => !current)} />
      {more && (
        <>
          {!multi && (
            <ChoiceRow
              label="Currency"
              value={draft.currency}
              options={BANK_CURRENCIES.map((id) => [id, id] as const)}
              onChange={(currency) => setDraft({ ...draft, currency })}
            />
          )}
          <Field label="Owner" value={draft.owner} onChange={(owner) => setDraft({ ...draft, owner })} placeholder="Optional, such as joint" />
          <Field label="Account number" value={draft.accountNumber} onChange={(accountNumber) => setDraft({ ...draft, accountNumber })} placeholder="Optional" />
          <Field label="Routing or IFSC" value={draft.routing} onChange={(routing) => setDraft({ ...draft, routing })} placeholder="Optional" />
          <Field label="Last 4" value={draft.last4} onChange={(last4) => setDraft({ ...draft, last4 })} placeholder="Filled from the account number" />
          <Field label="Nominee" value={draft.nominee} onChange={(nominee) => setDraft({ ...draft, nominee })} placeholder="Optional" />
          <Field label="Notes" value={draft.notes} onChange={(notes) => setDraft({ ...draft, notes })} placeholder="Optional" />
        </>
      )}
      <button type="submit" disabled={readonly} className="mt-2 w-full rounded-full bg-otto-green py-3 text-[15px] font-bold text-black disabled:opacity-40">
        Save account
      </button>
    </form>
  );
}

function DepositForm({
  formId,
  preferred,
  multi,
  initial,
  readonly,
  onSave,
}: {
  formId: string;
  preferred: BankCurrency;
  multi: boolean;
  initial: BankDeposit | null;
  readonly: boolean;
  onSave: (input: BankDepositInput) => void;
}) {
  const [draft, setDraft] = useState<BankDepositInput>(
    initial
      ? { ...initial, notes: notesWithDepositReference(initial.notes, "") }
      : { ...EMPTY_DEPOSIT, currency: preferred, country: countryFromCurrency(preferred), payout: DEPOSIT_TREATMENT.fd.defaultPayout }
  );
  const [principal, setPrincipal] = useState(initial ? String(initial.principal) : "");
  const [rate, setRate] = useState(initial?.rate != null ? String(initial.rate) : "");
  const [number, setNumber] = useState(initial ? depositReference(initial.notes) : "");
  const [more, setMore] = useState(
    Boolean(initial && (initial.owner || initial.nominee || notesWithDepositReference(initial.notes, "") || (!multi && initial.currency !== preferred)))
  );
  return (
    <form
      id={formId}
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!draft.institution.trim()) return;
        onSave({
          ...draft,
          principal: Number(principal) || 0,
          rate: rate.trim() ? Number(rate) : null,
          country: countryFromCurrency(draft.currency),
          notes: notesWithDepositReference(draft.notes, number),
        });
      }}
    >
      <ChoiceRow
        label="Type"
        value={draft.kind}
        options={DEPOSIT_KINDS.map((id) => [id, DEPOSIT_TREATMENT[id].label] as const)}
        onChange={(kind) =>
          setDraft({
            ...draft,
            kind,
            payout: kind === draft.kind ? draft.payout : DEPOSIT_TREATMENT[kind].defaultPayout,
          })
        }
      />
      <p className="px-1 text-[12px] leading-relaxed text-otto-text-dim">{DEPOSIT_TREATMENT[draft.kind].lockIn}</p>
      <Field label="Institution" value={draft.institution} onChange={(institution) => setDraft({ ...draft, institution })} placeholder="Bank or post office" />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Nickname" value={draft.nickname} onChange={(nickname) => setDraft({ ...draft, nickname })} placeholder="Optional" />
        <Field label="Deposit number" value={number} onChange={setNumber} placeholder="Optional" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Principal" value={principal} onChange={setPrincipal} placeholder="0.00" numeric />
        <Field label="Rate %" value={rate} onChange={setRate} placeholder="0.00" numeric />
      </div>
      <ChoiceRow
        label="Interest"
        value={draft.payout}
        options={DEPOSIT_PAYOUTS.map((id) => [id, PAYOUT_LABEL[id]] as const)}
        onChange={(payout) => setDraft({ ...draft, payout })}
      />
      <label className="block text-[12px] font-semibold text-otto-text-dim">
        Start
        <input type="date" value={draft.startedOn ?? ""} onChange={(event) => setDraft({ ...draft, startedOn: event.target.value || null })} className="mt-1 w-full rounded-xl bg-otto-surface px-3 py-2.5 text-[14px] font-normal text-otto-text" />
      </label>
      <label className="block text-[12px] font-semibold text-otto-text-dim">
        Matures
        <input type="date" value={draft.maturesOn ?? ""} onChange={(event) => setDraft({ ...draft, maturesOn: event.target.value || null })} className="mt-1 w-full rounded-xl bg-otto-surface px-3 py-2.5 text-[14px] font-normal text-otto-text" />
      </label>
      <ChoiceRow
        label="At maturity"
        value={draft.renew}
        options={DEPOSIT_RENEWS.map((id) => [id, RENEW_LABEL[id]] as const)}
        onChange={(renew) => setDraft({ ...draft, renew })}
      />
      <p className="px-1 text-[12px] text-otto-text-dim">{maturityOutlook(draft.kind, draft.renew)}</p>
      {multi && (
        <ChoiceRow
          label="Currency"
          value={draft.currency}
          options={BANK_CURRENCIES.map((id) => [id, id] as const)}
          onChange={(currency) => setDraft({ ...draft, currency })}
        />
      )}
      <MoreToggle open={more} onToggle={() => setMore((current) => !current)} />
      {more && (
        <>
          {!multi && (
            <ChoiceRow
              label="Currency"
              value={draft.currency}
              options={BANK_CURRENCIES.map((id) => [id, id] as const)}
              onChange={(currency) => setDraft({ ...draft, currency })}
            />
          )}
          <Field label="Owner" value={draft.owner} onChange={(owner) => setDraft({ ...draft, owner })} placeholder="Optional" />
          <Field label="Nominee" value={draft.nominee} onChange={(nominee) => setDraft({ ...draft, nominee })} placeholder="Optional" />
          <Field label="Notes" value={draft.notes} onChange={(notes) => setDraft({ ...draft, notes })} placeholder="Optional" />
        </>
      )}
      <button type="submit" disabled={readonly} className="mt-2 w-full rounded-full bg-otto-green py-3 text-[15px] font-bold text-black disabled:opacity-40">
        Save deposit
      </button>
    </form>
  );
}

function AccountDetail({
  account,
  snapshots,
  onClose,
  onEdit,
}: {
  account: BankAccount;
  snapshots: BankSnapshot[];
  onClose: () => void;
  onEdit: () => void;
}) {
  return (
    <DetailShell title="Account" onClose={onClose} onEdit={onEdit}>
      <h1 className="text-[22px] font-extrabold leading-tight">{account.nickname || account.institution}</h1>
      <p className="mt-1 text-[13.5px] text-otto-text-dim">
        {account.nickname ? account.institution : ACCOUNT_KIND_LABEL[account.kind]}
      </p>
      <p className="mt-3 text-[28px] font-black">{money(account.balance, account.currency)}</p>
      <p className="mt-1 text-[12px] font-bold uppercase tracking-wide text-otto-text-faint">{account.currency}</p>
      <div className="mt-6 overflow-hidden rounded-2xl bg-otto-surface">
        <DetailRow label="Type" value={account.kind === "trading" ? "Trading · approximate balance" : accountBucket(account.kind) === "liabilities" ? `${ACCOUNT_KIND_LABEL[account.kind]} · owed` : ACCOUNT_KIND_LABEL[account.kind]} />
        <Divider />
        <DetailRow label="Currency" value={account.currency} />
        {account.owner && (
          <>
            <Divider />
            <DetailRow label="Owner" value={account.owner} />
          </>
        )}
        {account.accountNumber && (
          <>
            <Divider />
            <DetailRow label="Account number" value={account.accountNumber} />
          </>
        )}
        {account.routing && (
          <>
            <Divider />
            <DetailRow label="Routing or IFSC" value={account.routing} />
          </>
        )}
        {account.last4 && (
          <>
            <Divider />
            <DetailRow label="Last 4" value={account.last4} />
          </>
        )}
        {account.nominee && (
          <>
            <Divider />
            <DetailRow label="Nominee" value={account.nominee} />
          </>
        )}
      </div>
      <HoldingHistoryCard
        entries={holdingHistory(snapshots, "account", account.id)}
        currency={account.currency}
        liability={accountBucket(account.kind) === "liabilities"}
        label="account"
      />
      {account.kind === "trading" && (
        <p className="mt-4 text-[13px] leading-relaxed text-otto-text-dim">Day-to-day trades stay in Trader. This figure is only for net worth.</p>
      )}
      {account.notes && <p className="mt-4 whitespace-pre-wrap text-[14px] leading-relaxed">{account.notes}</p>}
    </DetailShell>
  );
}

function DepositDetail({
  deposit,
  snapshots,
  onClose,
  onEdit,
}: {
  deposit: BankDeposit;
  snapshots: BankSnapshot[];
  onClose: () => void;
  onEdit: () => void;
}) {
  const treatment = DEPOSIT_TREATMENT[deposit.kind];
  const days = daysUntil(deposit.maturesOn);
  const number = depositReference(deposit.notes);
  const notes = notesWithDepositReference(deposit.notes, "");
  return (
    <DetailShell title="Deposit" onClose={onClose} onEdit={onEdit}>
      <h1 className="text-[22px] font-extrabold leading-tight">{deposit.nickname || deposit.institution}</h1>
      <p className="mt-1 text-[13.5px] text-otto-text-dim">
        {treatment.label}
        {deposit.nickname ? ` · ${deposit.institution}` : ""}
      </p>
      <p className="mt-3 text-[28px] font-black">{money(deposit.principal, deposit.currency)}</p>
      <p className="mt-1 text-[12px] font-bold uppercase tracking-wide text-otto-text-faint">{deposit.currency}</p>
      <p className="mt-1 text-[13px] text-otto-text-dim">{depositWhen(deposit)}</p>
      <div className="mt-6 overflow-hidden rounded-2xl bg-otto-surface">
        {deposit.rate != null && (
          <>
            <DetailRow label="Rate" value={`${deposit.rate}%`} />
            <Divider />
          </>
        )}
        <DetailRow label="Interest" value={PAYOUT_LABEL[deposit.payout]} />
        {deposit.startedOn && (
          <>
            <Divider />
            <DetailRow label="Start" value={fmtDate(deposit.startedOn)} />
          </>
        )}
        {deposit.maturesOn && (
          <>
            <Divider />
            <DetailRow label="Matures" value={`${fmtDate(deposit.maturesOn)}${days != null && !deposit.closed ? ` · ${depositWhen(deposit)}` : ""}`} />
          </>
        )}
        <Divider />
        <DetailRow label="At maturity" value={maturityOutlook(deposit.kind, deposit.renew)} />
        <Divider />
        <DetailRow label="Currency" value={deposit.currency} />
        {number && (
          <>
            <Divider />
            <DetailRow label="Deposit number" value={number} />
          </>
        )}
        {deposit.owner && (
          <>
            <Divider />
            <DetailRow label="Owner" value={deposit.owner} />
          </>
        )}
        {deposit.nominee && (
          <>
            <Divider />
            <DetailRow label="Nominee" value={deposit.nominee} />
          </>
        )}
      </div>
      <HoldingHistoryCard
        entries={holdingHistory(snapshots, "deposit", deposit.id)}
        currency={deposit.currency}
        label="deposit"
      />
      <p className="mt-4 text-[13px] leading-relaxed text-otto-text-dim">{treatment.lockIn}</p>
      {deposit.kind === "rd" && (
        <p className="mt-2 text-[13px] leading-relaxed text-otto-text-dim">Principal is the amount saved so far, not the maturity value.</p>
      )}
      {notes && <p className="mt-4 whitespace-pre-wrap text-[14px] leading-relaxed">{notes}</p>}
    </DetailShell>
  );
}

function AmountUpdate({
  title,
  label,
  hint,
  currency,
  initial,
  readonly,
  onClose,
  onSave,
}: {
  title: string;
  label: string;
  hint: string;
  currency: BankCurrency;
  initial: string;
  readonly: boolean;
  onClose: () => void;
  onSave: (amount: number) => Promise<void>;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-otto-bg">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-otto-divider bg-otto-bg/95 px-3 py-3 backdrop-blur">
        <button type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-otto-surface" aria-label="Close">
          <X size={18} />
        </button>
        <b className="text-[15px]">Update balance</b>
        <span className="w-9" />
      </header>
      <form
        className="mx-auto w-full max-w-[720px] px-[18px] py-7"
        onSubmit={(event) => {
          event.preventDefault();
          if (readonly || busy) return;
          setBusy(true);
          setError("");
          void onSave(Number(value) || 0)
            .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not save this balance."))
            .finally(() => setBusy(false));
        }}
      >
        <h1 className="text-[22px] font-extrabold leading-tight">{title}</h1>
        <p className="mt-1 text-[13px] text-otto-text-dim">{hint}</p>
        <label className="mt-6 block text-[12px] font-semibold text-otto-text-dim">
          {label} · {currency}
          <input
            value={value}
            inputMode="decimal"
            autoFocus
            onChange={(event) => setValue(event.target.value)}
            className="mt-1 w-full rounded-xl bg-otto-surface px-3 py-3 text-[22px] font-black text-otto-text"
          />
        </label>
        {error && <p className="mt-3 text-[13px] text-otto-red">{error}</p>}
        <button type="submit" disabled={readonly || busy} className="mt-6 w-full rounded-full bg-otto-green py-3 text-[15px] font-bold text-black disabled:opacity-40">
          {busy ? "Saving…" : "Save balance"}
        </button>
      </form>
    </div>
  );
}

function AccountInfo({ account, onClose, onEdit }: { account: BankAccount; onClose: () => void; onEdit: () => void }) {
  return (
    <DetailShell title="Account info" onClose={onClose} onEdit={onEdit}>
      <h1 className="text-[22px] font-extrabold leading-tight">{account.nickname || account.institution}</h1>
      <p className="mt-1 text-[13.5px] text-otto-text-dim">
        {ACCOUNT_KIND_LABEL[account.kind]}
        {account.nickname ? ` · ${account.institution}` : ""}
      </p>
      <div className="mt-6 overflow-hidden rounded-2xl bg-otto-surface">
        <CopyRow label="Account number" value={account.accountNumber} empty="Not saved" />
        <Divider />
        <CopyRow label="Routing or IFSC" value={account.routing} empty="Not saved" />
        <Divider />
        <CopyRow label="Last 4" value={account.last4} empty="Not saved" />
        {account.owner && (
          <>
            <Divider />
            <CopyRow label="Owner" value={account.owner} />
          </>
        )}
        {account.nominee && (
          <>
            <Divider />
            <CopyRow label="Nominee" value={account.nominee} />
          </>
        )}
      </div>
      {!account.accountNumber && (
        <p className="mt-4 text-[13px] leading-relaxed text-otto-text-dim">
          Earlier imports kept only the last 4 digits. Add the full number with Edit, or import the sheet again after the account fields are in Supabase.
        </p>
      )}
      {account.notes && <p className="mt-4 whitespace-pre-wrap text-[14px] leading-relaxed">{account.notes}</p>}
    </DetailShell>
  );
}

function DepositInfo({ deposit, onClose, onEdit }: { deposit: BankDeposit; onClose: () => void; onEdit: () => void }) {
  const number = depositReference(deposit.notes);
  return (
    <DetailShell title="Deposit info" onClose={onClose} onEdit={onEdit}>
      <h1 className="text-[22px] font-extrabold leading-tight">{deposit.nickname || deposit.institution}</h1>
      <p className="mt-1 text-[13.5px] text-otto-text-dim">
        {DEPOSIT_TREATMENT[deposit.kind].label}
        {deposit.nickname ? ` · ${deposit.institution}` : ""}
      </p>
      <div className="mt-6 overflow-hidden rounded-2xl bg-otto-surface">
        <CopyRow label="Deposit number" value={number} empty="Not saved" />
        {deposit.owner && (
          <>
            <Divider />
            <CopyRow label="Owner" value={deposit.owner} />
          </>
        )}
        {deposit.nominee && (
          <>
            <Divider />
            <CopyRow label="Nominee" value={deposit.nominee} />
          </>
        )}
        <Divider />
        <CopyRow label="Currency" value={deposit.currency} />
      </div>
    </DetailShell>
  );
}

function CopyRow({ label, value, empty }: { label: string; value: string; empty?: string }) {
  const [copied, setCopied] = useState(false);
  const shown = value.trim();
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <div className="text-[12px] text-otto-text-dim">{label}</div>
        <div className="mt-0.5 break-all text-[15px] font-semibold">{shown || empty || "—"}</div>
      </div>
      {shown && (
        <button
          type="button"
          className="flex shrink-0 items-center gap-1 rounded-full bg-otto-bg px-2.5 py-1.5 text-[12px] font-bold text-otto-text-dim"
          onClick={() => {
            void navigator.clipboard.writeText(shown).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1200);
            });
          }}
        >
          <Copy size={13} />
          {copied ? "Copied" : "Copy"}
        </button>
      )}
    </div>
  );
}

function DetailShell({
  title,
  onClose,
  onEdit,
  children,
}: {
  title: string;
  onClose: () => void;
  onEdit: () => void;
  children: ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 overflow-y-auto bg-otto-bg">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-otto-divider bg-otto-bg/95 px-3 py-3 backdrop-blur">
        <button type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-otto-surface" aria-label="Close">
          <X size={18} />
        </button>
        <b className="text-[15px]">{title}</b>
        <button type="button" onClick={onEdit} className="flex h-9 w-9 items-center justify-center rounded-full bg-otto-surface" aria-label="Edit">
          <Pencil size={16} />
        </button>
      </header>
      <main className="mx-auto w-full max-w-[720px] px-[18px] py-7 pb-12">{children}</main>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <span className="text-[13px] text-otto-text-dim">{label}</span>
      <span className="text-right text-[14px] font-semibold">{value}</span>
    </div>
  );
}

function Divider() {
  return <div className="mx-4 h-px bg-otto-divider" />;
}

function MoreToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} className="px-1 py-1 text-[13px] font-bold text-otto-text-dim">
      {open ? "Hide extra details" : "More details"}
    </button>
  );
}

function ChoiceRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  return (
    <div>
      <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-otto-text-faint">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([id, text]) => (
          <button
            key={id}
            type="button"
            onClick={() => onChange(id)}
            className={`rounded-full px-3 py-1.5 text-[12px] font-bold ${value === id ? "bg-otto-text text-otto-bg" : "bg-otto-surface text-otto-text-dim"}`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  numeric,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  numeric?: boolean;
}) {
  return (
    <label className="block text-[12px] font-semibold text-otto-text-dim">
      {label}
      <input
        value={value}
        inputMode={numeric ? "decimal" : "text"}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-xl bg-otto-surface px-3 py-2.5 text-[14px] font-normal text-otto-text"
      />
    </label>
  );
}

function downloadBanksCsv(accounts: BankAccount[], deposits: BankDeposit[]) {
  const header = ["record", "type", "institution", "nickname", "owner", "currency", "amount", "rate", "payout", "started", "matures", "renew", "closed", "account number", "routing", "last4", "nominee", "notes"];
  const lines = [
    header,
    ...accounts.map((item) => ["account", item.kind, item.institution, item.nickname, item.owner, item.currency, item.balance, "", "", "", "", "", "", item.accountNumber, item.routing, item.last4, item.nominee, item.notes]),
    ...deposits.map((item) => ["deposit", item.kind, item.institution, item.nickname, item.owner, item.currency, item.principal, item.rate ?? "", item.payout, item.startedOn ?? "", item.maturesOn ?? "", item.renew, item.closed ? "yes" : "no", "", "", "", item.nominee, item.notes]),
  ].map((row) => row.map(csv).join(","));
  const blob = new Blob([lines.join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "otto-banks.csv";
  link.click();
  URL.revokeObjectURL(url);
}

/** Downloads the workbook. With a password, Excel asks for it when the file is opened. */
async function exportWorkbook(accounts: BankAccount[], deposits: BankDeposit[], password?: string) {
  const XLSX = await import("xlsx");
  const book = XLSX.utils.book_new();
  for (const sheet of ottoSheets(accounts, deposits)) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(sheet.rows), sheet.name);
  }
  if (!password) {
    XLSX.writeFile(book, "otto-banks.xlsx");
    return;
  }
  const plain = new Uint8Array(XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
  const encrypted = await encryptXlsx(plain, password);
  saveBlob("otto-banks-protected.xlsx", new Blob([encrypted as BlobPart], { type: XLSX_MIME }));
}

async function parseTransferBytes(bytes: Uint8Array) {
  const XLSX = await import("xlsx");
  const book = XLSX.read(bytes, { type: "array" });
  return parseBankSheets(
    book.SheetNames.map((name) => ({
      name,
      rows: XLSX.utils.sheet_to_json(book.Sheets[name], { header: 1, raw: true, defval: "" }) as unknown[][],
    }))
  );
}

function csv(value: string | number) {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}













