import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { MeasurementList } from "@/components/measurement-list";
import { Mail, MapPin, MessageSquare, Navigation, Phone, Ruler } from "lucide-react";
import { getCustomer, getPipelines } from "@/lib/crm/queries";
import { ensureContact, ensureFresh } from "@/lib/sync";
import { fetchNotes, type RawNote } from "@/lib/ghl/api";
import { ChatThread } from "@/components/chat/chat-thread";
import { ago, fmtDate, fmtDateTime, fmtDuration, htmlToText, money } from "@/lib/format";
import { optionsCardProps } from "@/lib/options/view";
import { propertyTiming, timeHistory } from "@/lib/jobs/timing";
import { PropertyOptions } from "@/components/property-options";
import { PhotoFile } from "@/components/photo-file";
import { photoFile } from "@/lib/photos/server";
import { BrandRule, Card, Pill, SectionLabel } from "@/components/ui";
import { subtotal } from "@/lib/estimates/pricing";
import { SyncBar } from "@/components/sync-bar";
import { DetailsForm } from "./details-form";
import { DealsCard } from "./deals-card";
import { NotesCard } from "./notes-card";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const c = await getCustomer((await params).id);
  return { title: c?.contact.name ?? "Customer" };
}

type Tab = "overview" | "work" | "property" | "texts" | "details";
const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "work", label: "Work" },
  { id: "property", label: "Property" },
  { id: "texts", label: "Texts" },
  { id: "details", label: "Details" },
];

/**
 * One customer, five tabs instead of twelve stacked cards. Everything is still here:
 * Overview = what's going on now, Work = every estimate and job, Property = what we know
 * about the house, Texts = the conversation, Details = the contact record.
 */
