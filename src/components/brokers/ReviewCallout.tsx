"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/** Amber notice that starts as a one- or two-word line ("Review 6"); a tap opens the detail. */
export function ReviewCallout({
  count,
  label = "Review",
  className,
  children,
}: {
  count: number;
  label?: string;
  className?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`rounded-2xl border border-otto-amber/30 bg-otto-amber-soft ${className ?? ""}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-2 bg-transparent px-3 py-2 text-left text-[12.5px] font-semibold text-otto-amber"
      >
        {label} {count}
        <ChevronDown size={14} className={`shrink-0 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="px-3 pb-3">{children}</div>}
    </div>
  );
}
