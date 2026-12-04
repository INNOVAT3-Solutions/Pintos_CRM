"use client";

import { useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui";
import { recheckGhlStatus } from "@/lib/ghl/status-actions";

export function RecheckButton() {
  const [pending, start] = useTransition();
  return (
    <Button variant="secondary" disabled={pending} onClick={() =>
        start(async () => {
          await recheckGhlStatus(); // revalidates /settings, which re-runs the check
        })
      }>
      <RefreshCw size={14} className={pending ? "animate-spin" : ""} aria-hidden />
      {pending ? "Checking…" : "Recheck"}
    </Button>
  );
}
