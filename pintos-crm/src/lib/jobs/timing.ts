import "server-only";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { SectionView } from "./sections";

export interface TimeHistory {
  /** Timed visits at this property, newest first. */
  visits: { jobId: string; number: number; title: string; date: Date; ms: number }[];
  /** Average of the timed visits (null when none). */
  averageMs: number | null;
}

/** How long completed, timed jobs took at this customer's property (Start job → End job). */
export async function timeHistory(contactId: string, limit = 10): Promise<TimeHistory> {
  const db = await getDb();
  const rows = await db
    .select({ id: schema.jobs.id, number: schema.jobs.number, title: schema.jobs.title, startedAt: schema.jobs.startedAt, completedAt: schema.jobs.completedAt })
    .from(schema.jobs)
    .where(and(eq(schema.jobs.contactId, contactId), eq(schema.jobs.status, "completed"), isNotNull(schema.jobs.startedAt)))
    .orderBy(desc(schema.jobs.completedAt))
    .limit(limit);
  const visits = rows
    .filter((r) => r.startedAt && r.completedAt && r.completedAt > r.startedAt)
    .map((r) => ({ jobId: r.id, number: r.number, title: r.title, date: r.completedAt!, ms: r.completedAt!.getTime() - r.startedAt!.getTime() }));
  return { visits, averageMs: visits.length ? visits.reduce((s, v) => s + v.ms, 0) / visits.length : null };
}

/* ---------------- Section timing (one part of the house at a time) ---------------- */

export interface ServiceRecord {
  service: string;
  /** Total timed work for this service on the visit it was last timed. */
  ms: number;
  jobId: string;
  jobNumber: number;
  date: Date;
  /** Time per place on that visit, e.g. Front 40 min, Back 25 min. */
  places: { place: string; ms: number }[];
}

export interface PropertyTiming {
  /** Latest timed record per service at this house (key: service name, lowercased). */
  services: Map<string, ServiceRecord>;
  /** When the house was first timed (null: never). */
  firstTimed: { jobNumber: number; date: Date } | null;
}

const key = (service: string) => service.trim().toLowerCase();
const span = (s: { startedAt: Date | null; endedAt: Date | null }) =>
  s.startedAt && s.endedAt && s.endedAt > s.startedAt ? s.endedAt.getTime() - s.startedAt.getTime() : 0;

/** The sections of one job, oldest first, ready for the browser. */
export async function jobSections(jobId: string): Promise<SectionView[]> {
  const db = await getDb();
  const rows = await db.select().from(schema.jobSections).where(eq(schema.jobSections.jobId, jobId)).orderBy(schema.jobSections.createdAt);
  return rows.map((r) => ({
    id: r.id,
    service: r.service,
    place: r.place,
    startedAt: r.startedAt?.toISOString() ?? null,
    endedAt: r.endedAt?.toISOString() ?? null,
    ms: r.startedAt && r.endedAt ? span(r) : null,
    staffName: r.staffName,
  }));
}

/**
 * How long each service takes at this house, from completed jobs' timed sections.
 * A service's record is the latest completed visit that timed it (normally the first visit,
 * since later visits only time services that are new to the house).
 */
export async function propertyTiming(contactId: string, exceptJobId?: string): Promise<PropertyTiming> {
  const db = await getDb();
  const rows = await db
    .select({ s: schema.jobSections, number: schema.jobs.number, completedAt: schema.jobs.completedAt })
    .from(schema.jobSections)
    .innerJoin(schema.jobs, eq(schema.jobs.id, schema.jobSections.jobId))
    .where(and(eq(schema.jobSections.contactId, contactId), eq(schema.jobs.status, "completed"), isNotNull(schema.jobSections.startedAt)))
    .orderBy(desc(schema.jobs.completedAt));
  const services = new Map<string, ServiceRecord>();
  let firstTimed: PropertyTiming["firstTimed"] = null;
  for (const { s, number, completedAt } of rows) {
    if (s.jobId === exceptJobId) continue;
    const ms = span(s);
    if (!ms) continue;
    const date = completedAt ?? s.endedAt!;
    if (!firstTimed || date < firstTimed.date) firstTimed = { jobNumber: number, date };
    const k = key(s.service);
    let rec = services.get(k);
    if (!rec) services.set(k, (rec = { service: s.service, ms: 0, jobId: s.jobId, jobNumber: number, date, places: [] }));
    if (rec.jobId !== s.jobId) continue; // an older visit: the latest one stands
    rec.ms += ms;
    const p = rec.places.find((x) => x.place === s.place);
    if (p) p.ms += ms;
    else rec.places.push({ place: s.place, ms });
  }
  return { services, firstTimed };
}

/** The record for one service name, if the house has one. */
export const recordFor = (t: PropertyTiming, service: string) => t.services.get(key(service)) ?? null;

/**
 * Hours to book for these services at this house: the sum of their timed records, rounded up to
 * the half hour. Null unless every service has a record (otherwise the guess would be too short).
 */
export function bookHours(t: PropertyTiming, services: string[]): number | null {
  const names = [...new Set(services.map(key))];
  if (!names.length || names.some((n) => !t.services.has(n))) return null;
  const ms = names.reduce((s, n) => s + t.services.get(n)!.ms, 0);
  return Math.max(0.5, Math.ceil(ms / 1_800_000) / 2);
}
