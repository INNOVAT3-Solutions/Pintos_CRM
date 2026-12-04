"use client";

import { useState, useTransition } from "react";
import type { MessageSettings } from "@/lib/messages/settings";
import { updateMessageSettings } from "@/lib/messages/scheduled-actions";
import { Button, Card, Notice, SectionLabel } from "@/components/ui";

const input =
  "w-full rounded-lg border border-line-field bg-surface px-3 py-2 text-[13.5px] font-semibold text-ink focus:border-sky focus:outline-none disabled:bg-field";

export function MessageSettingsForm({ initial, canEdit }: { initial: MessageSettings; canEdit: boolean }) {
  const [s, setS] = useState(initial);
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (patch: Partial<MessageSettings["postJob"]>) => {
    setS((x) => ({ ...x, postJob: { ...x.postJob, ...patch } }));
    setMsg(null);
  };
  const p = s.postJob;
  const setA = (patch: Partial<MessageSettings["appointment"]>) => {
    setS((x) => ({ ...x, appointment: { ...x.appointment, ...patch } }));
    setMsg(null);
  };
  const a = s.appointment;
  const done = s.jobDone;
  const setDone = (patch: Partial<MessageSettings["jobDone"]>) => {
    setS((x) => ({ ...x, jobDone: { ...x.jobDone, ...patch } }));
    setMsg(null);
  };
  const crew = s.crewAlert;
  const setCrew = (patch: Partial<MessageSettings["crewAlert"]>) => {
    setS((x) => ({ ...x, crewAlert: { ...x.crewAlert, ...patch } }));
    setMsg(null);
  };
  const setPerson = (i: number, patch: Partial<MessageSettings["crewAlert"]["recipients"][number]>) =>
    setCrew({ recipients: crew.recipients.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const apptText = (label: string, key: "requestText" | "confirmedText" | "onMyWayText", hint?: string) => (
    <label className="mt-3 block">
      <span className="mb-1 block text-[12.5px] font-extrabold text-ink-2">{label}</span>
      <textarea rows={3} disabled={!canEdit} value={a[key]} onChange={(e) => setA({ [key]: e.target.value })} className={input} />
      <span className="mt-1 block text-[11.5px] font-semibold text-faint">
        {hint ? `${hint} ` : ""}
        {a[key].length}/600
      </span>
    </label>
  );

  return (
    <div className="flex flex-col gap-3.5">
      {!canEdit && <Notice tone="info">Only admins can change these.</Notice>}
      <Card>
        <SectionLabel>When a customer accepts</SectionLabel>
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-[14px] font-extrabold text-ink">
          <input type="checkbox" className="size-4 accent-brand" disabled={!canEdit} checked={crew.enabled} onChange={(e) => setCrew({ enabled: e.target.checked })} />
          Text the crew when a customer accepts an estimate online
        </label>
        <p className="mt-1 ml-6 text-[12px] font-semibold text-muted">
          They get the customer&apos;s name, the services they bought and a link straight to the new job in the CRM.
        </p>
        <div className="mt-3">
          <span className="mb-1 block text-[12.5px] font-extrabold text-ink-2">Who to text</span>
          {crew.recipients.length === 0 && <p className="mb-2 text-[12.5px] font-semibold text-faint">No one yet. Add Nick and anyone else who should know.</p>}
          <ul className="space-y-2">
            {crew.recipients.map((r, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <input
                  aria-label={`Name ${i + 1}`}
                  placeholder="Name"
                  disabled={!canEdit}
                  value={r.name}
                  onChange={(e) => setPerson(i, { name: e.target.value })}
                  className={`${input} min-w-[140px] flex-1`}
                />
                <input
                  aria-label={`Mobile number for ${r.name || `person ${i + 1}`}`}
                  placeholder="Mobile, e.g. (305) 555-0123"
                  inputMode="tel"
                  autoComplete="off"
                  disabled={!canEdit}
                  value={r.phone}
                  onChange={(e) => setPerson(i, { phone: e.target.value })}
                  className={`${input} min-w-[170px] flex-1`}
                />
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setCrew({ recipients: crew.recipients.filter((_, j) => j !== i) })}
                    className="min-h-10 rounded-lg px-3 text-[12.5px] font-extrabold text-bad hover:bg-bad-tint"
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
          {canEdit && crew.recipients.length < 10 && (
            <button
              type="button"
              onClick={() => setCrew({ recipients: [...crew.recipients, { name: "", phone: "" }] })}
              className="mt-2 min-h-10 rounded-lg border border-line-field px-3 text-[12.5px] font-extrabold text-blue hover:bg-hover"
            >
              + Add a person
            </button>
          )}
          <p className="mt-2 text-[11.5px] font-semibold text-faint">
            GHL can only text its contacts, so each person is saved in GHL as a contact tagged &ldquo;pintos-team&rdquo;. They&apos;re kept out of the
            CRM&apos;s customer list.
          </p>
        </div>
        <label className="mt-3 block">
          <span className="mb-1 block text-[12.5px] font-extrabold text-ink-2">Text</span>
          <textarea rows={3} disabled={!canEdit} value={crew.text} onChange={(e) => setCrew({ text: e.target.value })} className={input} />
          <span className="mt-1 block text-[11.5px] font-semibold text-faint">
            Must include {"{link}"}. {"{name}"} = crew member&apos;s first name · {"{customer}"} = customer&apos;s name · {"{number}"} = estimate number ·{" "}
            {"{services}"} = what they bought · {"{address}"} = service address · {"{link}"} = the job in the CRM. {crew.text.length}/600
          </span>
        </label>
      </Card>
      <Card>
        <SectionLabel>Appointment confirmations</SectionLabel>
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-[14px] font-extrabold text-ink">
          <input type="checkbox" className="size-4 accent-brand" disabled={!canEdit} checked={a.askByDefault} onChange={(e) => setA({ askByDefault: e.target.checked })} />
          When a job is scheduled, text the customer a link to confirm
        </label>
        <p className="mt-1 ml-6 text-[12px] font-semibold text-muted">Ticked by default on the Schedule form; untick it there to skip a job.</p>
        {apptText("Confirmation request", "requestText", "Must include {link}. Customers can also just reply YES.")}
        {apptText("After they confirm", "confirmedText")}
        {apptText("On my way", "onMyWayText", "Sent from the job page with the On my way button.")}
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-[13px] font-bold text-ink-2">
          <input type="checkbox" className="size-4 accent-brand" disabled={!canEdit} checked={a.sendPhoto} onChange={(e) => setA({ sendPhoto: e.target.checked })} />
          Send the crew member&apos;s photo with &ldquo;After they confirm&rdquo; and &ldquo;On my way&rdquo;
        </label>
        <p className="mt-1 ml-6 text-[12px] font-semibold text-muted">
          Photos and the name customers see are set on the <a href="/team" className="font-extrabold text-blue hover:underline">Team page</a>.
        </p>
        <p className="mt-3 text-[11.5px] font-semibold text-faint">
          {"{first}"} = first name · {"{company}"} = Pinto&apos;s Pressure Washing · {"{when}"} = day and time · {"{address}"} = service address · {"{tech}"} = who&apos;s coming · {"{link}"} = confirm page
        </p>
      </Card>
      <Card>
        <SectionLabel>After a job is done</SectionLabel>
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-[14px] font-extrabold text-ink">
          <input type="checkbox" className="size-4 accent-brand" disabled={!canEdit} checked={done.enabled} onChange={(e) => setDone({ enabled: e.target.checked })} />
          Text the before &amp; after photos when a job is marked done
        </label>
        <p className="mt-1 text-[12px] font-semibold text-muted">
          Goes out right away, with the first after photo attached and a link to the before &amp; after page. Only when the crew added after photos to the job.
        </p>
        <label className="mt-3 block">
          <span className="mb-1 block text-[12.5px] font-extrabold text-ink-2">Before &amp; after text</span>
          <textarea rows={3} disabled={!canEdit} value={done.text} onChange={(e) => setDone({ text: e.target.value })} className={input} />
          <span className="mt-1 block text-[11.5px] font-semibold text-faint">
            {"{first}"} = first name · {"{company}"} = Pinto&apos;s Pressure Washing · {"{link}"} = the before &amp; after page (required). {done.text.length}/600
          </span>
        </label>
        <div className="my-4 border-t border-line-soft" />
        <label className="flex cursor-pointer items-center gap-2 text-[14px] font-extrabold text-ink">
          <input type="checkbox" className="size-4 accent-brand" disabled={!canEdit} checked={p.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          Send a check-in text after each completed job
        </label>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[12.5px] font-extrabold text-ink-2">Send it</span>
            <div className="relative">
              <input
                inputMode="numeric"
                disabled={!canEdit}
                value={String(p.delayHours)}
                onChange={(e) => set({ delayHours: Math.max(1, Math.min(168, Number(e.target.value.replace(/\D/g, "")) || 1)) })}
                className={`${input} pr-32`}
              />
              <span className="pointer-events-none absolute top-2 right-3 text-[12.5px] font-bold text-faint">hours after End job</span>
            </div>
          </label>
          <label className="flex cursor-pointer items-center gap-2 self-end pb-2 text-[13px] font-bold text-ink-2">
            <input type="checkbox" className="size-4 accent-brand" disabled={!canEdit} checked={p.includePlanVisits} onChange={(e) => set({ includePlanVisits: e.target.checked })} />
            Also after Care Plan visits
          </label>
        </div>
        <label className="mt-3 block">
          <span className="mb-1 block text-[12.5px] font-extrabold text-ink-2">Text</span>
          <textarea rows={5} disabled={!canEdit} value={p.text} onChange={(e) => set({ text: e.target.value })} className={input} />
          <span className="mt-1 block text-[11.5px] font-semibold text-faint">
            {"{first}"} = customer&apos;s first name · {"{company}"} = Pinto&apos;s Pressure Washing · {"{best_discount}"} = biggest Care Plan discount (e.g. 20%). {p.text.length}/900
          </span>
        </label>
      </Card>
      {msg?.ok && <Notice tone="ok">{msg.ok}</Notice>}
      {msg?.error && <Notice tone="error">{msg.error}</Notice>}
      {canEdit && (
        <div>
          <Button disabled={pending} onClick={() => start(async () => setMsg(await updateMessageSettings(s)))}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      )}
    </div>
  );
}