export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { id } = await params;
  const requested = (await searchParams).tab;
  const tab: Tab = TABS.some((t) => t.id === requested) ? (requested as Tab) : "overview";
  const sync = await ensureFresh();
  if (!(await ensureContact(id))) notFound(); // fetch directly if it arrived in GHL after the last sync
  const db = await getDb();
  const [profile, pipelines, measurements, estimates, jobs, optionsProps, history, photoGroups, timing] = await Promise.all([
    getCustomer(id),
    getPipelines(),
    db
      .select()
      .from(schema.measurements)
      .where(eq(schema.measurements.contactId, id))
      .orderBy(desc(schema.measurements.createdAt))
      .limit(10),
    db
      .select()
      .from(schema.estimates)
      .where(eq(schema.estimates.contactId, id))
      .orderBy(desc(schema.estimates.createdAt))
      .limit(10),
    db.select().from(schema.jobs).where(eq(schema.jobs.contactId, id)).orderBy(desc(schema.jobs.createdAt)).limit(15),
    optionsCardProps(id),
    timeHistory(id),
    photoFile(id),
    propertyTiming(id),
  ]);
  if (!profile) notFound();
  const { contact: c, deals } = profile;

  const openDeals = deals.filter((d) => d.status === "open");
  const lead = openDeals[0] ?? deals[0];
  const openEstimates = estimates.filter((e) => e.status === "draft" || e.status === "sent" || e.status === "viewed");
  const activeJobs = jobs
    .filter((j) => j.status !== "completed" && j.status !== "cancelled")
    .sort((a, b) => (a.scheduledStart?.getTime() ?? Infinity) - (b.scheduledStart?.getTime() ?? Infinity));
  const nextVisit = activeJobs.find((j) => j.scheduledStart);
  const lastDone = jobs.filter((j) => j.completedAt).sort((a, b) => b.completedAt!.getTime() - a.completedAt!.getTime())[0];
  const photoCount = new Set(photoGroups.flatMap((g) => g.photos.map((p) => p.id))).size;
  const counts: Partial<Record<Tab, number>> = {
    work: estimates.length + jobs.length,
    property: measurements.length + photoCount,
  };
  const tabHref = (t: Tab) => (t === "overview" ? `/customers/${c.id}` : `/customers/${c.id}?tab=${t}`);

  const facts = [
    { label: "Stage", value: lead ? lead.stageName : "Not in pipeline" },
    { label: "Open deals", value: money(openDeals.reduce((s, d) => s + d.value, 0)) },
    { label: "Next visit", value: nextVisit?.scheduledStart ? fmtDateTime(nextVisit.scheduledStart) : "None scheduled" },
    { label: "Customer since", value: fmtDate(c.dateAdded) },
    { label: "Source", value: c.source ?? "—" },
  ];

  type Action = { href: string; label: string; icon: typeof Phone; external?: boolean; internal?: boolean };
  const actions = ([
    c.phone && { href: `tel:${c.phone}`, label: "Call", icon: Phone },
    { href: `${tabHref("texts")}#text`, label: "Text", icon: MessageSquare, internal: true }, // #text = the thread's header, so phones land on the conversation
    profile.address && {
      href: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(profile.address)}`,
      label: "Directions",
      icon: Navigation,
      external: true,
    },
    { href: `/measure?contact=${c.id}`, label: "Measure", icon: Ruler, internal: true },
  ] as (Action | false | "" | null)[]).filter((a): a is Action => Boolean(a));

  const chat = (
    <ChatThread
      contactId={c.id}
      firstName={c.firstName || c.name.split(" ")[0]}
      phone={c.phone}
      dnd={c.dnd}
      templates={["onmyway", "reminder", "late", "done", "review", "followup"]}
    />
  );

  return (
    <div className="mx-auto max-w-[1240px] px-4 pt-6 pb-11 md:px-7">
      <Link href="/customers" className="text-[12.5px] font-extrabold text-blue hover:text-brand">
        ← Customers
      </Link>

      {/* Who they are and what you can do, in one place. */}
      <header className="mt-2.5 mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-[25px] leading-tight font-extrabold tracking-[-0.3px] text-balance text-ink md:text-[27px]">{c.name}</h1>
          <BrandRule />
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] font-semibold text-muted">
            {profile.address && (
              <span className="flex items-center gap-1">
                <MapPin size={13} aria-hidden /> {profile.address}
              </span>
            )}
            {c.phone && (
              <a href={`tel:${c.phone}`} className="flex items-center gap-1 text-blue hover:text-brand">
                <Phone size={13} aria-hidden /> {c.phone}
              </a>
            )}
            {c.email && (
              <a href={`mailto:${c.email}`} className="flex min-w-0 items-center gap-1 text-blue hover:text-brand">
                <Mail size={13} aria-hidden /> <span className="truncate">{c.email}</span>
              </a>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 max-md:w-full">
          <Link
            href={`/estimates/new?contact=${c.id}`}
            className="inline-flex min-h-11 items-center justify-center rounded-[10px] bg-gradient-to-b from-brand-hi to-brand px-[15px] text-[14px] font-extrabold text-white shadow-[var(--shadow-brand)] hover:brightness-105 max-md:w-full pointer-fine:min-h-10 md:text-[13px]"
          >
            New estimate
          </Link>
          {actions.map(({ href, label, icon: Icon, external, internal }) => {
            const cls =
              "inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-line-field bg-surface px-3 text-[13px] font-extrabold text-ink hover:bg-field max-md:hidden";
            const body = (
              <>
                <Icon size={15} className="text-blue" aria-hidden /> {label}
              </>
            );
            return internal ? (
              <Link key={label} href={href} className={cls}>
                {body}
              </Link>
            ) : (
              <a key={label} href={href} className={cls} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>
                {body}
              </a>
            );
          })}
        </div>
      </header>

      {/* Phones: the four things you do standing in the driveway, one thumb each. */}
      <nav aria-label="Quick actions" className="mb-3 grid grid-cols-4 gap-2 md:hidden">
        {actions.map(({ href, label, icon: Icon, external }) => (
          <a
            key={label}
            href={href}
            {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
            className="flex min-h-[60px] flex-col items-center justify-center gap-1 rounded-xl border border-line bg-surface text-[12px] font-extrabold text-ink active:bg-hover"
          >
            <Icon size={19} className="text-blue" aria-hidden />
            {label}
          </a>
        ))}
      </nav>

      {/* At a glance: one quiet line instead of four big tiles. */}
      <dl className="mb-2 grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl border border-line bg-surface px-4 py-3 shadow-sm sm:grid-cols-3 lg:grid-cols-5">
        {facts.map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="text-[10.5px] font-extrabold tracking-[1px] text-muted uppercase">{f.label}</dt>
            <dd className="truncate text-[14px] font-extrabold text-ink" title={f.value}>
              {f.value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mb-3">
        <SyncBar lastSyncAt={sync.lastSyncAt?.toISOString() ?? null} lastError={sync.lastError} />
      </div>

      <nav aria-label="Customer sections" className="sticky top-0 z-10 -mx-4 mb-4 bg-canvas/95 px-4 py-1.5 backdrop-blur md:-mx-7 md:px-7">
        <div className="flex gap-1 overflow-x-auto rounded-xl border border-line-field bg-field p-1 [scrollbar-width:none]">
          {TABS.map((t) => {
            const on = t.id === tab;
            return (
              <Link
                key={t.id}
                href={tabHref(t.id)}
                scroll={false}
                aria-current={on ? "page" : undefined}
                className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-1.5 text-[13px] sm:px-2.5 font-extrabold whitespace-nowrap pointer-fine:min-h-9 ${
                  on ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink"
                }`}
              >
                {t.label}
                {!!counts[t.id] && (
                  <span className={`rounded-full px-1.5 text-[11px] leading-[18px] max-sm:hidden ${on ? "bg-navy text-white" : "bg-white/80 text-muted"}`}>{counts[t.id]}</span>
                )}
              </Link>
            );
          })}
        </div>
      </nav>

      {tab === "overview" && (
        <div className="grid gap-3.5 lg:grid-cols-[1.5fr_1fr]">
          <div className="flex min-w-0 flex-col gap-3.5">
            <Card>
              <div className="mb-1 flex items-center justify-between gap-2">
                <div className="text-[15px] font-extrabold">Open right now</div>
                <Link href={tabHref("work")} scroll={false} className="rounded-lg px-2 py-1 text-[12.5px] font-extrabold text-blue hover:bg-hover hover:text-brand">
                  All work →
                </Link>
              </div>
              {openEstimates.length === 0 && activeJobs.length === 0 ? (
                <p className="text-[12.5px] font-semibold text-faint">
                  Nothing open.{lastDone?.completedAt ? ` Last job done ${fmtDate(lastDone.completedAt)}.` : ""}
                </p>
              ) : (
                <>
                  {activeJobs.length > 0 && <JobRows jobs={activeJobs.slice(0, 4)} />}
                  {openEstimates.length > 0 && <EstimateRows estimates={openEstimates.slice(0, 4)} />}
                  {lastDone?.completedAt && (
                    <p className="pt-2 text-[12px] font-bold text-faint">Last job done {fmtDate(lastDone.completedAt)}.</p>
                  )}
                </>
              )}
            </Card>

            <DealsCard
              contactId={c.id}
              defaultName={c.name}
              deals={deals.map((d) => ({
                id: d.id,
                name: d.name,
                value: d.value,
                status: d.status,
                stageId: d.stageId,
                stageName: d.stageName,
                pipelineName: d.pipelineName,
                assignedTo: d.assignedTo,
                updated: ago(d.lastStageChangeAt ?? d.updatedAt),
              }))}
              pipelines={pipelines.map((p) => ({ id: p.id, name: p.name, stages: p.stages }))}
              users={profile.users}
            />

            <Suspense fallback={<LoadingCard label="Notes" />}>
              <CustomerNotes contactId={c.id} />
            </Suspense>
          </div>
          {/* Computers have room to keep the conversation beside the rest; phones use the Texts tab. */}
          <div className="min-w-0 max-lg:hidden">{chat}</div>
        </div>
      )}

      {tab === "work" && (
        <div className="grid gap-3.5 lg:grid-cols-2">
          <Card className="min-w-0">
            <div className="mb-1 flex items-center justify-between">
              <div className="text-[15px] font-extrabold">Estimates</div>
              <Link href={`/estimates/new?contact=${c.id}`} className="rounded-lg px-2 py-1 text-[12.5px] font-extrabold text-blue hover:bg-hover hover:text-brand">
                + New estimate
              </Link>
            </div>
            {estimates.length === 0 ? <p className="text-[12.5px] font-semibold text-faint">No estimates yet.</p> : <EstimateRows estimates={estimates} />}
          </Card>
          <Card className="min-w-0">
            <div className="mb-1 flex items-center justify-between">
              <div className="text-[15px] font-extrabold">Jobs</div>
              <Link href={`/jobs/new?contact=${c.id}`} className="rounded-lg px-2 py-1 text-[12.5px] font-extrabold text-blue hover:bg-hover hover:text-brand">
                + New job
              </Link>
            </div>
            {timing.services.size > 0 && (
              <div className="mb-2 rounded-xl bg-field px-3 py-2.5">
                <div className="text-[11px] font-extrabold tracking-[1px] text-muted uppercase">Washing time at this house</div>
                <ul>
                  {[...timing.services.values()].map((r) => (
                    <li key={r.service} className="py-0.5">
                      <div className="flex justify-between gap-2 text-[12.5px] font-bold text-ink">
                        <span className="truncate">{r.service}</span>
                        <span className="shrink-0 font-extrabold">{fmtDuration(r.ms)}</span>
                      </div>
                      <div className="text-[11.5px] font-semibold text-muted">
                        {r.places.map((p) => `${p.place} ${fmtDuration(p.ms)}`).join(" · ")} · job #{r.jobNumber}
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="mt-1 border-t border-line-soft pt-1 text-[12px] font-extrabold text-ink-2">
                  All of it: {fmtDuration([...timing.services.values()].reduce((s, r) => s + r.ms, 0))}
                </div>
              </div>
            )}
            {history.averageMs !== null && (
              <p className="mb-1 text-[12.5px] font-bold text-ink-2">
                Usually takes {fmtDuration(history.averageMs)} here ({history.visits.length} timed visit{history.visits.length > 1 ? "s" : ""}).
              </p>
            )}
            {jobs.length === 0 ? (
              <p className="text-[12.5px] font-semibold text-faint">No jobs yet. Accepted estimates become jobs automatically.</p>
            ) : (
              <JobRows jobs={jobs} />
            )}
          </Card>
        </div>
      )}

      {tab === "property" && (
        <div className="grid gap-3.5 lg:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3.5">
            <MeasurementList
              title="Measurements"
              rows={measurements}
              action={
                <span className="flex gap-1">
                  {measurements.length > 0 && (
                    <Link
                      href={`/estimates/new?contact=${c.id}&from=measure`}
                      className="rounded-lg px-2 py-1 text-[12.5px] font-extrabold text-blue hover:bg-hover hover:text-brand"
                    >
                      Estimate from these
                    </Link>
                  )}
                  <Link href={`/measure?contact=${c.id}`} className="rounded-lg px-2 py-1 text-[12.5px] font-extrabold text-blue hover:bg-hover hover:text-brand">
                    + Measure
                  </Link>
                </span>
              }
            />
            <PropertyOptions {...optionsProps} />
          </div>
          <div className="min-w-0">
            <PhotoFile contactId={c.id} groups={photoGroups} />
          </div>
        </div>
      )}

      {tab === "texts" && <div className="mx-auto max-w-[720px]">{chat}</div>}

      {tab === "details" && (
        <div className="grid gap-3.5 lg:grid-cols-[1.5fr_1fr]">
          <div className="min-w-0">
            <DetailsForm
              contactId={c.id}
              standard={{
                firstName: c.firstName ?? "",
                lastName: c.lastName ?? "",
                email: c.email ?? "",
                phone: c.phone ?? "",
                companyName: c.companyName ?? "",
                address1: c.address1 ?? "",
                city: c.city ?? "",
                state: c.state ?? "",
                postalCode: c.postalCode ?? "",
              }}
              groups={profile.groups}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-3.5">
            <Card>
              <SectionLabel>GHL tags</SectionLabel>
              {c.tags.length === 0 ? (
                <p className="mt-2 text-[12.5px] font-semibold text-faint">No tags.</p>
              ) : (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {c.tags.map((t) => (
                    <span key={t} className="rounded-md bg-hover px-2 py-0.5 text-[11.5px] font-bold text-ink-2">
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </Card>
            <Card>
              <SectionLabel>CRM activity</SectionLabel>
              {profile.activity.length === 0 ? (
                <p className="mt-2 text-[12.5px] font-semibold text-faint">No changes made from the CRM yet.</p>
              ) : (
                <ul className="mt-2">
                  {profile.activity.map((a) => (
                    <li key={a.id} className="border-b border-[#F0F4F9] py-2 last:border-0">
                      <div className="text-[12.5px] font-semibold text-[#3D5570]">{a.summary}</div>
                      <div className="text-[11px] font-bold text-faint">
                        {a.staffName} · {fmtDateTime(a.at)}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

type EstimateRow = typeof schema.estimates.$inferSelect;
type JobRow = typeof schema.jobs.$inferSelect;

function EstimateRows({ estimates }: { estimates: EstimateRow[] }) {
  return (
    <ul>
      {estimates.map((e) => (
        <li key={e.id}>
          <Link href={`/estimates/${e.id}`} className="flex items-center gap-3 border-b border-[#F0F4F9] py-2.5 last:border-0 hover:bg-[#F8FAFD]">
            <span className="w-[52px] shrink-0 text-[12px] font-extrabold text-blue">Est #{e.number}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-bold text-ink">{e.lines.filter((l) => !l.optional).map((l) => l.name).join(", ")}</span>
              <span className="block text-[11px] font-bold text-faint">
                {fmtDate(e.createdAt)}
                {e.choice?.joinedPlan ? ` · plan ${money(e.choice.billingAmount)} / ${e.choice.billingMonths} mo` : e.planOffered ? " · plan offered" : ""}
              </span>
            </span>
            <Pill tone={e.status === "accepted" ? "good" : e.status === "declined" ? "bad" : e.status === "draft" ? "neutral" : "warn"}>
              {e.status === "viewed" ? "opened" : e.status}
            </Pill>
            <span className="text-[13px] font-extrabold text-ink">{money(e.choice ? e.choice.todayTotal : subtotal(e.lines))}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function JobRows({ jobs }: { jobs: JobRow[] }) {
  return (
    <ul>
      {jobs.map((j) => (
        <li key={j.id}>
          <Link href={`/jobs/${j.id}`} className="flex items-center gap-3 border-b border-[#F0F4F9] py-2.5 last:border-0 hover:bg-[#F8FAFD]">
            <span className="w-[52px] shrink-0 text-[12px] font-extrabold text-blue">Job #{j.number}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-bold text-ink">{j.title}</span>
              <span className="block text-[11px] font-bold text-faint">
                {j.completedAt
                  ? `Done ${fmtDate(j.completedAt)}`
                  : j.scheduledStart
                    ? fmtDateTime(j.scheduledStart)
                    : j.dueDate
                      ? `Due ${fmtDate(`${j.dueDate}T12:00:00`)}`
                      : "Not scheduled"}
                {j.kind === "plan_visit" ? " · plan visit" : ""}
                {j.startedAt && j.completedAt ? ` · took ${fmtDuration(j.completedAt.getTime() - j.startedAt.getTime())}` : ""}
              </span>
            </span>
            <Pill tone={j.status === "completed" ? "good" : j.status === "cancelled" ? "bad" : j.status === "to_schedule" ? "warn" : "neutral"}>
              {j.status.replace("_", " ")}
            </Pill>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/* Live from GHL (not mirrored). Streamed in after the rest of the page, so a slow GHL never holds it up. */

async function CustomerNotes({ contactId }: { contactId: string }) {
  // A GHL hiccup shouldn't break the page.
  const notes = await fetchNotes(contactId).then(
    (n) => ({ ok: true as const, notes: n }),
    () => ({ ok: false as const, notes: [] as RawNote[] }),
  );
  return (
    <NotesCard
      contactId={contactId}
      loadFailed={!notes.ok}
      notes={notes.notes
        .slice()
        .sort((a, b) => new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime())
        .map((n) => ({ id: n.id, body: htmlToText(n.body), when: fmtDateTime(n.dateAdded) }))}
    />
  );
}

function LoadingCard({ label }: { label: string }) {
  return (
    <Card>
      <SectionLabel>{label}</SectionLabel>
      <div className="mt-3 space-y-2" aria-hidden>
        <div className="h-9 animate-pulse rounded-xl bg-hover" />
        <div className="h-9 w-4/5 animate-pulse rounded-xl bg-hover" />
      </div>
      <span className="sr-only">Loading…</span>
    </Card>
  );
}
