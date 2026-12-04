"use server";

import { eq } from "drizzle-orm";
import { requireUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { GhlError } from "@/lib/ghl/client";
import { contactConversations, listConversations, markConversationRead, recentMessages, type InboxRow, type Message } from "@/lib/ghl/conversations";
import { checkSmsConfirmationsSoon } from "@/lib/jobs/confirm";
import { ensureContact } from "@/lib/sync";
import { appointmentTags, forgetUnread, unreadTotal } from "./inbox";

export interface InboxItem extends InboxRow {
  appointment: { jobId: string; confirmed: boolean; start: string } | null;
}

const errText = (e: unknown) => (e instanceof GhlError ? e.message : e instanceof Error ? e.message : String(e));

/** The inbox list, newest first, with each customer's appointment confirmation state. */
export async function getInbox(): Promise<{ items: InboxItem[]; error?: string }> {
  await requireUser();
  // While someone has the inbox open, YES replies get noticed within a minute even without the GHL webhook.
  void checkSmsConfirmationsSoon();
  try {
    const rows = await listConversations({ limit: 60 });
    const tags = await appointmentTags([...new Set(rows.map((r) => r.contactId))]);
    return {
      items: rows.map((r) => {
        const t = tags.get(r.contactId);
        return { ...r, appointment: t ? { jobId: t.jobId, confirmed: t.confirmed, start: t.start.toISOString() } : null };
      }),
    };
  } catch (e) {
    return { items: [], error: `Couldn't load conversations from GHL: ${errText(e)}` };
  }
}

export interface ThreadData {
  contact: { id: string; name: string; firstName: string; phone: string | null; dnd: boolean } | null;
  messages: Message[]; // oldest first
  error?: string;
}

/** One customer's messages (oldest first). Opening a thread marks it read in GHL. */
export async function getThread(contactId: string, opts: { markRead?: boolean } = {}): Promise<ThreadData> {
  await requireUser();
  if (!/^[A-Za-z0-9]{10,40}$/.test(contactId)) return { contact: null, messages: [], error: "Unknown customer." };
  // Someone new can text in before the mirror has them; pull them from GHL first.
  await ensureContact(contactId).catch(() => false);
  const db = await getDb();
  const [c] = await db.select().from(schema.ghlContacts).where(eq(schema.ghlContacts.id, contactId));
  const contact = c
    ? { id: c.id, name: c.name, firstName: c.firstName || c.name.split(" ")[0], phone: c.phone, dnd: c.dnd }
    : null;
  try {
    const messages = (await recentMessages(contactId, 50)).reverse();
    if (opts.markRead) {
      const convs = await contactConversations(contactId);
      const unread = convs.filter((x) => x.unread > 0);
      if (unread.length) {
        await Promise.all(unread.map((x) => markConversationRead(x.id).catch(() => {})));
        forgetUnread();
      }
    }
    return { contact, messages };
  } catch (e) {
    return { contact, messages: [], error: `Couldn't load messages from GHL: ${errText(e)}` };
  }
}

/** Unread texts for the nav badge. Never throws: a GHL hiccup just hides the badge. */
export async function getUnreadCount(): Promise<number> {
  await requireUser();
  try {
    return await unreadTotal();
  } catch {
    return 0;
  }
}
