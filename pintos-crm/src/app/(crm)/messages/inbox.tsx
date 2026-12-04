"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, Clock, ExternalLink, MessageSquare, Search } from "lucide-react";
import { getInbox, type InboxItem } from "@/lib/messages/inbox-actions";
import { ChatThread } from "@/components/chat/chat-thread";
import { htmlToText, initials, TZ } from "@/lib/format";
import { Notice, BrandRule } from "@/components/ui";

const timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: TZ });
const apptFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: TZ });
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
const when = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return dayKey(d) === dayKey(new Date()) ? timeFmt.format(d) : dayFmt.format(d);
};

type Filter = "all" | "unread" | "confirming";

/** The message board: conversations on the left, the open chat on the right (one at a time on a phone). */
export function Inbox({ initialContactId }: { initialContactId: string | null }) {
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(initialContactId);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");

  const refresh = useCallback(async () => {
    const r = await getInbox();
    setItems(r.items);
    setError(r.error ?? null);
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => document.visibilityState === "visible" && void refresh(), 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  // Keep the address in step so a refresh or the back button lands on the same chat.
  const select = (id: string | null) => {
    setOpen(id);
    window.history.replaceState(null, "", id ? `/messages?c=${id}` : "/messages");
    if (id) setItems((list) => list?.map((x) => (x.contactId === id ? { ...x, unread: 0 } : x)) ?? null);
  };

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (items ?? []).filter(
      (x) =>
        (filter === "all" || (filter === "unread" ? x.unread > 0 : Boolean(x.appointment))) &&
        (!term || x.name.toLowerCase().includes(term) || (x.phone ?? "").includes(term)),
    );
  }, [items, filter, q]);

  const unreadCount = items?.filter((x) => x.unread > 0).length ?? 0;
  const confirmingCount = items?.filter((x) => x.appointment).length ?? 0;
  const current = items?.find((x) => x.contactId === open) ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col p-3 md:p-[22px]">
      <div className={`mb-3 flex items-end justify-between gap-3 ${open ? "max-md:hidden" : ""}`}>
        <div>
          <h1 className="font-display text-[25px] leading-tight font-extrabold tracking-[-0.3px] text-ink md:text-[27px]">Messages</h1>
          <BrandRule />
          <p className="mt-1.5 text-[13.5px] font-semibold text-muted">Texts with customers, live from GHL. Replies show up here on their own.</p>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-3.5">
        {/* Conversation list */}
        <section
          aria-label="Conversations"
          className={`flex min-h-0 w-full flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-card)] md:w-[340px] md:shrink-0 ${open ? "max-md:hidden" : ""}`}
        >
          <div className="shrink-0 space-y-2 border-b border-line-soft p-3">
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Find a conversation"
                aria-label="Find a conversation"
                className="h-10 w-full rounded-full border border-line-field bg-field pr-3 pl-[34px] text-[12.5px] font-semibold"
              />
            </div>
            <div className="flex gap-1.5" role="group" aria-label="Show">
              {(
                [
                  ["all", "All"],
                  ["unread", `Unread${unreadCount ? ` · ${unreadCount}` : ""}`],
                  ["confirming", `Appointments${confirmingCount ? ` · ${confirmingCount}` : ""}`],
                ] as [Filter, string][]
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={filter === k}
                  onClick={() => setFilter(k)}
                  className={`min-h-9 cursor-pointer rounded-full px-3 text-[12px] font-extrabold whitespace-nowrap ${
                    filter === k ? "bg-navy text-white" : "bg-hover text-ink-2 hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {error && (
              <div className="p-3">
                <Notice tone="error">{error}</Notice>
              </div>
            )}
            {!items ? (
              <ul aria-hidden className="space-y-px p-2">
                {[0, 1, 2, 3, 4].map((i) => (
                  <li key={i} className="h-[64px] animate-pulse rounded-xl bg-hover/70" />
                ))}
              </ul>
            ) : shown.length === 0 ? (
              <p className="px-4 py-8 text-center text-[12.5px] font-semibold text-faint">
                {filter === "unread"
                  ? "No unread messages. You're all caught up."
                  : filter === "confirming"
                    ? "No customers have been asked to confirm an upcoming appointment."
                    : q
                      ? "No conversation matches that."
                      : "No conversations yet."}
              </p>
            ) : (
              <ul>
                {shown.map((x) => {
                  const active = x.contactId === open;
                  const preview = htmlToText(x.lastBody).replace(/\s+/g, " ").trim();
                  return (
                    <li key={x.conversationId}>
                      <button
                        type="button"
                        onClick={() => select(x.contactId)}
                        aria-current={active ? "true" : undefined}
                        className={`flex w-full cursor-pointer items-start gap-3 border-b border-line-soft px-3 py-3 text-left ${
                          active ? "bg-brand-tint" : "hover:bg-hover"
                        }`}
                      >
                        <span
                          aria-hidden
                          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#E3EEF8] text-[13px] font-extrabold text-blue"
                        >
                          {initials(x.name)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className={`truncate text-[13.5px] ${x.unread ? "font-extrabold text-ink" : "font-bold text-ink-2"}`}>{x.name}</span>
                            <span className={`shrink-0 text-[11px] font-bold ${x.unread ? "text-brand-deep" : "text-faint"}`}>{when(x.lastAt)}</span>
                          </span>
                          <span className="mt-0.5 flex items-center gap-2">
                            <span className={`line-clamp-1 flex-1 text-[12.5px] ${x.unread ? "font-bold text-ink" : "font-semibold text-muted"}`}>
                              {x.lastDirection === "outbound" && preview ? "You: " : ""}
                              {preview || (x.lastType === "TYPE_CALL" ? "Phone call" : /ACTIVITY/.test(x.lastType ?? "") ? "Update in GHL" : "No text yet")}
                            </span>
                            {x.unread > 0 && (
                              <span className="min-w-[19px] shrink-0 rounded-full bg-brand px-1.5 text-center text-[11px] leading-[19px] font-extrabold text-white">
                                {x.unread}
                                <span className="sr-only"> unread</span>
                              </span>
                            )}
                          </span>
                          {x.appointment && (
                            <span
                              className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                                x.appointment.confirmed ? "bg-good-tint text-good" : "bg-warn-tint text-warn"
                              }`}
                            >
                              {x.appointment.confirmed ? <CheckCircle2 size={12} aria-hidden /> : <Clock size={12} aria-hidden />}
                              {x.appointment.confirmed ? "Confirmed" : "Waiting to confirm"} · {apptFmt.format(new Date(x.appointment.start))}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Open conversation */}
        <section aria-label="Conversation" className={`flex min-h-0 min-w-0 flex-1 flex-col ${open ? "" : "max-md:hidden"}`}>
          {open ? (
            <>
              <div className="mb-2 flex shrink-0 items-center gap-2 md:hidden">
                <button
                  type="button"
                  onClick={() => select(null)}
                  className="flex min-h-11 cursor-pointer items-center gap-1 rounded-lg pr-2 text-[13px] font-extrabold text-ink-2 hover:text-ink"
                >
                  <ArrowLeft size={18} aria-hidden /> All messages
                </button>
              </div>
              <div className="min-h-0 flex-1">
                <ChatThread
                  key={open}
                  fill
                  contactId={open}
                  firstName={current?.name.split(" ")[0] ?? "this customer"}
                  phone={current?.phone ?? null}
                  dnd={false}
                  when={current?.appointment ? apptFmt.format(new Date(current.appointment.start)) : null}
                  onActivity={refresh}
                  actions={
                    <>
                      {current?.appointment && (
                        <Link href={`/jobs/${current.appointment.jobId}`} className="flex min-h-11 items-center text-[12.5px] font-extrabold text-blue hover:underline pointer-fine:min-h-0">
                          Job
                        </Link>
                      )}
                      <Link
                        href={`/customers/${open}`}
                        className="flex min-h-11 items-center gap-1 text-[12.5px] font-extrabold text-blue hover:underline pointer-fine:min-h-0"
                      >
                        Profile <ExternalLink size={13} aria-hidden />
                      </Link>
                    </>
                  }
                />
              </div>
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center rounded-2xl border border-dashed border-line-field text-center">
              <MessageSquare size={28} className="text-faint" aria-hidden />
              <p className="mt-2 text-[13px] font-bold text-muted">Pick a conversation to read and reply.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
