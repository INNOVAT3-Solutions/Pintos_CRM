import "server-only";
import { ghl, locationId } from "./client";

/** GHL Conversations: send SMS/email to a contact, read their history, and list the inbox. */
const V = "2021-04-15";

export interface Message {
  id: string;
  type: string; // TYPE_SMS, TYPE_EMAIL, TYPE_CALL, …
  direction: "inbound" | "outbound";
  body: string;
  at: string;
  status: string | null;
  /** Picture/file links sent with the message (MMS). */
  attachments: string[];
}

interface RawMessage {
  id: string;
  messageType?: string;
  direction?: string;
  body?: string;
  dateAdded?: string;
  status?: string;
  attachments?: unknown[];
}

interface RawConversation {
  id: string;
  contactId: string;
  contactName?: string;
  fullName?: string;
  phone?: string;
  lastMessageBody?: string;
  lastMessageDate?: number | string;
  lastMessageDirection?: string;
  lastMessageType?: string;
  unreadCount?: number;
}

export interface InboxRow {
  conversationId: string;
  contactId: string;
  name: string;
  phone: string | null;
  lastBody: string;
  lastAt: string | null;
  lastDirection: "inbound" | "outbound" | null;
  lastType: string | null;
  unread: number;
}

const toMessage = (m: RawMessage): Message => ({
  id: m.id,
  type: m.messageType ?? "TYPE_UNKNOWN",
  direction: m.direction === "inbound" ? "inbound" : "outbound",
  body: m.body ?? "",
  at: m.dateAdded ?? "",
  status: m.status ?? null,
  attachments: (m.attachments ?? []).filter((a): a is string => typeof a === "string" && /^https:\/\//.test(a)),
});

const toIso = (v: number | string | undefined): string | null => {
  if (v === undefined || v === null || v === "") return null;
  const d = new Date(typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/** The inbox: conversations, most recent first. */
export async function listConversations(opts: { limit?: number; unreadOnly?: boolean } = {}): Promise<InboxRow[]> {
  const d = await ghl<{ conversations?: RawConversation[] }>("/conversations/search", {
    query: {
      locationId: locationId(),
      limit: opts.limit ?? 50,
      sort: "desc",
      sortBy: "last_message_date",
      ...(opts.unreadOnly ? { status: "unread" } : {}),
    },
    version: V,
  });
  return (d.conversations ?? []).map((c) => ({
    conversationId: c.id,
    contactId: c.contactId,
    name: c.fullName || c.contactName || c.phone || "Unknown",
    phone: c.phone ?? null,
    lastBody: c.lastMessageBody ?? "",
    lastAt: toIso(c.lastMessageDate),
    lastDirection: c.lastMessageDirection === "inbound" ? "inbound" : c.lastMessageDirection === "outbound" ? "outbound" : null,
    lastType: c.lastMessageType ?? null,
    unread: c.unreadCount ?? 0,
  }));
}

/** A contact's conversations (GHL usually has one per contact). */
export async function contactConversations(contactId: string): Promise<{ id: string; unread: number }[]> {
  const d = await ghl<{ conversations?: RawConversation[] }>("/conversations/search", {
    query: { locationId: locationId(), contactId, limit: 5 },
    version: V,
  });
  return (d.conversations ?? []).map((c) => ({ id: c.id, unread: c.unreadCount ?? 0 }));
}

/** Most recent messages with a contact, newest first (across all their conversations). */
export async function recentMessages(contactId: string, limit = 20): Promise<Message[]> {
  const convs = await contactConversations(contactId);
  const lists = await Promise.all(
    convs.map((c) =>
      ghl<{ messages?: { messages?: RawMessage[] } | RawMessage[] }>(`/conversations/${c.id}/messages`, {
        query: { limit },
        version: V,
      }).then((r) => (Array.isArray(r.messages) ? r.messages : (r.messages?.messages ?? []))),
    ),
  );
  return lists
    .flat()
    .map(toMessage)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}

/** Mark a conversation as read in GHL (clears its unread count everywhere, including the GHL app). */
export async function markConversationRead(conversationId: string): Promise<void> {
  await ghl(`/conversations/${conversationId}`, {
    method: "PUT",
    version: V,
    body: { locationId: locationId(), unreadCount: 0 },
  });
}

/** Send a text. `attachments` are public https links (sent as MMS, e.g. the technician's photo). */
export async function sendSms(contactId: string, message: string, attachments: string[] = []): Promise<void> {
  await ghl("/conversations/messages", {
    method: "POST",
    version: V,
    body: { type: "SMS", contactId, message, ...(attachments.length ? { attachments } : {}) },
  });
}

export async function sendEmail(contactId: string, subject: string, html: string): Promise<void> {
  await ghl("/conversations/messages", { method: "POST", version: V, body: { type: "Email", contactId, subject, html } });
}
