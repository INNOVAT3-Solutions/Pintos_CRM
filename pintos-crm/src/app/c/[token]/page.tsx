import Image from "next/image";
import { eq } from "drizzle-orm";
import { CalendarDays, CheckCircle2, MapPin, Phone } from "lucide-react";
import { getDb, schema } from "@/lib/db";
import { businessProfile } from "@/lib/ghl/estimates";
import { techFor, whenText } from "@/lib/jobs/confirm";
import { initials } from "@/lib/format";
import { ConfirmButton } from "./confirm-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your appointment · Pinto's Pressure Washing", robots: { index: false, follow: false } };

/** The customer's appointment page: details, who's coming, and one big Confirm button. */
export default async function ConfirmPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  const [job] = /^[A-Za-z0-9_-]{20,64}$/.test(token) ? await db.select().from(schema.jobs).where(eq(schema.jobs.confirmToken, token)) : [];
  const [contact] = job ? await db.select().from(schema.ghlContacts).where(eq(schema.ghlContacts.id, job.contactId)) : [];
  const [tech, biz] = await Promise.all([techFor(job?.assignedUserId ?? null), businessProfile().catch(() => null)]);
  const phone = biz?.phone ?? null;
  const phoneText = phone?.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3") ?? phone;

  const shell = (children: React.ReactNode) => (
    <main className="min-h-dvh bg-canvas px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto max-w-[460px]">
        <div className="mb-5 flex justify-center">
          <Image src="/logo.png" alt="Pinto's Pressure Washing" width={140} height={93} priority className="h-[84px] w-auto" />
        </div>
        {children}
        {phone && (
          <a href={`tel:${phone}`} className="mt-5 flex min-h-12 items-center justify-center gap-2 text-[14px] font-extrabold text-blue">
            <Phone size={16} aria-hidden /> Need to change something? Call {phoneText}
          </a>
        )}
      </div>
    </main>
  );

  if (!job || !job.scheduledStart || job.status === "cancelled" || job.status === "to_schedule") {
    return shell(
      <div className="rounded-3xl border border-line bg-surface p-6 text-center shadow-[var(--shadow-card)]">
        <h1 className="font-display text-[23px] font-extrabold text-ink">This appointment isn&apos;t available</h1>
        <p className="mt-1.5 text-[14px] font-semibold text-muted">It may have been moved or cancelled. Reply to our text and we&apos;ll sort it out.</p>
      </div>,
    );
  }

  const first = contact ? contact.firstName || contact.name.split(" ")[0] : null;
  const when = whenText(job.scheduledStart);
  const confirmed = Boolean(job.confirmedAt) || job.status === "in_progress" || job.status === "completed";

  const techCard = (big: boolean) => (
    <div className={`flex items-center gap-3.5 ${big ? "flex-col text-center" : ""}`}>
      {tech.photoPath ? (
        // Plain img: the photo comes from our own API route and is already small.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={tech.photoPath}
          alt={tech.name}
          width={big ? 132 : 56}
          height={big ? 132 : 56}
          className={`${big ? "size-[132px] ring-4" : "size-14 ring-2"} shrink-0 rounded-full object-cover ring-white shadow-[0_6px_20px_rgba(16,42,67,0.18)]`}
        />
      ) : (
        <div className={`${big ? "size-[132px] text-[40px]" : "size-14 text-[18px]"} flex shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-brand-hi to-brand font-extrabold text-white`}>
          {initials(tech.name)}
        </div>
      )}
      <div>
        <div className="text-[12px] font-extrabold tracking-[0.8px] text-muted uppercase">Your technician</div>
        <div className={`${big ? "text-[22px]" : "text-[17px]"} font-display font-extrabold text-ink`}>{tech.name}</div>
      </div>
    </div>
  );

  if (confirmed) {
    return shell(
      <div className="rounded-3xl border border-line bg-surface px-6 pt-7 pb-6 text-center shadow-[var(--shadow-card)]">
        <div className="mx-auto mb-4 flex w-fit items-center gap-1.5 rounded-full bg-good-tint px-3 py-1 text-[13px] font-extrabold text-good">
          <CheckCircle2 size={16} aria-hidden /> Confirmed
        </div>
        {techCard(true)}
        <p className="mt-4 text-[19px] leading-snug font-extrabold text-balance text-ink">
          {tech.name} is going to be at your house {when}.
        </p>
        {job.address && <p className="mt-2 text-[14px] font-semibold text-muted">{job.address}</p>}
        <p className="mt-4 text-[13.5px] font-semibold text-ink-2">Please leave gates unlocked and an outside water spigot on. See you then{first ? `, ${first}` : ""}!</p>
      </div>,
    );
  }

  return shell(
    <div className="rounded-3xl border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
      <h1 className="font-display text-[26px] leading-tight font-extrabold text-balance text-ink">
        {first ? `Hi ${first}, please` : "Please"} confirm your appointment
      </h1>
      <dl className="mt-5 space-y-3.5">
        <div className="flex gap-3">
          <dt className="sr-only">When</dt>
          <CalendarDays size={20} className="mt-0.5 shrink-0 text-brand" aria-hidden />
          <dd className="text-[17px] font-extrabold text-ink">{when}</dd>
        </div>
        {job.address && (
          <div className="flex gap-3">
            <dt className="sr-only">Where</dt>
            <MapPin size={20} className="mt-0.5 shrink-0 text-brand" aria-hidden />
            <dd className="text-[15px] font-bold text-ink-2">{job.address}</dd>
          </div>
        )}
      </dl>
      {job.services.length > 0 && (
        <ul className="mt-4 space-y-1 rounded-2xl bg-surface-soft px-4 py-3">
          {job.services.map((s, i) => (
            <li key={i} className="text-[14px] font-bold text-ink">
              {s.name}
              {s.detail && <span className="font-semibold text-muted"> · {s.detail}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="my-5 border-t border-line-soft pt-5">{techCard(false)}</div>
      <ConfirmButton token={token} />
    </div>,
  );
}
