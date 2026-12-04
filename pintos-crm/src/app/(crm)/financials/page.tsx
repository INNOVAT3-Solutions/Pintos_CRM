import Link from "next/link";
import { and, desc, gte, inArray, lte, ne } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { getFinancials } from "@/lib/financials/server";
import { getReport } from "@/lib/financials/report";
import { CATEGORY_LABEL } from "@/lib/financials/types";
import { fmtDate, money } from "@/lib/format";
import { Card, PageHeader, SectionLabel } from "@/components/ui";
import { ReportTabs } from "./report-tabs";
import { ExpenseForm, DeleteExpense } from "./expenses";
import { MonthlyChart } from "./monthly-chart";
import { PeriodPicker } from "./period-picker";
import { CostSettingsForm } from "./cost-settings";

export const metadata = { title: "Financials" };

const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");
const dash = (n: number) => (n ? money(n) : "—");
const gal = (n: number) => (n ? `${n.toLocaleString("en-US")} gal` : "");
const hm = (min: number | null) => (min == null ? "" : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`);
const dayLabel = (d: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));

export default async function FinancialsPage({ searchParams }: { searchParams: Promise<{ period?: string; from?: string; to?: string }> }) {
  const me = await requireUser();
  const sp = await searchParams;
  const db = await getDb();
  const [r, f] = await Promise.all([getReport(sp), getFinancials(6)]);

  const [periodExpenses, recentJobs] = await Promise.all([
    db
      .select()
      .from(schema.expenses)
      .where(and(gte(schema.expenses.date, r.from), lte(schema.expenses.date, r.to)))
      .orderBy(desc(schema.expenses.date), desc(schema.expenses.createdAt))
      .limit(2000), // a whole year (Year to date) must still be listed in full
    db
      .select({ id: schema.jobs.id, number: schema.jobs.number, title: schema.jobs.title, contactId: schema.jobs.contactId })
      .from(schema.jobs)
      .where(ne(schema.jobs.status, "cancelled"))
      .orderBy(desc(schema.jobs.createdAt))
      .limit(60),
  ]);
  const jobIds = [...new Set(periodExpenses.map((e) => e.jobId).filter((x): x is string => !!x))];
  const contactIds = [...new Set(recentJobs.map((j) => j.contactId))];
  const [expenseJobs, contacts] = await Promise.all([
    jobIds.length ? db.select({ id: schema.jobs.id, number: schema.jobs.number }).from(schema.jobs).where(inArray(schema.jobs.id, jobIds)) : Promise.resolve([]),
    contactIds.length
      ? db.select({ id: schema.ghlContacts.id, name: schema.ghlContacts.name }).from(schema.ghlContacts).where(inArray(schema.ghlContacts.id, contactIds))
      : Promise.resolve([]),
  ]);
  const jobNumber = new Map(expenseJobs.map((j) => [j.id, j.number]));
  const cname = new Map(contacts.map((c) => [c.id, c.name]));
  const jobOptions = recentJobs.map((j) => ({ id: j.id, label: `#${j.number} · ${cname.get(j.contactId) ?? "Customer"} · ${j.title}`.slice(0, 90) }));

  const t = r.totals;
  const costs = t.jobCosts + t.overhead;
  const fixedTotal = r.costs.fixed.reduce((s, x) => s + x.monthly, 0);
  const tiles = [
    // Work done and the money that came in, together; the number of finished jobs beside it.
    { label: "Work completed", value: money(t.revenue), hint: `${money(t.collected)} collected` },
    { label: "Jobs completed", value: String(t.jobsDone), hint: t.jobsDone ? `${money(t.revenue / t.jobsDone)} average` : "None in this period" },
    { label: "Costs", value: money(costs), hint: `Jobs ${money(t.jobCosts)} · Overhead ${money(t.overhead)}` },
    { label: "Net profit", value: money(t.net), hint: `${pct(t.net, t.revenue)} of work completed`, tone: t.net < 0 ? "text-bad" : "text-good" },
  ];

  const jt = r.jobs.reduce(
    (a, j) => ({
      revenue: a.revenue + j.revenue,
      jobCost: a.jobCost + j.chemicals + j.gas + j.otherJob,
      overheadShare: a.overheadShare + j.overheadShare,
      net: a.net + j.net,
    }),
    { revenue: 0, jobCost: 0, overheadShare: 0, net: 0 },
  );
  const activeDays = r.days.filter((d) => d.jobsDone || d.revenue || d.collected || d.jobCosts);
  const quietDays = r.days.length - activeDays.length;
  const th = "py-2 pr-3 text-[10.5px] font-extrabold tracking-[0.8px] text-muted uppercase";
  const hint = "mb-2 text-[12px] font-semibold text-muted";

  /* ---------- the three report views ---------- */
  const byJob =
    r.jobs.length === 0 ? (
      <p className="py-4 text-center text-[12.5px] font-semibold text-faint">No jobs completed and no job costs logged in this period.</p>
    ) : (
      <>
        <p className={hint}>
          What each job brought in, what it cost, and what was left.
        </p>
        <div className="overflow-x-auto">
          <table className="stack-table w-full min-w-[600px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-line-soft">
                <th className={th}>Job</th>
                <th className={`${th} text-right`}>Work</th>
                <th className={`${th} text-right`}>Job costs</th>
                <th className={`${th} text-right`}>Overhead</th>
                <th className={`${th} text-right`}>Net</th>
                <th className={`${th} pr-0 text-right`}>Margin</th>
              </tr>
            </thead>
            <tbody>
              {r.jobs.map((j) => {
                const jc = j.chemicals + j.gas + j.otherJob;
                const parts = [
                  j.chemicals ? `Chem ${money(j.chemicals)}${j.chemicalGallons ? ` (${gal(j.chemicalGallons)})` : ""}` : "",
                  j.gas ? `Gas ${money(j.gas)}${j.gasGallons ? ` (${gal(j.gasGallons)})` : ""}` : "",
                  j.otherJob ? `Other ${money(j.otherJob)}` : "",
                ].filter(Boolean);
                return (
                  <tr key={j.id} className="border-b border-line-soft last:border-0">
                    <td data-label="" data-title className="py-2.5 pr-3">
                      <Link href={`/jobs/${j.id}`} className="font-extrabold text-ink hover:text-brand">
                        #{j.number} · {j.customer}
                      </Link>
                      <span className="block text-[11.5px] font-semibold text-muted">
                        {fmtDate(`${j.date}T12:00:00`)}
                        {j.completed ? "" : " · in progress"}
                        {j.minutes != null ? ` · ${hm(j.minutes)} on site` : ""}
                      </span>
                    </td>
                    <td data-label="Work" className="py-2.5 pr-3 text-right font-extrabold text-ink tabular-nums">{dash(j.revenue)}</td>
                    <td data-label="Job costs" className="py-2.5 pr-3 text-right font-semibold text-ink-2 tabular-nums">
                      {dash(jc)}
                      {parts.length > 0 && <span className="block text-[11px] font-semibold text-faint">{parts.join(" · ")}</span>}
                    </td>
                    <td data-label="Overhead" className="py-2.5 pr-3 text-right font-semibold text-ink-2 tabular-nums">{dash(j.overheadShare)}</td>
                    <td data-label="Net" className={`py-2.5 pr-3 text-right font-extrabold tabular-nums ${j.net < 0 ? "text-bad" : "text-good"}`}>{money(j.net)}</td>
                    <td data-label="Margin" className="py-2.5 text-right font-bold text-ink-2 tabular-nums">{pct(j.net, j.revenue)}</td>
                  </tr>
                );
              })}
              <tr className="border-t-2 border-line font-extrabold">
                <td data-label="" data-title className="py-2.5 pr-3 text-ink">Total</td>
                <td data-label="Work" className="py-2.5 pr-3 text-right text-ink tabular-nums">{money(jt.revenue)}</td>
                <td data-label="Job costs" className="py-2.5 pr-3 text-right text-ink tabular-nums">{money(jt.jobCost)}</td>
                <td data-label="Overhead" className="py-2.5 pr-3 text-right text-ink tabular-nums">{money(jt.overheadShare)}</td>
                <td data-label="Net" className={`py-2.5 pr-3 text-right tabular-nums ${jt.net < 0 ? "text-bad" : "text-good"}`}>{money(jt.net)}</td>
                <td data-label="Margin" className="py-2.5 text-right text-ink-2 tabular-nums">{pct(jt.net, jt.revenue)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </>
    );

  const byDay = (
    <>
      <p className={hint}>
        Money in and out on each day with activity.
        {quietDays > 0 && ` ${quietDays} quiet day${quietDays === 1 ? "" : "s"} (only fixed costs) aren't listed; they're in the total.`}
      </p>
      <div className="overflow-x-auto">
        <table className="stack-table w-full min-w-[560px] text-left text-[13px]">
          <thead>
            <tr className="border-b border-line-soft">
              <th className={th}>Day</th>
              <th className={`${th} text-right`}>Work</th>
              <th className={`${th} text-right`}>Collected</th>
              <th className={`${th} text-right`}>Costs</th>
              <th className={`${th} pr-0 text-right`}>Net</th>
            </tr>
          </thead>
          <tbody>
            {activeDays.length === 0 && (
              <tr>
                <td colSpan={5} className="py-4 text-center text-[12.5px] font-semibold text-faint">
                  Nothing done or collected in this period yet.
                </td>
              </tr>
            )}
            {activeDays.map((d) => (
              <tr key={d.date} className="border-b border-line-soft last:border-0">
                <td data-label="" data-title className="py-2 pr-3 font-extrabold text-ink">
                  {dayLabel(d.date)}
                  {d.date === r.today && <span className="ml-1.5 rounded-full bg-brand-tint px-1.5 text-[10.5px] text-brand-deep">today</span>}
                  {d.jobsDone > 0 && <span className="block text-[11px] font-semibold text-muted">{d.jobsDone} job{d.jobsDone === 1 ? "" : "s"} done</span>}
                </td>
                <td data-label="Work" className="py-2 pr-3 text-right font-bold tabular-nums">{dash(d.revenue)}</td>
                <td data-label="Collected" className="py-2 pr-3 text-right font-bold tabular-nums">{dash(d.collected)}</td>
                <td data-label="Costs" className="py-2 pr-3 text-right font-semibold text-ink-2 tabular-nums">{dash(d.jobCosts + d.overhead)}</td>
                <td data-label="Net" className={`py-2 text-right font-extrabold tabular-nums ${d.net < 0 ? "text-bad" : "text-good"}`}>{money(d.net)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-line font-extrabold">
              <td data-label="" data-title className="py-2.5 pr-3 text-ink">
                Total · {r.days.length} day{r.days.length === 1 ? "" : "s"}
              </td>
              <td data-label="Work" className="py-2.5 pr-3 text-right text-ink tabular-nums">{money(t.revenue)}</td>
              <td data-label="Collected" className="py-2.5 pr-3 text-right text-ink tabular-nums">{money(t.collected)}</td>
              <td data-label="Costs" className="py-2.5 pr-3 text-right text-ink tabular-nums">{money(costs)}</td>
              <td data-label="Net" className={`py-2.5 text-right tabular-nums ${t.net < 0 ? "text-bad" : "text-good"}`}>{money(t.net)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );

  const expenseList =
    periodExpenses.length === 0 ? (
      <p className="py-4 text-center text-[12.5px] font-semibold text-faint">No expenses recorded in this period.</p>
    ) : (
      <>
        <p className={hint}>
          Every expense entered in this period ({money(periodExpenses.reduce((s, e) => s + e.amount, 0))}). Fixed monthly costs aren&apos;t listed here.
        </p>
        <div className="overflow-x-auto">
          <table className="stack-table w-full min-w-[560px] text-left text-[13px]">
            <thead>
              <tr className="border-b border-line-soft">
                <th className={th}>Paid to</th>
                <th className={th}>Category</th>
                <th className={th}>Job</th>
                <th className={`${th} text-right`}>Amount</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {periodExpenses.map((e) => (
                <tr key={e.id} className="border-b border-line-soft last:border-0">
                  <td data-label="" data-title className="py-2 pr-3 font-extrabold text-ink">
                    {e.vendor}
                    <span className="block text-[11.5px] font-semibold text-muted">
                      {fmtDate(`${e.date}T12:00:00`)} · {e.staffName}
                      {e.notes ? ` · ${e.notes}` : ""}
                    </span>
                  </td>
                  <td data-label="Category" className="py-2 pr-3 font-semibold text-ink-2">
                    {CATEGORY_LABEL[e.category] ?? e.category}
                    {e.quantity ? <span className="block text-[11px] text-faint">{e.quantity.toLocaleString("en-US")} {e.unit ?? ""}</span> : null}
                  </td>
                  <td data-label="Job" className="py-2 pr-3 font-semibold text-ink-2">
                    {e.jobId && jobNumber.has(e.jobId) ? (
                      <Link href={`/jobs/${e.jobId}`} className="font-extrabold text-blue hover:text-brand">
                        #{jobNumber.get(e.jobId)}
                      </Link>
                    ) : (
                      <span className="text-faint">Overhead</span>
                    )}
                  </td>
                  <td data-label="Amount" className="py-2 pr-3 text-right font-extrabold text-ink tabular-nums">{money(e.amount)}</td>
                  <td data-label="" className="py-2 text-right">
                    <DeleteExpense id={e.id} label={`${e.vendor} ${money(e.amount)}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );

  return (
    <div className="mx-auto max-w-[1240px] px-4 pt-6 pb-11 md:px-7">
      <PageHeader title="Financials" subtitle={<>Showing <span className="font-extrabold text-ink-2">{r.label}</span></>} />
      <PeriodPicker period={r.period} from={r.from} to={r.to} today={r.today} />
      {r.ghlError && (
        <div role="status" className="mb-3 rounded-xl bg-warn-tint px-4 py-3 text-[13px] font-bold text-warn">
          Couldn&apos;t load GHL payments ({r.ghlError}). CRM figures are still shown.
        </div>
      )}

      <div className="grid items-start gap-3.5 xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Summary */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:col-start-1 xl:row-start-1">
          {tiles.map((x) => (
            <div key={x.label} className="rounded-[14px] border border-line bg-surface px-4 py-3.5 shadow-sm">
              <div className="text-[10.5px] font-extrabold tracking-[0.8px] text-muted uppercase">{x.label}</div>
              <div className={`mt-1 font-display text-[22px] font-extrabold tabular-nums ${x.tone ?? "text-ink"}`}>{x.value}</div>
              <div className="text-[11.5px] font-semibold text-faint">{x.hint}</div>
            </div>
          ))}
        </div>

        {/* The report: one card, three views */}
        <Card className="min-w-0 xl:col-start-1 xl:row-start-2">
          <ReportTabs
            tabs={[
              { id: "jobs", label: "By job", count: r.jobs.length, content: byJob },
              { id: "days", label: "Day by day", count: activeDays.length, content: byDay },
              { id: "expenses", label: "Expenses", count: periodExpenses.length, content: expenseList },
            ]}
          />
          <details className="mt-3 border-t border-line-soft pt-2.5">
            <summary className="cursor-pointer text-[12px] font-extrabold text-blue hover:text-brand">How these numbers work</summary>
            <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[12px] font-semibold text-muted">
              <li>Work completed counts a job&apos;s amount on the day it&apos;s marked completed. Collected is what GHL received that day.</li>
              <li>Job costs are chemicals, gas and other costs logged on a job (Jobs → open a job → Job costs).</li>
              <li>
                Overhead is the fixed monthly costs ({money(fixedTotal)}/month, spread evenly over each day) plus one-time expenses not tied to a job. Each job carries a
                share of its month&apos;s overhead.
              </li>
              {r.overheadIsEstimate && <li>This month is still running, so each job&apos;s overhead share will shift as more jobs finish.</li>}
            </ul>
          </details>
        </Card>

        {/* Side column: actions and money owed. On phones it comes right after the report. */}
        <aside className="flex min-w-0 flex-col gap-3.5 xl:col-start-2 xl:row-span-3 xl:row-start-1">
          <Card>
            <SectionLabel>Add an expense</SectionLabel>
            <ExpenseForm jobs={jobOptions} canAddFixed={me.role === "admin"} />
          </Card>

          <Card>
            <div className="flex items-baseline justify-between gap-2">
              <SectionLabel>Unpaid invoices</SectionLabel>
              {f.outstanding.length > 0 && (
                <span className="text-[13px] font-extrabold text-ink tabular-nums">
                  {money(f.outstandingTotal)} <span className="text-[11.5px] font-bold text-muted">· {f.outstanding.length}</span>
                </span>
              )}
            </div>
            {f.outstanding.length === 0 ? (
              <p className="mt-2 text-[12.5px] font-semibold text-faint">Nothing outstanding in GHL.</p>
            ) : (
              <ul className="mt-2">
                {f.outstanding.slice(0, 6).map((i) => (
                  <li key={i.id} className="flex items-baseline justify-between gap-2 border-b border-line-soft py-2 last:border-0">
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] font-extrabold text-ink">{i.customer}</span>
                      <span className="block text-[11px] font-bold text-faint">
                        #{i.number} · {i.status.replace("_", " ")}
                        {i.dueDate ? ` · due ${fmtDate(i.dueDate)}` : ""}
                      </span>
                    </span>
                    <span className="text-[13px] font-extrabold whitespace-nowrap text-ink tabular-nums">{money(i.amountDue)}</span>
                  </li>
                ))}
                {f.outstanding.length > 6 && <li className="pt-2 text-[12px] font-bold text-muted">+ {f.outstanding.length - 6} more in GHL</li>}
              </ul>
            )}
          </Card>

          <Card>
            <details>
              <summary className="flex cursor-pointer list-none items-baseline justify-between gap-2 [&::-webkit-details-marker]:hidden">
                <SectionLabel>Cost settings</SectionLabel>
                <span className="text-[12px] font-extrabold text-blue">Edit</span>
              </summary>
              <CostSettingsForm initial={r.costs} canEdit={me.role === "admin"} />
            </details>
            <dl className="mt-2 grid grid-cols-3 gap-2 text-[12px]">
              <div>
                <dt className="font-bold text-muted">Chemical</dt>
                <dd className="font-extrabold text-ink">{r.costs.chemicalPerGallon ? `${money(r.costs.chemicalPerGallon)}/gal` : "Not set"}</dd>
              </div>
              <div>
                <dt className="font-bold text-muted">Gas</dt>
                <dd className="font-extrabold text-ink">{r.costs.gasPerGallon ? `${money(r.costs.gasPerGallon)}/gal` : "Not set"}</dd>
              </div>
              <div>
                <dt className="font-bold text-muted">Fixed</dt>
                <dd className="font-extrabold text-ink">{money(fixedTotal)}/mo</dd>
              </div>
            </dl>
          </Card>
        </aside>

        {/* Trend */}
        <Card className="min-w-0 xl:col-start-1 xl:row-start-3">
          <div className="mb-1 text-[15px] font-extrabold">Last 6 months</div>
          <MonthlyChart rows={f.months} />
        </Card>
      </div>
    </div>
  );
}
