"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { Check, ChevronLeft, ChevronRight, CircleCheck, Download, Plus, Sparkles, X } from "lucide-react";
import { AREA_LABEL, areaForService, byArea, type PhotoArea } from "@/lib/photos/areas";
import type { EstimateChoice, EstimateLine, Frequency, PackageOffer, PlanItem, PlanTerms } from "@/lib/db/schema";
import { acceptEstimate, declineEstimate } from "@/lib/estimates/public-actions";
import { cents, describeLine, FREQUENCIES, lineTotal, totals, type PackagePick } from "@/lib/estimates/pricing";
import { money } from "@/lib/format";
import { SignaturePad } from "@/components/signature-pad";
import { CustomerHelp } from "@/components/customer-page-shell";

export interface CustomerEstimateProps {
  token: string;
  number: number;
  firstName: string;
  address: string | null;
  status: string;
  lines: EstimateLine[];
  /** Extras they can tick to add to today's work (not in the price until picked). */
  extras?: EstimateLine[];
  notes: string;
  /** Membership (recurring plan) offered. */
  planOffered: boolean;
  planItems: PlanItem[];
  /** Packages (one-time bundles) the customer can pick from. */
  packageOffers: PackageOffer[];
  /** What the packages are called, e.g. "Service packages". */
  packagesLabel: string;
  terms: PlanTerms;
  planName: string;
  choice: EstimateChoice | null;
  monthNames: Record<number, string>;
  /** Photos of the areas to clean, with their image URLs on this link. */
  photos: { id: string; area: PhotoArea; caption: string; thumb: string; full: string }[];
  /** Staff preview: everything works except Accept / Decline. */
  preview?: boolean;
  /** Terms & conditions they must agree to before signing (Settings → Terms & payment). */
  termsText?: string | null;
  /** Where "Pay online" goes once accepted. */
  payUrl?: string | null;
  /** Today's job is already paid (then payUrl is null). */
  paid?: boolean;
}

const card = "rounded-2xl border border-line bg-surface p-5 shadow-[var(--shadow-card)]";

type Props = CustomerEstimateProps;

const pkgOf = (o: PackageOffer): PackagePick => ({ name: o.package.name, discountPct: o.package.discountPct, items: o.items });

