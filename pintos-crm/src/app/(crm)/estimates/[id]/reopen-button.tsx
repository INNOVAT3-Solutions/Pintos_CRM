"use client";

import { useEffect, useState, useTransition } from "react";
import { RotateCcw } from "lucide-react";
import { reopenEstimate, type ReopenResult } from "@/lib/estimates/reopen";
import { Button, Notice } from "@/components/ui";

/** Admin: undo the customer's answer so the estimate can be fixed and sent again. */
export function ReopenButton({
  id,
  number,
  status,
  jobCount,
  show,
}: {
  id: string;
  number: number;
  status: string;
  jobCount: number;
  /** Rendered for every admin, so the result stays on screen after the page refreshes as a draft. */
  show: boolean;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ReopenResult | null>(null);
  const key = `pintos:reopened:${id}`;

  // After reopening, the page reloads fully (the form below holds the old answer until then);
  // the message rides along in sessionStorage so it's still on screen afterwards.
  useEffect(() => {
    const saved = sessionStorage.getItem(key);
    if (saved) setResult({ ok: saved });
  }, [key]);

  const warning =
    status === "accepted"
      ? `Reopen estimate #${number}?\n\nThis undoes the customer's acceptance:\n• voids the unpaid GHL invoice (the old pay link stops working)\n` +
        (jobCount
          ? `• deletes the ${jobCount} unstarted job${jobCount > 1 ? "s" : ""} it created and cancels any GHL appointment\n`
          : "") +
        `• deletes the accepted estimate (and plan schedule) it made in GHL\n• moves the deal back to Estimate Sent\n\nThe estimate becomes a draft. Check it, then Send so the customer can accept again.`
      : `Reopen estimate #${number}?\n\nIt becomes a draft again. Check it, then Send so the customer can answer again.`;

  if (!show && !result) return null;
  return (
    <div className="mt-2" data-testid="reopen-estimate">
      {!result?.ok && (
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => {
            if (!window.confirm(warning)) return;
            start(async () => {
              const r = await reopenEstimate(id);
              if (r.ok) {
                sessionStorage.setItem(key, r.ok);
                window.location.reload();
              } else setResult(r);
            });
          }}
        >
          <RotateCcw size={15} aria-hidden />{" "}
          {pending ? "Reopening…" : "Reopen estimate"}
        </Button>
      )}
      {result?.error && (
        <div className="mt-2">
          <Notice tone="error">{result.error}</Notice>
        </div>
      )}
      {result?.ok && (
        <div className="mt-2">
          <Notice tone="ok">{result.ok}</Notice>
          <Button
            className="mt-2"
            onClick={() => {
              sessionStorage.removeItem(key);
              setResult(null);
            }}
          >
            Got it
          </Button>
        </div>
      )}
    </div>
  );
}
