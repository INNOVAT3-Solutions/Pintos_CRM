import type { EstimateDoc } from "@/lib/estimates/document";
import { addMonths, cents, describeLine, extraLines, frequencyLabel, lineTotal, requiredLines, totals, usableOffers } from "@/lib/estimates/pricing";
import { fmtDate, money } from "@/lib/format";
import { byArea } from "@/lib/photos/areas";

/**
 * The estimate as a document — what the customer receives as a PDF. Laid out
 * for US Letter; the browser's "Save as PDF" produces the file. Server-rendered,
 * no interactivity, so the preview and the customer's copy are identical.
 */
/**
 * Photo rows: an area with one photo shares a row with the next single-photo areas
 * (roof | windows | patio), and an area with several photos gets a row of its own.
 */
function photoRows<T>(groups: { area: string; label: string; photos: T[] }[], perRow = 3) {
  const rows: ({ kind: "singles"; items: { area: string; label: string; photo: T }[] } | { kind: "area"; area: string; label: string; photos: T[] })[] = [];
  let singles: { area: string; label: string; photo: T }[] = [];
  const flush = () => {
    for (let i = 0; i < singles.length; i += perRow) rows.push({ kind: "singles", items: singles.slice(i, i + perRow) });
    singles = [];
  };
  for (const g of groups) {
    if (g.photos.length === 1) singles.push({ area: g.area, label: g.label, photo: g.photos[0] });
    else {
      flush();
      rows.push({ kind: "area", area: g.area, label: g.label, photos: g.photos });
    }
  }
  flush();
  return rows;
}

const NAVY = "#0A1B2E";
const ORANGE = "#F26F1F";

