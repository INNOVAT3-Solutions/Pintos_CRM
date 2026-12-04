"use client";

import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { ArrowUp, Mail, MessageSquare, Phone } from "lucide-react";
import { getThread, type ThreadData } from "@/lib/messages/inbox-actions";
import { sendText } from "@/lib/messages/actions";
import type { Message } from "@/lib/ghl/conversations";
import { fill, TEMPLATES } from "@/lib/messages/templates";
import { htmlToText, TZ } from "@/lib/format";
import { Notice } from "@/components/ui";

const dayFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: TZ });
const timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso));

function dayLabel(iso: string) {
  const k = dayKey(iso);
  if (k === dayKey(new Date().toISOString())) return "Today";
  if (k === dayKey(new Date(Date.now() - 86_400_000).toISOString())) return "Yesterday";
  return dayFmt.format(new Date(iso));
}

/** What a message says, in plain words (emails are HTML; calls have no body). */
function bodyOf(m: Message) {
  if (m.type === "TYPE_CALL") return m.direction === "inbound" ? "Incoming call" : "Outgoing call";
  const t = htmlToText(m.body).trim();
  return t || (m.attachments.length ? "" : "(no text)");
}

/** GHL logs things like "Opportunity created" into the conversation; those aren't texts. */
const isActivity = (m: Message) => /ACTIVITY|INTERNAL_COMMENT|NO_SHOW/.test(m.type);

const POLL_MS = 10_000;

/**
 * A two-way text conversation with one customer, live from GHL. New replies
 * show up on their own while the thread is open; sending goes through GHL
 * from the business number, exactly like texting from the GHL app.
 */
