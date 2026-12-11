"use client";

import { Fragment, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { rememberTraderPath } from "@/lib/traderRoute";
import {
  Bell,
  Landmark,
  LineChart,
  LogOut,
  PenLine,
  Plus,
  Rows3,
  Settings,
  type LucideIcon,
} from "lucide-react";
import { AlpacaStatus } from "@/components/ui/AlpacaStatus";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { WorkspaceSwitcher } from "@/components/nav/WorkspaceSwitcher";
import { WorkspacePlaceholder } from "@/components/nav/WorkspacePlaceholder";
import { MODULE_NAV_SLOT_ID } from "@/components/nav/ModuleNav";
import { VaultWorkspace } from "@/components/vault/VaultWorkspace";
import { BooksWorkspace } from "@/components/books/BooksWorkspace";
import { LifeWorkspace } from "@/components/life/LifeWorkspace";
import { JournalWorkspace } from "@/components/journal/JournalWorkspace";
import { BanksWorkspace } from "@/components/banks/BanksWorkspace";
import { UserScreensWorkspace } from "@/components/screens/UserScreensWorkspace";
import { ReadingsWorkspace } from "@/components/readings/ReadingsWorkspace";
import { PnlOverview } from "@/components/nav/PnlOverview";
import { APP_WORKSPACE_META } from "@/lib/appWorkspace";
import { useTrades } from "@/hooks/useTrades";
import { brokerPortfolioAvailable } from "@/hooks/useBrokerPortfolio";
import { useAuth } from "@/hooks/useAuth";
import { useWatchGroups } from "@/hooks/useWatchGroups";
import { useNotifications } from "@/hooks/useNotifications";
import { summarize } from "@/lib/pnl";
import { useScreenOption } from "@/hooks/useScreenOption";
import { tradesInScope } from "@/lib/tradeScope";

const ALL_NAV: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/positions", label: "Positions", icon: Rows3 },
  { href: "/brokers", label: "Brokers", icon: Landmark },
  { href: "/log", label: "Log trade", icon: PenLine },
  { href: "/performance", label: "Performance", icon: LineChart },
  { href: "/notifications", label: "Alerts", icon: Bell },
  { href: "/settings", label: "Settings", icon: Settings },
];
// Brokers needs the Supabase backend (it holds the SnapTrade keys and saves positions).
const NAV = ALL_NAV.filter((item) => item.href !== "/brokers" || brokerPortfolioAvailable);
// Phone bottom bar: Positions, Brokers, a raised + (Log trade) in the middle, Performance, Settings.
// Alerts moved to the bell in the header.
const MOBILE_NAV = NAV.filter((item) => item.href !== "/log" && item.href !== "/notifications");
const MOBILE_NAV_CENTER = Math.ceil(MOBILE_NAV.length / 2);

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { trades, error: tradeError, readonly } = useTrades();
  const { error: groupError } = useWatchGroups();
  const { user, signOut } = useAuth();
  const { unreadCount, error: notificationError } = useNotifications();
  const [tradeScope] = useScreenOption("tradeScope");
  const [workspace] = useScreenOption("appWorkspace");
  const { winRate } = summarize(tradesInScope(trades, tradeScope));
  const product = APP_WORKSPACE_META[workspace];
  const trading = workspace === "trader";

  // Keep the address bar honest: Trader pages have their own paths, other workspaces rest on "/".
  useEffect(() => {
    if (trading) rememberTraderPath(pathname);
    else if (pathname !== "/") router.replace("/");
  }, [trading, pathname, router]);

  return (
    <div className="min-h-screen bg-otto-bg text-otto-text">
      <div className="mx-auto flex max-w-[1180px]">
        <aside className="hidden min-h-screen w-[236px] shrink-0 flex-col border-r border-otto-divider px-5 py-7 desk:flex">
          <div className="flex items-center gap-2.5">
            <img src="/icon.png" alt="" className="h-9 w-9 rounded-2xl" />
            <div className="text-[19px] font-extrabold tracking-[-0.3px]">
              {product.product}
            </div>
          </div>
          <div className="mb-[30px] mt-[3px] text-[12.5px] text-otto-text-faint">
            {product.tagline}
          </div>
          <div id={MODULE_NAV_SLOT_ID} />
          {trading && NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`mb-0.5 flex w-full items-center gap-[11px] rounded-[10px] px-2 py-2.5 text-left text-[14.5px] font-semibold ${
                  active ? "bg-otto-surface text-otto-text" : "text-otto-text-dim"
                }`}
              >
                <Icon
                  size={17}
                  strokeWidth={2.2}
                  className={active ? "text-otto-green" : "text-otto-text-faint"}
                />
                <span className="flex-1">{item.label}</span>
                {item.href === "/notifications" && unreadCount > 0 && (
                  <span className="rounded-full bg-otto-red-soft px-1.5 py-0.5 text-[10px] text-otto-red">
                    {unreadCount}
                  </span>
                )}
              </Link>
            );
          })}
          {trading && (
          <div className="mt-[34px] border-t border-otto-divider pt-5">
            <PnlOverview />
            <div className="mt-4">
              <div className="mb-1.5 block text-xs font-medium text-otto-text-dim">Win rate</div>
              <div className="text-lg font-bold">{winRate == null ? "—" : `${winRate}%`}</div>
            </div>
          </div>
          )}
          {trading && <AlpacaStatus />}
          <div className="mt-4 flex flex-wrap gap-2">
            <ThemeToggle />
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="mt-2 flex items-center gap-1.5 rounded-full border border-otto-divider px-3 py-2 text-xs font-semibold text-otto-text-dim"
          >
            <LogOut size={13} />
            Log out
            {user?.method === "demo" ? " · demo" : ""}
          </button>
        </aside>

        <main className="min-w-0 flex-1 pb-24 desk:px-2 desk:pt-7">
          <header className="sticky top-0 z-30 bg-otto-bg px-[18px] pb-2.5 pt-4 desk:hidden">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <img src="/icon.png" alt="" className="h-7 w-7 rounded-lg" />
                <div className="truncate text-[17px] font-bold tracking-[-0.2px]">
                  {product.product}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {trading && <AlpacaStatus compact />}
                {trading && (
                  <Link
                    href="/notifications"
                    aria-label={unreadCount > 0 ? `Alerts, ${unreadCount} unread` : "Alerts"}
                    className={`relative -my-2 flex h-11 w-9 items-center justify-center ${
                      pathname === "/notifications" ? "text-otto-green" : "text-otto-text-dim"
                    }`}
                  >
                    <Bell size={19} strokeWidth={2} />
                    {unreadCount > 0 && (
                      <span className="absolute right-0 top-1.5 min-w-[16px] rounded-full bg-otto-red px-1 text-center text-[9.5px] font-bold leading-4 text-black">
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    )}
                  </Link>
                )}
                <WorkspaceSwitcher compact />
                {/* In Trader the theme and Log out live in Settings, which keeps this header to the essentials. */}
                {!trading && <ThemeToggle compact />}
                {!trading && (
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="flex h-7 w-7 items-center justify-center rounded-full border border-otto-divider text-otto-text-dim"
                    aria-label="Log out"
                  >
                    <LogOut size={13} />
                  </button>
                )}
              </div>
            </div>
            {trading && <PnlOverview compact />}
          </header>
          <div className="hidden justify-end px-[18px] desk:flex">
            <WorkspaceSwitcher />
          </div>
          <div className="px-[18px] pt-3.5">
            <div className={workspace === "vault" ? undefined : "hidden"}>
              <VaultWorkspace />
            </div>
            {workspace !== "vault" && (workspace === "books" ? (
              <BooksWorkspace />
            ) : workspace === "life" ? (
              <LifeWorkspace />
            ) : workspace === "journal" ? (
              <JournalWorkspace />
            ) : workspace === "banks" ? (
              <BanksWorkspace />
            ) : workspace === "screens" ? (
              <UserScreensWorkspace />
            ) : workspace === "readings" ? (
              <ReadingsWorkspace />
            ) : !trading ? (
              <WorkspacePlaceholder workspace={workspace} />
            ) : (
            <>
            {(readonly || tradeError || groupError || notificationError) && (
              <div
                className={`mb-4 rounded-xl border px-3 py-2 text-xs ${
                  tradeError || groupError || notificationError
                    ? "border-otto-red/30 bg-otto-red-soft text-otto-red"
                    : "border-otto-amber/30 bg-otto-amber-soft text-otto-amber"
                }`}
              >
                {tradeError ||
                  groupError ||
                  notificationError ||
                  "Bypass mode is view-only. Sign in to load and save database records."}
              </div>
            )}
            {children}
            </>
            ))}
          </div>
        </main>
      </div>

      {trading && (
      <nav className="fixed bottom-0 left-0 right-0 z-10 flex items-end border-t border-otto-divider bg-otto-bg/90 px-2 pb-[calc(9px+env(safe-area-inset-bottom))] pt-[9px] backdrop-blur-[14px] desk:hidden">
        {MOBILE_NAV.map((item, index) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Fragment key={item.href}>
              {index === MOBILE_NAV_CENTER && (
                <div className="flex min-h-[48px] flex-1 items-center justify-center">
                  <Link
                    href="/log"
                    aria-label="Log trade"
                    title="Log trade"
                    className="-mt-6 flex h-[52px] w-[52px] items-center justify-center rounded-full bg-otto-green text-black shadow-lg ring-4 ring-otto-bg"
                  >
                    <Plus size={26} strokeWidth={2.6} />
                  </Link>
                </div>
              )}
              <Link
                href={item.href}
                className={`relative flex min-h-[48px] flex-1 flex-col items-center justify-center gap-[3px] px-0 ${
                  active ? "text-otto-text" : "text-otto-text-faint"
                }`}
              >
                <Icon
                  size={21}
                  strokeWidth={active ? 2.3 : 1.8}
                  className={active ? "text-otto-green" : "text-otto-text-faint"}
                />
                <span className="text-[10.5px] font-semibold">{item.label}</span>
              </Link>
            </Fragment>
          );
        })}
      </nav>
      )}
    </div>
  );
}
