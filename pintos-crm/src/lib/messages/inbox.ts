import "server-only";
import { and, eq, gt, inArray, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { listConversations } from "@/lib/ghl/conversations";

/** Appointment state per customer, for the inbox's "Confirmed / Waiting" tags. */
export async function appointmentTags(contactIds: string[]) {
  if (!contactIds.length) return new Map<string, { jobId: string; confirmed: boolean; start: Date }>();
  const db = await getDb();
  const rows = await db
    .select({ id: schema.jobs.id, contactId: schema.jobs.contactId, start: schema.jobs.scheduledStart, confirmedAt: schema.jobs.confirmedAt })
    .from(schema.jobs)
    .where(
      and(
        inArray(schema.jobs.contactId, contactIds),
        eq(schema.jobs.status, "scheduled"),
        isNotNull(schema.jobs.confirmRequestedAt),
        gt(schema.jobs.scheduledStart, new Date(Date.now() - 12 * 3600_000)),
      ),
    );
  const m = new Map<string, { jobId: string; confirmed: boolean; start: Date }>();
  for (const r of rows.sort((a, b) => (a.start?.getTime() ?? 0) - (b.start?.getTime() ?? 0)))
    if (r.start && !m.has(r.contactId)) m.set(r.contactId, { jobId: r.id, confirmed: Boolean(r.confirmedAt), start: r.start });
  return m;
}

const g = globalThis as unknown as { __pintosUnread?: { at: number; n: number } };
/** Unread texts across the inbox (cached 15 s, so every open tab polling doesn't hit GHL each time). */
export async function unreadTotal(): Promise<number> {
  const now = Date.now();
  if (g.__pintosUnread && now - g.__pintosUnread.at < 15_000) return g.__pintosUnread.n;
  const rows = await listConversations({ unreadOnly: true, limit: 100 });
  const n = rows.reduce((s, r) => s + r.unread, 0);
  g.__pintosUnread = { at: now, n };
  return n;
}

export function forgetUnread() {
  g.__pintosUnread = undefined;
}
