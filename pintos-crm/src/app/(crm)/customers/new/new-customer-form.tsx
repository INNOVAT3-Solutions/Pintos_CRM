"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState } from "react";
import { createCustomer, type ActionResult } from "@/lib/crm/actions";
import { AddressAutocomplete, type PickedAddress } from "@/components/address-autocomplete";
import { Button, Field, Notice } from "@/components/ui";

const TYPES = ["Residential", "Commercial"] as const;

/**
 * Starts a customer profile. Only the name is required, so Nick can start a new
 * job on site in seconds and fill in the rest later; "Save & measure" then opens
 * Measure on the property.
 */
export function NewCustomerForm({ firstStage, mapsKey }: { firstStage: string | null; mapsKey: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState<ActionResult, FormData>(createCustomer, {});
  const v = state.values ?? {};
  const next = useRef<"measure" | "profile">("measure");

  const [addrText, setAddrText] = useState(v.propertyAddress || "");
  const [picked, setPicked] = useState<PickedAddress | null>(null);
  const [type, setType] = useState<string>(v.customerType ?? "");

  useEffect(() => {
    if (!state.id) return;
    router.push(next.current === "measure" ? `/measure?contact=${state.id}&flow=new` : `/customers/${state.id}`);
  }, [state.id, router]);

  // A picked suggestion fills the address parts; typed text without a pick goes in as the street line.
  const usePick = picked && picked.formatted === addrText;
  const addr = usePick
    ? { address1: picked.line1, city: picked.city, state: picked.state, postalCode: picked.zip, propertyAddress: picked.formatted }
    : { address1: addrText.trim(), city: "", state: "", postalCode: "", propertyAddress: addrText.trim() };

  return (
    <form action={action} className="space-y-5">
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.ok && <Notice tone="ok">{state.ok}</Notice>}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="First name" name="firstName" autoComplete="off" defaultValue={v.firstName} autoFocus />
        <Field label="Last name" name="lastName" autoComplete="off" defaultValue={v.lastName} />
      </div>

      <div>
        <AddressAutocomplete
          mapsKey={mapsKey}
          label="Property address"
          value={addrText}
          onChange={setAddrText}
          onSelect={setPicked}
          placeholder="Start typing, e.g. 7420 SW 62nd Ct"
        />
        {Object.entries(addr).map(([k, val]) => (
          <input key={k} type="hidden" name={k} value={val} />
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Phone" name="phone" type="tel" inputMode="tel" autoComplete="off" defaultValue={v.phone} />
        <Field label="Email" name="email" type="email" inputMode="email" autoComplete="off" defaultValue={v.email} />
      </div>

      <div>
        <span className="mb-1.5 block text-[12px] font-extrabold text-ink-2">Customer type</span>
        <div role="group" aria-label="Customer type" className="flex flex-wrap gap-2">
          {TYPES.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={type === t}
              onClick={() => setType(type === t ? "" : t)}
              className={`min-h-11 rounded-full border px-4 text-[13.5px] font-extrabold ${
                type === t ? "border-navy bg-navy text-white" : "border-line-field bg-surface text-ink-2 hover:bg-hover"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <input type="hidden" name="customerType" value={type} />
      </div>

      {type === "Commercial" && <Field label="Company" name="companyName" defaultValue={v.companyName} />}

      {firstStage && (
        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line-soft bg-surface-soft p-3.5">
          <input
            type="checkbox"
            name="addToPipeline"
            defaultChecked={state.values ? v.addToPipeline === "on" : true}
            className="mt-0.5 size-5 shrink-0 accent-brand"
          />
          <span>
            <span className="block text-[13.5px] font-extrabold text-ink">Add to the pipeline as a new deal</span>
            <span className="block text-[12px] font-semibold text-muted">Starts in {firstStage}.</span>
          </span>
        </label>
      )}

      <p className="text-[12.5px] font-semibold text-muted">Only the name is required. Fill in the rest now or later on the customer&apos;s profile.</p>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="submit" variant="secondary" disabled={pending} onClick={() => (next.current = "profile")}>
          Save customer only
        </Button>
        <Button type="submit" disabled={pending} onClick={() => (next.current = "measure")} className="sm:min-w-[260px]">
          {pending ? "Saving to GHL…" : "Save & measure the property →"}
        </Button>
      </div>
    </form>
  );
}
