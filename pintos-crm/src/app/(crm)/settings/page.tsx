import Link from "next/link";
import { CheckCircle2, ChevronRight, ListChecks, CircleAlert, FileSignature, MessageSquareText, Package, Repeat, ServerCog, Tag, Users, type LucideIcon } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getGhlStatus } from "@/lib/ghl/status";
import { getPackages, getPackagesLabel } from "@/lib/packages/settings";
import { PageHeader } from "@/components/ui";

export const metadata = { title: "Settings" };

function Tile({ href, icon: Icon, title, about }: { href: string; icon: LucideIcon; title: string; about: string }) {
  return (
    <Link
      href={href}
      className="group flex min-h-[76px] items-center gap-3.5 rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)] transition-colors hover:border-brand"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-tint text-brand" aria-hidden>
        <Icon size={20} strokeWidth={2.2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-extrabold text-ink">{title}</span>
        <span className="block text-[12.5px] font-semibold text-muted">{about}</span>
      </span>
      <ChevronRight size={18} className="shrink-0 text-faint group-hover:text-brand" aria-hidden />
    </Link>
  );
}

function Group({ title, about, children }: { title: string; about?: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="text-[13px] font-extrabold tracking-[0.8px] text-muted uppercase">{title}</h2>
      {about && <p className="mt-0.5 text-[12.5px] font-semibold text-faint">{about}</p>}
      <div className="mt-2.5 grid gap-3 md:grid-cols-2">{children}</div>
    </section>
  );
}

/**
 * Settings home: the business settings everyone may need, in plain groups. The technical
 * GoHighLevel connection lives on its own admin page (System & connections).
 */
export default async function SettingsPage() {
  const me = await requireUser();
  const admin = me.role === "admin";
  const [packagesLabel, packages, status] = await Promise.all([
    getPackagesLabel(),
    getPackages({ activeOnly: true }),
    admin ? getGhlStatus().catch(() => null) : Promise.resolve(null),
  ]);
  const attention = status ? status.checks.filter((c) => c.state !== "ok").length : 0;
  const healthy = !!status?.connected && attention === 0;

  return (
    <div className="mx-auto max-w-[920px] px-4 pt-[26px] pb-11 md:px-7">
      <PageHeader title="Settings" subtitle="How Pinto's prices work, what customers see, and who's on the team." />

      <Group title="Prices & offers" about="What you charge and what you offer on estimates.">
        <Tile href="/settings/services" icon={Tag} title="Services & prices" about="Your price list, and which measurement each service uses." />
        <Tile href="/settings/plans" icon={Repeat} title="Membership plan" about="Recurring visits: member prices, the join discount and how often." />
        <Tile
          href="/settings/packages"
          icon={Package}
          title={packagesLabel}
          about={`${packages.length ? packages.map((p) => p.name).join(", ") : "One-time bundles"}: what's included and the discount.`}
        />
      </Group>

      <Group title="Customers" about="What customers receive and agree to.">
        <Tile href="/settings/messages" icon={MessageSquareText} title="Automatic texts" about="Appointment confirmations, on-my-way and the follow-up after a job." />
        <Tile href="/settings/acceptance" icon={FileSignature} title="Terms & payment" about="The terms they sign online, and how they pay afterwards." />
      </Group>

      <Group title="Team">
        <Tile href="/settings/job-steps" icon={ListChecks} title="Job steps" about="What the crew does on every job; the Start job walkthrough uses them." />
        <Tile href="/team" icon={Users} title="Team & sign-in accounts" about="Your crew, their photos, and who can sign in to the CRM." />
      </Group>

      {admin && (
        <section className="rounded-2xl border border-dashed border-line-field bg-surface-soft p-4">
          <h2 className="text-[13px] font-extrabold tracking-[0.8px] text-muted uppercase">Admin &amp; tech support</h2>
          <p className="mt-0.5 mb-3 text-[12.5px] font-semibold text-faint">Only admins see this. Staff don&apos;t need it for everyday work.</p>
          <Link
            href="/settings/system"
            className="group flex min-h-[76px] items-center gap-3.5 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-brand"
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-field text-ink-2" aria-hidden>
              <ServerCog size={20} strokeWidth={2.2} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-extrabold text-ink">System &amp; connections</span>
              <span className={`mt-0.5 flex items-center gap-1.5 text-[12.5px] font-bold ${healthy ? "text-good" : "text-warn"}`}>
                {healthy ? <CheckCircle2 size={14} aria-hidden /> : <CircleAlert size={14} aria-hidden />}
                {!status
                  ? "Couldn't check the GoHighLevel connection"
                  : !status.connected
                    ? "GoHighLevel is not connected"
                    : healthy
                      ? `Connected to GoHighLevel (${status.account?.name ?? "account"}), all good`
                      : `Connected · ${attention} thing${attention === 1 ? "" : "s"} need${attention === 1 ? "s" : ""} attention`}
              </span>
            </span>
            <ChevronRight size={18} className="shrink-0 text-faint group-hover:text-brand" aria-hidden />
          </Link>
        </section>
      )}
    </div>
  );
}
