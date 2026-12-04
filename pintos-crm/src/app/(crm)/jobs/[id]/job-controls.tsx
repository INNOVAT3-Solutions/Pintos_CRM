"use client";

import { useState, useTransition } from "react";
import { CircleCheck, Play, Plus, Trash2 } from "lucide-react";
import type { ChecklistItem, JobStatus } from "@/lib/db/schema";
import { saveChecklist, saveJobNotes, scheduleJob, setJobStatus, unscheduleJob, type JobResult } from "@/lib/jobs/actions";
import { Button, Card, Notice } from "@/components/ui";

interface JobView {
  id: string;
  status: JobStatus;
  checklist: ChecklistItem[];
  notes: string;
  calendarId: string | null;
  assignedUserId: string | null;
  date: string;
  time: string;
  hours: number;
  startedAt: string | null;
}

const input =
  "w-full rounded-lg border border-line-field bg-surface px-2.5 py-2 text-[13px] font-semibold text-ink focus:border-sky focus:outline-none disabled:bg-field";

/**
 * The scheduling form (`part="schedule"`). The work itself is in the pieces below
 * (StartJobButton, JobChecklist, CrewNotes, EndJobButton), placed by the job walkthrough.
 */
export function JobControls({
  job,
  calendars,
  users,
  part,
  confirm,
}: {
  job: JobView;
  calendars: { id: string; name: string; isActive: boolean; team: string[] }[];
  users: { id: string; name: string }[];
  part: "schedule";
  /** Scheduling can text the customer a link to confirm. */
  confirm?: { askByDefault: boolean; firstName: string; canText: boolean };
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<JobResult | null>(null);
  const done = job.status === "completed" || job.status === "cancelled";

  const run = (fn: () => Promise<JobResult>) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      // The action's revalidatePath already sends this page's fresh data back; no second round trip.
    });

  const messages = (
    <>
      {result?.error && <Notice tone="error">{result.error}</Notice>}
      {result?.ok && <Notice tone="ok">{result.ok}</Notice>}
      {result?.warning && <div role="status" className="rounded-[10px] bg-warn-tint px-3 py-2.5 text-[12.5px] font-bold text-warn">{result.warning}</div>}
    </>
  );

  /* ---------------- schedule card ---------------- */
  const firstActive = calendars.find((c) => c.isActive)?.id ?? "";
  const [date, setDate] = useState(job.date);
  const [time, setTime] = useState(job.time);
  const [hours, setHours] = useState(String(job.hours));
  const [calendarId, setCalendarId] = useState(job.calendarId ?? firstActive);
  // GHL only accepts assignees who are on the calendar's team.
  const teamOf = (calId: string) => {
    const team = calendars.find((c) => c.id === calId)?.team ?? [];
    return users.filter((u) => team.includes(u.id));
  };
  const [notify, setNotify] = useState(Boolean(confirm?.askByDefault && confirm.canText));
  const [assigned, setAssigned] = useState(job.assignedUserId ?? teamOf(job.calendarId ?? firstActive)[0]?.id ?? "");
  const eligible = teamOf(calendarId);
  const notOnTeam = users.filter((u) => !eligible.some((e) => e.id === u.id));

  if (part === "schedule") {
    if (done) return <p className="mt-1 text-[12.5px] font-semibold text-muted">This job is {job.status}.</p>;
    const inactive = calendars.filter((c) => !c.isActive);
    return (
      <div className="mt-2 space-y-2.5">
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={input} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">Start</span>
            <input type="time" value={time} step={900} onChange={(e) => setTime(e.target.value)} className={input} />
          </label>
        </div>
        <label className="block">
          <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">Length</span>
          <select value={hours} onChange={(e) => setHours(e.target.value)} className={input}>
            {[...new Set(["1", "1.5", "2", "2.5", "3", "4", "5", "6", "8", String(job.hours)])].sort((a, b) => Number(a) - Number(b)).map((h) => (
              <option key={h} value={h}>
                {h} hour{h === "1" ? "" : "s"}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">GHL calendar</span>
          <select
            value={calendarId}
            onChange={(e) => {
              setCalendarId(e.target.value);
              const team = teamOf(e.target.value);
              if (!team.some((u) => u.id === assigned)) setAssigned(team[0]?.id ?? "");
            }}
            className={input}
          >
            {calendars.map((c) => (
              <option key={c.id} value={c.id} disabled={!c.isActive}>
                {c.name}
                {c.isActive ? "" : " (switched off in GHL)"}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[11.5px] font-extrabold text-ink-2">Assigned to</span>
          <select value={assigned} onChange={(e) => setAssigned(e.target.value)} className={input}>
            <option value="">Unassigned</option>
            {eligible.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-[11px] font-semibold text-faint">
            {notOnTeam.length
              ? `${notOnTeam.map((u) => u.name).join(", ")} ${notOnTeam.length > 1 ? "aren't" : "isn't"} on this calendar's team in GHL (GHL → Calendars → Team members).`
              : "Everyone on this calendar's GHL team."}
          </span>
        </label>
        {inactive.length > 0 && (
          <p className="text-[11.5px] font-bold text-warn">
            {inactive.map((c) => `“${c.name}”`).join(", ")} {inactive.length > 1 ? "are" : "is"} switched off in GHL, so it can&apos;t take bookings.
          </p>
        )}
        {confirm?.canText && (
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[13px] font-bold text-ink-2">
            <input type="checkbox" className="size-4 accent-brand" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
            Text {confirm.firstName} a link to confirm
          </label>
        )}
        <Button
          className="w-full"
          disabled={pending || !date || !calendarId}
          onClick={() =>
            run(() => scheduleJob(job.id, { date, time, hours: Number(hours), calendarId, assignedUserId: assigned || null, notify }))
          }
        >
          {pending ? "Booking in GHL…" : job.status === "to_schedule" ? "Schedule on GHL calendar" : "Reschedule"}
        </Button>
        {job.status === "scheduled" && (
          <button
            type="button"
            disabled={pending}
            onClick={() => run(() => unscheduleJob(job.id))}
            className="w-full cursor-pointer text-[12.5px] font-bold text-muted underline hover:text-ink"
          >
            Unschedule (cancels the GHL appointment)
          </button>
        )}
        {messages}
      </div>
    );
  }

  return null;
}

/* ---------------- the work: pieces the walkthrough places one step at a time ---------------- */

/** Runs a job action and shows its result under the control that started it. */
function useJobAction() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<JobResult | null>(null);
  const run = (fn: () => Promise<JobResult>) =>
    start(async () => {
      setResult(await fn());
    });
  const messages = (
    <>
      {result?.error && <Notice tone="error">{result.error}</Notice>}
      {result?.ok && result.ok !== "Saved." && <Notice tone="ok">{result.ok}</Notice>}
      {result?.warning && <div role="status" className="rounded-[10px] bg-warn-tint px-3 py-2.5 text-[12.5px] font-bold text-warn">{result.warning}</div>}
    </>
  );
  return { pending, run, messages };
}

/** The one big button on a scheduled job. Starting the timer opens the walkthrough. */
export function StartJobButton({ jobId }: { jobId: string }) {
  const { pending, run, messages } = useJobAction();
  return (
    <div className="space-y-2">
      <Button className="min-h-14 w-full text-[17px]" disabled={pending} onClick={() => run(() => setJobStatus(jobId, "in_progress"))} data-testid="start-job">
        <Play size={18} fill="currentColor" aria-hidden /> {pending ? "Starting…" : "Start job"}
      </Button>
      {messages}
    </div>
  );
}

/** Less common ways to close a job: tucked under the main action, not next to it. */
export function OtherJobActions({ jobId, status }: { jobId: string; status: JobStatus }) {
  const { pending, run, messages } = useJobAction();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {status === "scheduled" && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Mark this job completed without timing it? Use Start job / End job to build this house's time history.")) run(() => setJobStatus(jobId, "completed"));
            }}
            className="min-h-10 cursor-pointer text-[12.5px] font-bold text-muted underline hover:text-ink"
          >
            Mark completed (not timed)
          </button>
        )}
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (window.confirm("Cancel this job? A booked GHL appointment will be cancelled too.")) run(() => setJobStatus(jobId, "cancelled"));
          }}
          className="min-h-10 cursor-pointer text-[12.5px] font-bold text-bad underline"
        >
          Cancel job
        </button>
      </div>
      {messages}
    </div>
  );
}

