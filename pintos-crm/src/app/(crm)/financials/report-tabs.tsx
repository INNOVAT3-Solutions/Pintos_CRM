"use client";

import { useId, useState, type ReactNode } from "react";

/** One report card, three views (By job / Day by day / Expenses), instead of three stacked tables. */
export function ReportTabs({ tabs }: { tabs: { id: string; label: string; count?: number; content: ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0]?.id);
  const base = useId();
  return (
    <div>
      <div role="tablist" aria-label="Report" className="mb-3 flex gap-1 overflow-hidden rounded-xl border border-line-field bg-field p-1">
        {tabs.map((t) => {
          const on = t.id === active;
          return (
            <button
              key={t.id}
              id={`${base}-${t.id}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={`${base}-${t.id}-panel`}
              onClick={() => setActive(t.id)}
              className={`flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-extrabold whitespace-nowrap pointer-fine:min-h-9 ${
                on ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink"
              }`}
            >
              {t.label}
              {t.count !== undefined && (
                <span className={`rounded-full px-1.5 text-[11px] leading-[18px] ${on ? "bg-navy text-white" : "bg-white/80 text-muted"}`}>{t.count}</span>
              )}
            </button>
          );
        })}
      </div>
      {tabs.map((t) => (
        <div key={t.id} id={`${base}-${t.id}-panel`} role="tabpanel" aria-labelledby={`${base}-${t.id}`} hidden={t.id !== active}>
          {t.content}
        </div>
      ))}
    </div>
  );
}
