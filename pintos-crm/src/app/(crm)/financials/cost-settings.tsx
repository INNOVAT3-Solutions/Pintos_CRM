"use client";

import { useState, useTransition } from "react";
import { Plus, X } from "lucide-react";
import { updateCostSettings, type ExpenseResult } from "@/lib/financials/actions";
import { fixedMonthly, type CostSettings } from "@/lib/financials/types";
import { money } from "@/lib/format";
import { Button, Notice } from "@/components/ui";

const input =
  "min-h-10 w-full rounded-lg border border-line-field bg-surface px-2.5 text-[13.5px] font-semibold text-ink focus:border-sky focus:outline-none";
const num = (s: string) => Math.max(0, Number(s.replace(/[,$]/g, "")) || 0);

/** Cost per gallon (prices chemical and gas usage on jobs) and the fixed monthly costs. Admins only. */
export function CostSettingsForm({ initial, canEdit }: { initial: CostSettings; canEdit: boolean }) {
  const [chem, setChem] = useState(String(initial.chemicalPerGallon || ""));
  const [gas, setGas] = useState(String(initial.gasPerGallon || ""));
  const [fixed, setFixed] = useState(initial.fixed.map((f) => ({ name: f.name, monthly: String(f.monthly || "") })));
  const [result, setResult] = useState<ExpenseResult | null>(null);
  const [pending, start] = useTransition();

  const value: CostSettings = {
    chemicalPerGallon: num(chem),
    gasPerGallon: num(gas),
    fixed: fixed.filter((f) => f.name.trim()).map((f) => ({ name: f.name.trim(), monthly: num(f.monthly) })),
  };

  return (
    <form
      className="mt-2 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setResult(await updateCostSettings(value)));
      }}
    >
      <fieldset disabled={!canEdit || pending} className="space-y-3">
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">Chemical, $ per gallon</span>
            <input inputMode="decimal" value={chem} onChange={(e) => setChem(e.target.value)} placeholder="0.00" className={input} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">Gas, $ per gallon</span>
            <input inputMode="decimal" value={gas} onChange={(e) => setGas(e.target.value)} placeholder="0.00" className={input} />
          </label>
        </div>

        <div>
          <div className="mb-1 flex items-baseline justify-between">
            <span className="text-[11.5px] font-extrabold text-ink-2">Fixed monthly costs</span>
            <span className="text-[11.5px] font-bold text-muted">{money(fixedMonthly(value))} / month</span>
          </div>
          <ul className="space-y-1.5">
            {fixed.map((f, i) => (
              <li key={i} className="flex items-center gap-1.5">
                <input
                  aria-label="Cost name"
                  value={f.name}
                  onChange={(e) => setFixed((xs) => xs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                  placeholder="e.g. Insurance"
                  className={`${input} flex-[1.4]`}
                />
                <input
                  aria-label={`${f.name || "Cost"} per month`}
                  inputMode="decimal"
                  value={f.monthly}
                  onChange={(e) => setFixed((xs) => xs.map((x, j) => (j === i ? { ...x, monthly: e.target.value } : x)))}
                  placeholder="$ / month"
                  className={`${input} flex-1`}
                />
                <button
                  type="button"
                  aria-label={`Remove ${f.name || "this cost"}`}
                  onClick={() => setFixed((xs) => xs.filter((_, j) => j !== i))}
                  className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg text-subtle hover:bg-hover hover:text-bad"
                >
                  <X size={16} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setFixed((xs) => [...xs, { name: "", monthly: "" }])}
            className="mt-1.5 inline-flex min-h-10 items-center gap-1 text-[12.5px] font-extrabold text-blue hover:text-brand"
          >
            <Plus size={15} aria-hidden /> Add a fixed cost
          </button>
        </div>
      </fieldset>
      <p className="text-[11.5px] font-semibold text-muted">
        Fixed costs are spread evenly over each day of the month in the reports, and shared by the jobs finished that month.
      </p>
      {result?.error && <Notice tone="error">{result.error}</Notice>}
      {result?.ok && <Notice tone="ok">{result.ok}</Notice>}
      {canEdit ? (
        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Saving…" : "Save cost settings"}
        </Button>
      ) : (
        <p className="text-[12px] font-bold text-faint">Only an admin can change these.</p>
      )}
    </form>
  );
}
