"use client";

import { useEffect, useState } from "react";
import { addMonths } from "@/lib/estimates/pricing";
import { CustomerPageShell } from "@/components/customer-page-shell";
import { CustomerEstimate } from "@/app/e/[token]/customer-estimate";
import { EXAMPLE_MESSAGE, EXAMPLE_READY, type ExampleInput } from "@/components/estimate-example-types";

function monthNames(): Record<number, string> {
  const f = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "America/New_York" });
  return Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => [m, f.format(addMonths(new Date(), m))]));
}

/** Waits for the settings page to send the example, then shows it exactly as the customer's page. */
export function ExampleFrame({ termsText }: { termsText: string | null }) {
  const [input, setInput] = useState<ExampleInput | null>(null);
  const [months] = useState(monthNames);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.type !== EXAMPLE_MESSAGE) return;
      setInput(e.data.input as ExampleInput);
    };
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: EXAMPLE_READY }, window.location.origin);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  if (!input) return null;
  // A new key whenever the offer changes, so the example starts from its defaults again.
  const key = JSON.stringify([input.planItems.map((i) => [i.name, i.frequency, i.perVisit]), input.packageOffers.map((o) => [o.package, o.recommended, o.items.length]), input.terms]);
  return (
    <CustomerPageShell footer={false}>
      <CustomerEstimate
        key={key}
        token="example"
        number={1001}
        firstName="there"
        address="Example house"
        status="sent"
        notes=""
        choice={null}
        photos={[]}
        monthNames={months}
        termsText={termsText}
        preview
        {...input}
      />
    </CustomerPageShell>
  );
}
