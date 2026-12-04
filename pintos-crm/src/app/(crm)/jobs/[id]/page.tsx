import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { ChevronDown, MapPin, Navigation } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { calendarLabel, listCalendars } from "@/lib/ghl/calendars";
import { easternParts, fmtDate, fmtDateTime, fmtDuration, money } from "@/lib/format";
import { bookHours, jobSections, propertyTiming, recordFor, timeHistory } from "@/lib/jobs/timing";
import type { ServiceTiming } from "@/lib/jobs/sections";
import { messagesForJob } from "@/lib/messages/scheduled";
import { optionsCardProps } from "@/lib/options/view";
import { PropertyOptions } from "@/components/property-options";
import { ScheduledText } from "@/components/scheduled-text";
import { frequencyLabel } from "@/lib/estimates/pricing";
import { BrandRule, Card, Pill } from "@/components/ui";
import { CrewNotes, EndJobButton, JobChecklist, JobControls, OtherJobActions, StartJobButton } from "./job-controls";
import { JobWalkthrough } from "./job-walkthrough";
import { JobSections } from "./job-sections";
import { getJobProtocol } from "@/lib/jobs/protocol";
import { areaForService, type PhotoArea } from "@/lib/photos/areas";
import { TextComposer } from "@/components/text-composer";
import { appointmentTexts } from "@/lib/jobs/confirm";
import { getMessageSettings } from "@/lib/messages/settings";
import { ConfirmationCard } from "./confirmation-card";
import { JobCosts } from "./job-costs";
import { getCostSettings } from "@/lib/financials/costs";
import { jobPhotos } from "@/lib/jobs/done";
import { JobPhotos } from "./job-photos";

export const metadata = { title: "Job" };