/**
 * The job's checklist: the crew's standard steps (Settings → Job steps) first, then the services.
 * `protocol` names which items are standard steps, so they're grouped under "Every job".
 */
export function JobChecklist({ jobId, checklist, protocol, done }: { jobId: string; checklist: ChecklistItem[]; protocol: string[]; done: boolean }) {
  const { pending, run, messages } = useJobAction();
  const [list, setList] = useState(checklist);
  const [newItem, setNewItem] = useState("");
  const save = (next: ChecklistItem[]) => {
    setList(next);
    run(() => saveChecklist(jobId, next));
  };
  const isStd = (t: string) => protocol.includes(t);
  const groups = [
    { title: "Every job", items: list.map((it, i) => ({ it, i })).filter(({ it }) => isStd(it.text)) },
    { title: protocol.length ? "This job" : "", items: list.map((it, i) => ({ it, i })).filter(({ it }) => !isStd(it.text)) },
  ].filter((g) => g.items.length);
  const doneCount = list.filter((i) => i.done).length;

  return (
    <Card>
      <div className="mb-1 flex items-center justify-between">
        <div className="text-[15px] font-extrabold">Checklist</div>
        <span className={`text-[12.5px] font-extrabold ${doneCount === list.length && list.length ? "text-good" : "text-muted"}`}>
          {doneCount}/{list.length} done
        </span>
      </div>
      {groups.map((g) => (
        <div key={g.title} className="mt-2">
          {g.title && <div className="mb-1 text-[11px] font-extrabold tracking-[0.8px] text-muted uppercase">{g.title}</div>}
          <ul className="space-y-1">
            {g.items.map(({ it, i }) => (
              <li key={i}>
                <label className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 ${it.done ? "border-good/30 bg-good-tint" : "border-line bg-surface hover:bg-hover"}`}>
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-[var(--color-good)]"
                    checked={it.done}
                    disabled={done}
                    onChange={(e) => save(list.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))}
                  />
                  <span className={`flex-1 text-[14px] font-bold ${it.done ? "text-muted line-through" : "text-ink"}`}>{it.text}</span>
                  {!done && !isStd(it.text) && (
                    <button
                      type="button"
                      aria-label={`Remove ${it.text}`}
                      onClick={(e) => {
                        e.preventDefault();
                        save(list.filter((_, j) => j !== i));
                      }}
                      className="flex size-9 cursor-pointer items-center justify-center rounded-lg text-subtle hover:text-bad"
                    >
                      <Trash2 size={14} aria-hidden />
                    </button>
                  )}
                </label>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!done && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!newItem.trim()) return;
            save([...list, { text: newItem.trim(), done: false }]);
            setNewItem("");
          }}
        >
          <input value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="Add a step for this job" aria-label="New checklist item" className={input} />
          <button type="submit" aria-label="Add step" className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-line-field hover:bg-hover">
            <Plus size={15} aria-hidden />
          </button>
        </form>
      )}
      {pending && <p className="mt-1 text-[11.5px] font-semibold text-faint">Saving…</p>}
      <div className="mt-2">{messages}</div>
    </Card>
  );
}

export function CrewNotes({ jobId, notes: initial, done }: { jobId: string; notes: string; done: boolean }) {
  const { pending, run, messages } = useJobAction();
  const [notes, setNotes] = useState(initial);
  return (
    <Card>
      <label className="block">
        <span className="mb-1.5 block text-[15px] font-extrabold">Crew notes</span>
        <textarea rows={3} value={notes} disabled={done} onChange={(e) => setNotes(e.target.value)} placeholder="Gate code, chemicals used, issues found…" className={input} />
      </label>
      {!done && notes !== initial && (
        <div className="mt-2">
          <Button variant="secondary" disabled={pending} onClick={() => run(() => saveJobNotes(jobId, notes))}>
            Save notes
          </Button>
        </div>
      )}
      <div className="mt-2">{messages}</div>
    </Card>
  );
}

/**
 * Finishing the job. Ending with no after photos means the customer gets no before & after
 * text (Settings → Automatic texts), so it asks first.
 */
export function EndJobButton({ jobId, afterPhotos }: { jobId: string; afterPhotos: { count: number; textOn: boolean } }) {
  const { pending, run, messages } = useJobAction();
  const endJob = () => {
    if (
      afterPhotos.textOn &&
      afterPhotos.count === 0 &&
      !window.confirm("No after photos yet, so the customer won't get the before & after text. End the job anyway?")
    )
      return;
    run(() => setJobStatus(jobId, "completed"));
  };
  return (
    <div className="space-y-2">
      <Button className="min-h-14 w-full text-[17px]" disabled={pending} onClick={endJob} data-testid="end-job">
        <CircleCheck size={18} aria-hidden /> {pending ? "Saving…" : "End job"}
      </Button>
      {messages}
    </div>
  );
}