export function ChatThread({
  contactId,
  firstName: firstNameProp,
  phone: phoneProp,
  dnd: dndProp,
  when,
  templates = ["onmyway", "reminder", "late", "done", "review", "followup"],
  fill: fillHeight = false,
  onActivity,
  actions,
}: {
  contactId: string;
  firstName: string;
  phone: string | null;
  dnd: boolean;
  when?: string | null;
  templates?: string[];
  /** Grow to fill the parent (Messages page) instead of a fixed-height card (profile). */
  fill?: boolean;
  /** Called after a send or when new messages arrive, so a list beside the thread can refresh. */
  onActivity?: () => void;
  /** Extra links shown in the header (e.g. "Profile" on the Messages page). */
  actions?: ReactNode;
}) {
  const [data, setData] = useState<ThreadData | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quick, setQuick] = useState(false);
  const [pending, start] = useTransition();
  const scroller = useRef<HTMLDivElement>(null);
  const lastId = useRef<string | null>(null);
  const atBottom = useRef(true);

  const load = useCallback(
    async (markRead: boolean) => {
      const d = await getThread(contactId, { markRead });
      setData(d);
      const newest = d.messages.at(-1)?.id ?? null;
      if (lastId.current && newest && newest !== lastId.current) onActivity?.();
      lastId.current = newest;
    },
    [contactId, onActivity],
  );

  // Open (and mark read), then keep checking for replies while this tab is visible.
  useEffect(() => {
    lastId.current = null;
    setData(null);
    void load(true);
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, POLL_MS);
    const onVis = () => document.visibilityState === "visible" && void load(true);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [load]);

  // Stay pinned to the newest message unless the user scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [data, sending]);

  // The thread's fresh copy of the contact wins over what the page passed in.
  const firstName = data?.contact?.firstName || firstNameProp;
  const phone = data?.contact ? data.contact.phone : phoneProp;
  const dnd = data?.contact ? data.contact.dnd : dndProp;
  const blocked = !phone ? "No phone number in GHL. Add one to text this customer." : dnd ? "On Do Not Disturb in GHL, so texts are blocked." : null;

  const send = () => {
    const body = text.trim();
    if (!body || pending) return;
    setError(null);
    setSending(body);
    setText("");
    atBottom.current = true;
    start(async () => {
      const r = await sendText({ contactId, text: body });
      if (r.error) {
        setError(r.error);
        setText(body); // give it back so nothing is lost
      } else {
        await load(false);
        onActivity?.();
      }
      setSending(null);
    });
  };

  const messages = data?.messages ?? [];

  return (
    <div
      className={`flex min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[var(--shadow-card)] ${fillHeight ? "h-full" : ""}`}
    >
      <div id="text" className="flex shrink-0 items-center justify-between gap-2 border-b border-line-soft px-4 py-3">
        <div className="flex min-w-0 items-center gap-2 text-[15px] font-extrabold">
          <MessageSquare size={16} className="shrink-0 text-blue" aria-hidden />
          <span className="truncate">Texts with {firstName}</span>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          {phone && (
            <a href={`tel:${phone}`} className={`items-center gap-1 text-[12px] font-bold text-muted hover:text-ink ${actions ? "hidden sm:flex" : "flex"}`}>
              <Phone size={12} aria-hidden /> {phone}
            </a>
          )}
          {actions}
        </div>
      </div>

      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
        className={`min-h-0 overflow-y-auto overscroll-contain bg-canvas/60 px-3 py-3 ${fillHeight ? "flex-1" : "h-[380px] max-md:h-[52dvh]"}`}
        role="log"
        aria-label={`Messages with ${firstName}`}
        aria-live="polite"
      >
        {!data ? (
          <div className="space-y-2" aria-hidden>
            <div className="h-10 w-3/5 animate-pulse rounded-2xl bg-hover" />
            <div className="ml-auto h-10 w-2/3 animate-pulse rounded-2xl bg-hover" />
            <div className="h-10 w-1/2 animate-pulse rounded-2xl bg-hover" />
          </div>
        ) : data.error ? (
          <p className="px-1 text-[12.5px] font-semibold text-bad">{data.error}</p>
        ) : messages.length === 0 && !sending ? (
          <p className="px-1 py-6 text-center text-[12.5px] font-semibold text-faint">No messages with {firstName} yet.</p>
        ) : (
          <ol className="flex flex-col gap-1.5">
            {messages.map((m, i) => {
              const newDay = i === 0 || dayKey(m.at) !== dayKey(messages[i - 1].at);
              const mine = m.direction === "outbound";
              const failed = m.status === "failed" || m.status === "undelivered";
              const body = bodyOf(m);
              if (isActivity(m))
                return (
                  <li key={m.id} className="flex flex-col">
                    {newDay && (
                      <div className="my-2 self-center rounded-full bg-hover px-2.5 py-0.5 text-[10.5px] font-extrabold tracking-[0.4px] text-muted uppercase">
                        {dayLabel(m.at)}
                      </div>
                    )}
                    <div className="my-0.5 self-center px-2 text-center text-[11px] font-bold text-faint">
                      {body} · {timeFmt.format(new Date(m.at))}
                    </div>
                  </li>
                );
              return (
                <li key={m.id} className="flex flex-col">
                  {newDay && (
                    <div className="my-2 self-center rounded-full bg-hover px-2.5 py-0.5 text-[10.5px] font-extrabold tracking-[0.4px] text-muted uppercase">
                      {dayLabel(m.at)}
                    </div>
                  )}
                  <div className={`flex max-w-[84%] flex-col ${mine ? "items-end self-end" : "items-start self-start"}`}>
                    <div
                      className={`rounded-2xl px-3 py-2 text-[13.5px] leading-snug font-semibold break-words whitespace-pre-line ${
                        mine ? "rounded-br-md bg-blue text-white" : "rounded-bl-md border border-line bg-surface text-ink"
                      } ${failed ? "opacity-70" : ""}`}
                    >
                      {m.type === "TYPE_EMAIL" && (
                        <span className={`mb-0.5 flex items-center gap-1 text-[10.5px] font-extrabold uppercase ${mine ? "text-white/80" : "text-muted"}`}>
                          <Mail size={11} aria-hidden /> Email
                        </span>
                      )}
                      {m.attachments.map((a) =>
                        /\.(jpe?g|png|gif|webp|heic)(\?|$)/i.test(a) || a.includes("team-photo") ? (
                          // eslint-disable-next-line @next/next/no-img-element -- remote MMS media from GHL
                          <img key={a} src={a} alt="Picture sent with the text" className="mb-1 max-h-48 rounded-xl object-cover" />
                        ) : (
                          <a key={a} href={a} target="_blank" rel="noreferrer" className="mb-1 block underline">
                            Attachment
                          </a>
                        ),
                      )}
                      {body}
                    </div>
                    <span className={`mt-0.5 px-1 text-[10.5px] font-bold ${failed ? "text-bad" : "text-faint"}`}>
                      {timeFmt.format(new Date(m.at))}
                      {failed ? " · not delivered" : ""}
                    </span>
                  </div>
                </li>
              );
            })}
            {sending && (
              <li className="flex max-w-[84%] flex-col items-end self-end">
                <div className="rounded-2xl rounded-br-md bg-blue/70 px-3 py-2 text-[13.5px] leading-snug font-semibold break-words whitespace-pre-line text-white">
                  {sending}
                </div>
                <span className="mt-0.5 px-1 text-[10.5px] font-bold text-faint">Sending…</span>
              </li>
            )}
          </ol>
        )}
      </div>

      <div className="shrink-0 border-t border-line-soft bg-surface px-3 pt-2 pb-3">
        {blocked ? (
          <p className="py-1 text-[12.5px] font-semibold text-warn">{blocked}</p>
        ) : (
          <>
            <button
              type="button"
              aria-expanded={quick}
              onClick={() => setQuick((v) => !v)}
              className="mb-1.5 min-h-9 cursor-pointer text-[12px] font-extrabold text-blue md:hidden"
            >
              {quick ? "Hide quick replies" : "Quick replies"}
            </button>
            <div className={`mb-2 flex flex-wrap gap-1.5 ${quick ? "" : "max-md:hidden"}`}>
              {TEMPLATES.filter((t) => templates.includes(t.id)).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setText(fill(t.text, { first: firstName, when }));
                    setQuick(false);
                  }}
                  className="cursor-pointer rounded-full border border-line-field px-2.5 py-1.5 text-[11.5px] font-extrabold whitespace-nowrap text-ink-2 hover:border-brand hover:text-brand-deep"
                >
                  {t.label}
                </button>
              ))}
            </div>
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
            >
              <textarea
                rows={1}
                value={text}
                aria-label={`Text message to ${firstName}`}
                placeholder={`Text ${firstName}…`}
                onChange={(e) => {
                  setText(e.target.value);
                  setError(null);
                }}
                onKeyDown={(e) => {
                  // Desktop: Enter sends, Shift+Enter adds a line. Phones keep Enter for new lines.
                  if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) {
                    e.preventDefault();
                    send();
                  }
                }}
                className="field-sizing-content max-h-36 min-h-11 flex-1 resize-none rounded-[20px] border border-line-field bg-surface px-3.5 py-2.5 text-[13.5px] font-semibold text-ink focus:border-sky focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Send text"
                disabled={!text.trim() || pending}
                className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-gradient-to-b from-brand-hi to-brand text-white shadow-[var(--shadow-brand)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ArrowUp size={20} strokeWidth={2.6} aria-hidden />
              </button>
            </form>
            {text.length > 160 && (
              <p className="mt-1 text-right text-[11px] font-bold text-faint">
                {text.length} characters · sends as {Math.ceil(text.length / 153)} texts
              </p>
            )}
            {error && (
              <div className="mt-2">
                <Notice tone="error">{error}</Notice>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
