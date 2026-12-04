"use client";

import { useState, useTransition } from "react";
import { Button, Card, Notice, SectionLabel } from "@/components/ui";
import { updateAcceptanceSettings } from "./actions";

export function AcceptanceForm({
  initial,
  canEdit,
}: {
  initial: { termsText: string; termsUpdatedAt: string | null; paymentLink: string };
  canEdit: boolean;
}) {
  const [terms, setTerms] = useState(initial.termsText);
  const [link, setLink] = useState(initial.paymentLink);
  const [result, setResult] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => setResult(await updateAcceptanceSettings({ termsText: terms, paymentLink: link })));
      }}
    >
      <fieldset disabled={!canEdit || pending} className="space-y-4">
        <Card>
          <SectionLabel>Terms &amp; conditions</SectionLabel>
          <p className="mt-1 mb-2 text-[12.5px] font-semibold text-muted">
            Shown above the signature box. The customer must tick “I agree” before they can sign. Leave it empty to skip this step.
            {initial.termsUpdatedAt && ` Last changed ${new Date(initial.termsUpdatedAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.`}
          </p>
          <textarea
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
            rows={12}
            placeholder="Paste your terms and disclosure here."
            className="w-full rounded-[10px] border border-line-field bg-surface px-3 py-2.5 text-[13.5px] leading-relaxed font-semibold text-ink focus:border-sky focus:outline-none"
          />
        </Card>
        <Card>
          <SectionLabel>Payment link</SectionLabel>
          <p className="mt-1 mb-2 text-[12.5px] font-semibold text-muted">
            After signing, the customer gets a “Pay online” button that opens this link: for example a Stripe Payment Link or a GoHighLevel payment link. Leave
            it empty and they&apos;ll be told you&apos;ll text them a secure payment link.
          </p>
          <input
            type="url"
            inputMode="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://"
            className="min-h-11 w-full rounded-[10px] border border-line-field bg-surface px-3 text-[13.5px] font-semibold text-ink focus:border-sky focus:outline-none"
          />
        </Card>
      </fieldset>
      {result?.error && <Notice tone="error">{result.error}</Notice>}
      {result?.ok && <Notice tone="ok">{result.ok}</Notice>}
      {canEdit ? (
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : (
        <p className="text-[12.5px] font-bold text-faint">Only an admin can change these.</p>
      )}
    </form>
  );
}
