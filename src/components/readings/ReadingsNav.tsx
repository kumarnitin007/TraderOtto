"use client";

import {
  LayoutGrid,
  List,
  Plus,
  Settings,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";

export type ReadingsTab = "readings" | "trends" | "templates" | "settings";

const TABS: { id: ReadingsTab; label: string; icon: LucideIcon }[] = [
  { id: "readings", label: "Readings", icon: List },
  { id: "trends", label: "Trends", icon: TrendingUp },
  { id: "templates", label: "Templates", icon: LayoutGrid },
  { id: "settings", label: "Settings", icon: Settings },
];

/** Mobile floating pill dock: Readings / Trends / Add (ring) / Templates / Settings */
export function ReadingsMobileDock({
  active,
  onSelect,
  onAdd,
}: {
  active: ReadingsTab;
  onSelect: (tab: ReadingsTab) => void;
  onAdd: () => void;
}) {
  const left = TABS.slice(0, 2);
  const right = TABS.slice(2);

  return (
    <nav
      aria-label="Readings navigation"
      className="fixed bottom-4 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-[var(--rd-border-strong)] bg-[var(--rd-dock)]/95 px-2.5 py-2 shadow-2xl backdrop-blur-md lg:hidden"
    >
      {left.map(({ id, label, icon: Icon }) => {
        const isActive = active === id;
        return (
          <button
            key={id}
            type="button"
            aria-label={label}
            aria-current={isActive ? "page" : undefined}
            onClick={() => onSelect(id)}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-full transition-colors ${
              isActive
                ? "bg-[var(--rd-accent)] px-4 text-[var(--rd-on-accent)] font-semibold"
                : "w-11 text-[var(--rd-muted)] hover:text-[var(--rd-text)]"
            }`}
          >
            <Icon size={18} strokeWidth={2.2} />
            {isActive && <span className="text-xs font-semibold">{label}</span>}
          </button>
        );
      })}

      <button
        type="button"
        aria-label="Add reading"
        onClick={onAdd}
        className="mx-1 flex h-11 w-11 items-center justify-center rounded-full border-2 border-[var(--rd-accent)] bg-[var(--rd-bg)] text-[var(--rd-accent)] transition-transform active:scale-95"
      >
        <Plus size={20} strokeWidth={2.5} />
      </button>

      {right.map(({ id, label, icon: Icon }) => {
        const isActive = active === id;
        return (
          <button
            key={id}
            type="button"
            aria-label={label}
            aria-current={isActive ? "page" : undefined}
            onClick={() => onSelect(id)}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-full transition-colors ${
              isActive
                ? "bg-[var(--rd-accent)] px-4 text-[var(--rd-on-accent)] font-semibold"
                : "w-11 text-[var(--rd-muted)] hover:text-[var(--rd-text)]"
            }`}
          >
            <Icon size={18} strokeWidth={2.2} />
            {isActive && <span className="text-xs font-semibold">{label}</span>}
          </button>
        );
      })}
    </nav>
  );
}

/** Desktop (>= 1024px) slim 76px left icon rail */
export function ReadingsDesktopRail({
  active,
  onSelect,
  onAdd,
}: {
  active: ReadingsTab;
  onSelect: (tab: ReadingsTab) => void;
  onAdd: () => void;
}) {
  return (
    <aside
      aria-label="Readings navigation"
      className="hidden w-[76px] shrink-0 flex-col items-center gap-3 border-r border-[var(--rd-border)] bg-[var(--rd-bg)] py-5 lg:flex"
    >
      <button
        type="button"
        aria-label="Add reading"
        onClick={onAdd}
        className="mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--rd-accent)] text-[var(--rd-on-accent)] transition-transform hover:opacity-95 active:scale-95"
      >
        <Plus size={20} strokeWidth={2.5} />
      </button>

      {TABS.map(({ id, label, icon: Icon }) => {
        const isActive = active === id;
        return (
          <button
            key={id}
            type="button"
            title={label}
            aria-label={label}
            aria-current={isActive ? "page" : undefined}
            onClick={() => onSelect(id)}
            className={`flex h-11 w-11 items-center justify-center rounded-2xl transition-colors ${
              isActive
                ? "bg-[var(--rd-accent-tint)] text-[var(--rd-accent)]"
                : "text-[var(--rd-muted)] hover:bg-[var(--rd-card)] hover:text-[var(--rd-text)]"
            }`}
          >
            <Icon size={19} strokeWidth={2.1} />
          </button>
        );
      })}
    </aside>
  );
}
