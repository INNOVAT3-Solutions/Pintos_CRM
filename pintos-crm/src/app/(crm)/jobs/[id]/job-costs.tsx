"use client";

import { useState, useTransition } from "react";
import { Minus, Plus } from "lucide-react";
import { addJobCost, type ExpenseResult } from "@/lib/financials/actions";
import { DeleteExpense } from "@/app/(crm)/financials/expenses";
import { CATEGORY_LABEL } from "@/lib/financials/types";
import type { ExpenseCategory } from "@/lib/db/schema";
import { fmtDate, money } from "@/lib/format";
import { Button, Card, Notice } from "@/components/ui";

type Kind = "chemicals" | "gas" | "other";
const KINDS: { id: Kind; label: string }[] = [
  { id: "chemicals", label: "Chemicals" },
  { id: "gas", label: "Gas" },
  { id: "other", label: "Other" },
];

export interface JobCostRow {
  id: string;
  date: string;
  category: ExpenseCategory;
  amount: number;
  quantity: number | null;
  unit: string | null;
  notes: string;
  staffName: string;
}

const num = (s: string) => Math.max(0, Number(s.replace(/[,$]/g, "")) || 0);

/**
 * Chemicals, gas and other costs for this job, logged on site. Gallons are priced
 * from the cost per gallon in Financials → Cost settings (or type the dollar amount).
 */
export function JobCosts({
  jobId,
  revenue,
  rows,
  perGallon,
}: {
  jobId: string;
  revenue: number;
  rows: JobCostRow[];
  perGallon: { chemicals: number; gas: number };
}) {
  const [kind, setKind] = useState<Kind>("chemicals");
  const [gallons, setGallons] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ExpenseResult | null>(null);
  const [pending, start] = useTransition();

  const byGallon = kind !== "other";
  const price = kind === "chemicals" ? perGallon.chemicals : kind === "gas" ? perGallon.gas : 0;
  const estimate = byGallon && !num(amount) && num(gallons) && price ? num(gallons) * price : 0;

  const sum = (cat: ExpenseCategory) => rows.filter((r) => r.category === cat).reduce((s, r) => s + r.amount, 0);
  const qty = (cat: ExpenseCategory) => rows.filter((r) => r.category === cat).reduce((s, r) => s + (r.quantity ?? 0), 0);
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const chem = sum("Supplies & chemicals");
  const gas = sum("Fuel");

  const step = (d: number) => setGallons((g) => String(Math.max(0, Math.round((num(g) + d) * 10) / 10) || ""));

  return (
    <Card>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <div className="text-[15px] font-extrabold">Job costs</div>
        <div className="text-[13px] font-extrabold text-ink">{money(total)}</div>
      </div>
      <dl className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { k: "Chemicals", v: money(chem), sub: qty("Supplies & chemicals") ? `${qty("Supplies & chemicals")} gal` : "" },
          { k: "Gas", v: money(gas), sub: qty("Fuel") ? `${qty("Fuel")} gal` : "" },
          { k: "Other", v: money(total - chem - gas), sub: "" },
          { k: "Revenue − costs", v: money(revenue - total), sub: "before overhead", tone: revenue - total < 0 ? "text-bad" : "text-good" },
        ].map((x) => (
          <div key={x.k} className="rounded-xl bg-field px-3 py-2">
            <dt className="text-[10.5px] font-extrabold tracking-[0.6px] text-muted uppercase">{x.k}</dt>
            <dd className={`font-display text-[18px] font-extrabold ${x.tone ?? "text-ink"}`}>{x.v}</dd>
            {x.sub && <dd className="text-[11px] font-semibold text-faint">{x.sub}</dd>}
          </div>
        ))}
      </dl>

      <form
        className="space-y-2.5 rounded-xl border border-line-soft p-3"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await addJobCost({ jobId, kind, gallons: byGallon ? num(gallons) || null : null, amount: num(amount) || null, note });
            setResult(r);
            if (r.ok) {
              setGallons("");
              setAmount("");
              setNote("");
            }
          });
        }}
      >
        <div role="group" aria-label="Kind of cost" className="flex rounded-lg border border-line-field bg-surface p-0.5">
          {KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              aria-pressed={kind === k.id}
              onClick={() => {
                setKind(k.id);
                setResult(null);
              }}
              className={`min-h-10 flex-1 rounded-md text-[13px] font-extrabold ${kind === k.id ? "bg-navy text-white" : "text-ink-2 hover:bg-hover"}`}
            >
              {k.label}
            </button>
          ))}
        </div>

        {byGallon && (
          <div>
            <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">Gallons used</span>
            <div className="flex items-center gap-2">
              <button type="button" aria-label="Half a gallon less" onClick={() => step(-0.5)} className="flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line-field hover:bg-hover">
                <Minus size={18} aria-hidden />
              </button>
              <input
                inputMode="decimal"
                aria-label="Gallons used"
                value={gallons}
                onChange={(e) => setGallons(e.target.value)}
                placeholder="0"
                className="h-12 w-full min-w-0 rounded-xl border border-line-field bg-surface text-center font-display !text-[22px] font-extrabold text-ink focus:border-sky focus:outline-none"
              />
              <button type="button" aria-label="Half a gallon more" onClick={() => step(0.5)} className="flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-navy text-white hover:bg-blue">
                <Plus size={18} aria-hidden />
              </button>
            </div>
            <span className="mt-1 block text-[11.5px] font-semibold text-muted">
              {price ? `${money(price)} per gallon${estimate ? ` · ≈ ${money(Math.round(estimate * 100) / 100)}` : ""}` : "No cost per gallon set yet: enter the dollar amount, or set it in Financials."}
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">{byGallon ? "Amount $ (optional)" : "Amount $"}</span>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={estimate ? estimate.toFixed(2) : "0.00"} className="min-h-11 w-full rounded-lg border border-line-field bg-surface px-2.5 text-[13.5px] font-semibold focus:border-sky focus:outline-none" />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">Note</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={kind === "chemicals" ? "e.g. SH 12.5%" : ""} className="min-h-11 w-full rounded-lg border border-line-field bg-surface px-2.5 text-[13.5px] font-semibold focus:border-sky focus:outline-none" />
          </label>
        </div>
        {result?.error && <Notice tone="error">{result.error}</Notice>}
        {result?.ok && <Notice tone="ok">{result.ok}</Notice>}
        <Button type="submit" disabled={pending} className="w-full">
          {pending ? "Adding…" : `Add ${KINDS.find((k) => k.id === kind)!.label.toLowerCase()}`}
        </Button>
      </form>

      {rows.length > 0 && (
        <ul className="mt-3">
          {rows.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-2 border-b border-line-soft py-1.5 last:border-0">
              <span className="min-w-0">
                <span className="block text-[13px] font-extrabold text-ink">
                  {CATEGORY_LABEL[r.category] ?? r.category}
                  {r.quantity ? ` · ${r.quantity} ${r.unit ?? ""}` : ""}
                </span>
                <span className="block truncate text-[11.5px] font-semibold text-muted">
                  {fmtDate(`${r.date}T12:00:00`)} · {r.staffName}
                  {r.notes ? ` · ${r.notes}` : ""}
                </span>
              </span>
              <span className="flex items-center gap-1">
                <span className="text-[13px] font-extrabold whitespace-nowrap text-ink">{money(r.amount)}</span>
                <DeleteExpense id={r.id} label={`${CATEGORY_LABEL[r.category] ?? r.category} ${money(r.amount)}`} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
