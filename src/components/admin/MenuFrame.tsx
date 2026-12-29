"use client";

import { useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

/**
 * The admin side menu. On laptops it stands beside the page; on tablets held upright and on phones it folds behind a
 * Menu button, so every screen starts with its own content. Opening another screen folds it again.
 */
export default function MenuFrame({ brand, children }: { brand: ReactNode; children: ReactNode }) {
  const path = usePathname();
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  return (
    <aside className="border-b-2 border-ink bg-yellow p-5 max-lg:py-4 lg:sticky lg:top-0 lg:h-screen lg:overflow-y-auto lg:border-b-0 lg:border-r-2">
      <div className="flex items-center justify-between gap-3">
        {brand}
        <button type="button" onClick={() => setOpenOn(open ? null : path)} aria-expanded={open} aria-controls="admin-menu" className="btn btn-ink !px-4 lg:!hidden">
          {open ? <X size={18} strokeWidth={2.6} aria-hidden /> : <Menu size={18} strokeWidth={2.6} aria-hidden />} {open ? "Close" : "Menu"}
        </button>
      </div>
      <div id="admin-menu" className={open ? undefined : "max-lg:hidden"}>{children}</div>
    </aside>
  );
}
