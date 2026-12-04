"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Menu, Plus, Search, X } from "lucide-react";
import { getUnreadCount } from "@/lib/messages/inbox-actions";
import { BottomNav } from "./bottom-nav";
import { GlobalSearch } from "./global-search";
import { Sidebar } from "./sidebar";

export function AppShell({
  user,
  today,
  badges,
  children,
}: {
  user: { name: string; role: "admin" | "staff" };
  today: string;
  /** Small counters next to nav items, keyed by href. */
  badges: Record<string, string>;
  children: React.ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const pathname = usePathname();

  // Leaving a page closes the phone search row.
  useEffect(() => setSearchOpen(false), [pathname]);

  // Unread texts come from GHL, so they're fetched here after the page shows (never holding up the layout).
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let alive = true;
    const check = () => document.visibilityState === "visible" && getUnreadCount().then((n) => alive && setUnread(n), () => {});
    check();
    const t = setInterval(check, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pathname]);
  const allBadges = unread ? { ...badges, "/messages": unread > 99 ? "99+" : String(unread) } : badges;

  return (
    <div className="flex h-dvh overflow-clip bg-canvas text-ink">
      <Sidebar user={user} badges={allBadges} open={menuOpen} onNavigate={() => setMenuOpen(false)} />
      {menuOpen && (
        <button
          aria-label="Close menu"
          className="fixed inset-0 z-30 bg-navy/30 lg:hidden"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Pinto's house and sunset, very faint behind the page. Cards are opaque, so it only shows in the gaps. */}
        <div aria-hidden className="brand-watermark no-print pointer-events-none absolute right-4 bottom-[calc(76px+env(safe-area-inset-bottom))] w-[min(56vw,230px)] md:right-8 md:bottom-6 md:w-[420px]" />
        <header className="no-print shrink-0 border-b border-line bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur">
          <div className="flex h-[60px] items-center gap-1.5 px-2 md:gap-3.5 md:px-[22px]">
            {/* Phones: menu · Pintos brand · search · new estimate */}
            <button
              aria-label="Open menu"
              aria-expanded={menuOpen}
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-ink hover:bg-hover lg:hidden"
              onClick={() => setMenuOpen(true)}
            >
              <Menu size={24} aria-hidden />
            </button>
            <Link href="/dashboard" aria-label="Pinto's Pressure Washing — dashboard" className="flex min-w-0 shrink-0 items-center lg:hidden">
              <Image src="/logo.png" alt="" width={124} height={83} priority className="h-[46px] w-auto" />
            </Link>

            <div className="hidden min-w-0 flex-1 md:flex">
              <GlobalSearch />
            </div>
            <div className="flex-1 md:hidden" />
            <div className="hidden text-[12px] font-bold text-muted lg:block">{today}</div>

            <button
              aria-label={searchOpen ? "Close search" : "Search customers"}
              aria-expanded={searchOpen}
              onClick={() => setSearchOpen((v) => !v)}
              className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-ink hover:bg-hover md:hidden"
            >
              {searchOpen ? <X size={22} aria-hidden /> : <Search size={22} aria-hidden />}
            </button>
            <Link
              href="/estimates/new"
              className="hidden min-h-11 shrink-0 items-center rounded-[10px] border border-line-field bg-surface px-4 text-[13px] font-extrabold whitespace-nowrap text-ink hover:bg-hover lg:inline-flex pointer-fine:min-h-0 pointer-fine:py-[9px]"
            >
              New estimate
            </Link>
            {/* The main action: a new job starts with the customer's profile, then Measure, then the estimate. */}
            <Link
              href="/customers/new"
              aria-label="New job"
              className="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-b from-brand-hi to-brand text-[13.5px] font-extrabold whitespace-nowrap text-white shadow-[var(--shadow-brand)] hover:brightness-105 md:w-auto md:px-4"
            >
              <Plus size={22} strokeWidth={2.6} className="md:hidden" aria-hidden />
              <span className="hidden md:inline">+ New job</span>
            </Link>
          </div>

          {searchOpen && (
            <div className="flex border-t border-line-soft px-3 py-2.5 md:hidden">
              <GlobalSearch autoFocus onDone={() => setSearchOpen(false)} />
            </div>
          )}
        </header>

        <main className="relative min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">{children}</main>

        <BottomNav badges={allBadges} />
      </div>
    </div>
  );
}
