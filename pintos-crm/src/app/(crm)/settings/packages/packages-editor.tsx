"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import type { PackageOffer, PlanTerms } from "@/lib/db/schema";
import { lineTotal } from "@/lib/estimates/pricing";
import { updatePackages } from "@/lib/packages/actions";
import { memberPrice, offerItems, snapshotOf, type CarePackage } from "@/lib/packages/types";
import { money } from "@/lib/format";
import { Button, Card, Notice, SectionLabel } from "@/components/ui";
import { HelpTip, SettingField } from "@/components/help-tip";
import { EstimateExample, SAMPLE_QTY, type SampleService } from "@/components/estimate-example";

const input =
  "w-full rounded-lg border border-line-field bg-surface px-3 py-2 text-[13.5px] font-semibold text-ink focus:border-sky focus:outline-none disabled:bg-field";

const newId = () => `pkg-${Math.random().toString(36).slice(2, 10)}`;

export function PackagesEditor({
  initial,
  initialLabel,
  services,
  terms,
  planName,
  canEdit,
}: {
  initial: CarePackage[];
  initialLabel: string;
  services: SampleService[];
  /** The maintenance plan's current terms, for the example. */
  terms: PlanTerms;
  planName: string;
  canEdit: boolean;
}) {
  const [list, setList] = useState(initial);
  const [label, setLabel] = useState(initialLabel);
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const svcOf = (id: string) => services.find((s) => s.id === id);
  const nameOf = (id: string) => svcOf(id)?.name ?? "Service no longer on the price list";

  const set = (i: number, patch: Partial<CarePackage>) => {
    setList((ls) => ls.map((p, j) => (j === i ? { ...p, ...patch } : p)));
    setMsg(null);
  };
  const move = (i: number, d: -1 | 1) => {
    setList((ls) => {
      const next = [...ls];
      const [p] = next.splice(i, 1);
      next.splice(i + d, 0, p);
      return next;
    });
    setMsg(null);
  };

  // The example: an estimate for the first service of the first package, with every offered package as an option.
  const price = (id: string) => {
    const s = svcOf(id);
    return s
      ? {
          serviceId: s.id,
          name: s.name,
          unit: s.unit,
          qty: SAMPLE_QTY[s.unit],
          unitPrice: s.price,
          minPrice: s.minPrice,
        }
      : null;
  };
  const offered = list.filter((p) => p.active && p.name.trim().length >= 2 && p.items.length > 0);
  const offers: PackageOffer[] = offered
    .map((p) => ({
      package: snapshotOf(p),
      items: offerItems(p, price),
      recommended: false,
    }))
    .filter((o) => o.items.length > 0);
  if (offers.length) offers[Math.min(1, offers.length - 1)].recommended = true;
  const lines = offers[0] ? [offers[0].items[0]] : [];
  const fullOf = (p: CarePackage) => offerItems(p, price).reduce((t, l) => t + lineTotal(l), 0);
  const shownLabel = label.trim() || "Service packages";

  return (
    <div className="flex flex-col gap-3.5">
      {!canEdit && <Notice tone="info">Only admins can change packages.</Notice>}

      <Card>
        <SettingField
          label="What these are called"
          htmlFor="packages-label"
          hint="Shown as the heading on estimates, the PDF and in the CRM."
          help={
            <>
              <p>
                Rename this section to whatever you call your bundles — “Service packages”, “Cleaning packages”, “Curb appeal packages”… Customers see this name
                as the heading above the package choices on their estimate.
              </p>
              <p>It doesn&apos;t change the maintenance plan ({planName}); that has its own name in Maintenance plans.</p>
            </>
          }
        >
          <input
            id="packages-label"
            disabled={!canEdit}
            value={label}
            maxLength={40}
            onChange={(e) => (setLabel(e.target.value), setMsg(null))}
            className={`${input} max-w-[360px]`}
          />
        </SettingField>
        <div className="mt-3 rounded-xl bg-field px-3 py-2.5 text-[12.5px] font-semibold text-ink-2">
          <b>How packages work:</b> on an estimate, tick “Offer {shownLabel.toLowerCase()}”. The customer sees each package next to the services you quoted,
          picks one (or none), and the package&apos;s services are added to <b>today&apos;s job</b> at the package discount. It&apos;s a one-time job — nothing
          repeats. If they also join the maintenance plan, each service gets whichever discount is bigger; discounts never add up.
        </div>
      </Card>

      {list.map((p, i) => {
        const full = fullOf(p);
        return (
          <Card key={p.id} className={p.active ? "" : "opacity-70"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold tracking-[1.4px] text-faint uppercase">Package {i + 1}</span>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex min-h-10 items-center gap-1">
                  <label className="flex cursor-pointer items-center gap-2 text-[13px] font-extrabold text-ink">
                    <input
                      type="checkbox"
                      className="size-4 accent-brand"
                      disabled={!canEdit}
                      checked={p.active}
                      onChange={(e) => set(i, { active: e.target.checked })}
                    />
                    Offered
                  </label>
                  <HelpTip title="Offered">
                    <p>Untick to stop showing this package on new estimates without deleting it. Estimates already sent keep what they offered.</p>
                  </HelpTip>
                </div>
                {canEdit && (
                  <div className="flex gap-1">
                    <button
                      type="button"
                      aria-label={`Move ${p.name} up`}
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                      className="flex size-9 cursor-pointer items-center justify-center rounded-lg border border-line-field hover:bg-hover disabled:opacity-40"
                    >
                      <ArrowUp size={14} aria-hidden />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${p.name} down`}
                      disabled={i === list.length - 1}
                      onClick={() => move(i, 1)}
                      className="flex size-9 cursor-pointer items-center justify-center rounded-lg border border-line-field hover:bg-hover disabled:opacity-40"
                    >
                      <ArrowDown size={14} aria-hidden />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${p.name}`}
                      onClick={() => {
                        if (confirm(`Delete the ${p.name} package? Estimates already sent keep it.`)) {
                          setList((ls) => ls.filter((_, j) => j !== i));
                          setMsg(null);
                        }
                      }}
                      className="flex size-9 cursor-pointer items-center justify-center rounded-lg border border-line-field text-subtle hover:bg-hover hover:text-bad"
                    >
                      <Trash2 size={14} aria-hidden />
                    </button>
                  </div>
                )}
              </div>
            </div>
            <div className="mt-2 grid items-start gap-4 sm:grid-cols-2">
              <div>
                <SettingField
                  label="Package name"
                  htmlFor={`pkg-name-${p.id}`}
                  help={<p>What the customer sees on the package card, e.g. Silver, Gold, Platinum. Each package needs a different name.</p>}
                >
                  <input
                    id={`pkg-name-${p.id}`}
                    disabled={!canEdit}
                    value={p.name}
                    onChange={(e) => set(i, { name: e.target.value })}
                    className={`${input} text-[16px] font-extrabold`}
                  />
                </SettingField>
              </div>
              <div>
                <SettingField
                  label="Package discount"
                  htmlFor={`pkg-pct-${p.id}`}
                  help={
                    <>
                      <p>
                        The % taken off <b>each service in this package</b> when the customer picks it. Other services on the estimate stay at full price.
                      </p>
                      <p>
                        Example: a service that&apos;s normally $400 at {p.discountPct}% off is <b>{money(memberPrice(400, p.discountPct))}</b> in this package.
                      </p>
                      <p>If the customer also joins the maintenance plan, each service gets the bigger of this % and the plan&apos;s join discount.</p>
                    </>
                  }
                >
                  <div className="relative">
                    <input
                      id={`pkg-pct-${p.id}`}
                      inputMode="decimal"
                      disabled={!canEdit}
                      value={String(p.discountPct)}
                      onChange={(e) =>
                        set(i, {
                          discountPct: Math.min(80, Number(e.target.value.replace(/[^\d.]/g, "")) || 0),
                        })
                      }
                      className={`${input} max-w-[180px] pr-12`}
                    />
                    <span className="pointer-events-none absolute top-2 left-[132px] text-[12.5px] font-bold text-faint">% off</span>
                  </div>
                </SettingField>
              </div>
            </div>

            <div className="mt-3">
              <SettingField
                label="One-line description (optional)"
                htmlFor={`pkg-tag-${p.id}`}
                help={<p>A short line under the package name on the customer&apos;s estimate, to say who it&apos;s for.</p>}
              >
                <input
                  id={`pkg-tag-${p.id}`}
                  disabled={!canEdit}
                  value={p.tagline}
                  onChange={(e) => set(i, { tagline: e.target.value })}
                  placeholder="e.g. The whole outside, top to bottom"
                  className={input}
                />
              </SettingField>
            </div>

            <div className="mt-4 flex items-center gap-1.5">
              <span className="text-[12.5px] font-extrabold text-ink-2">Included services</span>
              <HelpTip title="Included services">
                <p>
                  The services done together in this package. Each is priced for the house from the estimate (or the property&apos;s measurements), then the
                  package discount comes off. A service with no size for that house is left out of the offer and Nick is told.
                </p>
                <p>Services the customer already has on the estimate are kept; the rest are shown as “+ added” on the package card.</p>
              </HelpTip>
            </div>
            {p.items.length === 0 && <p className="mt-1 text-[12px] font-semibold text-warn">No services yet — add what this package includes.</p>}
            <ul className="mt-1.5 space-y-1.5">
              {p.items.map((it, k) => {
                const s = svcOf(it.serviceId);
                return (
                  <li key={`${it.serviceId}-${k}`} className="flex flex-wrap items-center gap-2 rounded-xl border border-line-soft bg-surface-soft px-3 py-2">
                    <span className="min-w-[140px] flex-1 text-[13.5px] font-extrabold text-ink">{nameOf(it.serviceId)}</span>
                    {s && s.price > 0 && (
                      <span className="text-[12px] font-semibold text-muted">
                        e.g.{" "}
                        <s>
                          {money(
                            lineTotal({
                              unit: s.unit,
                              qty: SAMPLE_QTY[s.unit],
                              unitPrice: s.price,
                              minPrice: s.minPrice,
                            }),
                          )}
                        </s>{" "}
                        <b className="text-good">
                          {money(
                            memberPrice(
                              lineTotal({
                                unit: s.unit,
                                qty: SAMPLE_QTY[s.unit],
                                unitPrice: s.price,
                                minPrice: s.minPrice,
                              }),
                              p.discountPct,
                            ),
                          )}
                        </b>
                      </span>
                    )}
                    {canEdit && (
                      <button
                        type="button"
                        aria-label={`Remove ${nameOf(it.serviceId)}`}
                        onClick={() => set(i, { items: p.items.filter((_, j) => j !== k) })}
                        className="flex size-8 cursor-pointer items-center justify-center rounded-lg text-subtle hover:bg-hover hover:text-bad"
                      >
                        <Trash2 size={14} aria-hidden />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {canEdit && (
              <select
                aria-label={`Add a service to ${p.name}`}
                value=""
                onChange={(e) => e.target.value && set(i, { items: [...p.items, { serviceId: e.target.value }] })}
                className={`${input} mt-2 cursor-pointer font-extrabold text-blue`}
              >
                <option value="">+ Add a service…</option>
                {services
                  .filter((s) => !p.items.some((it) => it.serviceId === s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            )}
            {full > 0 && (
              <p className="mt-2 text-[12px] font-bold text-ink-2">
                Example house: {money(full)} → <span className="text-good">{money(memberPrice(full, p.discountPct))}</span> with {p.name || "this package"}{" "}
                (saves {money(full - memberPrice(full, p.discountPct))}).
              </p>
            )}

            <div className="mt-4">
              <SettingField
                label="Perks & offers (one per line)"
                htmlFor={`pkg-perks-${p.id}`}
                help={
                  <p>
                    Extras listed on the package card with a check mark, e.g. “Free gutter flush”. They&apos;re shown to the homeowner; nothing is priced from
                    them.
                  </p>
                }
              >
                <textarea
                  id={`pkg-perks-${p.id}`}
                  rows={3}
                  disabled={!canEdit}
                  value={p.features.join("\n")}
                  onChange={(e) =>
                    set(i, {
                      features: e.target.value
                        .split("\n")
                        .map((x) => x.trimStart())
                        .slice(0, 15),
                    })
                  }
                  placeholder={"e.g. Free gutter flush\nPriority scheduling"}
                  className={input}
                />
              </SettingField>
            </div>
          </Card>
        );
      })}

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setList((ls) => [
                ...ls,
                {
                  id: newId(),
                  name: "",
                  discountPct: 10,
                  tagline: "",
                  features: [],
                  items: [],
                  active: true,
                },
              ]);
              setMsg(null);
            }}
          >
            <Plus size={14} aria-hidden /> Add a package
          </Button>
          <Button
            disabled={pending}
            onClick={() =>
              start(async () =>
                setMsg(
                  await updatePackages(
                    list.map((p) => ({
                      ...p,
                      features: p.features.map((f) => f.trim()).filter(Boolean),
                    })),
                    label,
                  ),
                ),
              )
            }
          >
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      )}
      {msg?.ok && <Notice tone="ok">{msg.ok}</Notice>}
      {msg?.error && <Notice tone="error">{msg.error}</Notice>}

      <Card>
        <div className="flex flex-wrap items-center gap-x-1.5">
          <SectionLabel>What the customer sees, with these packages</SectionLabel>
          <HelpTip title="The example estimate">
            <p>
              The real customer estimate page, using the packages above (even before you save) and your price list. It&apos;s an estimate for{" "}
              {lines[0]?.name ?? "one service"} with every offered package as a choice, so you can see how the other services show as “+ added”. Tap a package
              to see the total change.
            </p>
          </HelpTip>
        </div>
        <div className="mt-2">
          {offers.length > 0 ? (
            <EstimateExample
              input={{
                lines,
                planOffered: false,
                planItems: [],
                packageOffers: offers,
                packagesLabel: shownLabel,
                terms,
                planName,
              }}
            />
          ) : (
            <p className="text-[12.5px] font-semibold text-faint">Add services to an offered package to see an example.</p>
          )}
        </div>
      </Card>
    </div>
  );
}
