import "server-only";
import { and, eq, gte, inArray, isNotNull, isNull, lte, lt } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { cents } from "@/lib/estimates/pricing";
import { easternIso, easternParts } from "@/lib/format";
import { getCostSettings } from "./costs";
import { ghlMoney } from "./server";
import { fixedMonthly, type DayRow, type JobRow, type PeriodKey, type Report } from "./types";

const isDate = (s?: string | null): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T12:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const daysInMonth = (d: string) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate();
const firstOf = (d: string) => `${d.slice(0, 7)}-01`;
const lastOf = (d: string) => `${d.slice(0, 7)}-${String(daysInMonth(d)).padStart(2, "0")}`;
const fmt = (opts: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" });
  return (d: string) => f.format(new Date(`${d}T12:00:00Z`));
};
const fmtMonth = fmt({ month: "long", year: "numeric" });
const fmtDay = fmt({ month: "short", day: "numeric", year: "numeric" });
const fmtLong = fmt({ weekday: "long", month: "long", day: "numeric", year: "numeric" });

/** Resolve the period Nick picked into a from/to (Miami dates, inclusive). */
export function resolvePeriod(p: { period?: string; from?: string; to?: string }): { period: PeriodKey; from: string; to: string; label: string; today: string } {
  const today = easternParts(new Date()).date;
  const period: PeriodKey = p.period === "today" || p.period === "last-month" || p.period === "ytd" || p.period === "range" ? p.period : "this-month";
  if (period === "today") return { period, from: today, to: today, label: `Today · ${fmtLong(today)}`, today };
  if (period === "last-month") {
    const prev = addDays(firstOf(today), -1);
    return { period, from: firstOf(prev), to: lastOf(prev), label: fmtMonth(prev), today };
  }
  if (period === "ytd") return { period, from: `${today.slice(0, 4)}-01-01`, to: today, label: `${today.slice(0, 4)} year to date (Jan 1 – ${fmtDay(today)})`, today };
  if (period === "range" && isDate(p.from) && isDate(p.to)) {
    let [from, to] = p.from <= p.to ? [p.from, p.to] : [p.to, p.from];
    if (to > today) to = today;
    if (from > to) from = to;
    // At most a year at a time, so the daily table stays readable.
    if (addDays(from, 366) < to) from = addDays(to, -366);
    return { period, from, to, label: from === to ? fmtLong(from) : `${fmtDay(from)} – ${fmtDay(to)}`, today };
  }
  return { period: "this-month", from: firstOf(today), to: today, label: `${fmtMonth(today)} (so far)`, today };
}

/**
 * Money in vs money out for a period:
 *  - Revenue: jobs marked completed (their amount), by the day they were completed.
 *  - Collected: GHL payments received.
 *  - Job costs: chemicals, gas and other costs logged against a job.
 *  - Overhead: the fixed monthly costs (insurance, CRM…) spread evenly over each day of
 *    the month, plus one-off expenses that aren't tied to a job.
 * Each job also carries its share of its month's overhead, so its net is a true profit.
 */
