"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import { confirmAppointment } from "@/lib/jobs/public-actions";

export function ConfirmButton({ token }: { token: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await confirmAppointment(token);
            if (r.error) setError(r.error);
            else router.refresh();
          })
        }
        className="flex min-h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-brand-hi to-brand text-[17px] font-extrabold text-white shadow-[var(--shadow-brand)] transition-[filter,transform] duration-150 hover:brightness-105 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70"
      >
        <Check size={21} strokeWidth={3} aria-hidden />
        {pending ? "Confirming…" : "Confirm my appointment"}
      </button>
      {error && (
        <p role="alert" className="mt-3 rounded-xl bg-bad-tint px-3 py-2.5 text-center text-[13.5px] font-bold text-bad">
          {error}
        </p>
      )}
    </div>
  );
}
