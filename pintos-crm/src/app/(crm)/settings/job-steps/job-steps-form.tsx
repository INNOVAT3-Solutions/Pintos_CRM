"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { updateJobProtocol } from "@/lib/jobs/protocol-actions";
import { Button, Card, Notice, SectionLabel } from "@/components/ui";

const input =
  "w-full rounded-lg border border-line-field bg-surface px-3 py-2 text-[13.5px] font-semibold text-ink focus:border-sky focus:outline-none disabled:bg-field";

/** The standard steps for every job, in order. */
export function JobStepsForm({ initial, canEdit }: { initial: string[]; canEdit: boolean }) {
  const [steps, setSteps] = useState(initial);
  const [draft, setDraft] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [pending, start] = useTransition();
  const change = (next: string[]) => {
    setSteps(next);
    setMsg(null);
  };
  const move = (i: number, d: -1 | 1) => {
    const next = [...steps];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    change(next);
  };

  return (
    <div className="flex flex-col gap-3.5">
      {!canEdit && <Notice tone="info">Only admins can change the job steps.</Notice>}
      <Card>
        <SectionLabel>Every job</SectionLabel>
        <p className="mt-1 text-[12.5px] font-semibold text-muted">
          Shown in the job&apos;s Work step as a checklist, before the services the customer bought. The crew ticks each one off.
        </p>
        {steps.length === 0 && <p className="mt-3 text-[12.5px] font-semibold text-faint">No steps yet. Add the things your crew should do on every job.</p>}
        <ol className="mt-3 space-y-2">
          {steps.map((s, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="w-6 shrink-0 text-right text-[12.5px] font-extrabold text-muted">{i + 1}.</span>
              <input aria-label={`Step ${i + 1}`} disabled={!canEdit} value={s} onChange={(e) => change(steps.map((x, j) => (j === i ? e.target.value : x)))} className={input} />
              {canEdit && (
                <span className="flex shrink-0">
                  <button type="button" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} className="flex size-10 items-center justify-center rounded-lg text-ink-2 hover:bg-hover disabled:opacity-30">
                    <ArrowUp size={15} aria-hidden />
                  </button>
                  <button type="button" aria-label={`Move step ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)} className="flex size-10 items-center justify-center rounded-lg text-ink-2 hover:bg-hover disabled:opacity-30">
                    <ArrowDown size={15} aria-hidden />
                  </button>
                  <button type="button" aria-label={`Remove step ${i + 1}`} onClick={() => change(steps.filter((_, j) => j !== i))} className="flex size-10 items-center justify-center rounded-lg text-subtle hover:text-bad">
                    <Trash2 size={15} aria-hidden />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ol>
        {canEdit && (
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.trim()) return;
              change([...steps, draft.trim()]);
              setDraft("");
            }}
          >
            <input value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="New step" placeholder="Add a step, e.g. Pre-wet the plants" className={input} />
            <button type="submit" className="flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-line-field px-3 text-[13px] font-extrabold text-blue hover:bg-hover">
              <Plus size={15} aria-hidden /> Add
            </button>
          </form>
        )}
      </Card>
      {msg?.ok && <Notice tone="ok">{msg.ok}</Notice>}
      {msg?.error && <Notice tone="error">{msg.error}</Notice>}
      {canEdit && (
        <div>
          <Button disabled={pending} onClick={() => start(async () => setMsg(await updateJobProtocol({ steps: steps.map((s) => s.trim()).filter(Boolean) })))}>
            {pending ? "Saving…" : "Save job steps"}
          </Button>
        </div>
      )}
    </div>
  );
}
