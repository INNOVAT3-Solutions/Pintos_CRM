"use client";

import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { JobTimer } from "@/components/job-timer";
import { fmtDuration } from "@/lib/format";

export interface WalkStep {
  id: string;
  label: string;
  /** Shown beside the label once there's something to show, e.g. "3 photos" or "4/6". */
  status?: string;
  /** The step's job is done (photo taken, checklist complete…). */
  complete?: boolean;
  content: React.ReactNode;
}

/**
 * A started job, one step at a time: before photos → the work → after photos → finish.
 * The section clock stays on top (it runs only while a section is being washed), the step tabs let the crew jump around, and Back / Next sit at the
 * bottom of the screen. The step is remembered on this phone, so a reload lands in the same place.
 */
export function JobWalkthrough({
  jobId,
  clock,
  workedMs,
  steps,
}: {
  jobId: string;
  /** The section being washed right now (the clock only runs then). */
  clock: { label: string; since: string } | null;
  /** Washing time of finished sections. */
  workedMs: number;
  steps: WalkStep[];
}) {
  const key = `job-step:${jobId}`;
  const [ix, setIx] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const saved = Number(window.localStorage.getItem(key));
    if (saved > 0 && saved < steps.length) setIx(saved);
  }, [key, steps.length]);
  const go = (i: number) => {
    const n = Math.max(0, Math.min(steps.length - 1, i));
    setIx(n);
    window.localStorage.setItem(key, String(n));
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }));
  };
  const step = steps[ix];

  return (
    <div ref={top} className="flex scroll-mt-4 flex-col gap-3.5" data-testid="job-walkthrough">
      <div className="rounded-2xl border border-brand/40 bg-brand-tint px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="truncate text-[11px] font-extrabold tracking-[1px] text-brand-deep uppercase">{clock ? `Washing · ${clock.label}` : "On the job · clock off"}</div>
            <div className="text-[28px] leading-tight font-extrabold text-ink">
              {clock ? <JobTimer since={clock.since} /> : workedMs ? fmtDuration(workedMs) : "0:00:00"}
            </div>
            {!clock && (
              <div className="text-[11.5px] font-bold text-ink-2">{workedMs ? "washed so far" : "Starts when you start a section"}</div>
            )}
          </div>
          <div className="shrink-0 text-right text-[12px] font-extrabold text-brand-deep">
            Step {ix + 1} of {steps.length}
          </div>
        </div>
        <ol className="mt-2.5 grid gap-1.5" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Job steps">
          {steps.map((s, i) => {
            const current = i === ix;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => go(i)}
                  aria-current={current ? "step" : undefined}
                  className={`flex min-h-12 w-full cursor-pointer flex-col items-center justify-center rounded-lg px-1 text-center transition-colors ${
                    current ? "bg-navy text-white" : s.complete ? "bg-surface text-good" : "bg-surface/70 text-ink-2 hover:bg-surface"
                  }`}
                >
                  <span className="flex items-center gap-1 text-[12.5px] leading-tight font-extrabold">
                    {s.complete && !current && <Check size={13} strokeWidth={3} aria-hidden />}
                    {s.label}
                  </span>
                  {s.status && <span className={`text-[10.5px] font-bold ${current ? "text-white/75" : "text-muted"}`}>{s.status}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <div key={step.id} className="flex flex-col gap-3.5">
        {step.content}
      </div>

      {ix < steps.length - 1 && (
        <div className="sticky bottom-3 z-20 flex gap-2 rounded-2xl border border-line bg-surface/95 p-2.5 shadow-[0_-8px_24px_rgba(16,42,67,0.08)] backdrop-blur">
          {ix > 0 && (
            <button type="button" onClick={() => go(ix - 1)} className="min-h-12 cursor-pointer rounded-xl border border-line-field px-4 text-[14px] font-extrabold text-ink hover:bg-hover">
              Back
            </button>
          )}
          <button
            type="button"
            onClick={() => go(ix + 1)}
            className="min-h-12 flex-1 cursor-pointer rounded-xl bg-gradient-to-b from-brand-hi to-brand px-5 text-[15px] font-extrabold text-white shadow-[var(--shadow-brand)]"
          >
            Next: {steps[ix + 1].label} →
          </button>
        </div>
      )}
      {ix === steps.length - 1 && ix > 0 && (
        <button type="button" onClick={() => go(ix - 1)} className="self-start text-[13px] font-extrabold text-blue hover:text-brand">
          ← Back to {steps[ix - 1].label.toLowerCase()}
        </button>
      )}
    </div>
  );
}
