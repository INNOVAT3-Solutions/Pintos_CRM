"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Copy, ExternalLink, Mail, MessageSquare, Plus, Ruler, Trash2 } from "lucide-react";
import type { EstimateChoice, EstimateLine, Frequency, PackageOffer, PlanItem, PlanTerms, PriceUnit, Service, Surface } from "@/lib/db/schema";
import { offerItems, type CarePackage, type PricedService } from "@/lib/packages/types";
import { fmtQty, SURFACE_LABEL } from "@/lib/measure/calc";
import {
  getMeasurePrefill,
  messageEstimate,
  previewEstimateMessage,
  saveEstimate,
  type MessagePreview as MessagePreviewData,
  sendEstimate,
  type EstimateResult,
  type MeasurePrefill,
} from "@/lib/estimates/actions";
import {
  defaultPerVisit,
  describeLine,
  FREQUENCIES,
  frequencyLabel,
  lineTotal,
  monthsOf,
  totals,
  UNIT_LABEL,
} from "@/lib/estimates/pricing";
import { fmtDate, money } from "@/lib/format";
import { EstimatePhotos } from "@/components/estimate-photos";
import { CustomerPicker, type Customer } from "@/components/customer-picker";
import { Button, Card, Notice, Pill, SectionLabel } from "@/components/ui";
import { MessagePreview } from "@/components/message-preview";
import { DecimalInput } from "@/components/decimal-input";
import { AddressAutocomplete } from "@/components/address-autocomplete";
import { addServiceFromEstimate } from "@/lib/estimates/settings-actions";

export interface BuilderEstimate {
  id: string | null;
  number: number | null;
  status: string;
  customer: Customer | null;
  propertyAddress: string;
  lines: EstimateLine[];
  planOffered: boolean;
  planItems: PlanItem[];
  notes: string;
  link: string | null;
  choice: EstimateChoice | null;
  ghlError: string | null;
  ghlEstimateId: string | null;
  ghlScheduleId: string | null;
  /** Care Plan package on this estimate (frozen copy), if one was picked. */
  /** Property options this estimate was built from. */
  optionIds: string[];
  photoIds: string[];
  /** Packages offered for the homeowner to choose between. */
  packageOffers: PackageOffer[];
}

const input =
  "w-full rounded-lg border border-line-field bg-surface px-2.5 py-2 text-[13px] md:py-1.5 font-semibold text-ink focus:border-sky focus:outline-none disabled:bg-field";
const STATUS_TONE: Record<string, "good" | "warn" | "bad" | "neutral"> = {
  draft: "neutral",
  sent: "warn",
  viewed: "warn",
  accepted: "good",
  declined: "bad",
};

