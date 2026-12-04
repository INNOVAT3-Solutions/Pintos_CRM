"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Lightbulb, Trash2 } from "lucide-react";
import type { OptionStatus, PriceUnit, Surface } from "@/lib/db/schema";
import { addOption, setOptionStatus, type OptionResult } from "@/lib/options/actions";
import { lineTotal, UNIT_LABEL } from "@/lib/estimates/pricing";
import { memberPrice } from "@/lib/packages/types";
import { money } from "@/lib/format";
import { Button, Card, Notice, Pill } from "@/components/ui";

export interface OptionRow {
  id: string;
  serviceId: string | null;
  name: string;
  unit: PriceUnit;
  qty: number;
  unitPrice: number;
  minPrice: number;
  note: string;
  status: OptionStatus;
  source: "walkthrough" | "estimate";
  staffName: string;
  created: string;
}

export interface OptionService {
  id: string;
  name: string;
  unit: PriceUnit;
  price: number;
  minPrice: number;
  measureSurface: Surface | null;
}

const STATUS: Record<Exclude<OptionStatus, "dismissed">, { label: string; tone: "good" | "warn" | "bad" | "neutral" }> = {
  open: { label: "Not offered yet", tone: "neutral" },
  offered: { label: "Offered", tone: "warn" },
  declined: { label: "Declined", tone: "bad" },
  accepted: { label: "Bought", tone: "good" },
};

const input =
  "w-full rounded-lg border border-line-field bg-surface px-2.5 py-2 text-[13px] font-semibold text-ink focus:border-sky focus:outline-none";
