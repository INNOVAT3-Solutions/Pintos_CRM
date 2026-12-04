"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Check, CircleCheck, Play, X } from "lucide-react";
import { JobTimer } from "@/components/job-timer";
import { Button, Card, Notice } from "@/components/ui";
import { fmtDuration } from "@/lib/format";
import { discardSection, finishSection, markServiceDone, removeSection, startSection } from "@/lib/jobs/section-actions";
import type { JobResult } from "@/lib/jobs/actions";
import { PLACES, type SectionView, type ServiceTiming } from "@/lib/jobs/sections";

const chip = (on: boolean) =>
  `min-h-12 cursor-pointer rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
    on ? "border-navy bg-navy text-white" : "border-line-field bg-surface text-ink hover:bg-hover"
  }`;

/**
 * The work, one section at a time. The crew picks a service and where on the property,
 * starts the clock when the washing starts, and finishes that section before the next.
 * On the first visit every section is timed: that becomes the house's record for scheduling.
 * On later visits, services the house was already timed for can be marked done without the clock.
 */
export function JobSections({
  jobId,
  services,
  sections,
  firstVisit,
  timedOn,
}: {
  jobId: string;
  services: ServiceTiming[];
  sections: SectionView[];
  /** The house has no timed record yet. */
  firstVisit: boolean;
  /** "job #1001 on Dec 4" when it does. */
  timedOn: string | null;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<JobResult | null>(null);
  const run = (fn: () => Promise<JobResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (!r.error) after?.();
    });

  const open = sections.find((s) => !s.endedAt) ?? null;
  // When a clock starts, bring it to the top of the screen: it's the only thing that matters now.
  const hero = useRef<HTMLDivElement>(null);
  const openId = open?.id;
  useEffect(() => {
    if (!openId) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    hero.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [openId]);
  const finished = sections.filter((s) => s.endedAt);
  const doneFor = (service: string) => finished.filter((s) => s.service === service);
  const needsClock = (t: ServiceTiming) => !t.record;
  // Default to the first service with nothing done yet.
  const firstOpen = services.find((t) => !doneFor(t.service).length)?.service ?? services[0]?.service ?? "";
  const [service, setService] = useState(firstOpen);
  const [place, setPlace] = useState<string>("");
  // After a service is done, move to the next one nothing has been done for yet (the crew can still pick any).
  const moveOn = (justDone: string) => {
    const next = services.find((t) => t.service !== justDone && !doneFor(t.service).length);
    if (next) setService(next.service);
    setPlace("");
  };
  const picked = services.find((t) => t.service === service) ?? null;
  const workedMs = finished.reduce((s, x) => s + (x.ms ?? 0), 0);
  const allDone = services.length > 0 && services.every((t) => doneFor(t.service).length > 0);

  const messages = (
    <>
      {result?.error && <Notice tone="error">{result.error}</Notice>}
      {result?.ok && result.ok !== "Saved." && <Notice tone="ok">{result.ok}</Notice>}
    </>
  );

  return (
    <div className="flex flex-col gap-3.5" data-testid="job-sections">
      {open ? (
        /* ---- the one thing on screen while a section runs ---- */
        <div ref={hero} className="brand-texture scroll-mt-4 rounded-2xl bg-navy p-5 text-white shadow-[var(--shadow-card)]">
          <div className="text-[11px] font-extrabold tracking-[1px] text-white/70 uppercase">Now washing</div>
          <div className="text-[19px] leading-tight font-extrabold">
            {open.service} · {open.place}
          </div>
          <div className="my-2 text-[44px] leading-none font-extrabold" data-testid="section-clock">
            <JobTimer since={open.startedAt!} />
          </div>
          <Button className="min-h-14 w-full text-[17px]" disabled={pending} onClick={() =>
              run(
                () => finishSection(jobId),
                () => moveOn(open.service),
              )
            } data-testid="finish-section">
            <CircleCheck size={19} aria-hidden /> {pending ? "Saving…" : "Done with this section"}
          </Button>
          <p className="mt-2 text-center text-[12px] font-semibold text-white/70">Finish this section before starting the next one.</p>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm(`Throw away the clock for ${open.service} · ${open.place}? Nothing is saved for it.`)) run(() => discardSection(jobId));
            }}
            className="mx-auto mt-1 block min-h-10 cursor-pointer px-2 text-[12.5px] font-bold text-white/80 underline underline-offset-2 hover:text-white"
          >
            Started by mistake
          </button>
        </div>
      ) : (
        /* ---- pick the next section ---- */
        <Card className="border-brand/40">
          <div className="text-[17px] font-extrabold text-ink">{allDone ? "Anything else to wash?" : finished.length ? "Next section" : "Where are you starting?"}</div>
          <p className="mb-3 text-[12.5px] font-semibold text-muted">
            {firstVisit
              ? "First visit to this house: time every section. The clock runs only while you wash, and the times become this house's record for scheduling."
              : `This house was timed on ${timedOn}. Only services new to the house need the clock; the rest you can mark done.`}
          </p>

          <fieldset>
            <legend className="mb-1.5 text-[11px] font-extrabold tracking-[1px] text-muted uppercase">1 · Service</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {services.map((t) => {
                const done = doneFor(t.service);
                const ms = done.reduce((s, x) => s + (x.ms ?? 0), 0);
                const on = t.service === service;
                return (
                  <button key={t.service} type="button" aria-pressed={on} onClick={() => setService(t.service)} className={chip(on)}>
                    <span className="flex items-center gap-1.5 text-[14px] font-extrabold">
                      {done.length > 0 && <Check size={15} strokeWidth={3} className={on ? "text-white" : "text-good"} aria-label="Done" />}
                      {t.service}
                    </span>
                    <span className={`block text-[11.5px] font-bold ${on ? "text-white/75" : "text-muted"}`}>
                      {done.length
                        ? `${done.length} section${done.length === 1 ? "" : "s"}${ms ? ` · ${fmtDuration(ms)}` : ""}`
                        : t.record
                          ? `Usually ${fmtDuration(t.record.ms)} here`
                          : "Not timed here yet"}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="mt-3.5">
            <legend className="mb-1.5 text-[11px] font-extrabold tracking-[1px] text-muted uppercase">2 · Where on the property</legend>
            <div className="grid grid-cols-3 gap-2">
              {PLACES.map((p) => {
                const did = finished.some((s) => s.service === service && s.place === p);
                return (
                  <button key={p} type="button" aria-pressed={p === place} onClick={() => setPlace(p)} className={`${chip(p === place)} text-center text-[13px] font-extrabold`}>
                    {p}
                    {did && <span className={`block text-[10.5px] font-bold ${p === place ? "text-white/75" : "text-good"}`}>done</span>}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <Button
            className="mt-4 min-h-14 w-full text-[17px]"
            disabled={pending || !service || !place}
            onClick={() => run(() => startSection(jobId, service, place))}
            data-testid="start-section"
          >
            <Play size={18} fill="currentColor" aria-hidden />
            {pending ? "Starting…" : !place ? "Pick where to start the clock" : `Start the clock: ${service} · ${place}`}
          </Button>
          {picked && !needsClock(picked) && doneFor(picked.service).length === 0 && (
            <Button
              variant="secondary"
              className="mt-2 w-full"
              disabled={pending}
              onClick={() => run(() => markServiceDone(jobId, picked.service), () => moveOn(picked.service))}
              data-testid="mark-done-untimed"
            >
              <Check size={16} aria-hidden /> {picked.service} done, no clock needed
            </Button>
          )}
        </Card>
      )}

      {messages}

      {finished.length > 0 && (
        <Card>
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <div className="text-[15px] font-extrabold">Done so far</div>
            {workedMs > 0 && <div className="text-[13px] font-extrabold text-ink">Washing time {fmtDuration(workedMs)}</div>}
          </div>
          <ul>
            {finished.map((s) => (
              <li key={s.id} className="flex min-h-11 items-center gap-2 border-b border-line-soft py-1.5 last:border-0">
                <span className="flex-1 text-[13.5px] font-bold text-ink">
                  {s.service}
                  {s.place && <span className="font-semibold text-muted"> · {s.place}</span>}
                </span>
                <span className="text-[13px] font-extrabold text-ink-2 tabular-nums">{s.ms ? fmtDuration(s.ms) : "No clock"}</span>
                <button
                  type="button"
                  aria-label={`Remove ${s.service}${s.place ? ` · ${s.place}` : ""}`}
                  disabled={pending}
                  onClick={() => {
                    if (window.confirm(`Remove ${s.service}${s.place ? ` · ${s.place}` : ""}${s.ms ? ` (${fmtDuration(s.ms)})` : ""}?`)) run(() => removeSection(jobId, s.id));
                  }}
                  className="grid size-10 cursor-pointer place-items-center rounded-lg text-muted hover:bg-hover hover:text-bad"
                >
                  <X size={16} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