export function EstimateBuilder({
  initial,
  services,
  terms: baseTerms,
  packages = [],
  packagesLabel = "Service packages",
  planName,
  initialPrefill,
  autofillFromMeasure = false,
  mapsKey = "",
  canEditPrices = false,
}: {
  initial: BuilderEstimate;
  services: Service[];
  terms: PlanTerms;
  /** Active packages (one-time bundles, from Settings). */
  packages?: CarePackage[];
  /** What the packages are called (Settings). */
  packagesLabel?: string;
  planName: string;
  initialPrefill: MeasurePrefill | null;
  /** Opened from Measure: start with one line per measured area type. */
  autofillFromMeasure?: boolean;
  /** Google Maps key, for address suggestions. */
  mapsKey?: string;
  /** Admins can save a new service to the price list from here. */
  canEditPrices?: boolean;
}) {
  const router = useRouter();
  const estId = initial.id;
  const estNumber = initial.number;
  // Local so "sent" shows immediately after sending, before the page data refreshes.
  const [status, setStatus] = useState(initial.status);
  const locked = status === "accepted" || status === "declined";

  const [customer, setCustomer] = useState<Customer | null>(initial.customer);
  const [address, setAddress] = useState(initial.propertyAddress);
  // Filled in by us (not typed): picking another customer replaces it with theirs.
  const addressGuessed = useRef(!initial.id);
  // "Something not on the list": the inline form, for today's service or for an extra.
  const [custom, setCustom] = useState<"today" | "extra" | null>(null);
  const [lines, setLines] = useState<EstimateLine[]>(initial.lines);
  const [planOffered, setPlanOffered] = useState(initial.planOffered);
  const [planItems, setPlanItems] = useState<PlanItem[]>(initial.planItems);
  const [notes, setNotes] = useState(initial.notes);
  const [photoIds, setPhotoIds] = useState<string[]>(initial.photoIds);
  // Offer the packages (one-time bundles): each is priced for this house and shown side by side.
  const [offerAll, setOfferAll] = useState(initial.packageOffers.length > 0);
  const [recommendedId, setRecommendedId] = useState<string | null>(initial.packageOffers.find((o) => o.recommended)?.package.id ?? null);
  // Membership terms (packages don't change them: they're a separate, one-time discount).
  const terms = baseTerms;
  const [prefill, setPrefill] = useState<MeasurePrefill | null>(initialPrefill);
  const [dirty, setDirty] = useState(false);
  const touch = () => setDirty(true);

  // Load the customer's measurements when the customer changes.
  useEffect(() => {
    if (!customer || (initialPrefill && customer.id === initial.customer?.id)) return;
    let live = true;
    getMeasurePrefill(customer.id).then((p) => {
      if (!live) return;
      setPrefill(p);
      if ((!address || addressGuessed.current) && (p.address || customer.address)) {
        setAddress(p.address ?? customer.address ?? "");
        addressGuessed.current = true;
      }
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer]);

  const byId = useMemo(() => new Map(services.map((s) => [s.id, s])), [services]);
  const active = services.filter((s) => s.active);

  const measuredQty = (s: Service) => (s.measureSurface ? prefill?.bySurface[s.measureSurface] : undefined);

  /** Lines for every measured area type that has a linked price-list service and isn't on the estimate yet. */
  const measuredLines = (p: MeasurePrefill | null, existing: EstimateLine[]): EstimateLine[] => {
    if (!p) return [];
    const have = new Set(existing.map((l) => l.serviceId));
    const out: EstimateLine[] = [];
    for (const [surf, m] of Object.entries(p.bySurface) as [Surface, NonNullable<MeasurePrefill["bySurface"][Surface]>][]) {
      const s = active.find((x) => x.measureSurface === surf);
      if (!s || have.has(s.id)) continue;
      out.push({
        serviceId: s.id,
        name: s.name,
        unit: s.unit,
        qty: s.unit === "flat" ? 1 : m.sqft,
        unitPrice: s.price,
        minPrice: s.minPrice,
        description: m.parts ? `${m.parts} sq ft` : "",
      });
    }
    return out;
  };
  /** Measured area types with no price-list service linked (so they can't be added automatically). */
  const unlinkedSurfaces = (p: MeasurePrefill | null) =>
    p ? (Object.keys(p.bySurface) as Surface[]).filter((surf) => !active.some((x) => x.measureSurface === surf)) : [];

  // Opened from Measure: fill in today's services from the measured areas once.
  const autofilled = useRef(false);
  useEffect(() => {
    if (!autofillFromMeasure || autofilled.current || !prefill || initial.id) return;
    autofilled.current = true;
    const add = measuredLines(prefill, []);
    if (add.length) {
      setLines(add);
      setDirty(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  const addLine = (serviceId: string, optional = false) => {
    const s = byId.get(serviceId);
    if (!s) return;
    const m = measuredQty(s);
    setLines((ls) => [
      ...ls,
      {
        serviceId: s.id,
        name: s.name,
        unit: s.unit,
        qty: s.unit === "flat" ? 1 : (m?.sqft ?? (s.unit === "each" ? 1 : 0)),
        unitPrice: s.price,
        minPrice: s.minPrice,
        // e.g. "Back patio 420 + Pool deck 600 sq ft" — shown to the customer under the line.
        description: m?.parts ? `${m.parts} sq ft` : "",
        ...(optional ? { optional: true } : {}),
      },
    ]);
    touch();
  };
  const setLine = (i: number, patch: Partial<EstimateLine>) => {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
    touch();
  };

  const planItemFrom = (l: Pick<EstimateLine, "serviceId" | "name" | "unit" | "qty" | "unitPrice" | "minPrice">, optional = false): PlanItem => {
    const full = lineTotal(l);
    return {
      serviceId: l.serviceId,
      name: l.name,
      unit: l.unit,
      qty: l.qty,
      fullPrice: full,
      perVisit: defaultPerVisit(full, terms),
      frequency: terms.frequencies.includes("quarterly") ? "quarterly" : terms.frequencies[0],
      optional,
    };
  };
  const addPlanFromLine = (l: EstimateLine) => {
    setPlanItems((ps) => [...ps, planItemFrom(l)]);
    touch();
  };
  const addPlanFromService = (serviceId: string) => {
    const s = byId.get(serviceId);
    if (!s) return;
    const m = measuredQty(s);
    const qty = s.unit === "flat" ? 1 : (m?.sqft ?? (s.unit === "each" ? 1 : 0));
    setPlanItems((ps) => [...ps, planItemFrom({ serviceId: s.id, name: s.name, unit: s.unit, qty, unitPrice: s.price, minPrice: s.minPrice }, true)]);
    touch();
  };
  const setPlan = (i: number, patch: Partial<PlanItem>) => {
    setPlanItems((ps) =>
      ps.map((p, j) => {
        if (j !== i) return p;
        const next = { ...p, ...patch };
        // Changing the quantity re-prices the item from the price list.
        if (patch.qty !== undefined && p.serviceId) {
          const s = byId.get(p.serviceId);
          if (s) {
            next.fullPrice = lineTotal({ unit: s.unit, qty: patch.qty, unitPrice: s.price, minPrice: s.minPrice });
            next.perVisit = defaultPerVisit(next.fullPrice, terms);
          }
        }
        return next;
      }),
    );
    touch();
  };

  /**
   * A service priced for this house: the estimate line if it's on today's service, else its measured size.
   * Null when there's no real size for it here (never a guessed or $0 price the customer would see).
   */
  const priceFor = (serviceId: string): PricedService | null => {
    const s = byId.get(serviceId);
    if (!s || !s.active) return null;
    const onLine = lines.find((l) => l.serviceId === s.id);
    const qty = s.unit === "flat" ? 1 : (onLine?.qty ?? measuredQty(s)?.sqft ?? 0);
    if (!(qty > 0)) return null;
    return { serviceId: s.id, name: s.name, unit: s.unit, qty, unitPrice: onLine?.unitPrice ?? s.price, minPrice: s.minPrice };
  };
  const offers = offerAll
    ? packages
        .map((p) => {
          const items = offerItems(p, priceFor);
          // Services in the package that can't be priced for this house yet, so they're left out.
          const missing = p.items.filter((it) => byId.get(it.serviceId)?.active && !priceFor(it.serviceId)).map((it) => byId.get(it.serviceId)!.name);
          return { pkg: p, items, missing, t: totals(lines, null, terms, { name: p.name, discountPct: p.discountPct, items }) };
        })
        .filter((o) => o.items.length)
    : [];
  const unpriced = [...new Set(offers.flatMap((o) => o.missing))];
  // Why a package can't be offered: it has no services set up yet, or none of its services has a size at this house.
  const emptyPackages = packages.filter((p) => !p.items.some((it) => byId.get(it.serviceId)?.active));
  const unmeasured = offerAll
    ? [...new Set(packages.filter((p) => !emptyPackages.includes(p) && !offerItems(p, priceFor).length).flatMap((p) => p.items.map((it) => byId.get(it.serviceId)).filter((x) => x?.active).map((x) => x!.name)))]
    : [];

  const preselected = planItems.filter((p) => !p.optional);
  const oneTime = totals(lines, null, terms);
  const withPlan = planOffered && preselected.length ? totals(lines, preselected, terms) : null;
  const onLines = new Set(planItems.map((p) => p.name));
  /** What the same plan visits would cost a year at standard prices. */
  const standardAnnual = preselected.reduce((s, p) => s + p.fullPrice * (12 / monthsOf(p.frequency)), 0);

  /* ---------------- save / send ---------------- */
  const [pending, start] = useTransition();
  const [result, setResult] = useState<EstimateResult | null>(null);
  // Message handed over from the "new estimate" screen after the first save.
  useEffect(() => {
    if (!initial.id) return;
    try {
      const key = `estimate-result:${initial.id}`;
      const saved = sessionStorage.getItem(key);
      if (saved) {
        sessionStorage.removeItem(key);
        setResult(JSON.parse(saved) as EstimateResult);
      }
    } catch {
      /* ignore */
    }
  }, [initial.id]);
  const [link, setLink] = useState(initial.link);

  const payload = () => ({
    id: estId,
    contactId: customer?.id ?? "",
    propertyAddress: address,
    lines,
    planOffered,
    planItems: planOffered ? planItems : [],
    notes,
    packageChoice:
      offerAll
        ? {
            recommendedId,
            prices: [...new Set(packages.flatMap((p) => p.items.map((i) => i.serviceId)))]
              .map((id) => priceFor(id))
              .filter((x): x is PricedService => !!x)
              .map((x) => ({ serviceId: x.serviceId, qty: x.qty, unitPrice: x.unitPrice })),
          }
        : null,
    optionIds: initial.optionIds,
    photoIds,
  });

  const save = (then?: "send") =>
    start(async () => {
      const r = await saveEstimate(payload());
      if (r.error || !r.id) {
        setResult(r);
        return;
      }
      setDirty(false);
      const isNew = !estId;
      let shown: EstimateResult = r;
      if (then === "send") {
        shown = await sendEstimate(r.id);
        if (shown.link) setLink(shown.link);
        if (!shown.error && status === "draft") setStatus("sent");
      }
      if (isNew) {
        // Open the estimate's own page, carrying the result over so the message isn't lost.
        try {
          sessionStorage.setItem(`estimate-result:${r.id}`, JSON.stringify(shown));
        } catch {
          /* storage unavailable: the page still loads, just without the message */
        }
        router.replace(`/estimates/${r.id}`);
        return;
      }
      setResult(shown);
      // saveEstimate/sendEstimate revalidate this page, so fresh data arrives with the response.
    });

  // Email/Text via GHL: first show exactly what will be sent, then send on confirm.
  const [preview, setPreview] = useState<(MessagePreviewData & { channel: "email" | "sms" }) | null>(null);
  const openPreview = (channel: "email" | "sms") =>
    start(async () => {
      if (!estId) return;
      const p = await previewEstimateMessage(estId, channel);
      if (p.error) setResult({ error: p.error });
      else setPreview({ ...p, channel });
    });
  const message = (channel: "email" | "sms") =>
    start(async () => {
      if (estId) setResult(await messageEstimate(estId, channel));
      setPreview(null);
    });

  const isSent = status !== "draft" || !!link;

  /** One service row, used for today's work and for the extras the customer can add. */
  const lineRow = (l: EstimateLine, i: number) => {
    const s = l.serviceId ? byId.get(l.serviceId) : undefined;
    const m = s ? measuredQty(s) : undefined;
    return (
      <li key={i} className="rounded-xl border border-line-soft bg-surface-soft p-3">
        <div className="flex flex-wrap items-start gap-2">
          <div className="order-1 min-w-0 flex-1 basis-[calc(100%-3rem)] sm:min-w-[180px] sm:basis-auto">
            <div className="text-[13.5px] font-extrabold text-ink">{l.name}</div>
            <div className="text-[11.5px] font-semibold text-muted">
              {describeLine(l)}
              {l.minPrice > 0 && ` · min ${money(l.minPrice)}`}
              {m && l.unit !== "flat" && (
                <span className="ml-1 text-good">
                  · measured {fmtQty(s!.measureSurface!, m.sqft)}{m.parts ? ` (${m.parts})` : ""} on {fmtDate(m.when)}
                </span>
              )}
            </div>
          </div>
          {l.unit !== "flat" && (
            <label className="order-3 min-w-0 flex-1 sm:w-[110px] sm:flex-none">
              <span className="sr-only">Quantity</span>
              <div className="relative">
                <DecimalInput
                  aria-label={`${l.name} quantity`}
                  disabled={locked}
                  value={l.qty}
                  onValue={(n) => setLine(i, { qty: n })}
                  className={`${input} pr-12`}
                />
                <span className="pointer-events-none absolute top-1/2 -translate-y-1/2 right-2 text-[11px] font-bold text-faint">
                  {UNIT_LABEL[l.unit].short || "qty"}
                </span>
              </div>
            </label>
          )}
          <label className="order-3 min-w-0 flex-1 sm:w-[104px] sm:flex-none">
            <span className="sr-only">Unit price</span>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 -translate-y-1/2 left-2 text-[12px] font-bold text-faint">$</span>
              <DecimalInput
                aria-label={`${l.name} price`}
                disabled={locked}
                value={l.unitPrice}
                onValue={(n) => setLine(i, { unitPrice: n })}
                className={`${input} pl-5`}
              />
            </div>
          </label>
          <div className="order-3 w-[88px] pt-1.5 text-right text-[14px] font-extrabold text-ink">{money(lineTotal(l))}</div>
          {!locked && (
            <button
              type="button"
              aria-label={`Remove ${l.name}`}
              onClick={() => {
                setLines((ls) => ls.filter((_, j) => j !== i));
                touch();
              }}
              className="order-2 flex size-10 cursor-pointer items-center justify-center rounded-lg text-subtle hover:bg-hover hover:text-bad sm:order-last sm:size-8"
            >
              <Trash2 size={15} aria-hidden />
            </button>
          )}
        </div>
        <input
          value={l.description}
          disabled={locked}
          onChange={(e) => setLine(i, { description: e.target.value })}
          placeholder={
            l.optional ? "Why it's worth adding — e.g. gutters are full on the north side" : "Note for this line (optional) — e.g. includes front walkway"
          }
          aria-label={`${l.name} note`}
          className={`${input} mt-2 text-[12.5px]`}
        />
        {!locked && (
          <button
            type="button"
            onClick={() => setLine(i, { optional: !l.optional })}
            className="mt-1.5 cursor-pointer text-[12px] font-extrabold text-blue hover:text-brand"
          >
            {l.optional ? "↑ Move to today's service" : "↓ Make it an extra the customer can add"}
          </button>
        )}
      </li>
    );
  };
  // Named lengths / counts / areas from Measure (fence 140 ft, 24 solar panels) not on the estimate yet.
  const unitOf = (surf: Surface): PriceUnit => (surf === "length" ? "linear_ft" : surf === "count" ? "each" : "sqft");
  const pendingItems = (prefill?.items ?? []).filter((it) => !lines.some((l) => l.name.toLowerCase().includes(it.label.toLowerCase())));
  const addMeasuredItem = (it: NonNullable<MeasurePrefill["items"]>[number], serviceId: string) => {
    const s = serviceId ? byId.get(serviceId) : undefined;
    const unit = s?.unit ?? unitOf(it.surface);
    setLines((ls) => [
      ...ls,
      {
        serviceId: s?.id ?? null,
        name: s ? `${s.name} (${it.label})` : it.label,
        unit,
        qty: unit === "flat" ? 1 : it.qty,
        unitPrice: s?.price ?? 0,
        minPrice: s?.minPrice ?? 0,
        description: `${it.label}: ${fmtQty(it.surface, it.qty)} measured`,
        optional: true,
      },
    ]);
    touch();
  };
  const todayIdx = lines.flatMap((l, i) => (l.optional ? [] : [i]));
  const extraIdx = lines.flatMap((l, i) => (l.optional ? [i] : []));
  const extrasTotal = extraIdx.reduce((t, i) => t + lineTotal(lines[i]), 0);

  return (
    <div className="grid items-start gap-3.5 xl:grid-cols-[1fr_360px]">
      <div className="flex min-w-0 flex-col gap-3.5">
        {locked && <DecisionBanner initial={{ ...initial, status }} />}

        {/* ---- customer ---- */}
        <div className="grid gap-3.5 md:grid-cols-2">
          {locked ? (
            <Card>
              <SectionLabel>Customer</SectionLabel>
              <Link href={`/customers/${customer?.id}`} className="mt-1 block text-[15px] font-extrabold text-ink hover:text-brand">
                {customer?.name}
              </Link>
            </Card>
          ) : (
            <CustomerPicker
              customer={customer}
              onChange={(c) => {
                setCustomer(c);
                touch();
              }}
            />
          )}
          <div className="rounded-2xl border border-line bg-surface px-4 py-3 shadow-sm">
            <span id="service-address" className="mb-1.5 block text-[10.5px] font-extrabold tracking-[1px] text-[#8AA0B8]">SERVICE ADDRESS</span>
            <AddressAutocomplete
              mapsKey={mapsKey}
              value={address}
              disabled={locked}
              onChange={(t) => {
                setAddress(t);
                addressGuessed.current = false;
                touch();
              }}
              onSelect={(a) => {
                setAddress(a.formatted);
                addressGuessed.current = false;
                touch();
              }}
              placeholder="Where the work is done"
              inputClassName={input}
            />
          {!locked && (prefill?.addresses ?? []).filter((a) => a !== address).length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5" data-testid="address-suggestions">
              <span className="text-[11.5px] font-bold text-muted">{address ? "Or use:" : "Known addresses:"}</span>
              {(prefill?.addresses ?? [])
                .filter((a) => a !== address)
                .map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => {
                      setAddress(a);
                      addressGuessed.current = false;
                      touch();
                    }}
                    className="max-w-full cursor-pointer truncate rounded-full border border-dashed border-[#9CC3DE] px-2.5 py-1 text-[12px] font-extrabold text-blue hover:bg-[#EAF4FB]"
                  >
                    {a}
                  </button>
                ))}
            </div>
          )}
          </div>
        </div>

        {/* ---- today's services ---- */}
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[15px] font-extrabold">Today&apos;s service</div>
            {customer && prefill && Object.keys(prefill.bySurface).length === 0 && (
              <Link href={`/measure?contact=${customer.id}`} className="flex items-center gap-1 text-[12.5px] font-extrabold text-blue hover:text-brand">
                <Ruler size={13} aria-hidden /> Measure the property first
              </Link>
            )}
            {!locked && measuredLines(prefill, lines).length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setLines((ls) => [...ls, ...measuredLines(prefill, ls)]);
                  touch();
                }}
                className="flex cursor-pointer items-center gap-1 rounded-lg border border-dashed border-[#9CC3DE] px-2.5 py-1 text-[12.5px] font-extrabold text-blue hover:bg-[#EAF4FB]"
              >
                <Ruler size={13} aria-hidden /> Add all measured areas ({measuredLines(prefill, lines).length})
              </button>
            )}
          </div>
          {!locked && unlinkedSurfaces(prefill).length > 0 && (
            <p className="mb-2 text-[12px] font-bold text-warn">
              Measured {unlinkedSurfaces(prefill).map((x) => SURFACE_LABEL[x].toLowerCase()).join(", ")} but no price-list service is linked to{" "}
              {unlinkedSurfaces(prefill).length > 1 ? "them" : "it"} — add it by hand, or link one in Settings → Services &amp; Prices.
            </p>
          )}

          {todayIdx.length === 0 && <p className="mb-3 text-[12.5px] font-semibold text-faint">Add the services for this job.</p>}
          <ul className="space-y-2">
            {todayIdx.map((i) => lineRow(lines[i], i))}
          </ul>

          {!locked && (
            <select
              aria-label="Add a service"
              value=""
              onChange={(e) => (e.target.value === "custom" ? setCustom("today") : addLine(e.target.value))}
              className={`${input} mt-3 cursor-pointer font-extrabold text-blue`}
            >
              <option value="">+ Add a service…</option>
              <option value="custom">+ Something not on the list…</option>
              {active.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} — {money(s.price)} {UNIT_LABEL[s.unit].per}
                  {measuredQty(s) ? " (measured)" : ""}
                </option>
              ))}
            </select>
          )}
          {custom === "today" && (
            <CustomServiceForm
              canSave={canEditPrices}
              extra={false}
              onCancel={() => setCustom(null)}
              onAdd={(line) => {
                setLines((ls) => [...ls, line]);
                setCustom(null);
                touch();
                if (line.serviceId) router.refresh();
              }}
            />
          )}
        </Card>

        {/* ---- extras the customer can add (upsells) ---- */}
        {(!locked || extraIdx.length > 0) && (
          <Card>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-[15px] font-extrabold">Extras the customer can add</div>
              {extraIdx.length > 0 && <span className="text-[12.5px] font-extrabold text-ink-2 tabular-nums">+{money(extrasTotal)} if they add all</span>}
            </div>
            <p className="mt-0.5 mb-3 text-[12px] font-semibold text-muted">
              Other things you saw or measured. They aren&apos;t in the price: the customer ticks the ones they want on their estimate. Ones they skip are saved on
              their profile to offer again.
            </p>
            {extraIdx.length > 0 && <ul className="mb-3 space-y-2">{extraIdx.map((i) => lineRow(lines[i], i))}</ul>}
            {!locked && pendingItems.length > 0 && (
              <div className="mb-3 rounded-xl border border-dashed border-[#9CC3DE] bg-[#F4F9FD] p-3" data-testid="measured-items">
                <div className="mb-2 text-[12px] font-extrabold text-ink-2">Measured, not priced yet</div>
                <ul className="space-y-2">
                  {pendingItems.map((it) => {
                    const unit = unitOf(it.surface);
                    const word = it.label.toLowerCase().split(/\s+/)[0];
                    // Services priced the same way first, ones whose name matches the item at the top.
                    const choices = [...active].sort(
                      (a, b) =>
                        Number(b.name.toLowerCase().includes(word)) - Number(a.name.toLowerCase().includes(word)) ||
                        Number(b.unit === unit) - Number(a.unit === unit),
                    );
                    return (
                      <li key={`${it.surface}-${it.label}`} className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 flex-1 text-[13px] font-extrabold text-ink">
                          {it.label} <span className="font-semibold text-muted">· {fmtQty(it.surface, it.qty)}</span>
                        </span>
                        <select
                          aria-label={`Price ${it.label} as`}
                          value=""
                          onChange={(e) => addMeasuredItem(it, e.target.value === "custom" ? "" : e.target.value)}
                          className={`${input} w-full cursor-pointer font-extrabold text-blue sm:w-[260px]`}
                        >
                          <option value="">Add as an extra, priced as…</option>
                          {choices.map((sv) => (
                            <option key={sv.id} value={sv.id}>
                              {sv.name} — {money(sv.price)} {UNIT_LABEL[sv.unit].per}
                            </option>
                          ))}
                          <option value="custom">My own price (enter it next)</option>
                        </select>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {!locked && (
              <select
                aria-label="Add an extra"
                value=""
                onChange={(e) => (e.target.value === "custom" ? setCustom("extra") : addLine(e.target.value, true))}
                className={`${input} cursor-pointer font-extrabold text-blue`}
              >
                <option value="">+ Add an extra…</option>
                <option value="custom">+ Something not on the list…</option>
                {active
                  .filter((s) => !lines.some((l) => l.serviceId === s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {money(s.price)} {UNIT_LABEL[s.unit].per}
                      {measuredQty(s) ? " (measured)" : ""}
                    </option>
                  ))}
              </select>
            )}
          {custom === "extra" && (
            <CustomServiceForm
              canSave={canEditPrices}
              extra={true}
              onCancel={() => setCustom(null)}
              onAdd={(line) => {
                setLines((ls) => [...ls, line]);
                setCustom(null);
                touch();
                if (line.serviceId) router.refresh();
              }}
            />
          )}
          </Card>
        )}

        {/* ---- photos of the work areas ---- */}
        <EstimatePhotos
          contactId={customer?.id ?? null}
          estimateId={estId}
          locked={locked}
          photoIds={photoIds}
          serviceNames={lines.map((l) => l.name)}
          onChange={(ids) => {
            setPhotoIds(ids);
            touch();
          }}
        />

        {/* ---- packages (one-time bundles) ---- */}
        {packages.length > 0 && (
          <Card>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[15px] font-extrabold">{packagesLabel}</div>
                <div className="text-[12px] font-semibold text-muted">
                  One-time bundles: the customer can pick one, and its % comes off those services today. Not recurring.
                </div>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[13px] font-extrabold text-ink">
                <input
                  type="checkbox"
                  className="size-4 accent-brand"
                  checked={offerAll}
                  disabled={locked}
                  onChange={(e) => {
                    setOfferAll(e.target.checked);
                    touch();
                  }}
                />
                Offer {packagesLabel.toLowerCase()}
              </label>
            </div>

            {offerAll && (
              <div className="mt-3 space-y-2" data-testid="package-offers">
                <p className="text-[12px] font-semibold text-muted">
                  The customer sees each package priced for this house next to &ldquo;just the services above&rdquo;, and picks one. Services in a package that
                  aren&apos;t on today&apos;s list get added if they pick it. Tap ☆ to recommend one.
                </p>
                {emptyPackages.length > 0 && (
                  <p className="rounded-lg bg-[#FFF7E6] px-2.5 py-2 text-[12px] font-bold text-warn" data-testid="packages-empty">
                    {emptyPackages.length === packages.length
                      ? `${packages.map((p) => p.name).join(", ")} don't have any services in them yet, so there's nothing to price. `
                      : `${emptyPackages.map((p) => p.name).join(" and ")} ${emptyPackages.length === 1 ? "has" : "have"} no services yet, so ${emptyPackages.length === 1 ? "it's" : "they're"} left out. `}
                    Choose what each package includes in{" "}
                    <Link href="/settings/packages" className="underline">
                      Settings → {packagesLabel}
                    </Link>
                    .
                  </p>
                )}
                {unmeasured.length > 0 && (
                  <p className="rounded-lg bg-[#FFF7E6] px-2.5 py-2 text-[12px] font-bold text-warn">
                    Not priced for this house yet: {unmeasured.join(", ")}. Measure {unmeasured.length === 1 ? "it" : "them"} or add {unmeasured.length === 1 ? "it" : "them"} to today&apos;s service, and the package{packages.length === 1 ? "" : "s"} will show up here.
                  </p>
                )}
                {unpriced.length > 0 && (
                  <p className="rounded-lg bg-[#FFF7E6] px-2.5 py-2 text-[12px] font-bold text-warn" data-testid="offers-unpriced">
                    Left out of the packages for now: {unpriced.join(", ")}. There&apos;s no size for {unpriced.length === 1 ? "it" : "them"} at this house — measure {unpriced.length === 1 ? "it" : "them"} or add {unpriced.length === 1 ? "it" : "them"} to today&apos;s service to include {unpriced.length === 1 ? "it" : "them"}.
                  </p>
                )}
                {offers.map(({ pkg: p, items, t }) => (
                  <div key={p.id} className={`rounded-xl border p-3 ${recommendedId === p.id ? "border-brand bg-[#FFF7F0]" : "border-line-soft bg-surface-soft"}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[14px] font-extrabold text-ink">
                        {p.name} <span className="text-[12px] font-bold text-muted">{p.discountPct}% off</span>
                      </div>
                      <button
                        type="button"
                        disabled={locked}
                        aria-pressed={recommendedId === p.id}
                        onClick={() => {
                          setRecommendedId((r) => (r === p.id ? null : p.id));
                          touch();
                        }}
                        className={`min-h-9 cursor-pointer rounded-full px-3 text-[12px] font-extrabold ${recommendedId === p.id ? "bg-brand text-white" : "border border-line-field text-ink-2 hover:border-brand"}`}
                      >
                        {recommendedId === p.id ? "★ Recommended" : "☆ Recommend"}
                      </button>
                    </div>
                    <ul className="mt-1.5 text-[12px] font-semibold text-ink-2">
                      {items.map((i) => {
                        const full = lineTotal(i);
                        const added = !lines.some((l) => !l.optional && l.serviceId && l.serviceId === i.serviceId);
                        return (
                          <li key={`${i.serviceId}-${i.name}`} className="flex justify-between gap-2">
                            <span>
                              {i.name}
                              {added && <span className="ml-1 font-bold text-blue">+ added to today</span>}
                            </span>
                            <span className="shrink-0">
                              <span className="mr-1 text-faint line-through">{money(full)}</span>
                              {money(full - (full * p.discountPct) / 100)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    <div className="mt-1.5 text-[12px] font-extrabold text-ink">
                      Today with {p.name}: {money(t.today)} <span className="font-bold text-good">· saves {money(t.packageDiscount)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}

        {/* ---- membership (recurring plan) ---- */}
        <Card>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[15px] font-extrabold">{planName}</div>
              <div className="text-[12px] font-semibold text-muted">
                Recurring membership · per-visit price starts at {terms.maintenancePct}% of the full price · joining takes{" "}
                {terms.tierEnabled ? `${terms.discountPct}–${terms.tierPct}%` : `${terms.discountPct}%`} off today
              </div>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-[13px] font-extrabold text-ink">
              <input
                type="checkbox"
                className="size-4 accent-brand"
                checked={planOffered}
                disabled={locked}
                onChange={(e) => {
                  setPlanOffered(e.target.checked);
                  touch();
                }}
              />
              Offer the membership
            </label>
          </div>

          {planOffered && (
            <>
              <ul className="mt-3 space-y-2">
                {planItems.map((p, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-2 rounded-xl border border-line-soft bg-surface-soft p-3">
                    <div className="order-1 min-w-0 flex-1 basis-[calc(100%-3rem)] sm:min-w-[160px] sm:basis-auto">
                      <div className="text-[13.5px] font-extrabold text-ink">{p.name}</div>
                      <div className="text-[11.5px] font-semibold text-muted">
                        Standard {money(p.fullPrice)}
                        {p.perVisit < p.fullPrice && <span className="text-good"> · member saves {money(p.fullPrice - p.perVisit)}/visit</span>}
                        {p.unit !== "flat" && p.unit !== "each" && ` · ${p.qty.toLocaleString("en-US")} ${UNIT_LABEL[p.unit].short}`}
                      </div>
                    </div>
                    <select
                      aria-label={`${p.name} frequency`}
                      value={p.frequency}
                      disabled={locked}
                      onChange={(e) => setPlan(i, { frequency: e.target.value as Frequency })}
                      className={`${input} order-3 min-w-0 flex-1 sm:w-[150px] sm:flex-none`}
                    >
                      {FREQUENCIES.filter((f) => terms.frequencies.includes(f.id) || f.id === p.frequency).map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                    <label className="order-3 min-w-0 flex-1 sm:w-[120px] sm:flex-none">
                      <span className="sr-only">Per visit</span>
                      <div className="relative">
                        <span className="pointer-events-none absolute top-1/2 -translate-y-1/2 left-2 text-[12px] font-bold text-faint">$</span>
                        <DecimalInput
                          aria-label={`${p.name} price per visit`}
                          disabled={locked}
                          value={p.perVisit}
                          onValue={(n) => setPlan(i, { perVisit: n })}
                          className={`${input} pl-5 pr-12`}
                        />
                        <span className="pointer-events-none absolute top-1/2 -translate-y-1/2 right-2 text-[11px] font-bold text-faint">/visit</span>
                      </div>
                    </label>
                    <label className="order-4 flex min-h-10 cursor-pointer items-center gap-1.5 text-[12px] font-bold text-ink-2" title="Shown to the homeowner unticked; they can add it">
                      <input
                        type="checkbox"
                        className="size-3.5 accent-brand"
                        checked={p.optional}
                        disabled={locked}
                        onChange={(e) => setPlan(i, { optional: e.target.checked })}
                      />
                      Optional add-on
                    </label>
                    {!locked && (
                      <button
                        type="button"
                        aria-label={`Remove ${p.name} from plan`}
                        onClick={() => {
                          setPlanItems((ps) => ps.filter((_, j) => j !== i));
                          touch();
                        }}
                        className="order-2 flex size-10 cursor-pointer items-center justify-center rounded-lg text-subtle hover:bg-hover hover:text-bad sm:order-last sm:size-8"
                      >
                        <Trash2 size={15} aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
              </ul>

              {!locked && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {lines
                    .filter((l) => !onLines.has(l.name) && (!l.serviceId || byId.get(l.serviceId)?.planEligible !== false))
                    .map((l, i) => (
                      <button
                        key={`${l.name}-${i}`}
                        type="button"
                        onClick={() => addPlanFromLine(l)}
                        className="flex cursor-pointer items-center gap-1 rounded-full border border-dashed border-[#9CC3DE] px-3 py-1 text-[12px] font-extrabold text-blue hover:bg-[#EAF4FB]"
                      >
                        <Plus size={12} aria-hidden /> {l.name}
                      </button>
                    ))}
                  <select
                    aria-label="Add another service to the plan"
                    value=""
                    onChange={(e) => addPlanFromService(e.target.value)}
                    className="cursor-pointer rounded-full border border-line-field bg-surface px-3 py-1 text-[12px] font-extrabold text-ink-2"
                  >
                    <option value="">+ Other plan service…</option>
                    {active
                      .filter((s) => s.planEligible && !onLines.has(s.name))
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </>
          )}
        </Card>

        <Card>
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-extrabold text-ink-2">Notes for the customer (optional)</span>
            <textarea
              rows={3}
              value={notes}
              disabled={locked}
              onChange={(e) => {
                setNotes(e.target.value);
                touch();
              }}
              placeholder="Anything they should know — access, timing, what's excluded…"
              className={input}
            />
          </label>
        </Card>
      </div>

      {/* ---- summary / actions ---- */}
      <div className="flex flex-col gap-3.5 xl:sticky xl:top-4">
        <div className="brand-texture rounded-2xl bg-gradient-to-br from-navy to-[#16406B] p-[18px] text-white shadow-[0_10px_28px_rgba(10,27,46,0.22)]">
          <div className="flex items-center justify-between">
            <div className="text-[11px] font-extrabold tracking-[1px] text-[#8FA9C2]">
              {estNumber ? `ESTIMATE #${estNumber}` : "NEW ESTIMATE"}
            </div>
            <Pill tone={STATUS_TONE[status] ?? "neutral"}>{status === "viewed" ? "opened" : status}</Pill>
          </div>

          <div className="mt-3 text-[11px] font-extrabold tracking-[0.6px] text-[#8FA9C2]">ONE-TIME</div>
          <div className="font-display text-[28px] font-extrabold" data-testid="one-time-total">
            {money(oneTime.today)}
          </div>
          {extraIdx.length > 0 && (
            <div className="text-[12px] font-bold text-[#CDDDEE]" data-testid="extras-summary">
              + {extraIdx.length} extra{extraIdx.length === 1 ? "" : "s"} offered (up to {money(extrasTotal)})
            </div>
          )}

          {offerAll && offers.length > 0 && (
            <div className="mt-3 space-y-1.5 rounded-xl bg-white/[0.07] p-3" data-testid="offers-summary">
              <div className="text-[11px] font-extrabold tracking-[0.6px] text-[#F9C08A]">OR WITH A PACKAGE (TODAY)</div>
              {offers.map(({ pkg: p, t }) => (
                <div key={p.id} className="flex items-baseline justify-between text-[12.5px] font-bold text-[#CDDDEE]">
                  <span>
                    {recommendedId === p.id ? "★ " : ""}
                    {p.name} ({p.discountPct}% off)
                  </span>
                  <span className="text-right">
                    <span className="text-[15px] font-extrabold text-[#F9A03F]">{money(t.today)}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
          {withPlan?.plan && (
            <div className="mt-3 rounded-xl bg-white/[0.07] p-3">
              <div className="text-[11px] font-extrabold tracking-[0.6px] text-[#F9C08A]">IF THEY JOIN THE MEMBERSHIP</div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-[12.5px] font-bold text-[#CDDDEE]">Today ({withPlan.discountPct}% off)</span>
                <span className="font-display text-[22px] font-extrabold text-[#F9A03F]" data-testid="plan-today-total">
                  {money(withPlan.today)}
                </span>
              </div>
              <div className="flex items-baseline justify-between text-[12.5px] font-bold text-[#CDDDEE]">
                <span>Then every {withPlan.plan.billingMonths} mo</span>
                <span className="text-[15px] font-extrabold text-white" data-testid="plan-billing">
                  {money(withPlan.plan.billingAmount)}
                </span>
              </div>
              {standardAnnual > withPlan.plan.annual && (
                <div className="mt-1 flex items-baseline justify-between text-[12.5px] font-bold text-[#CDDDEE]">
                  <span>Member saves per year</span>
                  <span className="text-[15px] font-extrabold text-[#7EE2A8]" data-testid="plan-savings">
                    {money(standardAnnual - withPlan.plan.annual)}
                  </span>
                </div>
              )}
              <div className="mt-2 border-t border-white/10 pt-2 text-[11.5px] leading-relaxed font-semibold text-[#9FB8D0]">
                {withPlan.plan.visits.map((v) => (
                  <div key={v.month}>
                    Month {v.month}: {v.items.join(", ")}
                  </div>
                ))}
              </div>
            </div>
          )}
          {planOffered && planItems.length > 0 && !preselected.length && (
            <div className="mt-3 text-[11.5px] font-bold text-[#F9C08A]">All membership items are optional — the homeowner builds it.</div>
          )}

          {!locked && (
            <div className="mt-4 flex flex-col gap-2">
              <Button disabled={pending || !customer || !todayIdx.length} onClick={() => save("send")}>
                {pending ? "Working…" : isSent ? (dirty ? "Save & update customer's page" : "Refresh the customer's link") : "Save & get customer link"}
              </Button>
              <button
                type="button"
                disabled={pending || !customer || !todayIdx.length}
                onClick={() => {
                  // Open the tab right away (browsers block tabs opened after a wait), then point it at the preview.
                  const tab = window.open("about:blank", "_blank");
                  if (tab) tab.opener = null;
                  start(async () => {
                    // Save first so the preview shows exactly what's on screen.
                    let id = estId;
                    if (!id || dirty) {
                      const r = await saveEstimate(payload());
                      if (r.error || !r.id) {
                        tab?.close();
                        setResult(r);
                        return;
                      }
                      id = r.id;
                      setDirty(false);
                    }
                    const url = `/estimates/${id}/preview`;
                    if (tab) tab.location.href = url;
                    else window.location.href = url;
                    if (!estId) router.replace(`/estimates/${id}`);
                  });
                }}
                className="cursor-pointer rounded-[10px] border border-[#F9A03F] py-2 text-[12.5px] font-extrabold text-[#F9C08A] hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Preview PDF &amp; customer page
              </button>
              <button
                type="button"
                disabled={pending || !customer || !todayIdx.length || (!dirty && !!estId)}
                onClick={() => save()}
                className="cursor-pointer rounded-[10px] border border-[#2A4A6C] py-2 text-[12.5px] font-extrabold text-[#CDDDEE] hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {estId ? "Save changes" : "Save draft"}
              </button>
              {!customer && <div className="text-[11.5px] font-bold text-[#F9C08A]">Pick the customer first.</div>}
            </div>
          )}
        </div>

        {locked && estId && (
          <a href={`/estimates/${estId}/preview`} target="_blank" rel="noreferrer" className="rounded-[10px] border border-line-field bg-surface py-2 text-center text-[12.5px] font-extrabold text-ink hover:bg-hover">
            View PDF &amp; customer page
          </a>
        )}
        {result?.error && <Notice tone="error">{result.error}</Notice>}
        {result?.ok && <Notice tone="ok">{result.ok}</Notice>}
        {result?.warning && <div role="status" className="rounded-[10px] bg-warn-tint px-3 py-2.5 text-[12.5px] font-bold text-warn">{result.warning}</div>}

        {link && (
          <Card>
            <SectionLabel>Customer&apos;s page</SectionLabel>
            <div className="mt-2 flex gap-2">
              <input readOnly value={link} aria-label="Customer link" className={`${input} text-[12px]`} onFocus={(e) => e.currentTarget.select()} />
              <button
                type="button"
                aria-label="Copy link"
                onClick={() => navigator.clipboard?.writeText(link)}
                className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line-field hover:bg-hover"
              >
                <Copy size={14} aria-hidden />
              </button>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <a href={link} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-lg border border-line-field px-3 py-1.5 text-[12.5px] font-extrabold text-ink hover:bg-hover">
                <ExternalLink size={13} aria-hidden /> Open
              </a>
              {!locked && (
                <>
                  <button type="button" disabled={pending} onClick={() => openPreview("email")} className="flex cursor-pointer items-center gap-1 rounded-lg border border-line-field px-3 py-1.5 text-[12.5px] font-extrabold text-ink hover:bg-hover disabled:opacity-50">
                    <Mail size={13} aria-hidden /> Email via GHL
                  </button>
                  <button type="button" disabled={pending} onClick={() => openPreview("sms")} className="flex cursor-pointer items-center gap-1 rounded-lg border border-line-field px-3 py-1.5 text-[12.5px] font-extrabold text-ink hover:bg-hover disabled:opacity-50">
                    <MessageSquare size={13} aria-hidden /> Text via GHL
                  </button>
                </>
              )}
            </div>
            {!locked && customer && (
              <p className="mt-2 text-[11.5px] font-semibold text-muted" data-testid="send-to">
                Email and text go to <b className="text-ink-2">{customer.name}</b>, the customer on this estimate. The buttons above only update the link — they don&apos;t message anyone.
              </p>
            )}
            {preview && (
              <div className="mt-3 space-y-2">
                <MessagePreview channel={preview.channel} to={preview.to ?? ""} subject={preview.subject} text={preview.text ?? ""} />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" disabled={pending} onClick={() => setPreview(null)}>
                    Cancel
                  </Button>
                  <Button disabled={pending} onClick={() => message(preview.channel)}>
                    {pending ? "Sending…" : `Send ${preview.channel === "sms" ? "text" : "email"} now`}
                  </Button>
                </div>
              </div>
            )}
            <p className="mt-2 text-[11.5px] font-semibold text-faint">
              Until the CRM is online (phase 7), this link only opens on this computer.
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}

function DecisionBanner({ initial }: { initial: BuilderEstimate }) {
  const c = initial.choice;
  return (
    <div
      className={`rounded-2xl border p-4 ${initial.status === "accepted" ? "border-good/30 bg-good-tint" : "border-bad/30 bg-bad-tint"}`}
      data-testid="decision"
    >
      {initial.status === "accepted" && c ? (
        <>
          <div className="text-[15px] font-extrabold text-good">
            Accepted by {c.signedName} — {money(c.todayTotal)} today
            {c.joinedPlan ? ` · joined the plan` : " · one-time"}
          </div>
          {c.joinedPlan && (
            <div className="mt-1 text-[13px] font-semibold text-ink-2">
              {money(c.billingAmount)} every {c.billingMonths} months ({c.discountPct}% off today):{" "}
              {c.items.map((i) => `${i.name} ${frequencyLabel(i.frequency).toLowerCase()}`).join(" · ")}
            </div>
          )}
          <div className="mt-2 text-[12px] font-bold text-ink-2">
            In GHL: {initial.ghlEstimateId ? "accepted estimate ✓" : "estimate missing"}
            {c.joinedPlan && (initial.ghlScheduleId ? " · recurring bill created as a draft ✓ (start it once payments are set up)" : " · recurring bill missing")}
          </div>
          {initial.ghlError && <div className="mt-2 text-[12px] font-bold text-warn">Needs attention: {initial.ghlError}</div>}
        </>
      ) : (
        <div className="text-[15px] font-extrabold text-bad">The customer declined this estimate.</div>
      )}
    </div>
  );
}

const UNIT_CHOICES: { id: PriceUnit; label: string; qty: string }[] = [
  { id: "sqft", label: "Per square foot", qty: "Square feet" },
  { id: "linear_ft", label: "Per linear foot", qty: "Linear feet" },
  { id: "each", label: "Per window / each", qty: "How many" },
  { id: "flat", label: "Set amount", qty: "" },
];

/** A service that isn't in the price list: priced here, and (admins) saved to Settings for next time. */
function CustomServiceForm({
  canSave,
  extra,
  onAdd,
  onCancel,
}: {
  canSave: boolean;
  extra: boolean;
  onAdd: (line: EstimateLine) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [unit, setUnit] = useState<PriceUnit>("sqft");
  const [qty, setQty] = useState(0);
  const [price, setPrice] = useState(0);
  const [save, setSave] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const u = UNIT_CHOICES.find((x) => x.id === unit)!;
  const total = lineTotal({ unit, qty, unitPrice: price, minPrice: 0 });

  const add = () => {
    setError("");
    if (name.trim().length < 2) return setError("Name the service.");
    if (!(price > 0)) return setError(unit === "flat" ? "Enter the amount." : "Enter the price per unit.");
    if (unit !== "flat" && !(qty > 0)) return setError(`Enter the ${u.qty.toLowerCase()}.`);
    start(async () => {
      let serviceId: string | null = null;
      if (save) {
        const r = await addServiceFromEstimate({ name: name.trim(), unit, price });
        if (r.error) return setError(r.error);
        serviceId = r.id ?? null;
      }
      onAdd({
        serviceId,
        name: name.trim(),
        unit,
        qty: unit === "flat" ? 1 : qty,
        unitPrice: price,
        minPrice: 0,
        description: "",
        ...(extra ? { optional: true } : {}),
      });
    });
  };

  return (
    <div className="mt-3 rounded-xl border border-[#9CC3DE] bg-[#F4F9FD] p-3" data-testid="custom-service">
      <div className="mb-2 text-[13px] font-extrabold text-ink">{extra ? "New extra" : "New service"}</div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="block sm:col-span-2">
          <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">Service name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Pergola cleaning" className={input} />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">Priced</span>
          <select value={unit} onChange={(e) => setUnit(e.target.value as PriceUnit)} className={`${input} cursor-pointer`}>
            {UNIT_CHOICES.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">{unit === "flat" ? "Amount ($)" : `Price ${UNIT_LABEL[unit].per} ($)`}</span>
          <DecimalInput value={price} onValue={setPrice} placeholder="0.00" className={input} />
        </label>
        {unit !== "flat" && (
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">{u.qty} at this property</span>
            <DecimalInput value={qty} onValue={setQty} placeholder="0" className={input} />
          </label>
        )}
        <div className="flex items-end justify-end pb-2 text-[14px] font-extrabold text-ink tabular-nums">{money(total)}</div>
      </div>
      {canSave ? (
        <label className="mt-2.5 flex cursor-pointer items-start gap-2 text-[12.5px] font-bold text-ink-2">
          <input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-brand)]" />
          <span>
            Save to my price list for future estimates
            <span className="block text-[11.5px] font-semibold text-muted">Adds it to Settings → Services &amp; Prices at this price.</span>
          </span>
        </label>
      ) : (
        <p className="mt-2.5 text-[11.5px] font-semibold text-muted">Only for this estimate. An admin can add it to the price list in Settings.</p>
      )}
      {error && (
        <div className="mt-2">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <Button type="button" disabled={pending} onClick={add}>
          {pending ? "Saving…" : extra ? "Add extra" : "Add service"}
        </Button>
        <button type="button" onClick={onCancel} className="cursor-pointer rounded-lg px-3 text-[13px] font-extrabold text-muted hover:text-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}