export function EstimateDocument({ doc }: { doc: EstimateDoc }) {
  const { est, business, customer } = doc;
  const preselected = est.planOffered ? est.planItems.filter((i) => !i.optional) : [];
  const optional = est.planOffered ? est.planItems.filter((i) => i.optional) : [];
  const oneTime = totals(est.lines, null, est.terms);
  const withPlan = preselected.length ? totals(est.lines, preselected, est.terms) : null;
  const accepted = est.status === "accepted" ? est.choice : null;
  const monthName = (m: number) =>
    new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "America/New_York" }).format(addMonths(doc.issued, m));

  return (
    <article className="estimate-doc mx-auto w-full max-w-[8.5in] bg-white px-[0.6in] py-[0.55in] text-[11pt] leading-snug text-[#14283C] shadow-[0_10px_40px_rgba(16,42,67,0.12)] print:max-w-none print:p-0 print:shadow-none">
      {/* Letterhead */}
      <header className="flex items-start justify-between gap-6 border-b-2 border-[#F26F1F] pb-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- must render identically in print */}
        <img src="/logo.png" alt={business.name} className="h-auto w-[150px]" />
        <div className="text-right text-[9.5pt] leading-relaxed text-[#3D5570]">
          <div className="text-[12pt] font-extrabold text-[#14283C]">{business.name}</div>
          {business.address && <div>{business.address}</div>}
          {business.phone && <div>{business.phone}</div>}
          {business.email && <div>{business.email}</div>}
          {business.website && <div>{business.website}</div>}
        </div>
      </header>

      {/* Title block */}
      <section className="mt-5 flex flex-wrap items-start justify-between gap-6">
        <div>
          <h1 className="font-display text-[24pt] leading-none font-extrabold tracking-tight">ESTIMATE</h1>
          <div className="mt-1 text-[10pt] font-bold text-[#5A6E84]">#{est.number}</div>
          {est.status === "draft" && (
            <div className="mt-2 inline-block rounded border border-[#B7791F] px-2 py-0.5 text-[8.5pt] font-extrabold tracking-wider text-[#B7791F]">
              DRAFT — NOT YET SENT
            </div>
          )}
          {accepted && (
            <div className="mt-2 inline-block rounded border border-[#1F8A5B] px-2 py-0.5 text-[8.5pt] font-extrabold tracking-wider text-[#1F8A5B]">
              ACCEPTED {est.decidedAt ? fmtDate(est.decidedAt).toUpperCase() : ""}
            </div>
          )}
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 text-[10pt]">
          <dt className="font-bold text-[#7A8FA6]">Date</dt>
          <dd className="text-right font-bold">{fmtDate(doc.issued)}</dd>
          <dt className="font-bold text-[#7A8FA6]">Prepared by</dt>
          <dd className="text-right font-bold">{est.createdByName}</dd>
        </dl>
      </section>

      <section className="mt-5 grid grid-cols-2 gap-6 text-[10pt]">
        <div>
          <div className="mb-1 text-[8.5pt] font-extrabold tracking-[0.12em] text-[#7A8FA6] uppercase">Prepared for</div>
          <div className="text-[11pt] font-extrabold">{customer.name}</div>
          {customer.mailing && <div className="text-[#3D5570]">{customer.mailing}</div>}
          {customer.phone && <div className="text-[#3D5570]">{customer.phone}</div>}
          {customer.email && <div className="text-[#3D5570]">{customer.email}</div>}
        </div>
        <div>
          <div className="mb-1 text-[8.5pt] font-extrabold tracking-[0.12em] text-[#7A8FA6] uppercase">Service address</div>
          <div className="font-bold">{doc.serviceAddress ?? "—"}</div>
        </div>
      </section>

      {/* Line items */}
      <table className="mt-6 w-full border-collapse text-[10pt]">
        <thead>
          <tr className="border-b-2 border-[#14283C] text-left text-[8.5pt] font-extrabold tracking-[0.08em] uppercase">
            <th className="py-1.5 pr-3">Service</th>
            <th className="py-1.5 pr-3">Details</th>
            <th className="py-1.5 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {requiredLines(est.lines).map((l, i) => (
            <tr key={i} className="border-b border-[#E4EAF2] align-top break-inside-avoid">
              <td className="py-2 pr-3 font-extrabold">{l.name}</td>
              <td className="py-2 pr-3 text-[#3D5570]">
                {describeLine(l)}
                {l.minPrice > 0 && lineTotal(l) === l.minPrice && ` (minimum ${money(l.minPrice)})`}
                {l.description && <div className="text-[9pt]">{l.description}</div>}
              </td>
              <td className="py-2 text-right font-bold whitespace-nowrap">{money(lineTotal(l))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex justify-end">
        <dl className="grid w-[260px] grid-cols-[1fr_auto] gap-y-1 text-[10.5pt]">
          <dt className="font-bold text-[#5A6E84]">Subtotal</dt>
          <dd className="text-right font-bold">{money(oneTime.subtotal)}</dd>
          <dt className="border-t-2 border-[#14283C] pt-1 font-extrabold">{withPlan ? "Total (one-time)" : "Total"}</dt>
          <dd className="border-t-2 border-[#14283C] pt-1 text-right text-[13pt] font-extrabold">{money(oneTime.today)}</dd>
          {withPlan?.plan && !accepted && (
            <>
              <dt className="mt-1.5 rounded-l-md bg-[#FFF1E6] py-1 pl-2 font-extrabold text-[#C2510A]">With {doc.planName}, today</dt>
              <dd className="mt-1.5 rounded-r-md bg-[#FFF1E6] py-1 pr-2 text-right font-extrabold text-[#C2510A]">{money(withPlan.today)}</dd>
              <dt className="pl-2 text-[9pt] font-bold text-[#5A6E84]">
                then every {withPlan.plan.billingMonths === 1 ? "month" : `${withPlan.plan.billingMonths} months`}
              </dt>
              <dd className="pr-2 text-right text-[9pt] font-bold text-[#5A6E84]">{money(withPlan.plan.billingAmount)}</dd>
            </>
          )}
        </dl>
      </div>
      {extraLines(est.lines).length > 0 && !accepted && (
        <div className="mt-5 break-inside-avoid">
          <div className="text-[8.5pt] font-extrabold tracking-[0.08em] text-[#5A6E84] uppercase">Optional extras · not included above</div>
          <table className="mt-1 w-full border-collapse text-[10pt]">
            <tbody>
              {extraLines(est.lines).map((l, i) => (
                <tr key={i} className="border-b border-[#E4EAF2] align-top">
                  <td className="py-1.5 pr-3 font-extrabold">{l.name}</td>
                  <td className="py-1.5 pr-3 text-[#3D5570]">
                    {describeLine(l)}
                    {l.description && <div className="text-[9pt]">{l.description}</div>}
                  </td>
                  <td className="py-1.5 text-right font-bold whitespace-nowrap">+{money(lineTotal(l))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Packages: one-time bundles side by side (before they've picked) */}
      {est.status !== "accepted" && usableOffers(est.packageOffers).length > 0 && (
        <section className="mt-7 break-inside-avoid">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-display text-[15pt] font-extrabold tracking-tight">{doc.packagesLabel}</h2>
            <span className="text-[9pt] font-bold text-[#5A6E84]">One-time bundles · pick one when you accept online</span>
          </div>
          <div className={`mt-3 grid gap-3 ${usableOffers(est.packageOffers).length >= 3 ? "grid-cols-3" : usableOffers(est.packageOffers).length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
            {usableOffers(est.packageOffers).map((o) => {
              const t = totals(est.lines, null, est.terms, { name: o.package.name, discountPct: o.package.discountPct, items: o.items });
              const onEstimate = new Set(requiredLines(est.lines).map((l) => l.serviceId).filter(Boolean));
              const save = t.packageDiscount || cents(t.subtotal - t.today);
              const star = !!o.recommended;
              return (
                <div
                  key={o.package.id}
                  className={`flex flex-col overflow-hidden rounded-xl border-2 ${star ? "border-[#F26F1F]" : "border-[#D8E1EA]"}`}
                >
                  <div className="px-3 pt-2.5 pb-2" style={{ background: star ? ORANGE : NAVY, color: "#fff" }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5pt] font-extrabold">{o.package.name}</span>
                      <span className="rounded-full bg-white/20 px-2 py-0.5 text-[8pt] font-extrabold">{o.package.discountPct}% off</span>
                    </div>
                    {star && <div className="text-[7.5pt] font-extrabold tracking-[0.14em] uppercase">★ Recommended</div>}
                  </div>
                  <div className="flex flex-1 flex-col px-3 py-2.5">
                    <div className="text-[8pt] font-extrabold tracking-[0.1em] text-[#7A8FA6] uppercase">Today</div>
                    <div className="flex items-baseline gap-2">
                      <span className="font-display text-[19pt] leading-none font-extrabold">{money(t.today)}</span>
                      {t.subtotal > t.today && <span className="text-[9pt] text-[#7A8FA6] line-through">{money(t.subtotal)}</span>}
                    </div>
                    {save > 0 && (
                      <div className="mt-1.5 inline-block self-start rounded-md bg-[#E6F5EE] px-2 py-0.5 text-[9pt] font-extrabold text-[#1F8A5B]">
                        You save {money(save)}
                      </div>
                    )}
                    <div className="mt-2.5 text-[8pt] font-extrabold tracking-[0.1em] text-[#7A8FA6] uppercase">What&apos;s included</div>
                    <ul className="mt-1 space-y-1 text-[9pt]">
                      {o.items.map((it, k) => {
                        const full = lineTotal(it);
                        const off = cents(full - cents((full * o.package.discountPct) / 100));
                        return (
                          <li key={k} className="flex items-start justify-between gap-2">
                            <span className="flex gap-1.5">
                              <span className="font-extrabold" style={{ color: ORANGE }}>✓</span>
                              <span>
                                {it.name}
                                {it.serviceId && !onEstimate.has(it.serviceId) && <span className="ml-1 text-[7.5pt] font-extrabold text-[#1B6FAE]">ADDED</span>}
                              </span>
                            </span>
                            <span className="text-right whitespace-nowrap">
                              <span className="text-[7.5pt] text-[#7A8FA6] line-through">{money(full)}</span> <span className="font-bold">{money(off)}</span>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    {o.package.features.length > 0 && (
                      <ul className="mt-2 space-y-0.5 border-t border-[#E4EAF2] pt-1.5 text-[8.5pt] text-[#3D5570]">
                        {o.package.features.map((f, k) => (
                          <li key={k}>• {f}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-[8.5pt] text-[#5A6E84]">
            A package takes its discount off its services today; services it includes that aren&apos;t listed above are added. Or go with just the services above.
          </p>
        </section>
      )}

      {/* Membership: the recurring offer, branded */}
      {est.planOffered && (withPlan?.plan || optional.length > 0) && (
        <section className="mt-7 overflow-hidden rounded-xl break-inside-avoid" style={{ border: `2px solid ${NAVY}` }}>
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" style={{ background: NAVY, color: "#fff" }}>
            <div>
              <div className="text-[8pt] font-extrabold tracking-[0.16em] uppercase" style={{ color: ORANGE }}>
                Optional membership
              </div>
              <h2 className="font-display text-[16pt] leading-tight font-extrabold">{doc.planName}</h2>
              <div className="text-[9pt] text-[#B9CCE0]">Your property cleaned on a schedule, all year, without having to call.</div>
            </div>
            {withPlan?.plan && (
              <div className="text-right">
                <div className="font-display text-[20pt] leading-none font-extrabold">{money(withPlan.plan.billingAmount)}</div>
                <div className="text-[9pt] text-[#B9CCE0]">every {withPlan.plan.billingMonths === 1 ? "month" : `${withPlan.plan.billingMonths} months`}</div>
              </div>
            )}
          </div>
          <div className="h-1" style={{ background: `linear-gradient(90deg, #FFB01F, ${ORANGE}, #FF8A1F)` }} />
          <div className="px-4 py-3">
            {withPlan?.plan ? (
              <>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-[#FFF1E6] px-2 py-2">
                    <div className="text-[8pt] font-extrabold tracking-[0.08em] text-[#C2510A] uppercase">Members save</div>
                    <div className="font-display text-[15pt] font-extrabold text-[#C2510A]">{withPlan.discountPct}%</div>
                    <div className="text-[8pt] text-[#7A8FA6]">on today&apos;s service</div>
                  </div>
                  <div className="rounded-lg bg-[#F5F8FB] px-2 py-2">
                    <div className="text-[8pt] font-extrabold tracking-[0.08em] text-[#7A8FA6] uppercase">Today as a member</div>
                    <div className="font-display text-[15pt] font-extrabold">{money(withPlan.today)}</div>
                    <div className="text-[8pt] text-[#7A8FA6]">instead of {money(withPlan.subtotal)}</div>
                  </div>
                  <div className="rounded-lg bg-[#F5F8FB] px-2 py-2">
                    <div className="text-[8pt] font-extrabold tracking-[0.08em] text-[#7A8FA6] uppercase">Visits a year</div>
                    <div className="font-display text-[15pt] font-extrabold">{withPlan.plan.visits.length}</div>
                    <div className="text-[8pt] text-[#7A8FA6]">scheduled for you</div>
                  </div>
                </div>
                <table className="mt-3 w-full border-collapse text-[9.5pt]">
                  <thead>
                    <tr className="border-b border-[#14283C] text-left text-[8pt] font-extrabold tracking-[0.08em] uppercase">
                      <th className="py-1 pr-3">Included in the membership</th>
                      <th className="py-1 pr-3">How often</th>
                      <th className="py-1 pr-3 text-right">Standard</th>
                      <th className="py-1 text-right">Member, per visit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preselected.map((p, i) => (
                      <tr key={i} className="border-b border-[#E4EAF2]">
                        <td className="py-1 pr-3 font-bold">
                          <span className="mr-1 font-extrabold" style={{ color: ORANGE }}>✓</span>
                          {p.name}
                        </td>
                        <td className="py-1 pr-3">{frequencyLabel(p.frequency)}</td>
                        <td className="py-1 pr-3 text-right text-[#7A8FA6] line-through">{money(p.fullPrice)}</td>
                        <td className="py-1 text-right font-extrabold">{money(p.perVisit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-3 text-[8pt] font-extrabold tracking-[0.1em] text-[#7A8FA6] uppercase">Your first year</div>
                <ol className="mt-1 flex flex-wrap gap-1.5 text-[8.5pt]">
                  {withPlan.plan.visits.map((v, k) => (
                    <li key={k} className="rounded-md border border-[#D8E1EA] px-2 py-1">
                      <span className="font-extrabold">{monthName(v.month)}</span>
                      <span className="text-[#5A6E84]"> · {v.items.join(", ")}</span>
                    </li>
                  ))}
                </ol>
              </>
            ) : null}
            {optional.length > 0 && (
              <div className="mt-2 text-[9pt] text-[#3D5570]">
                <span className="font-extrabold text-[#14283C]">Optional add-ons: </span>
                {optional.map((o) => `${o.name} (${money(o.perVisit)} per visit)`).join(" · ")}
              </div>
            )}
            <p className="mt-2 text-[8.5pt] text-[#5A6E84]">
              Billed the same amount every {withPlan?.plan?.billingMonths ?? 3} months. Services and visit frequency can be adjusted when accepting online. If a
              package is picked too, discounts don&apos;t add up: each service gets the bigger one.
            </p>
          </div>
        </section>
      )}

      {accepted && (
        <section className="mt-5 rounded-lg bg-[#E6F5EE] p-3 text-[10pt] break-inside-avoid">
          <span className="font-extrabold">Accepted by {accepted.signedName}</span> — {money(accepted.todayTotal)} for today&apos;s service
          {accepted.packageName ? ` with the ${accepted.packageName} package` : ""}
          {accepted.joinedPlan ? `, enrolled in ${doc.planName} at ${money(accepted.billingAmount)} every ${accepted.billingMonths} months.` : " (one-time)."}
        </section>
      )}

      {est.notes && (
        <section className="mt-5 text-[10pt] break-inside-avoid">
          <div className="mb-1 text-[8.5pt] font-extrabold tracking-[0.12em] text-[#7A8FA6] uppercase">Notes</div>
          <p className="whitespace-pre-line text-[#3D5570]">{est.notes}</p>
        </section>
      )}

      {doc.photos.length > 0 && (
        <section className="mt-6 text-[10pt]">
          <div className="mb-2 text-[8.5pt] font-extrabold tracking-[0.12em] text-[#7A8FA6] uppercase">Areas we&apos;ll clean</div>
          {photoRows(byArea(doc.photos)).map((row, r) =>
            row.kind === "singles" ? (
              <div key={`s${r}`} className="mb-3 grid grid-cols-3 gap-2 break-inside-avoid">
                {row.items.map((it) => (
                  <figure key={it.area}>
                    <figcaption className="mb-1 font-extrabold">{it.label}</figcaption>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={it.photo.thumb} alt={it.label} className="aspect-[4/3] w-full rounded border border-[#D8E1EA] object-cover" />
                  </figure>
                ))}
              </div>
            ) : (
              <div key={row.area} className="mb-3 break-inside-avoid">
                <div className="mb-1 font-extrabold">
                  {row.label} <span className="text-[8.5pt] font-bold text-[#7A8FA6]">· {row.photos.length} photos</span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {row.photos.map((ph) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={ph.id} src={ph.thumb} alt={row.label} className="aspect-[4/3] w-full rounded border border-[#D8E1EA] object-cover" />
                  ))}
                </div>
              </div>
            ),
          )}
        </section>
      )}

      {/* How to accept */}
      <section className="mt-6 grid grid-cols-2 gap-8 text-[9.5pt] break-inside-avoid">
        <div>
          <div className="mb-1 text-[8.5pt] font-extrabold tracking-[0.12em] text-[#7A8FA6] uppercase">To accept</div>
          <p className="text-[#3D5570]">
            {doc.link ? (
              <>
                Accept online (and choose one-time or the plan) at:
                <br />
                <span className="font-bold break-all text-[#1B6FAE]">{doc.link}</span>
              </>
            ) : (
              "You'll receive a link to review and accept this estimate online."
            )}
          </p>
        </div>
        <div>
          {accepted?.signature ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- the customer's own signature */}
              <img src={accepted.signature} alt={`Signature of ${accepted.signedName}`} className="h-[64px] w-auto max-w-full object-contain" />
              <div className="border-t border-[#14283C] pt-1 text-[8.5pt] text-[#5A6E84]">
                {accepted.signedName}
                {est.decidedAt ? ` · signed ${fmtDate(est.decidedAt)}` : ""}
                {accepted.termsAcceptedAt ? " · agreed to the terms & conditions" : ""}
              </div>
            </>
          ) : (
            <div className="mt-8 border-t border-[#14283C] pt-1 text-[8.5pt] text-[#5A6E84]">Customer signature &amp; date</div>
          )}
        </div>
      </section>

      <footer className="mt-8 border-t border-[#E4EAF2] pt-2 text-center text-[8pt] text-[#7A8FA6]">
        Thank you for choosing {business.name}.
      </footer>
    </article>
  );
}