export async function getReport(p: { period?: string; from?: string; to?: string }): Promise<Report> {
  const { period, from, to, label, today } = resolvePeriod(p);
  const db = await getDb();
  const costs = await getCostSettings();
  const fixedPerMonth = fixedMonthly(costs);

  // Whole months touched by the period: needed for each job's overhead share.
  const monthFrom = firstOf(from);
  const monthTo = lastOf(to);
  const start = new Date(easternIso(monthFrom, "00:00"));
  const end = new Date(easternIso(addDays(monthTo, 1), "00:00"));

  const [completedInMonths, overheadExpenses, rangeJobExpenses] = await Promise.all([
    db
      .select({
        id: schema.jobs.id,
        number: schema.jobs.number,
        title: schema.jobs.title,
        contactId: schema.jobs.contactId,
        amount: schema.jobs.amount,
        startedAt: schema.jobs.startedAt,
        completedAt: schema.jobs.completedAt,
      })
      .from(schema.jobs)
      .where(and(eq(schema.jobs.status, "completed"), isNotNull(schema.jobs.completedAt), gte(schema.jobs.completedAt, start), lt(schema.jobs.completedAt, end))),
    db
      .select({ date: schema.expenses.date, amount: schema.expenses.amount })
      .from(schema.expenses)
      .where(and(isNull(schema.expenses.jobId), gte(schema.expenses.date, monthFrom), lte(schema.expenses.date, monthTo))),
    db
      .select({ jobId: schema.expenses.jobId, date: schema.expenses.date })
      .from(schema.expenses)
      .where(and(isNotNull(schema.expenses.jobId), gte(schema.expenses.date, from), lte(schema.expenses.date, to))),
  ]);

  const dayOf = (d: Date) => easternParts(d).date;
  const inRange = (d: string) => d >= from && d <= to;
  const completedInRange = completedInMonths.filter((j) => inRange(dayOf(j.completedAt!)));

  // Jobs shown: completed in the period, plus any job with costs logged in the period.
  const extraIds = [...new Set(rangeJobExpenses.map((e) => e.jobId!))].filter((id) => !completedInRange.some((j) => j.id === id));
  const extraJobs = extraIds.length
    ? await db
        .select({
          id: schema.jobs.id,
          number: schema.jobs.number,
          title: schema.jobs.title,
          contactId: schema.jobs.contactId,
          amount: schema.jobs.amount,
          startedAt: schema.jobs.startedAt,
          completedAt: schema.jobs.completedAt,
          status: schema.jobs.status,
        })
        .from(schema.jobs)
        .where(inArray(schema.jobs.id, extraIds))
    : [];
  const shownIds = [...completedInRange.map((j) => j.id), ...extraJobs.map((j) => j.id)];

  const [jobCostRows, contacts] = await Promise.all([
    shownIds.length ? db.select().from(schema.expenses).where(inArray(schema.expenses.jobId, shownIds)) : Promise.resolve([]),
    (() => {
      const ids = [...new Set([...completedInRange, ...extraJobs].map((j) => j.contactId))];
      return ids.length
        ? db.select({ id: schema.ghlContacts.id, name: schema.ghlContacts.name }).from(schema.ghlContacts).where(inArray(schema.ghlContacts.id, ids))
        : Promise.resolve([]);
    })(),
  ]);
  const cname = new Map(contacts.map((c) => [c.id, c.name]));

  // Overhead per month: fixed costs (to date, for the running month) + one-offs; shared by that month's completed jobs.
  const currentMonth = today.slice(0, 7);
  const monthOverhead = (m: string) => {
    const days = daysInMonth(`${m}-01`);
    const elapsed = m === currentMonth ? Number(today.slice(8, 10)) : days;
    const oneOffs = overheadExpenses.filter((e) => e.date.startsWith(m)).reduce((s, e) => s + e.amount, 0);
    return (fixedPerMonth * elapsed) / days + oneOffs;
  };
  const jobsInMonth = (m: string) => completedInMonths.filter((j) => dayOf(j.completedAt!).startsWith(m)).length;

  const kindTotals = (jobId: string, onlyInRange: boolean) => {
    const rows = jobCostRows.filter((e) => e.jobId === jobId && (!onlyInRange || inRange(e.date)));
    const sum = (cat: string) => rows.filter((e) => e.category === cat).reduce((s, e) => s + e.amount, 0);
    const qty = (cat: string) => rows.filter((e) => e.category === cat).reduce((s, e) => s + (e.quantity ?? 0), 0);
    const chemicals = sum("Supplies & chemicals");
    const gas = sum("Fuel");
    const all = rows.reduce((s, e) => s + e.amount, 0);
    return { chemicals, gas, otherJob: all - chemicals - gas, chemicalGallons: qty("Supplies & chemicals"), gasGallons: qty("Fuel") };
  };

  const jobs: JobRow[] = [
    ...completedInRange.map((j) => ({ ...j, completed: true })),
    ...extraJobs.map((j) => ({ ...j, completed: j.status === "completed" && !!j.completedAt })),
  ].map((j) => {
    const k = kindTotals(j.id, false);
    const firstCost = jobCostRows.filter((e) => e.jobId === j.id).map((e) => e.date).sort()[0];
    const date = j.completed && j.completedAt ? dayOf(j.completedAt) : (firstCost ?? from);
    const m = date.slice(0, 7);
    const share = j.completed && jobsInMonth(m) ? monthOverhead(m) / jobsInMonth(m) : 0;
    const revenue = j.completed ? j.amount : 0;
    const jobCosts = k.chemicals + k.gas + k.otherJob;
    return {
      id: j.id,
      number: j.number,
      title: j.title,
      customer: cname.get(j.contactId) ?? "Customer",
      date,
      completed: j.completed,
      revenue: cents(revenue),
      chemicals: cents(k.chemicals),
      chemicalGallons: Math.round(k.chemicalGallons * 10) / 10,
      gas: cents(k.gas),
      gasGallons: Math.round(k.gasGallons * 10) / 10,
      otherJob: cents(k.otherJob),
      overheadShare: cents(share),
      net: cents(revenue - jobCosts - share),
      minutes: j.startedAt && j.completedAt && j.completedAt > j.startedAt ? Math.round((j.completedAt.getTime() - j.startedAt.getTime()) / 60000) : null,
    };
  });
  jobs.sort((a, b) => b.date.localeCompare(a.date) || b.number - a.number);

  // Payments from GHL (shared 2-minute cache with the dashboard).
  let collectedByDay = new Map<string, number>();
  let ghlError: string | null = null;
  try {
    const [txns] = await ghlMoney();
    collectedByDay = new Map();
    for (const t of txns) {
      if (t.status !== "succeeded" || t.liveMode === false || !t.createdAt) continue;
      const d = dayOf(new Date(t.createdAt));
      if (!inRange(d)) continue;
      collectedByDay.set(d, (collectedByDay.get(d) ?? 0) + (t.amount ?? 0) - (t.amountRefunded ?? 0));
    }
  } catch (e) {
    ghlError = e instanceof Error ? e.message : String(e);
  }

  // Day by day.
  const jobCostByDay = new Map<string, number>();
  const allJobCostsInRange = shownIds.length ? jobCostRows.filter((e) => inRange(e.date)) : [];
  for (const e of allJobCostsInRange) jobCostByDay.set(e.date, (jobCostByDay.get(e.date) ?? 0) + e.amount);
  const days: DayRow[] = [];
  for (let d = to; d >= from; d = addDays(d, -1)) {
    const done = completedInRange.filter((j) => dayOf(j.completedAt!) === d);
    const revenue = done.reduce((s, j) => s + j.amount, 0);
    const oneOffs = overheadExpenses.filter((e) => e.date === d).reduce((s, e) => s + e.amount, 0);
    const overhead = fixedPerMonth / daysInMonth(d) + oneOffs;
    const jobCosts = jobCostByDay.get(d) ?? 0;
    days.push({
      date: d,
      jobsDone: done.length,
      revenue: cents(revenue),
      collected: cents(collectedByDay.get(d) ?? 0),
      jobCosts: cents(jobCosts),
      overhead: cents(overhead),
      net: cents(revenue - jobCosts - overhead),
    });
    if (days.length > 400) break;
  }

  // Period totals (costs counted by the date they were logged).
  const sumCat = (cat: string) => allJobCostsInRange.filter((e) => e.category === cat).reduce((s, e) => s + e.amount, 0);
  const qtyCat = (cat: string) => allJobCostsInRange.filter((e) => e.category === cat).reduce((s, e) => s + (e.quantity ?? 0), 0);
  const chemicals = sumCat("Supplies & chemicals");
  const gas = sumCat("Fuel");
  const jobCosts = allJobCostsInRange.reduce((s, e) => s + e.amount, 0);
  const revenue = days.reduce((s, d) => s + d.revenue, 0);
  const overhead = days.reduce((s, d) => s + d.overhead, 0);
  const collected = days.reduce((s, d) => s + d.collected, 0);

  return {
    period,
    from,
    to,
    label,
    today,
    totals: {
      revenue: cents(revenue),
      collected: cents(collected),
      chemicals: cents(chemicals),
      gas: cents(gas),
      otherJob: cents(jobCosts - chemicals - gas),
      jobCosts: cents(jobCosts),
      overhead: cents(overhead),
      net: cents(revenue - jobCosts - overhead),
      jobsDone: completedInRange.length,
      chemicalGallons: Math.round(qtyCat("Supplies & chemicals") * 10) / 10,
      gasGallons: Math.round(qtyCat("Fuel") * 10) / 10,
    },
    jobs,
    days,
    costs,
    ghlError,
    overheadIsEstimate: to.slice(0, 7) === currentMonth,
  };
}
