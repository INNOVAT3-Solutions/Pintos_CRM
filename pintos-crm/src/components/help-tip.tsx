"use client";

import { useId, useState } from "react";
import { X } from "lucide-react";

/**
 * A "?" next to a setting that opens a plain-language explanation underneath,
 * so Nick (and anyone he trains) can learn what each setting does.
 */
export function HelpTip({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        aria-label={`What is “${title}”?`}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex size-[22px] shrink-0 cursor-pointer items-center justify-center rounded-full border text-[12px] font-extrabold transition-colors ${
          open ? "border-blue bg-blue text-white" : "border-line-field bg-surface text-blue hover:border-blue"
        }`}
      >
        ?
      </button>
      {open && (
        <div id={id} role="region" aria-label={title} className="relative order-last mt-2 w-full basis-full rounded-xl border border-[#CFE3F5] bg-[#F2F8FD] px-3.5 py-3 text-[12.5px] leading-relaxed font-semibold text-ink-2">
          <button
            type="button"
            aria-label="Close explanation"
            onClick={() => setOpen(false)}
            className="absolute top-1.5 right-1.5 flex size-7 cursor-pointer items-center justify-center rounded-lg text-subtle hover:bg-white hover:text-ink"
          >
            <X size={14} aria-hidden />
          </button>
          <div className="pr-6 text-[13px] font-extrabold text-ink">{title}</div>
          <div className="mt-1 space-y-1.5">{children}</div>
        </div>
      )}
    </>
  );
}

/** A setting: label with a "?" beside it, the control, a short hint, and the explanation when opened. */
export function SettingField({
  label,
  help,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  help?: React.ReactNode;
  hint?: React.ReactNode;
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-1.5">
      <label htmlFor={htmlFor} className="text-[12.5px] font-extrabold text-ink-2">
        {label}
      </label>
      {help && <HelpTip title={label}>{help}</HelpTip>}
      <div className="mt-1 w-full basis-full">{children}</div>
      {hint && <div className="mt-1 w-full basis-full text-[11.5px] font-semibold text-faint">{hint}</div>}
    </div>
  );
}
