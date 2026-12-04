"use client";

import { useEffect, useState } from "react";

/** Live h:mm:ss since the job was started. */
export function JobTimer({ since }: { since: string }) {
  // No clock until mounted: the server's "now" and the browser's never match, which breaks hydration.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (now === null)
    return (
      <span className="font-display tabular-nums" aria-live="off">
        –:––:––
      </span>
    );
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const hh = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return (
    <span className="font-display tabular-nums" aria-live="off">
      {hh}:{mm}:{ss}
    </span>
  );
}
