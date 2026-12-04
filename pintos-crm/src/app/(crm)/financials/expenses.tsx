"use client";

import { useState, useTransition } from "react";
import { Trash2 } from "lucide-react";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/db/schema";
import { addExpense, addFixedCost, deleteExpense, type ExpenseResult } from "@/lib/financials/actions";
import { CATEGORY_LABEL } from "@/lib/financials/types";
import { Button, Notice } from "@/components/ui";

const input =
  "min-h-10 w-full rounded-lg border border-line-field bg-surface px-2.5 py-2 text-[13px] font-semibold text-ink focus:border-sky focus:outline-none";
const label = "mb-1 block text-[11.5px] font-extrabold text-ink-2";

const todayMiami = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const num = (s: string) => Number(s.replace(/[,$]/g, "")) || 0;

export interface JobOption {
  id: string;
  label: string;
}

/**
 * Any expense. "One-time": tie it to a job for chemicals, gas and other job costs,
 * or leave the job empty for overhead. "Every month": a fixed cost (insurance, the
 * CRM…) that's spread over each day of every month.
 */
export function ExpenseForm({ jobs, canAddFixed }: { jobs: JobOption[]; canAddFixed: boolean }) {
  const [mode, setMode] = useState<"once" | "monthly">("once");
  const [date, setDate] = useState(todayMiami());
  const [vendor, setVendor] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("Supplies & chemicals");
  const [amount, setAmount] = useState("");
  const [jobId, setJobId] = useState("");
  const [notes, setNotes] = useState("");
  const [result, setResult] = useState<ExpenseResult | null>(null);
  const [pending, start] = useTransition();
  const monthly = mode === "monthly";

  return (
    <form
      className="mt-2.5 space-y-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = monthly
            ? await addFixedCost({ name: vendor, monthly: num(amount) })
            : await addExpense({ date, vendor, category, amount: num(amount), notes, jobId: jobId || null });
          setResult(r);
          if (r.ok) {
            setVendor("");
            setAmount("");
            setNotes("");
          }
        });
      }}
    >
      <div role="radiogroup" aria-label="How often" className="grid grid-cols-2 rounded-xl border border-line-field bg-field p-1">
        {(
          [
            ["once", "One-time"],
            ["monthly", "Every month"],
          ] as const
        ).map(([id, text]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={mode === id}
            onClick={() => {
              setMode(id);
              setResult(null);
            }}
            className={`min-h-9 cursor-pointer rounded-lg text-[12.5px] font-extrabold ${mode === id ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink"}`}
          >
            {text}
          </button>
        ))}
      </div>

      {monthly && !canAddFixed ? (
        <p className="text-[12.5px] font-semibold text-muted">Only an admin can add fixed monthly costs.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className={label}>{monthly ? "$ per month" : "Amount ($)"}</span>
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={input} />
            </label>
            {monthly ? (
              <label className="block">
                <span className={label}>What is it</span>
                <input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="e.g. Insurance" className={input} />
              </label>
            ) : (
              <label className="block">
                <span className={label}>Date</span>
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
              </label>
            )}
          </div>

          {!monthly && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className={label}>Category</span>
                  <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)} className={input}>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {CATEGORY_LABEL[c]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={label}>Paid to</span>
                  <input value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="e.g. Home Depot" className={input} />
                </label>
              </div>
              <label className="block">
                <span className={label}>Job</span>
                <select value={jobId} onChange={(e) => setJobId(e.target.value)} className={input}>
                  <option value="">No job (overhead)</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className={label}>Note (optional)</span>
                <input value={notes} onChange={(e) => setNotes(e.target.value)} className={input} />
              </label>
            </>
          )}
          {monthly && <p className="text-[11.5px] font-semibold text-muted">Counted every month and spread over each day. Change or remove it under Cost settings.</p>}

          {result?.error && <Notice tone="error">{result.error}</Notice>}
          {result?.ok && <Notice tone="ok">{result.ok}</Notice>}
          <Button type="submit" disabled={pending} className="w-full">
            {pending ? "Saving…" : monthly ? "Add monthly cost" : "Add expense"}
          </Button>
        </>
      )}
    </form>
  );
}

export function DeleteExpense({ id, label }: { id: string; label: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      aria-label={`Remove expense ${label}`}
      disabled={pending}
      onClick={() => {
        if (confirm(`Remove ${label}?`)) start(async () => void (await deleteExpense(id)));
      }}
      className="inline-flex size-10 cursor-pointer items-center justify-center rounded-lg text-subtle hover:bg-hover hover:text-bad disabled:opacity-40 pointer-fine:size-7"
    >
      <Trash2 size={14} aria-hidden />
    </button>
  );
}
