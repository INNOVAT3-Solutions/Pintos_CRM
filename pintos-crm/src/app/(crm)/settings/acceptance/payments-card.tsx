"use client";

import { useState, useTransition } from "react";
import { Card, Notice, SectionLabel } from "@/components/ui";
import { HelpTip } from "@/components/help-tip";
import { updatePaymentMode } from "./payment-actions";

type Mode = "off" | "test" | "live";

const OPTIONS: { id: Mode; label: string; text: string }[] = [
  { id: "off", label: "Off", text: "No invoice is made. The customer gets the payment link below, or is told you'll text one." },
  { id: "test", label: "Test mode", text: "Practice: invoices use Stripe test mode. Pay with the test card 4242 4242 4242 4242 — no real money moves." },
  { id: "live", label: "Live", text: "Real payments. The customer pays today's total by card or bank on GHL's secure pay page." },
];

/** Online card payments through the Stripe account connected in GHL. */
export function PaymentsCard({ initial, canEdit }: { initial: Mode; canEdit: boolean }) {
  const [mode, setMode] = useState<Mode>(initial);
  const [result, setResult] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();

  const pick = (m: Mode) => {
    if (m === mode) return;
    if (m === "live" && !confirm("Turn on LIVE payments? Customers who accept will pay real money by card through GHL's Stripe.")) return;
    const before = mode;
    setMode(m);
    start(async () => {
      const r = await updatePaymentMode(m);
      if (r.error) setMode(before);
      setResult(r);
    });
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-x-1.5">
        <SectionLabel>Online card payments (Stripe through GHL)</SectionLabel>
        <HelpTip title="Online card payments">
          <p>
            When a customer accepts and signs, the CRM makes a GHL invoice for <b>today&apos;s total</b> and sends them straight to GHL&apos;s pay page. The
            card is charged by the Stripe account connected in GHL → Payments, and the money lands there like any other GHL invoice.
          </p>
          <p>The estimate shows “paid online” once GHL says it&apos;s paid. GHL doesn&apos;t text or email the invoice — the customer is already on it.</p>
          <p>
            If they joined the membership, its recurring bills start once today is paid: GHL sends them an invoice with a pay link before each bill.
          </p>
          <p>When this is on, it replaces the payment link below (that link is still used if GHL can&apos;t make the invoice).</p>
        </HelpTip>
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Online card payments">
        {OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={mode === o.id}
            disabled={!canEdit || pending}
            onClick={() => pick(o.id)}
            className={`cursor-pointer rounded-xl border p-3 text-left disabled:cursor-default ${
              mode === o.id
                ? o.id === "live"
                  ? "border-good bg-[#EAF7EF]"
                  : o.id === "test"
                    ? "border-warn bg-[#FFF6E5]"
                    : "border-brand bg-brand-tint"
                : "border-line-field bg-surface hover:border-brand"
            }`}
          >
            <div className="text-[13.5px] font-extrabold text-ink">{o.label}</div>
            <div className="mt-0.5 text-[11.5px] leading-snug font-semibold text-muted">{o.text}</div>
          </button>
        ))}
      </div>
      {result?.ok && (
        <div className="mt-2">
          <Notice tone="ok">{result.ok}</Notice>
        </div>
      )}
      {result?.error && (
        <div className="mt-2">
          <Notice tone="error">{result.error}</Notice>
        </div>
      )}
    </Card>
  );
}
