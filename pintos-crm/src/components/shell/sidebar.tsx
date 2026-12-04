"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { logout } from "@/lib/auth/actions";
import { initials } from "@/lib/format";
import { NAV_GROUPS } from "./nav";


export function Sidebar({
  user,
  badges,
  open,
  onNavigate,
}: {
  user: { name: string; role: "admin" | "staff" };
  badges: Record<string, string>;
  open: boolean;
  onNavigate: () => void;
}) {
  const pathname = usePathname();

  return (
    <aside
      className={`no-print fixed inset-y-0 left-0 z-40 flex w-[248px] shrink-0 brand-texture [--sun-x:0%] flex-col bg-navy px-3 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(0.875rem,env(safe-area-inset-bottom))] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:relative lg:w-[224px] lg:translate-x-0 ${
        open ? "translate-x-0 shadow-2xl" : "-translate-x-full"
      }`}
    >
      {/* The logo's own dark-ground version: on navy its orange sunset is the brand's loudest note. */}
      <div className="flex justify-center border-b border-white/[0.08] px-1.5 pb-3">
        <Image
          src="/login/pintos-logo-light.webp"
          alt="Pinto's Pressure Washing"
          width={640}
          height={409}
          priority
          className="h-[64px] w-auto lg:h-[90px]"
        />
      </div>

      <nav className="flex-1 overflow-y-auto overscroll-contain pt-3" aria-label="Main">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="mb-4">
            <div className="px-3 pb-[7px] text-[10px] font-extrabold tracking-[1.8px] text-[#7F93AB] uppercase">
              {group.label}
            </div>
            <div className="flex flex-col gap-[3px]">
              {group.items.map(({ href, label, icon: Icon }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-[10px] px-[11px] py-2.5 text-[14.5px] font-bold pointer-fine:py-2 pointer-fine:text-[13.5px] ${
                      active ? "bg-white/[0.09] text-white" : "text-[#C3D0DE] hover:bg-white/[0.05] hover:text-white"
                    }`}
                  >
                    <Icon size={17} strokeWidth={2} className={active ? "text-brand-hi" : "text-[#7F93AB]"} aria-hidden />
                    <span className="flex-1">{label}</span>
                    {badges[href] && (
                      <span className="rounded-full bg-brand px-2 py-px text-[10.5px] font-extrabold text-white">
                        {badges[href]}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      <div className="flex items-center gap-[9px] rounded-xl bg-white/[0.06] p-2.5">
        <div className="flex size-[34px] items-center justify-center rounded-full bg-gradient-to-b from-brand-hi to-brand text-[13px] font-extrabold text-white">
          {initials(user.name)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12.5px] font-extrabold text-white">{user.name}</div>
          <div className="text-[11px] font-semibold text-[#8FA3BA] capitalize">{user.role}</div>
        </div>
        <form action={logout}>
          <button
            type="submit"
            title="Sign out"
            aria-label="Sign out"
            className="flex size-10 cursor-pointer pointer-fine:size-8 items-center justify-center rounded-lg text-[#8FA3BA] hover:bg-white/10 hover:text-white"
          >
            <LogOut size={16} aria-hidden />
          </button>
        </form>
      </div>
    </aside>
  );
}
