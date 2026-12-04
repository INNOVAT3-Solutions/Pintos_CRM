"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { PeriodKey } from "@/lib/financials/types";

const PERIODS: { id: PeriodKey; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "this-month", label: "This month" },
  { id: "last-month", label: "Last month" },
  { id: "ytd", label: "Year to date" },
  { id: "range", label: "Custom range" },
];

/** Today / This month / Last month / Year to date / a custom date range. Kept in the URL so a report can be bookmarked. */
export function PeriodPicker({ period, from, to, today }: { period: PeriodKey; from: string; to: string; today: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [custom, setCustom] = useState(period === "range");
  const [f, setF] = useState(from);
  const [t, setT] = useState(to);
  const go = (qs: string) => start(() => router.push(`/financials?${qs}`, { scroll: false }));

  return (
    <div className="mb-3.5 flex flex-wrap items-end gap-2" aria-busy={pending}>
      <div role="group" aria-label="Report period" className="flex flex-wrap rounded-xl border border-line-field bg-surface p-1">
        {PERIODS.map((p) => {
          const on = p.id === "range" ? custom : !custom && period === p.id;
          return (
            <button
              key={p.id}
              type="button"
              aria-pressed={on}
              onClick={() => {
                if (p.id === "range") return setCustom(true);
                setCustom(false);
                go(`period=${p.id}`);
              }}
              className={`min-h-10 rounded-lg px-3.5 text-[13px] font-extrabold transition-colors pointer-fine:min-h-9 ${
                on ? "bg-navy text-white" : "text-ink-2 hover:bg-hover"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      {custom && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (f && t) go(`period=range&from=${f}&to=${t}`);
          }}
        >
          <label className="block">
            <span className="mb-1 block text-[11px] font-extrabold text-ink-2">From</span>
            <input type="date" value={f} max={today} onChange={(e) => setF(e.target.value)} className="min-h-10 rounded-lg border border-line-field bg-surface px-2.5 text-[13px] font-semibold" />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-extrabold text-ink-2">To</span>
            <input type="date" value={t} max={today} onChange={(e) => setT(e.target.value)} className="min-h-10 rounded-lg border border-line-field bg-surface px-2.5 text-[13px] font-semibold" />
          </label>
          <button type="submit" className="min-h-10 rounded-lg bg-blue px-4 text-[13px] font-extrabold text-white hover:bg-sky">
            Show
          </button>
        </form>
      )}
      {pending && <span className="pb-2.5 text-[12px] font-bold text-faint">Loading…</span>}
    </div>
  );
}