export function CustomerEstimate(p: Props) {
  // Nothing extra is chosen for them: the page opens at the price they were quoted, and every
  // upgrade is a choice they make (so each tap visibly changes the total). null = not answered yet.
  const [mode, setMode] = useState<"plan" | "one" | null>(p.planOffered ? null : "one");
  const offers = p.packageOffers;
  // "none" (keep the quoted price) or a package id; null until they answer.
  const [pick, setPick] = useState<string | null>(offers.length ? null : "none");
  const [picked, setPicked] = useState<boolean[]>(p.planItems.map((i) => !i.optional));
  const extras = useMemo(() => p.extras ?? [], [p.extras]);
  const [addX, setAddX] = useState<boolean[]>(() => extras.map(() => false));
  // Today's work as they've built it: the estimate plus any extras they ticked.
  const effLines = useMemo(() => [...p.lines, ...extras.filter((_, k) => addX[k]).map((l) => ({ ...l, optional: undefined }))], [p.lines, extras, addX]);
  const extrasAdded = extras.filter((_, k) => addX[k]);
  const [freq, setFreq] = useState<Frequency[]>(p.planItems.map((i) => i.frequency));
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [signature, setSignature] = useState<string | null>(null);
  const [payUrl, setPayUrl] = useState<string | null>(p.payUrl ?? null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  // What they just agreed to (the server's saved choice arrives on the next visit).
  const [agreed, setAgreed] = useState<Pick<EstimateChoice, "todayTotal" | "joinedPlan" | "billingAmount" | "billingMonths" | "packageName"> | null>(null);
  const [done, setDone] = useState<"accepted" | "declined" | null>(
    p.status === "accepted" ? "accepted" : p.status === "declined" ? "declined" : null,
  );

  const chosen = useMemo(
    () => p.planItems.map((i, k) => ({ ...i, frequency: freq[k] })).filter((_, k) => picked[k]),
    [p.planItems, picked, freq],
  );
  // Membership (recurring) and package (one-time bundle) are separate choices; today's price combines them.
  const planActive = p.planOffered && mode === "plan" && chosen.length > 0;
  const planNow = planActive ? chosen : null;
  const pickedOffer = offers.find((o) => o.package.id === pick) ?? null;
  const pkgNow = pickedOffer ? pkgOf(pickedOffer) : null;
  const shown = totals(effLines, planNow, p.terms, pkgNow);
  // Every option is priced the same way as the running total (same extras, same membership choice),
  // so the price on a card is exactly what the total becomes when it's picked.
  const priced = offers.map((o) => ({ offer: o, t: totals(effLines, planNow, p.terms, pkgOf(o)) }));
  const baseNow = totals(effLines, planNow, p.terms).today;
  // What they were quoted: the estimate's services, nothing added.
  const quoted = totals(p.lines, null, p.terms).today;
  const oneTime = totals(effLines, null, p.terms, pkgNow);
  const withPlan = chosen.length ? totals(effLines, chosen, p.terms, pkgNow) : null;

  const allowed = FREQUENCIES.filter((f) => p.terms.frequencies.includes(f.id));
  const canAct = !done;
  const locked = !!p.preview; // preview: buttons visible but can't submit

  // Each photo goes next to the service it shows (Driveway photos beside "Driveway Cleaning"); the rest are listed after.
  const { lineArea, leftovers, flat } = useMemo(() => {
    const used = new Set<PhotoArea>();
    const lineArea = [...p.lines, ...extras].map((l) => {
      const a = areaForService(l.name);
      if (!a || used.has(a) || !p.photos.some((ph) => ph.area === a)) return null;
      used.add(a);
      return a;
    });
    const leftovers = p.photos.filter((ph) => !used.has(ph.area));
    const flat = [...lineArea.flatMap((a) => (a ? p.photos.filter((ph) => ph.area === a) : [])), ...byArea(leftovers).flatMap((g) => g.photos)];
    return { lineArea, leftovers, flat };
  }, [p.lines, extras, p.photos]);
  const [viewing, setViewing] = useState<number | null>(null);
  const openPhoto = (id: string) => setViewing(flat.findIndex((x) => x.id === id));

  // A guided flow: one decision per step. Packages and membership only appear when offered.
  const steps = [
    { id: "estimate", label: "Estimate" },
    ...(offers.length ? [{ id: "packages", label: "Packages" }] : []),
    ...(p.planOffered ? [{ id: "membership", label: "Membership" }] : []),
    { id: "review", label: "Sign" },
  ] as const satisfies readonly { id: string; label: string }[];
  const [stepIx, setStepIx] = useState(0);
  const step = steps[Math.min(stepIx, steps.length - 1)].id;
  const topRef = useRef<HTMLDivElement>(null);
  const go = (ix: number) => {
    setStepIx(Math.max(0, Math.min(steps.length - 1, ix)));
    setError("");
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }));
  };
  const membershipIncomplete = step === "membership" && mode === "plan" && !planActive;
  // Each upgrade screen asks one question; Next waits for an answer (keeping the quoted price is an answer).
  const unanswered = (step === "packages" && pick === null) || (step === "membership" && mode === null);
  /** "No upgrades": keep what's on the estimate (plus any extras they added) and go straight to signing. */
  const acceptAsQuoted = () => {
    if (offers.length) setPick("none");
    if (p.planOffered) setMode("one");
    go(steps.length - 1);
  };

  const accept = () => {
    setError("");
    start(async () => {
      const r = await acceptEstimate({
        token: p.token,
        joinedPlan: planActive,
        packageId: pickedOffer ? pickedOffer.package.id : null,
        items: planActive ? p.planItems.map((_, k) => ({ index: k, frequency: freq[k] })).filter((_, k) => picked[k]) : [],
        signedName: name,
        signature: signature ?? "",
        termsAccepted: agree,
        extraIdx: extras.flatMap((_, k) => (addX[k] ? [k] : [])),
      });
      if (r.error) {
        setError(r.error);
        return;
      }
      setPayUrl(r.payUrl ?? null);
      setAgreed({
        todayTotal: shown.today,
        joinedPlan: planActive,
        billingAmount: shown.plan?.billingAmount ?? 0,
        billingMonths: shown.plan?.billingMonths ?? 0,
        packageName: pickedOffer?.package.name ?? null,
      });
      setDone("accepted");
    });
  };
  const decline = () => {
    setError("");
    start(async () => {
      const r = await declineEstimate({ token: p.token, reason });
      if (r.error) setError(r.error);
      else setDone("declined");
    });
  };

  /* ---------- after a decision ---------- */
  if (done === "declined") {
    return (
      <div className={`${card} text-center`}>
        <h1 className="font-display text-[24px] font-extrabold">Thanks for letting us know</h1>
        <p className="mt-1 text-[14px] font-semibold text-muted">We&apos;ve noted your decision. If anything changes, we&apos;re happy to help.</p>
        <CustomerHelp />
      </div>
    );
  }
  if (done === "accepted") {
    const c = agreed ?? p.choice;
    return (
      <div className={`${card} text-center`} data-testid="accepted">
        <CircleCheck className="mx-auto mb-2 text-good" size={40} aria-hidden />
        <h1 className="font-display text-[26px] font-extrabold">You&apos;re all set, {p.firstName}!</h1>
        <p className="mx-auto mt-1 max-w-[460px] text-[14px] font-semibold text-ink-2">
          {c
            ? `Estimate #${p.number} accepted — ${money(c.todayTotal)} for today's service${c.packageName ? ` with the ${c.packageName} package` : ""}${c.joinedPlan ? `, and you're enrolled in ${p.planName} (${money(c.billingAmount)} every ${c.billingMonths === 1 ? "month" : `${c.billingMonths} months`}).` : "."}`
            : "We've received your acceptance."}{" "}
          We&apos;ll be in touch shortly to schedule.
        </p>
        <div className="mx-auto mt-5 max-w-[420px] rounded-2xl border border-line bg-surface-soft p-4" data-testid="pay-step">
          {p.paid ? (
            <p className="flex items-center gap-2 text-[14px] font-extrabold text-good">
              <CircleCheck size={18} aria-hidden /> Paid. Thank you! Your receipt is on its way by email.
            </p>
          ) : payUrl ? (
            <>
              <div className="text-[11px] font-extrabold tracking-[1px] text-muted uppercase">Last step</div>
              <a
                href={payUrl}
                className="mt-2 flex min-h-14 w-full items-center justify-center rounded-xl bg-gradient-to-b from-brand-hi to-brand text-[16px] font-extrabold text-white shadow-[var(--shadow-brand)] hover:brightness-105"
              >
                Pay {c ? money(c.todayTotal) : ""} online →
              </a>
              <p className="mt-2 text-[12px] font-semibold text-muted">Secure card payment. You&apos;ll get a receipt by email.</p>
            </>
          ) : (
            <p className="text-[13px] font-semibold text-ink-2">We&apos;ll text you a secure link to pay for today&apos;s service.</p>
          )}
        </div>
        <CustomerHelp />
      </div>
    );
  }

  /* ---------- the estimate, one step at a time ---------- */
  const billingEvery = (m: number) => (m === 1 ? "month" : `${m} months`);
  return (
    <div className="@container">
      <div ref={topRef} className="mx-auto flex max-w-[760px] scroll-mt-4 flex-col gap-4">
        {/* Where they are in the flow */}
        <nav aria-label="Steps" className="rounded-2xl border border-line bg-surface px-3 py-3 shadow-[var(--shadow-card)]">
          <ol className="flex items-center gap-1">
            {steps.map((st, i) => {
              const current = i === stepIx;
              const past = i < stepIx;
              return (
                <li key={st.id} className="flex min-w-0 flex-1 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => (i <= stepIx || !membershipIncomplete ? go(i) : undefined)}
                    aria-current={current ? "step" : undefined}
                    className="flex min-w-0 flex-1 cursor-pointer flex-col items-center gap-1 rounded-lg px-1 py-1 text-center hover:bg-hover"
                  >
                    <span
                      className={`flex size-7 shrink-0 items-center justify-center rounded-full text-[12.5px] font-extrabold ${
                        current ? "bg-brand text-white" : past ? "bg-good text-white" : "bg-field text-muted"
                      }`}
                    >
                      {past ? <Check size={14} strokeWidth={3} aria-hidden /> : i + 1}
                    </span>
                    <span className={`block w-full text-[10.5px] leading-tight font-extrabold break-words @md:text-[12px] ${current ? "text-ink" : "text-muted"}`}>{st.label}</span>
                  </button>
                  {/* Connectors only where there's room: on a phone with four steps they squeeze "Membership" onto two lines. */}
                  {i < steps.length - 1 && <span aria-hidden className={`mb-5 hidden h-0.5 w-3 shrink-0 rounded-full @sm:block @md:w-6 ${past ? "bg-good" : "bg-line"}`} />}
                </li>
              );
            })}
          </ol>
        </nav>

        {step === "estimate" && (
          <>
      <div className={card}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-extrabold tracking-[1px] text-muted">ESTIMATE #{p.number}</div>
            <h1 className="mt-0.5 font-display text-[24px] leading-tight font-extrabold text-balance @md:text-[26px]">Hi {p.firstName}, here&apos;s your estimate</h1>
          </div>
          <a
            href={`/e/${p.token}/document`}
            target="_blank"
            rel="noreferrer"
            aria-label="Download PDF"
            className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-[10px] border border-line-field px-3 text-[12.5px] font-extrabold text-ink hover:bg-hover ${locked ? "pointer-events-none opacity-60" : ""}`}
          >
            <Download size={14} aria-hidden /> PDF
          </a>
        </div>
        <dl className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-5 gap-y-2 border-t border-line-soft pt-3 text-[13px] @md:grid-cols-2">
          {p.address && (
            <div>
              <dt className="text-[11px] font-extrabold tracking-[0.6px] text-muted uppercase">Property</dt>
              <dd className="font-semibold text-ink">{p.address}</dd>
            </div>
          )}
        </dl>
      </div>

      <section className={card} aria-labelledby="services">
        <h2 id="services" className="text-[17px] font-extrabold text-ink">
          What we&apos;ll clean
        </h2>
        <ul className="mt-2 divide-y divide-line-soft" data-testid="customer-photos">
          {p.lines.map((l, i) => {
            const a = lineArea[i];
            const pics = a ? p.photos.filter((ph) => ph.area === a) : [];
            return (
              <li key={i} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[14.5px] font-extrabold text-ink">{l.name}</div>
                    <div className="text-[12.5px] font-semibold text-muted">
                      {describeLine(l)}
                      {l.description && ` · ${l.description}`}
                    </div>
                  </div>
                  <div className="text-[14.5px] font-extrabold whitespace-nowrap text-ink tabular-nums">{money(lineTotal(l))}</div>
                </div>
                {pics.length > 0 && <Thumbs photos={pics} label={AREA_LABEL[a!]} onOpen={openPhoto} />}
              </li>
            );
          })}
        </ul>
        <div className="flex items-baseline justify-between border-t border-line pt-3 text-ink">
          <span className="text-[14px] font-extrabold">Your quote</span>
          <span className="font-display text-[22px] font-extrabold tabular-nums" data-testid="customer-quote">
            {money(quoted)}
          </span>
        </div>
        {leftovers.length > 0 && (
          <div className="mt-4 border-t border-line-soft pt-3">
            <h3 className="text-[13px] font-extrabold text-ink-2">More photos from our visit</h3>
            {byArea(leftovers).map((g) => (
              <Thumbs key={g.area} photos={g.photos} label={g.label} onOpen={openPhoto} showLabel />
            ))}
          </div>
        )}
        {p.notes && <p className="mt-4 rounded-xl bg-field px-3 py-2.5 text-[13px] font-semibold whitespace-pre-line text-ink-2">{p.notes}</p>}
      </section>

      {extras.length > 0 && (
        <section className={`${card} border-brand/30`} aria-labelledby="extras">
          <div className="text-[11px] font-extrabold tracking-[1px] text-brand uppercase">Same visit, no extra trip</div>
          <h2 id="extras" className="mt-0.5 text-[18px] font-extrabold text-ink">
            Want us to do these too?
          </h2>
          <p className="mt-0.5 text-[13px] font-semibold text-muted">We noticed these while we were there. Add any you&apos;d like; they&apos;re not in your price unless you add them.</p>
          <ul className="mt-3 space-y-2.5" data-testid="customer-extras">
            {extras.map((l, k) => {
              const a = lineArea[p.lines.length + k];
              const pics = a ? p.photos.filter((ph) => ph.area === a) : [];
              const on = addX[k];
              return (
                <li key={k} className={`rounded-xl border-2 p-3 transition-colors ${on ? "border-good bg-good-tint" : "border-line bg-surface"}`}>
                  <div className="flex items-start gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14.5px] font-extrabold text-ink">{l.name}</span>
                      <span className="block text-[12.5px] font-semibold text-muted">
                        {describeLine(l)}
                        {l.description && ` · ${l.description}`}
                      </span>
                    </span>
                    <span className="text-[15px] font-extrabold whitespace-nowrap text-ink tabular-nums">+{money(lineTotal(l))}</span>
                  </div>
                  {pics.length > 0 && <Thumbs photos={pics} label={AREA_LABEL[a!]} onOpen={openPhoto} />}
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={`${on ? "Remove" : "Add"} ${l.name}`}
                    disabled={!canAct}
                    onClick={() => setAddX((xs) => xs.map((x, j) => (j === k ? !x : x)))}
                    className={`mt-2.5 flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg text-[14px] font-extrabold transition-colors disabled:cursor-default ${
                      on ? "bg-good text-white hover:brightness-105" : "border-2 border-brand text-brand-deep hover:bg-brand-tint"
                    }`}
                  >
                    {on ? (
                      <>
                        <Check size={16} strokeWidth={3} aria-hidden /> Added · tap to remove
                      </>
                    ) : (
                      <>
                        <Plus size={16} strokeWidth={3} aria-hidden /> Add to my visit
                      </>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {steps.length > 2 && canAct && (
        <button
          type="button"
          onClick={acceptAsQuoted}
          className="self-center rounded-lg px-3 py-2 text-[13.5px] font-extrabold text-blue underline-offset-4 hover:underline"
          data-testid="accept-as-quoted"
        >
          Skip the upgrades and accept {money(totals(effLines, null, p.terms).today)} →
        </button>
      )}
          </>
        )}

        {step === "packages" && (
          <>
            <div className="rounded-2xl bg-gradient-to-br from-navy to-[#16406B] p-5 text-white shadow-[var(--shadow-card)]">
              <div className="text-[11px] font-extrabold tracking-[1px] text-[#F9A03F] uppercase">{p.packagesLabel} · one-time</div>
              <h1 className="mt-0.5 font-display text-[24px] leading-tight font-extrabold text-balance">Get more done on this visit, for less</h1>
              <p className="mt-1 text-[13.5px] font-semibold text-[#CDDDEE]">
                We&apos;re already at your property, so bundling saves you money. One price for this visit, nothing recurring.
              </p>
            </div>
      {offers.length > 0 && (
        <PackageChooser
          label={p.packagesLabel}
          lines={effLines}
          quote={baseNow}
          priced={priced}
          pick={pick}
          setPick={setPick}
          disabled={!canAct}
        />
      )}

          </>
        )}

        {step === "membership" && (
          <>
            <div className="rounded-2xl bg-gradient-to-br from-navy to-[#16406B] p-5 text-white shadow-[var(--shadow-card)]">
              <div className="text-[11px] font-extrabold tracking-[1px] text-[#F9A03F] uppercase">Optional · recurring</div>
              <h1 className="mt-0.5 font-display text-[24px] leading-tight font-extrabold">{p.planName}</h1>
              <p className="mt-1 text-[13.5px] font-semibold text-[#CDDDEE]">Keep your property clean all year without having to call us.</p>
            </div>
            <section className={card} aria-labelledby="what-membership">
              <h2 id="what-membership" className="text-[17px] font-extrabold text-ink">
                What does the membership mean?
              </h2>
              <ul className="mt-3 space-y-3">
                {[
                  {
                    t: "We come back on a schedule",
                    d: "You pick the services and how often (for example, windows every 3 months). We put the visits on our calendar for you.",
                  },
                  {
                    t: withPlan?.plan ? `One simple bill: ${money(withPlan.plan.billingAmount)} every ${billingEvery(withPlan.plan.billingMonths)}` : "One simple, predictable bill",
                    d: "The same amount each time, spread evenly over the year.",
                  },
                  {
                    t: withPlan && withPlan.discountPct ? `Save ${withPlan.discountPct}% on today's service` : "Save on today's service",
                    d: "Members also pay a lower price on every visit in the plan.",
                  },
                  { t: "It's optional", d: "Prefer a one-time clean? Choose “No thanks, just today” below. Your price stays the same." },
                ].map((x, k) => (
                  <li key={k} className="flex gap-3">
                    <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-tint text-brand" aria-hidden>
                      <Check size={14} strokeWidth={3} />
                    </span>
                    <span>
                      <span className="block text-[14px] font-extrabold text-ink">{x.t}</span>
                      <span className="block text-[13px] font-semibold text-muted">{x.d}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
      {p.planOffered && (
        <section aria-labelledby="membership">
          <h2 id="membership" className="mb-2 text-[15px] font-extrabold text-ink">
            Would you like to join?
          </h2>
          <div className="grid gap-3" role="radiogroup" aria-label={`Join ${p.planName}?`}>
            <OptionCard
              active={mode === "plan"}
              disabled={!canAct}
              onClick={() => setMode("plan")}
              featured
              ribbon={withPlan && withPlan.discountPct ? `${withPlan.discountPct}% off today for members` : "Best value"}
              title={`Join ${p.planName}`}
              price={withPlan ? money(withPlan.today) : "Pick services"}
              priceNote={
                withPlan?.plan
                  ? `today, then ${money(withPlan.plan.billingAmount)} every ${billingEvery(withPlan.plan.billingMonths)}`
                  : "Choose what we maintain below"
              }
              save={withPlan && withPlan.today < oneTime.today ? `You save ${money(cents(oneTime.today - withPlan.today))} today` : undefined}
              cta={`Join ${p.planName}`}
            />
            <KeepCard active={mode === "one"} disabled={!canAct} onClick={() => setMode("one")} title="No thanks, just today" price={money(oneTime.today)} sub="One visit, no repeat visits." />
          </div>
        </section>
      )}

      {p.planOffered && mode === "plan" && (
        <div className={card}>
          <h2 className="font-display text-[20px] font-extrabold">Build your membership</h2>
          <p className="mb-3 text-[13px] font-semibold text-muted">Choose what we keep clean and how often. Your price updates as you go.</p>
          <ul className="space-y-2">
            {p.planItems.map((it, k) => (
              <li
                key={k}
                className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 ${picked[k] ? "border-brand bg-[#FFF7F0]" : "border-line bg-surface"}`}
              >
                <label className="flex min-w-[160px] flex-1 cursor-pointer items-center gap-2.5">
                  <input
                    type="checkbox"
                    className="size-[18px] accent-brand"
                    checked={picked[k]}
                    disabled={!canAct}
                    onChange={(e) => setPicked((ps) => ps.map((v, j) => (j === k ? e.target.checked : v)))}
                  />
                  <span>
                    <span className="block text-[14px] font-extrabold text-ink">{it.name}</span>
                    <span className="block text-[12px] font-semibold text-muted">
                      {it.perVisit < it.fullPrice && <span className="mr-1 line-through">{money(it.fullPrice)}</span>}
                      {money(it.perVisit)} per visit{it.perVisit < it.fullPrice ? " (member price)" : ""}
                    </span>
                  </span>
                </label>
                <select
                  aria-label={`How often for ${it.name}`}
                  value={freq[k]}
                  disabled={!canAct || !picked[k]}
                  onChange={(e) => setFreq((fs) => fs.map((v, j) => (j === k ? (e.target.value as Frequency) : v)))}
                  className="rounded-lg border border-line-field bg-surface px-2.5 py-2 text-[13px] font-bold text-ink disabled:opacity-50"
                >
                  {FREQUENCIES.filter((f) => allowed.some((a) => a.id === f.id) || f.id === it.frequency).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>

          {withPlan?.plan ? (
            <div className="mt-4 rounded-xl bg-gradient-to-br from-navy to-[#16406B] p-4 text-white">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[13px] font-bold text-[#CDDDEE]">Plan price</span>
                <span className="font-display text-[24px] font-extrabold text-[#F9A03F]" data-testid="customer-plan-billing">
                  {money(withPlan.plan.billingAmount)}{" "}
                  <span className="text-[14px] text-[#CDDDEE]">every {withPlan.plan.billingMonths === 1 ? "month" : `${withPlan.plan.billingMonths} months`}</span>
                </span>
              </div>
              <div className="mt-1 text-[12.5px] font-semibold text-[#9FB8D0]">
                First plan visit and bill: {p.monthNames[withPlan.plan.billingMonths]}
              </div>
              <ul className="mt-3 space-y-1 border-t border-white/10 pt-3 text-[12.5px] font-semibold text-[#CDDDEE]">
                {withPlan.plan.visits.map((v) => (
                  <li key={v.month} className="flex gap-2">
                    <span className="w-[120px] shrink-0 font-extrabold text-white">{p.monthNames[v.month]}</span>
                    <span>{v.items.join(", ")}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="mt-3 text-[13px] font-bold text-warn">Tick at least one service to build your membership, or choose “No thanks, just today”.</p>
          )}
        </div>
      )}

          </>
        )}

        {step === "review" && (
          <div className={card} id="accept">
            <div className="text-[11px] font-extrabold tracking-[1px] text-muted uppercase">Last step</div>
            <h1 className="mt-0.5 font-display text-[24px] leading-tight font-extrabold">Here&apos;s what you&apos;re getting</h1>
            <ul className="mt-3 divide-y divide-line-soft rounded-xl border border-line-soft text-[13.5px]" data-testid="review-summary">
              <li className="flex items-start justify-between gap-3 px-3 py-2.5">
                <span>
                  <span className="block font-extrabold text-ink">Today&apos;s service</span>
                  <span className="block text-[12.5px] font-semibold text-muted">{shown.lines.map((l) => l.name).join(", ")}</span>
                </span>
                <button type="button" onClick={() => go(0)} className="shrink-0 text-[12.5px] font-extrabold text-blue">
                  View
                </button>
              </li>
              {extras.length > 0 && (
                <li className="flex items-start justify-between gap-3 px-3 py-2.5">
                  <span>
                    <span className="block font-extrabold text-ink">Extras</span>
                    <span className="block text-[12.5px] font-semibold text-muted">
                      {extrasAdded.length ? `Added: ${extrasAdded.map((l) => l.name).join(", ")}` : "None added"}
                    </span>
                  </span>
                  <button type="button" onClick={() => go(0)} className="shrink-0 text-[12.5px] font-extrabold text-blue">
                    Change
                  </button>
                </li>
              )}
              {offers.length > 0 && (
                <li className="flex items-start justify-between gap-3 px-3 py-2.5">
                  <span>
                    <span className="block font-extrabold text-ink">Package</span>
                    <span className="block text-[12.5px] font-semibold text-muted">
                      {pickedOffer ? `${pickedOffer.package.name}, ${pickedOffer.package.discountPct}% off its services (one-time)` : "None, services only"}
                    </span>
                  </span>
                  <button type="button" onClick={() => go(steps.findIndex((x) => x.id === "packages"))} className="shrink-0 text-[12.5px] font-extrabold text-blue">
                    Change
                  </button>
                </li>
              )}
              {p.planOffered && (
                <li className="flex items-start justify-between gap-3 px-3 py-2.5">
                  <span>
                    <span className="block font-extrabold text-ink">Membership</span>
                    <span className="block text-[12.5px] font-semibold text-muted">
                      {shown.plan
                        ? `${p.planName}: ${money(shown.plan.billingAmount)} every ${billingEvery(shown.plan.billingMonths)} (${chosen.length} service${chosen.length === 1 ? "" : "s"})`
                        : "Not joining, one-time only"}
                    </span>
                  </span>
                  <button type="button" onClick={() => go(steps.findIndex((x) => x.id === "membership"))} className="shrink-0 text-[12.5px] font-extrabold text-blue">
                    Change
                  </button>
                </li>
              )}
            </ul>
            <div className="mt-4 flex items-baseline justify-between gap-2">
              <span className="text-[14px] font-extrabold text-ink">Today you pay</span>
              <span className="font-display text-[30px] font-extrabold text-ink" data-testid="customer-today">
                {money(shown.today)}
              </span>
            </div>
        {(
          <dl className="mt-2 space-y-0.5 text-[13px] font-semibold" data-testid="customer-breakdown">
            <div className="flex justify-between text-ink-2">
              <dt>Standard price</dt>
              <dd className="tabular-nums">{money(shown.subtotal)}</dd>
            </div>
            {shown.packageDiscount > 0 && (
              <div className="flex justify-between font-bold text-good">
                <dt>{pickedOffer!.package.name} package ({pickedOffer!.package.discountPct}% off its services)</dt>
                <dd className="tabular-nums">−{money(shown.packageDiscount)}</dd>
              </div>
            )}
            {shown.planDiscount > 0 && (
              <div className="flex justify-between font-bold text-good">
                <dt>Joining {p.planName} ({shown.discountPct}% off)</dt>
                <dd className="tabular-nums">−{money(shown.planDiscount)}</dd>
              </div>
            )}
            {shown.packageDiscount > 0 && shown.plan && (
              <p className="pt-1 text-[11.5px] text-muted">Discounts don&apos;t add up: each service gets the bigger one.</p>
            )}
          </dl>
        )}

        {canAct && !declining && (
          <div className="mt-4 space-y-3 border-t border-line-soft pt-4">
            <label className="block">
              <span className="mb-1 block text-[12.5px] font-extrabold text-ink-2">Type your full name to accept</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                className="w-full rounded-[10px] border border-line-field px-3 py-2.5 text-[14px] font-semibold"
              />
            </label>
            {p.termsText && (
              <div>
                <span className="mb-1 block text-[12.5px] font-extrabold text-ink-2">Terms &amp; conditions</span>
                <div
                  tabIndex={0}
                  aria-label="Terms and conditions"
                  className="max-h-44 overflow-y-auto rounded-[10px] border border-line-field bg-surface-soft px-3 py-2.5 text-[12.5px] leading-relaxed font-medium whitespace-pre-line text-ink-2"
                  data-testid="terms"
                >
                  {p.termsText}
                </div>
              </div>
            )}
            <label className="flex cursor-pointer items-start gap-2.5 rounded-[10px] bg-surface-soft px-3 py-2.5 text-[12.5px] font-semibold text-ink-2">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-brand" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
              <span>
                I accept this estimate
                {pickedOffer ? ` with the ${pickedOffer.package.name} package` : ""}
                {shown.plan
                  ? ` and join ${p.planName}: ${money(shown.plan.billingAmount)} billed every ${shown.plan.billingMonths === 1 ? "month" : `${shown.plan.billingMonths} months`}`
                  : ""}
                {p.termsText ? ", and I agree to the terms & conditions above" : ""}.
              </span>
            </label>
            <SignaturePad onChange={setSignature} />
            {error && (
              <div role="alert" className="rounded-[10px] bg-bad-tint px-3 py-2.5 text-[13px] font-bold text-bad">
                {error}
              </div>
            )}
            <button
              type="button"
              onClick={accept}
              disabled={locked || pending || name.trim().length < 2 || !agree || !signature || (p.planOffered && mode === "plan" && !planActive)}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-brand-hi to-brand py-3 text-[15px] font-extrabold text-white shadow-[var(--shadow-brand)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check size={18} aria-hidden /> {pending ? "Accepting…" : planActive ? `Confirm & join ${p.planName}` : pickedOffer ? `Confirm with ${pickedOffer.package.name}` : "Confirm & accept"}
            </button>
            {!locked && !pending && (!agree || !signature || name.trim().length < 2) && (
              <p className="text-center text-[12px] font-semibold text-muted">
                {name.trim().length < 2 ? "Type your name, " : ""}
                {!agree ? "tick the box" : ""}
                {!agree && !signature ? " and " : ""}
                {!signature ? "sign above" : ""} to continue.
              </p>
            )}
            {locked && (
              <p className="text-center text-[12px] font-bold text-warn">Preview — accepting and declining are turned off.</p>
            )}
            <button type="button" disabled={locked} onClick={() => setDeclining(true)} className="w-full cursor-pointer text-[12.5px] font-bold text-muted underline hover:text-ink disabled:cursor-not-allowed disabled:no-underline disabled:opacity-50">
              No thanks, decline this estimate
            </button>
          </div>
        )}

        {canAct && declining && (
          <div className="mt-4 space-y-3 border-t border-line-soft pt-4">
            <label className="block">
              <span className="mb-1 block text-[12.5px] font-extrabold text-ink-2">Mind telling us why? (optional)</span>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} className="w-full rounded-[10px] border border-line-field px-3 py-2 text-[13.5px] font-semibold" />
            </label>
            {error && <div role="alert" className="rounded-[10px] bg-bad-tint px-3 py-2.5 text-[13px] font-bold text-bad">{error}</div>}
            <div className="flex gap-2">
              <button type="button" onClick={() => setDeclining(false)} className="flex-1 cursor-pointer rounded-xl border border-line-field py-2.5 text-[13.5px] font-extrabold text-ink hover:bg-hover">
                Back
              </button>
              <button type="button" onClick={decline} disabled={pending} className="flex-1 cursor-pointer rounded-xl bg-ink py-2.5 text-[13.5px] font-extrabold text-white disabled:opacity-50">
                {pending ? "Sending…" : "Decline estimate"}
              </button>
            </div>
          </div>
        )}
          </div>
        )}

        <CustomerHelp />
        {/* Back / Next, with the running total — stays at the bottom of the screen while scrolling */}
        {step !== "review" && (
          <div className="sticky bottom-0 z-20 -mx-1 rounded-t-2xl border-t border-line bg-surface/95 px-4 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(16,42,67,0.08)] backdrop-blur">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0" aria-live="polite" aria-atomic="true">
                <div className="text-[11px] font-extrabold tracking-[0.6px] text-muted uppercase">Today</div>
                {/* keyed on the amount, so every change replays a short "pop" (motion-safe only) */}
                <div
                  key={shown.today}
                  className="origin-left font-display text-[22px] leading-none font-extrabold text-ink tabular-nums motion-safe:animate-price-pop"
                  data-testid="bar-today"
                >
                  {money(shown.today)}
                </div>
                {shown.plan ? (
                  <div className="truncate text-[11.5px] font-bold text-muted">
                    then {money(shown.plan.billingAmount)} every {billingEvery(shown.plan.billingMonths)}
                  </div>
                ) : (
                  <QuoteDelta now={shown.today} quoted={quoted} saved={shown.packageDiscount} />
                )}
              </div>
              <div className="flex shrink-0 gap-2">
                {stepIx > 0 && (
                  <button type="button" onClick={() => go(stepIx - 1)} className="min-h-12 cursor-pointer rounded-xl border border-line-field px-4 text-[14px] font-extrabold text-ink hover:bg-hover">
                    Back
                  </button>
                )}
                <button
                  type="button"
                  disabled={membershipIncomplete || unanswered}
                  onClick={() => go(stepIx + 1)}
                  className="min-h-12 cursor-pointer rounded-xl bg-gradient-to-b from-brand-hi to-brand px-5 text-[14.5px] font-extrabold text-white shadow-[var(--shadow-brand)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {unanswered ? "Choose an option" : <>Next: {steps[stepIx + 1]?.id === "review" ? "Review & sign" : steps[stepIx + 1]?.label} →</>}
                </button>
              </div>
            </div>
            {membershipIncomplete && <p className="mt-1.5 text-[12px] font-bold text-warn">Tick at least one service for your membership, or choose “No thanks, just today”.</p>}
          </div>
        )}
        {step === "review" && (
          <button type="button" onClick={() => go(stepIx - 1)} className="self-start text-[13px] font-extrabold text-blue hover:text-brand">
            ← Back
          </button>
        )}
      </div>
      {viewing !== null && viewing >= 0 && <PhotoViewer photos={flat} index={viewing} setIndex={setViewing} />}
    </div>
  );
}

/** Under the running total: how it compares with the quote, so every choice shows what it did. */
function QuoteDelta({ now, quoted, saved }: { now: number; quoted: number; saved: number }) {
  const diff = cents(now - quoted);
  if (saved > 0) return <div className="truncate text-[11.5px] font-extrabold text-good">You save {money(saved)}</div>;
  if (diff > 0) return <div className="truncate text-[11.5px] font-bold text-muted">+{money(diff)} added to your quote</div>;
  if (diff < 0) return <div className="truncate text-[11.5px] font-extrabold text-good">{money(-diff)} under your quote</div>;
  return <div className="truncate text-[11.5px] font-bold text-muted">Your quoted price</div>;
}

/** A row of small photos under a service; tap one to see it full size. */
function Thumbs({
  photos,
  label,
  onOpen,
  showLabel = false,
}: {
  photos: Props["photos"];
  label: string;
  onOpen: (id: string) => void;
  showLabel?: boolean;
}) {
  return (
    <div className="mt-2">
      {showLabel && <div className="mb-1 text-[12px] font-bold text-muted">{label}</div>}
      <div className="grid grid-cols-4 gap-1.5 @md:grid-cols-6">
        {photos.map((ph) => (
          <button
            key={ph.id}
            type="button"
            onClick={() => onOpen(ph.id)}
            className="aspect-square cursor-pointer overflow-hidden rounded-lg border border-line-soft bg-field"
            aria-label={`See ${label.toLowerCase()} photo full size`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={ph.thumb} alt={`${label}${ph.caption ? ` — ${ph.caption}` : ""}`} loading="lazy" className="size-full object-cover" />
          </button>
        ))}
      </div>
    </div>
  );
}

type Priced = { offer: PackageOffer; t: ReturnType<typeof totals> };

/**
 * The packages, recommended one first and featured, each priced as the customer's total would be
 * if they picked it, and compared with their quote. "Keep my quoted price" is always a real choice.
 */
function PackageChooser({
  label,
  lines,
  quote,
  priced,
  pick,
  setPick,
  disabled,
}: {
  label: string;
  lines: EstimateLine[];
  quote: number;
  priced: Priced[];
  pick: string | null;
  setPick: (id: string) => void;
  disabled: boolean;
}) {
  const onEstimate = new Set(lines.map((l) => l.serviceId).filter(Boolean));
  // Featured: Nick's recommendation; if he didn't make one, the package that saves the most (a fact, not a claim).
  const recommended = priced.find((x) => x.offer.recommended);
  const biggest = [...priced].sort((a, b) => b.t.packageDiscount - a.t.packageDiscount)[0];
  const featured = recommended ?? (biggest && biggest.t.packageDiscount > 0 ? biggest : undefined);
  const ordered = featured ? [featured, ...priced.filter((x) => x !== featured)] : priced;
  return (
    <section aria-labelledby="choose-package" data-testid="package-chooser">
      <h2 id="choose-package" className="mb-2 text-[15px] font-extrabold text-ink">
        Pick a package, or keep your quoted price
      </h2>
      <div className="grid gap-3 @3xl:grid-cols-2" role="radiogroup" aria-label={label}>
        {ordered.map(({ offer, t }) => {
          const diff = cents(t.today - quote);
          const added = offer.items.filter((i) => i.serviceId && !onEstimate.has(i.serviceId));
          return (
            <OptionCard
              key={offer.package.id}
              active={pick === offer.package.id}
              disabled={disabled}
              onClick={() => setPick(offer.package.id)}
              featured={featured?.offer === offer}
              ribbon={featured?.offer === offer ? (recommended ? "Recommended for your home" : "Biggest savings") : undefined}
              title={offer.package.name}
              tagline={offer.package.tagline}
              price={money(t.today)}
              priceNote={diff > 0 ? `Only ${money(diff)} more than your quote` : diff < 0 ? `instead of ${money(quote)}` : "Same as your quote"}
              save={t.packageDiscount > 0 ? `You save ${money(t.packageDiscount)}` : undefined}
              cta={`Choose ${offer.package.name}`}
            >
              {added.length > 0 && (
                <p className="mt-2 text-[12.5px] font-extrabold text-blue">
                  Adds {added.map((i) => i.name).join(" + ")}
                </p>
              )}
              <ul className="mt-2.5 space-y-1 border-t border-line-soft pt-2.5 text-[12.5px] font-semibold text-ink-2">
                {offer.items.map((i) => {
                  const full = lineTotal(i);
                  return (
                    <li key={`${i.serviceId}-${i.name}`} className="flex justify-between gap-2">
                      <span className="flex min-w-0 items-start gap-1.5">
                        <Check size={14} strokeWidth={3} className="mt-0.5 shrink-0 text-good" aria-hidden />
                        {i.name}
                      </span>
                      <span className="shrink-0 whitespace-nowrap tabular-nums">
                        <span className="mr-1 text-faint line-through">{money(full)}</span>
                        {money(cents(full - cents((full * offer.package.discountPct) / 100)))}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {offer.package.features.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-[12.5px] font-semibold text-ink-2">
                  {offer.package.features.map((f) => (
                    <li key={f} className="flex items-start gap-1.5">
                      <Sparkles size={13} className="mt-0.5 shrink-0 text-brand" aria-hidden />
                      {f}
                    </li>
                  ))}
                </ul>
              )}
            </OptionCard>
          );
        })}
        <KeepCard active={pick === "none"} disabled={disabled} onClick={() => setPick("none")} title="Keep my quoted price" price={money(quote)} sub="Just the services on your estimate." />
      </div>
    </section>
  );
}

/** An upgrade the customer can choose. The featured one (recommended) is the loud thing on the screen. */
function OptionCard({
  active,
  disabled,
  onClick,
  featured,
  ribbon,
  title,
  tagline,
  price,
  priceNote,
  save,
  cta,
  children,
}: {
  active: boolean;
  disabled: boolean;
  onClick: () => void;
  featured?: boolean;
  ribbon?: string;
  title: string;
  tagline?: string;
  price: string;
  priceNote: string;
  save?: string;
  cta: string;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={onClick}
      className={`relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border-2 bg-surface text-left transition-[border-color,box-shadow] disabled:cursor-default ${
        active
          ? "border-brand shadow-[0_0_0_4px_var(--color-brand-tint),var(--shadow-card)]"
          : featured
            ? "border-brand/60 shadow-[var(--shadow-card)] hover:border-brand"
            : "border-line hover:border-line-field"
      }`}
    >
      {ribbon && (
        <span className="flex items-center gap-1.5 bg-gradient-to-r from-brand to-brand-hi px-4 py-1.5 text-[11.5px] font-extrabold tracking-[0.6px] text-white uppercase">
          <Sparkles size={13} aria-hidden /> {ribbon}
        </span>
      )}
      <span className="block p-4">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block text-[17px] font-extrabold text-ink">{title}</span>
            {tagline && <span className="block text-[12.5px] font-semibold text-muted">{tagline}</span>}
          </span>
          {save && <span className="shrink-0 rounded-full bg-good px-2.5 py-1 text-[11.5px] font-extrabold text-white">{save}</span>}
        </span>
        <span className="mt-2 block font-display text-[30px] leading-none font-extrabold text-ink tabular-nums">{price}</span>
        <span className="mt-1 block text-[12.5px] font-bold text-ink-2">{priceNote}</span>
        {children}
        <span
          aria-hidden
          className={`mt-3.5 flex min-h-11 items-center justify-center gap-1.5 rounded-lg text-[14px] font-extrabold ${
            active ? "bg-brand text-white" : featured ? "bg-gradient-to-b from-brand-hi to-brand text-white shadow-[var(--shadow-brand)]" : "border-2 border-line-field text-ink"
          }`}
        >
          {active ? (
            <>
              <Check size={16} strokeWidth={3} /> Selected
            </>
          ) : (
            cta
          )}
        </span>
      </span>
    </button>
  );
}

/** Saying no to the upgrade: quiet, but a full, equal choice with its price. */
function KeepCard({ active, disabled, onClick, title, price, sub }: { active: boolean; disabled: boolean; onClick: () => void; title: string; price: string; sub: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={onClick}
      data-testid="keep-quote"
      className={`flex cursor-pointer items-center gap-3 rounded-2xl border-2 bg-surface px-4 py-3.5 text-left transition-[border-color,box-shadow] disabled:cursor-default ${
        active ? "border-ink shadow-[0_0_0_4px_var(--color-hover)]" : "border-dashed border-line-field hover:border-ink/40"
      }`}
    >
      <span aria-hidden className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${active ? "border-ink bg-ink" : "border-line-field"}`}>
        {active && <span className="size-2 rounded-full bg-white" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14.5px] font-extrabold text-ink">{title}</span>
        <span className="block text-[12.5px] font-semibold text-muted">{sub}</span>
      </span>
      <span className="font-display text-[19px] font-extrabold whitespace-nowrap text-ink tabular-nums">{price}</span>
    </button>
  );
}

/** Full-size photos, one at a time, with next/previous (arrow keys work too). */
function PhotoViewer({ photos, index, setIndex }: { photos: Props["photos"]; index: number; setIndex: (i: number | null) => void }) {
  const cur = photos[index];
  const n = photos.length;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIndex(null);
      if (e.key === "ArrowRight") setIndex((index + 1) % n);
      if (e.key === "ArrowLeft") setIndex((index - 1 + n) % n);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, n, setIndex]);
  if (!cur) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${AREA_LABEL[cur.area]} photo`}
      className="fixed inset-0 z-50 flex flex-col bg-black/95 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
      onClick={() => setIndex(null)}
    >
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <span className="text-[14px] font-extrabold">
          {AREA_LABEL[cur.area]} <span className="font-semibold text-white/60">{index + 1} of {n}</span>
        </span>
        <button type="button" aria-label="Close" className="flex size-10 cursor-pointer items-center justify-center rounded-full bg-white/15" onClick={() => setIndex(null)}>
          <X size={20} aria-hidden />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2" onClick={(e) => e.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={cur.full} alt={AREA_LABEL[cur.area]} className="max-h-full max-w-full rounded-lg object-contain" />
        {n > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous photo"
              onClick={() => setIndex((index - 1 + n) % n)}
              className="absolute left-2 flex size-11 cursor-pointer items-center justify-center rounded-full bg-black/50 text-white"
            >
              <ChevronLeft size={22} aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Next photo"
              onClick={() => setIndex((index + 1) % n)}
              className="absolute right-2 flex size-11 cursor-pointer items-center justify-center rounded-full bg-black/50 text-white"
            >
              <ChevronRight size={22} aria-hidden />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
