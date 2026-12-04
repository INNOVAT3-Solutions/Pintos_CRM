"use client";

import { useState, useTransition } from "react";
import { cancelScheduledMessage } from "@/lib/messages/scheduled-actions";
import { Card, Notice, Pill, SectionLabel } from "@/components/ui";

export interface ScheduledTextView {
  id: string;
  status: "pending" | "sending" | "sent" | "failed" | "cancelled";
  when: string;
  text: string;
  error: string | null;
}

const TONE = { pending: "warn", sending: "warn", sent: "good", failed: "bad", cancelled: "neutral" } as const;
const LABEL = { pending: "Scheduled", sending: "Sending", sent: "Sent", failed: "Not sent", cancelled: "Cancelled" } as const;

/** The automatic follow-up text for a job: what it says, when it goes, and a way to stop it. */
export function ScheduledText({ msg }: { msg: ScheduledTextView }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok?: string; error?: string } | null>(null);
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <SectionLabel>Follow-up text</SectionLabel>
        <Pill tone={TONE[msg.status]}>{LABEL[msg.status]}</Pill>
      </div>
      <div className="mt-1 text-[12.5px] font-bold text-ink-2">
        {msg.status === "pending" ? `Goes out ${msg.when}` : msg.status === "sent" ? `Sent ${msg.when}` : msg.error ? `Problem: ${msg.error}` : ""}
      </div>
      <p className="mt-2 rounded-xl bg-[#EAF4FB] px-3 py-2 text-[12.5px] font-semibold whitespace-pre-line text-ink">{msg.text}</p>
      {msg.status === "pending" && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setResult(await cancelScheduledMessage(msg.id)); // revalidates the job page itself
            })
          }
          className="mt-2 cursor-pointer text-[12.5px] font-bold text-muted underline hover:text-bad"
        >
          {pending ? "Cancelling…" : "Don't send it"}
        </button>
      )}
      {result?.error && <Notice tone="error">{result.error}</Notice>}
    </Card>
  );
}