const num = (s: string) => {
  const n = Number(s.replace(/[,$\s]/g, ""));
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/**
 * Services priced for this house that the customer hasn't bought: added on the
 * walkthrough, or left from a declined estimate. Shows the price in each package
 * that includes the service, so Nick can pitch them at the door, and turns a selection
 * into a follow-up estimate.
 */
export function PropertyOptions({
  contactId,
  options,
  services,
  measured,
  packages,
  title = "Walkthrough options",
  pitch = false,
}: {
  contactId: string;
  options: OptionRow[];
  services: OptionService[];
  /** Latest measured area per surface (sq ft), to pre-fill quantities. */
  measured: Partial<Record<Surface, number>>;
  /** Packages (one-time bundles) and the services in each. */
  packages: { name: string; discountPct: number; serviceIds: string[] }[];
  title?: string;
  /** Job page: framed as "offer before you leave". */
  pitch?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<OptionResult | null>(null);
  const open = options.filter((o) => o.status !== "accepted");
  // Everything is included unless unticked, so options added later are included too.
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set());

  const [serviceId, setServiceId] = useState("");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const svc = services.find((s) => s.id === serviceId);

  const run = (fn: () => Promise<OptionResult>) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      router.refresh();
    });

  const pick = (id: string) => {
    setServiceId(id);
    const s = services.find((x) => x.id === id);
    if (!s) return;
    const m = s.measureSurface ? measured[s.measureSurface] : undefined;
    setQty(s.unit === "flat" ? "1" : String(m ?? (s.unit === "each" ? 1 : "")));
    setPrice(String(s.price));
  };

  const total = (o: Pick<OptionRow, "unit" | "qty" | "unitPrice" | "minPrice">) => lineTotal(o);
  const chosen = open.filter((o) => !excluded.has(o.id));
  const chosenTotal = chosen.reduce((s, o) => s + total(o), 0);

  return (
    <Card>
      <div className="mb-1 flex items-center gap-2 text-[15px] font-extrabold">
        <Lightbulb size={16} className="text-brand" aria-hidden /> {title}
      </div>
      <p className="mb-3 text-[12px] font-semibold text-muted">
        {pitch
          ? "Priced for this house but not bought yet. Offer them before you leave, or at the package price if they take a package."
          : "Services you priced on the walkthrough that they didn't buy yet. They stay on the house so you can offer them later."}
      </p>

      {open.length === 0 && <p className="mb-3 text-[12.5px] font-semibold text-faint">Nothing saved yet.</p>}
      <ul className="space-y-2">
        {open.map((o) => {
          const full = total(o);
          const inPkgs = packages.filter((p) => o.serviceId && p.serviceIds.includes(o.serviceId));
          return (
            <li key={o.id} className="rounded-xl border border-line-soft bg-surface-soft p-3">
              <div className="flex flex-wrap items-start gap-2">
                <input
                  type="checkbox"
                  aria-label={`Include ${o.name}`}
                  className="mt-1 size-[18px] accent-brand"
                  checked={!excluded.has(o.id)}
                  onChange={(e) =>
                    setExcluded((s) => {
                      const n = new Set(s);
                      if (e.target.checked) n.delete(o.id);
                      else n.add(o.id);
                      return n;
                    })
                  }
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-extrabold text-ink">{o.name}</span>
                    {o.status !== "dismissed" && <Pill tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Pill>}
                  </div>
                  <div className="text-[11.5px] font-semibold text-muted">
                    {o.unit === "flat" ? "Flat rate" : `${o.qty.toLocaleString("en-US")} ${UNIT_LABEL[o.unit].short || "×"} × ${money(o.unitPrice)}`}
                    {o.note && ` · ${o.note}`} · {o.source === "estimate" ? `from ${o.staffName}` : `added by ${o.staffName}`} {o.created}
                  </div>
                  {inPkgs.length > 0 && (
                    <div className="mt-1 text-[11.5px] font-bold text-good">
                      In a package: {inPkgs.map((p) => `${p.name} ${money(memberPrice(full, p.discountPct))}`).join(" · ")}
                    </div>
                  )}
                </div>
                <div className="text-right text-[14px] font-extrabold text-ink">{money(full)}</div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 pl-7">
                <select
                  aria-label={`${o.name} status`}
                  value={o.status}
                  disabled={pending}
                  onChange={(e) => run(() => setOptionStatus(o.id, e.target.value as OptionStatus))}
                  className="rounded-lg border border-line-field bg-surface px-2 py-1 text-[12px] font-bold text-ink-2"
                >
                  <option value="open">Not offered yet</option>
                  <option value="offered">Offered</option>
                  <option value="declined">Declined</option>
                  <option value="accepted">Bought</option>
                </select>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => setOptionStatus(o.id, "dismissed"))}
                  className="flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-bold text-subtle hover:bg-hover hover:text-bad"
                >
                  <Trash2 size={13} aria-hidden /> Remove
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      {chosen.length > 0 && (
        <div className="mt-3 rounded-xl bg-field px-3 py-2.5">
          <div className="flex items-baseline justify-between text-[13px] font-extrabold text-ink">
            <span>Selected ({chosen.length})</span>
            <span>{money(chosenTotal)}</span>
          </div>
          <Link
            href={`/estimates/new?contact=${contactId}&options=${chosen.map((o) => o.id).join(",")}`}
            className="mt-2 flex min-h-10 items-center justify-center rounded-[10px] bg-gradient-to-b from-brand-hi to-brand px-4 text-[13px] font-extrabold text-white shadow-[var(--shadow-brand)] hover:brightness-105"
          >
            Make a follow-up estimate from these
          </Link>
        </div>
      )}

      <details className="mt-3 group">
        <summary className="cursor-pointer text-[12.5px] font-extrabold text-blue hover:text-brand">+ Add a service you priced on site</summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_110px_110px]">
          <select aria-label="Service" value={serviceId} onChange={(e) => pick(e.target.value)} className={input}>
            <option value="">Pick a service…</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input
            aria-label="Quantity"
            inputMode="decimal"
            disabled={!svc || svc.unit === "flat"}
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            placeholder={svc ? UNIT_LABEL[svc.unit].short || "qty" : "qty"}
            className={input}
          />
          <input aria-label="Unit price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="$ price" className={input} />
        </div>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional) — e.g. back pool deck only" aria-label="Note" className={`${input} mt-2`} />
        {svc && (
          <div className="mt-1.5 text-[12px] font-bold text-ink-2">
            = {money(lineTotal({ unit: svc.unit, qty: num(qty), unitPrice: num(price), minPrice: svc.minPrice }))}
            {svc.measureSurface && measured[svc.measureSurface] !== undefined && <span className="ml-1 text-good">(measured quantity)</span>}
          </div>
        )}
        <Button
          variant="secondary"
          className="mt-2"
          disabled={pending || !svc}
          onClick={() =>
            run(async () => {
              const r = await addOption({ contactId, serviceId, qty: num(qty), unitPrice: num(price), note });
              if (r.ok) {
                setServiceId("");
                setQty("");
                setPrice("");
                setNote("");
              }
              return r;
            })
          }
        >
          {pending ? "Saving…" : "Save to the property"}
        </Button>
      </details>

      <div className="mt-2">
        {result?.error && <Notice tone="error">{result.error}</Notice>}
      </div>
    </Card>
  );
}