const TONE = { to_schedule: "warn", scheduled: "neutral", in_progress: "warn", completed: "good", cancelled: "bad" } as const;
const LABEL = { to_schedule: "To schedule", scheduled: "Scheduled", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled" } as const;

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await getDb();
  const [job] = await db.select().from(schema.jobs).where(eq(schema.jobs.id, id));
  if (!job) notFound();

  const [[contact], users, calendars, estimate, history, texts, optionsProps, costRows, costSettings] = await Promise.all([
    db.select().from(schema.ghlContacts).where(eq(schema.ghlContacts.id, job.contactId)),
    db.select().from(schema.ghlUsers),
    listCalendars().catch(() => []),
    job.estimateId
      ? db.select({ id: schema.estimates.id, number: schema.estimates.number }).from(schema.estimates).where(eq(schema.estimates.id, job.estimateId)).then((r) => r[0])
      : Promise.resolve(undefined),
    timeHistory(job.contactId),
    messagesForJob(job.id),
    optionsCardProps(job.contactId),
    db.select().from(schema.expenses).where(eq(schema.expenses.jobId, job.id)).orderBy(desc(schema.expenses.date), desc(schema.expenses.createdAt)),
    getCostSettings(),
  ]);
  const followUp = texts.find((t) => t.kind === "post_job_followup");
  const active = job.status === "scheduled" || job.status === "in_progress";
  const [appt, msgSettings, photos, protocol, sections, timing] = await Promise.all([
    active ? appointmentTexts(job) : Promise.resolve(null),
    getMessageSettings(),
    jobPhotos(job),
    getJobProtocol(),
    jobSections(job.id),
    propertyTiming(job.contactId, job.id),
  ]);
  const askByDefault = msgSettings.appointment.askByDefault;
  const firstName = contact ? contact.firstName || contact.name.split(" ")[0] : "the customer";

  const when = job.scheduledStart ? easternParts(job.scheduledStart) : null;
  // Not booked yet: suggest how long this house takes. Best: the timed sections of these services here
  // (first-visit record); else the average visit; else 3 h.
  const serviceNames = job.services.length ? [...new Set(job.services.map((s) => s.name))] : [job.title];
  const usual = bookHours(timing, serviceNames) ?? (history.averageMs ? Math.max(1, Math.ceil(history.averageMs / 1_800_000) / 2) : 3);
  const serviceTiming: ServiceTiming[] = serviceNames.map((service) => {
    const r = recordFor(timing, service);
    return { service, record: r ? { ms: r.ms, jobNumber: r.jobNumber, date: r.date.toISOString(), places: r.places } : null };
  });
  const runningSection = sections.find((s) => !s.endedAt) ?? null;
  const finishedSections = sections.filter((s) => s.endedAt);
  const workedMs = finishedSections.reduce((sum, s) => sum + (s.ms ?? 0), 0);
  const servicesDone = serviceNames.filter((n) => finishedSections.some((s) => s.service === n)).length;
  const timedOn = timing.firstTimed ? `job #${timing.firstTimed.jobNumber} (${fmtDate(timing.firstTimed.date)})` : null;
  const hours = job.scheduledStart && job.scheduledEnd ? (job.scheduledEnd.getTime() - job.scheduledStart.getTime()) / 3600_000 : usual;
  const tookMs = job.startedAt && job.completedAt ? job.completedAt.getTime() - job.startedAt.getTime() : null;
  const mapsUrl = job.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(job.address)}` : null;

  const done = job.status === "completed" || job.status === "cancelled";
  // The crew's standard steps (Settings → Job steps) ahead of the job's own checklist; ticks are saved with the job.
  // Services themselves are tracked as timed sections on the Work step, so they're left out of the checklist here.
  const serviceSet = new Set(job.services.map((x) => x.name.trim().toLowerCase()));
  const checklist = [
    ...protocol.steps.filter((t) => !job.checklist.some((c) => c.text === t)).map((text) => ({ text, done: false })),
    ...job.checklist.filter((c) => job.status !== "in_progress" || !serviceSet.has(c.text.trim().toLowerCase())),
  ];
  const serviceAreas = [...new Set(job.services.map((s) => areaForService(s.name)).filter((a): a is PhotoArea => !!a))];
  const pic = (p: { id: string; area: PhotoArea; onJob: boolean }) => ({ id: p.id, area: p.area, onJob: p.onJob });
  const photoProps = {
    jobId: job.id,
    contactId: job.contactId,
    status: job.status,
    before: photos.before.map(pic),
    after: photos.after.map(pic),
    sentAt: job.doneSentAt ? fmtDateTime(job.doneSentAt) : null,
    textOn: msgSettings.jobDone.enabled,
    areas: serviceAreas,
  };
  const assignee = job.assignedUserId ? users.find((u) => u.id === job.assignedUserId)?.name : null;
  const calendarName = calendarLabel(calendars.find((c) => c.id === job.calendarId)?.name ?? "");

  const services = (
    <Card>
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <div className="text-[15px] font-extrabold">What we&apos;re doing</div>
        <div className="text-[15px] font-extrabold whitespace-nowrap text-ink">{job.amount ? money(job.amount) : "Covered by plan"}</div>
      </div>
      <ul>
        {job.services.map((s, i) => (
          <li key={i} className="border-b border-line-soft py-2 last:border-0">
            <div className="text-[14px] font-extrabold text-ink">{s.name}</div>
            {s.detail && <div className="text-[12.5px] font-semibold text-muted">{s.detail}</div>}
          </li>
        ))}
      </ul>
      {job.planVisit && (
        <div className="mt-2 rounded-xl bg-field px-3 py-2.5 text-[12.5px] font-semibold text-ink-2">
          Plan visit {job.dueDate ? `due ${fmtDate(`${job.dueDate}T12:00:00`)}` : ""} · plan includes{" "}
          {job.planVisit.items.map((i) => `${i.name} (${frequencyLabel(i.frequency).toLowerCase()})`).join(", ")}
        </div>
      )}
      {job.notes && <p className="mt-2 rounded-xl bg-field px-3 py-2.5 text-[12.5px] font-semibold whitespace-pre-line text-ink-2">{job.notes}</p>}
    </Card>
  );
  const costs = (
    <JobCosts
      jobId={job.id}
      revenue={job.amount}
      rows={costRows.map((r) => ({ id: r.id, date: r.date, category: r.category, amount: r.amount, quantity: r.quantity, unit: r.unit, notes: r.notes, staffName: r.staffName }))}
      perGallon={{ chemicals: costSettings.chemicalPerGallon, gas: costSettings.gasPerGallon }}
    />
  );
  const jobView = {
    id: job.id,
    status: job.status,
    checklist: job.checklist,
    notes: job.notes,
    calendarId: job.calendarId,
    assignedUserId: job.assignedUserId,
    date: when?.date ?? job.dueDate ?? "",
    time: when?.time ?? "09:00",
    hours,
    startedAt: job.startedAt?.toISOString() ?? null,
  };
  const scheduleForm = (
    <JobControls
      job={jobView}
      calendars={calendars.map((c) => ({ id: c.id, name: calendarLabel(c.name), isActive: c.isActive, team: c.team }))}
      users={users.map((u) => ({ id: u.id, name: u.name }))}
      part="schedule"
      confirm={{ askByDefault, firstName, canText: Boolean(contact?.phone && !contact.dnd) }}
    />
  );
  const confirmState = job.confirmedAt ? "confirmed" : job.confirmRequestedAt ? "asked" : "not asked";
  const crewBefore = photos.before.filter((p) => p.onJob).length;
  const ticked = checklist.filter((c) => c.done).length;

  return (
    <div className="mx-auto max-w-[760px] px-4 pt-5 pb-11 md:px-7">
      <Link href="/jobs" className="text-[12.5px] font-extrabold text-blue hover:text-brand">
        ← Jobs
      </Link>

      {/* Who and where: what the crew needs first */}
      <div className="mt-2 mb-3.5">
        <div className="flex flex-wrap items-center gap-2 text-[12px] font-extrabold text-muted">
          <span>Job #{job.number}</span>
          <Pill tone={TONE[job.status]}>{LABEL[job.status]}</Pill>
          {job.kind === "plan_visit" && <Pill tone="neutral">Plan visit</Pill>}
          {estimate && (
            <Link href={`/estimates/${estimate.id}`} className="text-blue hover:text-brand">
              Estimate #{estimate.number}
            </Link>
          )}
        </div>
        <h1 className="mt-1 font-display text-[26px] leading-tight font-extrabold text-ink">
          {contact ? (
            <Link href={`/customers/${contact.id}`} className="hover:text-brand">
              {contact.name}
            </Link>
          ) : (
            job.title
          )}
        </h1>
          <BrandRule />
        {job.address && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="flex items-center gap-1 text-[13.5px] font-semibold text-ink-2">
              <MapPin size={14} aria-hidden /> {job.address}
            </span>
            {mapsUrl && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-line-field bg-surface px-3 text-[12.5px] font-extrabold text-blue hover:bg-hover"
              >
                <Navigation size={14} aria-hidden /> Directions
              </a>
            )}
          </div>
        )}
      </div>

      {job.ghlError && (
        <div role="status" className="mb-3 rounded-xl bg-warn-tint px-4 py-3 text-[13px] font-bold text-warn">
          Needs attention in GHL: {job.ghlError}
        </div>
      )}

      <div className="flex flex-col gap-3.5">
        {/* ---- the one thing to do next ---- */}
        {job.status === "to_schedule" && (
          <Card>
            <div className="text-[17px] font-extrabold text-ink">Schedule this job</div>
            <p className="text-[12.5px] font-semibold text-muted">Pick a day and who&apos;s going. It goes on the GHL calendar{askByDefault ? " and the customer can confirm by text" : ""}.</p>
            {scheduleForm}
          </Card>
        )}

        {job.status === "scheduled" && (
          <Card className="border-brand/40">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-extrabold tracking-[1px] text-muted uppercase">Scheduled</div>
                <div className="text-[18px] font-extrabold text-ink">{job.scheduledStart ? `${fmtDateTime(job.scheduledStart)} · ${hours} h` : "No time set"}</div>
                <div className="text-[12.5px] font-semibold text-muted">
                  {[assignee, calendarName].filter(Boolean).join(" · ") || "Unassigned"}
                </div>
              </div>
              <Pill tone={confirmState === "confirmed" ? "good" : confirmState === "asked" ? "warn" : "neutral"}>
                {confirmState === "confirmed" ? "Customer confirmed" : confirmState === "asked" ? "Waiting for confirmation" : "Not confirmed"}
              </Pill>
            </div>
            <div className="mt-3.5">
              <StartJobButton jobId={job.id} />
              <p className="mt-1.5 text-center text-[12px] font-semibold text-muted">Walks you through before photos, the work, after photos and finish. The clock starts later, when you start washing a section.</p>
            </div>
          </Card>
        )}

        {job.status === "in_progress" && (
          <JobWalkthrough
            jobId={job.id}
            clock={runningSection ? { label: `${runningSection.service} · ${runningSection.place}`, since: runningSection.startedAt! } : null}
            workedMs={workedMs}
            steps={[
              {
                id: "before",
                label: "Before",
                status: crewBefore ? `${crewBefore} photo${crewBefore === 1 ? "" : "s"}` : undefined,
                complete: crewBefore > 0,
                content: <JobPhotos {...photoProps} stage="before" />,
              },
              {
                id: "work",
                label: "Work",
                status: runningSection ? "Clock on" : `${servicesDone}/${serviceNames.length}`,
                complete: servicesDone === serviceNames.length && !runningSection,
                content: (
                  <>
                    <JobSections jobId={job.id} services={serviceTiming} sections={sections} firstVisit={timing.services.size === 0} timedOn={timedOn} />
                    <JobChecklist jobId={job.id} checklist={checklist} protocol={protocol.steps} done={done} />
                    {costs}
                  </>
                ),
              },
              {
                id: "after",
                label: "After",
                status: photos.after.length ? `${photos.after.length} photo${photos.after.length === 1 ? "" : "s"}` : undefined,
                complete: photos.after.length > 0,
                content: <JobPhotos {...photoProps} stage="after" />,
              },
              {
                id: "finish",
                label: "Finish",
                content: (
                  <>
                    <CrewNotes jobId={job.id} notes={job.notes} done={done} />
                    <PropertyOptions {...optionsProps} title="Offer before you leave" pitch />
                    <Card className="border-brand/40">
                      <div className="mb-1 text-[15px] font-extrabold">All done?</div>
                      {runningSection && (
                        <div role="status" className="mb-2 rounded-[10px] bg-warn-tint px-3 py-2.5 text-[12.5px] font-bold text-warn">
                          {runningSection.service} · {runningSection.place} is still on the clock. Ending the job stops it now.
                        </div>
                      )}
                      <ul className="mb-3 space-y-0.5 text-[12.5px] font-semibold text-ink-2">
                        <li>
                          Services: {servicesDone} of {serviceNames.length} done
                          {workedMs ? ` · washing time ${fmtDuration(workedMs)}` : ""}
                        </li>
                        <li>{checklist.length ? `Checklist: ${ticked} of ${checklist.length} done` : "No checklist on this job"}</li>
                        <li>
                          After photos: {photos.after.length}
                          {msgSettings.jobDone.enabled && (photos.after.length ? " (the customer gets the before & after by text)" : " (none yet, so no before & after text)")}
                        </li>
                      </ul>
                      <EndJobButton jobId={job.id} afterPhotos={{ count: photos.after.length, textOn: msgSettings.jobDone.enabled }} />
                      <div className="mt-2">
                        <OtherJobActions jobId={job.id} status={job.status} />
                      </div>
                    </Card>
                  </>
                ),
              },
            ]}
          />
        )}

        {job.status === "completed" && (
          <Card className="border-good/40">
            <div className="text-[11px] font-extrabold tracking-[1px] text-good uppercase">Completed</div>
            <div className="text-[16px] font-extrabold text-ink">
              {job.completedAt ? `${fmtDateTime(job.completedAt)} by ${job.completedBy}` : "Completed"}
            </div>
            <div className="text-[12.5px] font-semibold text-muted">
              {tookMs ? `Time on site: ${fmtDuration(tookMs)} (started ${fmtDateTime(job.startedAt!)})` : "Not timed — Start job wasn't tapped."}
            </div>
            {finishedSections.length > 0 && (
              <div className="mt-3 border-t border-line-soft pt-2">
                <div className="flex items-baseline justify-between gap-2 text-[13px] font-extrabold text-ink">
                  <span>Washing time</span>
                  <span>{workedMs ? fmtDuration(workedMs) : "Not timed"}</span>
                </div>
                <ul>
                  {finishedSections.map((s) => (
                    <li key={s.id} className="flex justify-between gap-2 py-0.5 text-[12.5px] font-semibold text-ink-2">
                      <span className="truncate">
                        {s.service}
                        {s.place ? ` · ${s.place}` : ""}
                      </span>
                      <span className="shrink-0 font-bold">{s.ms ? fmtDuration(s.ms) : "No clock"}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        )}

        {job.status === "cancelled" && (
          <Card>
            <div className="text-[15px] font-extrabold text-bad">This job was cancelled.</div>
          </Card>
        )}

        {/* ---- what the job is (the walkthrough already shows it while working) ---- */}
        {job.status !== "in_progress" && services}
        {/* Costs logged ahead of the job (chemicals bought for it…) stay visible before it starts. */}
        {(job.status === "to_schedule" || job.status === "scheduled") && costRows.length > 0 && costs}
        {job.status === "completed" && (
          <>
            {costs}
            <JobPhotos {...photoProps} stage="after" />
          </>
        )}
        {(job.status === "to_schedule" || job.status === "scheduled") && <OtherJobActions jobId={job.id} status={job.status} />}

        {/* ---- everything else, folded away ---- */}
        <div className="mt-2">
          <div className="mb-1.5 text-[11px] font-extrabold tracking-[1px] text-muted uppercase">Job details</div>
          <div className="overflow-hidden rounded-2xl border border-line bg-surface">
            {job.status === "in_progress" && <More title="What we're doing">{services}</More>}
            {(job.status === "scheduled" || job.status === "in_progress") && (
              <More title="Reschedule" hint={job.scheduledStart ? `${fmtDateTime(job.scheduledStart)}${assignee ? ` · ${assignee}` : ""}` : undefined}>
                {scheduleForm}
              </More>
            )}
            {appt && contact && (
              <More title="Confirmation texts" hint={confirmState === "confirmed" ? "Confirmed" : confirmState === "asked" ? "Waiting" : "Not sent"}>
                <ConfirmationCard
                  v={{
                    jobId: job.id,
                    status: job.status as "scheduled" | "in_progress",
                    requestedAt: job.confirmRequestedAt ? fmtDateTime(job.confirmRequestedAt) : null,
                    confirmedAt: job.confirmedAt ? fmtDateTime(job.confirmedAt) : null,
                    confirmedVia: job.confirmedVia ?? null,
                    firstName,
                    phone: contact.phone,
                    blocked: !contact.phone
                      ? "No phone number in GHL, so texts can't be sent."
                      : contact.dnd
                        ? "On Do Not Disturb in GHL, so texts are blocked."
                        : null,
                    tech: { name: appt.tech.name, photoPath: appt.tech.photoPath },
                    photoWillSend: Boolean(appt.photoUrl),
                    texts: { request: appt.request, confirmed: appt.confirmed, onMyWay: appt.onMyWay },
                  }}
                />
              </More>
            )}
            {contact && job.status !== "cancelled" && (
              <More title={`Text ${firstName}`}>
                <TextComposer
                  contactId={contact.id}
                  firstName={contact.firstName || contact.name.split(" ")[0]}
                  phone={contact.phone}
                  dnd={contact.dnd}
                  when={job.scheduledStart ? fmtDateTime(job.scheduledStart) : null}
                  jobNumber={job.number}
                  templates={job.status === "completed" ? ["done", "review"] : ["reminder", "late", "done"]}
                />
              </More>
            )}
            {followUp && (
              <More title="Follow-up text" hint={followUp.status}>
                <ScheduledText
                  msg={{
                    id: followUp.id,
                    status: followUp.status,
                    when: fmtDateTime(followUp.sentAt ?? followUp.sendAt),
                    text: followUp.text,
                    error: followUp.error,
                  }}
                />
              </More>
            )}
            {job.status === "completed" && <More title="Crew notes">{<CrewNotes jobId={job.id} notes={job.notes} done />}</More>}
            <More
              title="Time at this house"
              hint={timing.services.size ? `${timing.services.size} service${timing.services.size === 1 ? "" : "s"} timed` : history.averageMs ? `Usually ${fmtDuration(history.averageMs)}` : "Not timed yet"}
            >
              {timing.services.size > 0 && (
                <div className="mb-3">
                  <div className="mb-1 text-[11px] font-extrabold tracking-[1px] text-muted uppercase">Washing time per service</div>
                  <ul>
                    {[...timing.services.values()].map((r) => (
                      <li key={r.service} className="border-b border-line-soft py-1.5 last:border-0">
                        <div className="flex justify-between gap-2 text-[12.5px] font-bold text-ink">
                          <span className="truncate">{r.service}</span>
                          <span className="shrink-0 font-extrabold">{fmtDuration(r.ms)}</span>
                        </div>
                        <div className="text-[11.5px] font-semibold text-muted">
                          {r.places.map((p) => `${p.place} ${fmtDuration(p.ms)}`).join(" · ")} · job #{r.jobNumber}, {fmtDate(r.date)}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {history.visits.length > 0 && timing.services.size > 0 && (
                <div className="mb-1 text-[11px] font-extrabold tracking-[1px] text-muted uppercase">Time on site per visit</div>
              )}
              {history.visits.length === 0 ? (
                timing.services.size > 0 ? null : <p className="text-[12.5px] font-semibold text-faint">No timed visits yet. On the first visit the crew times each section (service and where on the property) on the Work step.</p>
              ) : (
                <ul>
                  {history.visits.slice(0, 5).map((v) => (
                    <li key={v.jobId} className="flex justify-between gap-2 border-b border-line-soft py-1.5 text-[12.5px] font-semibold text-ink-2 last:border-0">
                      <span className="truncate">
                        #{v.number} {v.title}
                      </span>
                      <span className="shrink-0 font-extrabold">{fmtDuration(v.ms)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </More>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A folded section of "Job details": closed by default, so the page stays short. */
function More({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <details className="group border-b border-line-soft last:border-0">
      <summary className="flex min-h-13 cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-hover [&::-webkit-details-marker]:hidden">
        <span className="flex-1 text-[14px] font-extrabold text-ink">{title}</span>
        {hint && <span className="truncate text-[12px] font-semibold text-muted">{hint}</span>}
        <ChevronDown size={16} className="shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}
