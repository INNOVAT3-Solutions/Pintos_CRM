import { asc, inArray, sql } from "drizzle-orm";
import { CircleHelp } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { ensureFresh } from "@/lib/sync";
import { initials } from "@/lib/format";
import { Card, PageHeader, Pill } from "@/components/ui";
import { AddStaffForm, StaffActiveToggle } from "../settings/staff-forms";
import { StaffLinkSelect } from "./staff-link";
import { TeamProfileEditor } from "./team-profile-editor";

export const metadata = { title: "Team" };

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });

/**
 * People in one place: the crew who do the jobs (their photo and name are what
 * customers see), and the sign-in accounts for the CRM (admins manage these).
 */
export default async function TeamPage() {
  const me = await requireUser();
  const admin = me.role === "admin";
  await ensureFresh();
  const db = await getDb();
  const [users, staff, upcoming, profiles] = await Promise.all([
    db.select().from(schema.ghlUsers).orderBy(asc(schema.ghlUsers.name)),
    db.select().from(schema.staff).orderBy(asc(schema.staff.createdAt)),
    db.select().from(schema.jobs).where(inArray(schema.jobs.status, ["scheduled", "in_progress"])),
    db
      .select({ id: schema.teamProfiles.ghlUserId, displayName: schema.teamProfiles.displayName, hasPhoto: sql<boolean>`${schema.teamProfiles.photo} is not null`, at: schema.teamProfiles.photoUpdatedAt })
      .from(schema.teamProfiles),
  ]);
  const profileFor = (id: string) => profiles.find((p) => p.id === id);
  const jobsFor = (id: string) => upcoming.filter((j) => j.assignedUserId === id).length;
  const loginFor = (id: string) => staff.find((s) => s.ghlUserId === id && s.active);

  return (
    <div className="mx-auto max-w-[1040px] px-4 pt-6 pb-11 md:px-7">
      <PageHeader title="Team" subtitle="Your crew, and who can sign in to the CRM." />

      {/* ---- Crew ---- */}
      <section className="mb-6">
        <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[13px] font-extrabold tracking-[0.8px] text-muted uppercase">Crew</h2>
          <span className="text-[12.5px] font-semibold text-faint">People jobs can be assigned to. Their photo and name appear on customer texts.</span>
        </div>
        <ul className="grid gap-3 md:grid-cols-2">
          {users.map((u) => {
            const login = loginFor(u.id);
            const prof = profileFor(u.id);
            const n = jobsFor(u.id);
            return (
              <li key={u.id} className="rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
                <div className="flex items-center gap-3">
                  {prof?.hasPhoto ? (
                    // eslint-disable-next-line @next/next/no-img-element -- small profile photo
                    <img src={`/api/public/team-photo/${u.id}?v=${prof.at?.getTime() ?? 0}`} alt="" className="size-12 shrink-0 rounded-full object-cover" />
                  ) : (
                    <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#EAF4FB] text-[15px] font-extrabold text-blue">{initials(u.name)}</div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-extrabold text-ink">{prof?.displayName || u.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <Pill tone={n ? "warn" : "neutral"}>
                        {n} upcoming job{n === 1 ? "" : "s"}
                      </Pill>
                      {login ? <Pill tone="good">Can sign in</Pill> : <Pill tone="neutral">No CRM sign-in</Pill>}
                    </div>
                  </div>
                </div>
                <TeamProfileEditor
                  ghlUserId={u.id}
                  ghlName={u.name}
                  displayName={prof?.displayName ?? null}
                  photoPath={prof?.hasPhoto ? `/api/public/team-photo/${u.id}?v=${prof.at?.getTime() ?? 0}` : null}
                  canEdit={admin}
                />
              </li>
            );
          })}
        </ul>
        {admin && (
          <details className="mt-3 rounded-xl border border-line-soft bg-surface-soft px-4 py-3 text-[13px] font-semibold text-ink-2">
            <summary className="flex cursor-pointer items-center gap-2 font-extrabold text-ink">
              <CircleHelp size={16} className="text-blue" aria-hidden /> How do I add someone to the crew?
            </summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>In GoHighLevel, go to Settings → My Staff and add them as a user.</li>
              <li>Add them to the calendars they work on (Calendars → the calendar → Team).</li>
              <li>Come back here and press Sync on any screen. They&apos;ll appear above.</li>
              <li>If they should use the CRM too, add a sign-in account below and link it to them.</li>
            </ol>
          </details>
        )}
      </section>

      {/* ---- Sign-in accounts ---- */}
      <section>
        <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[13px] font-extrabold tracking-[0.8px] text-muted uppercase">Sign-in accounts</h2>
          <span className="text-[12.5px] font-semibold text-faint">Who can sign in to this CRM. Link each account to its crew member so notes carry their name.</span>
        </div>
        <Card>
          <ul>
            {staff.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-soft py-3 first:pt-0 last:border-0 last:pb-0">
                <div className="min-w-[200px] flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 text-[14px] font-extrabold text-ink">
                    {s.name}
                    {s.id === me.id && <span className="font-semibold text-muted">(you)</span>}
                    <Pill tone={s.role === "admin" ? "warn" : "neutral"}>{s.role === "admin" ? "Admin" : "Staff"}</Pill>
                    {!s.active && <Pill tone="bad">Turned off</Pill>}
                  </div>
                  <div className="text-[12px] font-semibold text-muted">
                    {s.email}
                    {admin && ` · last sign-in ${s.lastLoginAt ? dateFmt.format(s.lastLoginAt) : "never"}`}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {admin ? (
                    <StaffLinkSelect staffId={s.id} value={s.ghlUserId} users={users.map((u) => ({ id: u.id, name: profileFor(u.id)?.displayName || u.name }))} />
                  ) : (
                    <span className="text-[12.5px] font-semibold text-ink-2">Crew member: {users.find((u) => u.id === s.ghlUserId)?.name ?? "not linked"}</span>
                  )}
                  {admin && s.id !== me.id && <StaffActiveToggle id={s.id} active={s.active} />}
                </div>
              </li>
            ))}
          </ul>
          {admin ? (
            <div className="mt-5 border-t border-line-soft pt-4">
              <div className="mb-3 text-[14px] font-extrabold text-ink">Add a sign-in account</div>
              <AddStaffForm />
            </div>
          ) : (
            <p className="mt-3 text-[12.5px] font-semibold text-faint">Only an admin can add or turn off sign-in accounts.</p>
          )}
        </Card>
      </section>
    </div>
  );
}
