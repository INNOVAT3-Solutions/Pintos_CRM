"use client";

import { useState, useTransition } from "react";
import type { Frequency, PlanItem, PlanTerms } from "@/lib/db/schema";
import type { PlanSettings } from "@/lib/estimates/settings";
import { updatePlanSettings, type SettingsResult } from "@/lib/estimates/settings-actions";
import { cents, defaultPerVisit, FREQUENCIES, lineTotal, monthsOf, quotePlan } from "@/lib/estimates/pricing";
import { money } from "@/lib/format";
import { Button, Card, Notice, SectionLabel } from "@/components/ui";
import { HelpTip, SettingField } from "@/components/help-tip";
import { EstimateExample, sampleLine, type SampleService } from "@/components/estimate-example";

const input =
  "w-full rounded-lg border border-line-field bg-surface px-3 py-2 text-[13.5px] font-semibold text-ink focus:border-sky focus:outline-none disabled:bg-field";

export function PlanSettingsForm({
  initial,
  canEdit,
  services,
  packagesLabel,
}: {
  initial: PlanSettings;
  canEdit: boolean;
  services: SampleService[];
  packagesLabel: string;
}) {
  const [s, setS] = useState(initial);
  const [msg, setMsg] = useState<SettingsResult | null>(null);
  const [pending, start] = useTransition();
  const set = (patch: Partial<PlanSettings>) => {
    setS((x) => ({ ...x, ...patch }));
    setMsg(null);
  };
  const numInput = (key: "maintenancePct" | "discountPct" | "tierMinAnnual" | "tierPct", suffix: string) => (
    <div className="relative">
      <input
        id={`plan-${key}`}
        inputMode="decimal"
        disabled={!canEdit}
        value={String(s[key])}
        onChange={(e) => set({ [key]: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 } as Partial<PlanSettings>)}
        className={`${input} pr-16`}
      />
      <span className="pointer-events-none absolute top-2 right-3 text-[12.5px] font-bold text-faint">{suffix}</span>
    </div>
  );

  const terms: PlanTerms = { ...s, minPerBilling: 0, commitmentMonths: 0, package: null };

  // Numbers for the explanations, from the real price list.
  const eligible = services.filter((x) => x.planEligible);
  const sample = (eligible.length ? eligible : services).slice(0, 2);
  const lines = sample.map(sampleLine);
  const first = lines[0];
  const firstFull = first ? lineTotal(first) : 300;
  const firstName = first?.name ?? "a $300 service";
  const allowed = FREQUENCIES.filter((f) => s.frequencies.includes(f.id));
  const freqFor = (k: number): Frequency => (allowed.find((f) => f.id === (k === 0 ? "quarterly" : "semiannual")) ?? allowed[Math.min(k, allowed.length - 1)] ?? FREQUENCIES[2]).id;
  const planItems: PlanItem[] = lines.map((l, k) => {
    const full = lineTotal(l);
    return { serviceId: l.serviceId, name: l.name, unit: l.unit, qty: l.qty, fullPrice: full, perVisit: defaultPerVisit(full, terms), frequency: freqFor(k), optional: false };
  });
  const quote = quotePlan(planItems, terms);
  const today = lines.reduce((t, l) => t + lineTotal(l), 0);

  return (
    <div className="flex flex-col gap-3.5">
      {!canEdit && <Notice tone="info">Only admins can change plan settings.</Notice>}

      <Card>
        <SectionLabel>Membership</SectionLabel>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <SettingField
              label="Plan name (shown to homeowners)"
              htmlFor="plan-name"
              help={
                <>
                  <p>What customers see on their estimate, the PDF and in texts — for example “{s.planName || "Pinto's Care Plan"}”.</p>
                  <p>
                    This is the <b>recurring</b> part: once they join, we come back on a schedule (every 3 months, every 6 months…) and bill the same amount each
                    time. The one-time bundles are set up separately in {packagesLabel}.
                  </p>
                </>
              }
            >
              <input id="plan-name" disabled={!canEdit} value={s.planName} onChange={(e) => set({ planName: e.target.value })} className={input} />
            </SettingField>
          </div>
          <SettingField
            label="Maintenance visit price"
            htmlFor="plan-maintenancePct"
            hint="Each repeat visit's starting price, as a % of the service's normal one-time price."
            help={
              <>
                <p>
                  Members get each service redone on a schedule. A repeat visit is easier than a first cleaning (the surface is already clean), so it&apos;s
                  priced lower. This sets that price as a <b>percentage of the normal one-time price</b>.
                </p>
                <p>
                  Example: {firstName} costs {money(firstFull)} one-time. At {s.maintenancePct}%, each plan visit is{" "}
                  <b>{money(cents((firstFull * s.maintenancePct) / 100))}</b>.
                </p>
                <p>It&apos;s only a starting point: you can change any visit price on an individual estimate.</p>
              </>
            }
          >
            {numInput("maintenancePct", "% of full")}
          </SettingField>
          <SettingField
            label="Discount on today's service for joining"
            htmlFor="plan-discountPct"
            hint="The reward for signing up: this % comes off today's job if they join."
            help={
              <>
                <p>
                  The “why join today” incentive. If the customer joins the membership when they accept, this percentage comes off <b>today&apos;s job</b> (the
                  first cleaning). It doesn&apos;t change the repeat-visit prices above.
                </p>
                <p>
                  Example: today&apos;s job is {money(today || 1000)}. At {s.discountPct}% off they pay <b>{money(cents((today || 1000) * (1 - s.discountPct / 100)))}</b>{" "}
                  if they join, or the full {money(today || 1000)} if they don&apos;t.
                </p>
                <p>
                  If they also pick a package, discounts don&apos;t add up: each service gets whichever is bigger, the package&apos;s % or this one.
                </p>
              </>
            }
          >
            {numInput("discountPct", "% off")}
          </SettingField>
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center gap-x-1.5">
          <label className="flex cursor-pointer items-center gap-2 text-[14px] font-extrabold text-ink">
            <input type="checkbox" className="size-4 accent-brand" disabled={!canEdit} checked={s.tierEnabled} onChange={(e) => set({ tierEnabled: e.target.checked })} />
            Bigger discount for bigger plans
          </label>
          <HelpTip title="Bigger discount for bigger plans">
            <p>
              Optional. When a customer&apos;s membership is worth at least a set amount per year (all its visits added up), today&apos;s join discount goes up
              to a bigger %. It rewards customers who add more services, and they see today&apos;s price drop as they add them.
            </p>
            <p>
              Example: with ${s.tierMinAnnual.toLocaleString("en-US")}/year and {s.tierPct}%, a plan worth ${s.tierMinAnnual.toLocaleString("en-US")} or more a
              year gets {s.tierPct}% off today instead of {s.discountPct}%.
            </p>
          </HelpTip>
        </div>
        <p className="mt-1 text-[12px] font-semibold text-muted">If the membership is worth at least this much per year, today&apos;s discount goes up.</p>
        {s.tierEnabled && (
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <SettingField label="Plan worth at least" htmlFor="plan-tierMinAnnual" hint="Per year, across all its visits.">
              {numInput("tierMinAnnual", "$ / year")}
            </SettingField>
            <SettingField label="Then today's discount is" htmlFor="plan-tierPct" hint="Replaces the join discount above.">
              {numInput("tierPct", "% off")}
            </SettingField>
            {s.tierPct <= s.discountPct && (
              <p className="text-[12px] font-bold text-warn sm:col-span-2">
                This is not bigger than the join discount ({s.discountPct}%), so it changes nothing. Set it higher than {s.discountPct}%.
              </p>
            )}
          </div>
        )}
      </Card>

      <Card>
        <SectionLabel>Visits &amp; billing</SectionLabel>
        <fieldset className="mt-3">
          <div className="mb-1.5 flex flex-wrap items-center gap-x-1.5">
            <legend className="text-[12.5px] font-extrabold text-ink-2">How often homeowners can choose for each service</legend>
            <HelpTip title="Visit frequencies and billing">
              <p>
                The repeat schedules a customer can pick for each service in their membership. Turn off any you don&apos;t want to offer — e.g. turn off
                “Every month” if you never do monthly visits.
              </p>
              <p>
                Billing: the customer pays the <b>same amount on a regular schedule</b>, as often as their most frequent service. Example: windows every 3
                months + driveway every 6 months → billed every 3 months, an even share of the year&apos;s visits each time.
              </p>
            </HelpTip>
          </div>
          <div className="flex flex-wrap gap-2">
            {FREQUENCIES.map((f) => {
              const on = s.frequencies.includes(f.id);
              return (
                <label
                  key={f.id}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-bold ${on ? "border-brand bg-brand-tint text-brand-deep" : "border-line-field text-ink-2"}`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    disabled={!canEdit}
                    checked={on}
                    onChange={(e) =>
                      set({
                        frequencies: (e.target.checked ? [...s.frequencies, f.id] : s.frequencies.filter((x) => x !== f.id)).sort(
                          (a, b) => FREQUENCIES.findIndex((x) => x.id === a) - FREQUENCIES.findIndex((x) => x.id === b),
                        ) as Frequency[],
                      })
                    }
                  />
                  {f.label}
                </label>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11.5px] font-semibold text-faint">
            Customers are billed the same amount on a regular schedule — as often as their most frequent service.
          </p>
        </fieldset>
      </Card>

      {msg?.ok && <Notice tone="ok">{msg.ok}</Notice>}
      {msg?.error && <Notice tone="error">{msg.error}</Notice>}
      {canEdit && (
        <div>
          <Button disabled={pending || !s.frequencies.length} onClick={() => start(async () => setMsg(await updatePlanSettings(s)))}>
            {pending ? "Saving…" : "Save plan settings"}
          </Button>
        </div>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-x-1.5">
          <SectionLabel>What the customer sees, with these settings</SectionLabel>
          <HelpTip title="The example estimate">
            <p>
              This is the real customer estimate page, filled in with an example house and your price list, using the settings above (even before you save).
              Change a number and watch it update. Try it the way a customer would: switch between “No, just today” and joining, tick services and change how
              often.
            </p>
          </HelpTip>
        </div>
        {quote && (
          <p className="mt-1 mb-3 text-[12.5px] font-semibold text-ink-2">
            {planItems.map((i) => `${i.name} ${FREQUENCIES.find((f) => f.id === i.frequency)?.label.toLowerCase()}`).join(" + ")} →{" "}
            <b>
              {money(quote.billingAmount)} every {quote.billingMonths === 1 ? "month" : `${quote.billingMonths} months`}
            </b>{" "}
            ({money(quote.annual)} a year, {Math.round(12 / Math.min(...planItems.map((i) => monthsOf(i.frequency))))} bills), and <b>{quote.discountPct}% off</b> today&apos;s
            service for joining.
          </p>
        )}
        {lines.length > 0 ? (
          <EstimateExample input={{ lines, planOffered: true, planItems, packageOffers: [], packagesLabel, terms, planName: s.planName || "Maintenance plan" }} />
        ) : (
          <p className="text-[12.5px] font-semibold text-faint">Add services to the price list to see an example.</p>
        )}
      </Card>
    </div>
  );
}
