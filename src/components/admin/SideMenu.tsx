"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

/** On phones and tablets the side menu stays folded behind one button, and folds again once a page is chosen. On a computer it is always open. */
export default function SideMenu({ waiting, children }: { waiting: number; children: React.ReactNode }) {
  const path = usePathname();
  // the page it was opened on: going to another page closes it
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  return (
    <>
      <button type="button" aria-expanded={open} aria-controls="admin-menu" onClick={() => setOpenOn(open ? null : path)}
        className="mt-4 flex min-h-12 w-full items-center gap-3 rounded-full border-2 border-ink bg-white px-4 text-[14px] font-extrabold uppercase tracking-[0.03em] lg:hidden">
        {open ? <X size={18} strokeWidth={2.6} aria-hidden /> : <Menu size={18} strokeWidth={2.6} aria-hidden />}{open ? "Close menu" : "Menu"}
        {!open && waiting > 0 && (
          <span className="ml-auto grid min-w-6 place-items-center rounded-full border-2 border-ink bg-pink px-1.5 text-[12px] text-white">{waiting}<span className="sr-only"> waiting</span></span>
        )}
      </button>
      <div id="admin-menu" className={open ? "" : "max-lg:hidden"} onClick={e => { if ((e.target as Element).closest("a")) setOpenOn(null); }}>{children}</div>
    </>
  );
}
