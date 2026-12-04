"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { ArrowRight, Repeat, UserPlus, Wrench } from "lucide-react";
import { moveDeal } from "@/lib/crm/actions";
import type { BoardCard, MemberService } from "@/lib/crm/queries";
import type { Frequency, PipelineStage } from "@/lib/db/schema";
import { ago, money } from "@/lib/format";

const STATUS_STYLE: Record<string, string> = {
  won: "bg-good-tint text-good",
  lost: "bg-bad-tint text-bad",
};

type Group = "leads" | "clients" | "members";
const GROUPS: { id: Group; label: string; hint: string; about: string; icon: typeof UserPlus }[] = [
  {
    id: "leads",
    label: "Leads",
    hint: "Not booked yet",
    about: "People who've asked about a job but haven't said yes. Contact them, send an estimate, follow up.",
    icon: UserPlus,
  },
  {
    id: "clients",
    label: "Clients",
    hint: "Booked or done",
    about: "Accepted jobs: schedule them, do the work, collect payment.",
    icon: Wrench,
  },
  {
    id: "members",
    label: "Members",
    hint: "On a care plan",
    about: "Customers on a recurring plan. Their visits come back around automatically.",
    icon: Repeat,
  },
];

/** Arrow-shaped segments so the bar reads as one journey, left to right. */
const NOTCH = 18;
const segmentShape = (i: number, n: number) => {
  const first = i === 0;
  const last = i === n - 1;
  const pts = [
    "0 0",
    last ? "100% 0" : `calc(100% - ${NOTCH}px) 0`,
    ...(last ? ["100% 100%"] : ["100% 50%", `calc(100% - ${NOTCH}px) 100%`]),
    "0 100%",
    ...(first ? [] : [`${NOTCH}px 50%`]),
  ];
  return `polygon(${pts.join(", ")})`;
};

/**
 * Which lifecycle tab a stage belongs to, from its place in the GHL pipeline:
 * everything before "Accepted" is a lead, from there on a client, recurring/plan
 * stages are members, and Lost sits with the leads it came from.
 */
function groupStages(stages: PipelineStage[]): Map<string, Group> {
  const m = new Map<string, Group>();
  const firstClient = stages.findIndex((s) => /accepted|won|booked/i.test(s.name));
  stages.forEach((s, i) => {
    if (/recurring|member|care plan|maintenance/i.test(s.name)) m.set(s.id, "members");
    else if (/lost|dead|cold/i.test(s.name)) m.set(s.id, "leads");
    else m.set(s.id, firstClient >= 0 && i >= firstClient ? "clients" : "leads");
  });
  return m;
}

export function Board({ stages, initialCards, initialTab }: { stages: PipelineStage[]; initialCards: BoardCard[]; initialTab?: string }) {
  const [cards, setCards] = useState(initialCards);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [, start] = useTransition();

  // Fresh server data (after a sync or another person's change) replaces local state.
  useEffect(() => setCards(initialCards), [initialCards]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.tone === "error" ? 7000 : 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const groupOf = useMemo(() => groupStages(stages), [stages]);
  const byStage = useMemo(() => {
    const m = new Map<string, BoardCard[]>(stages.map((s) => [s.id, []]));
    for (const c of cards) m.get(c.stageId)?.push(c);
    return m;
  }, [cards, stages]);
  const groups = GROUPS.filter((g) => stages.some((s) => groupOf.get(s.id) === g.id));
  const [tab, setTab] = useState<Group>(GROUPS.find((g) => g.id === initialTab)?.id ?? "leads");
  const [overTab, setOverTab] = useState<Group | null>(null);
  const shownStages = stages.filter((s) => groupOf.get(s.id) === tab);

  const pickTab = (g: Group) => {
    setTab(g);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", g);
    window.history.replaceState(null, "", url);
  };

  // Phones show one stage at a time (no sideways scrolling); start on the first stage with deals in this tab.
  const firstStage = (g: Group) => {
    const list = stages.filter((s) => groupOf.get(s.id) === g);
    return (list.find((s) => cards.some((c) => c.stageId === s.id)) ?? list[0])?.id ?? "";
  };
  const [mobileStage, setMobileStage] = useState(() => firstStage(tab));
  useEffect(() => {
    if (groupOf.get(mobileStage) !== tab) setMobileStage(firstStage(tab));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the tab changes
  }, [tab]);

  const stageName = (id: string) => stages.find((s) => s.id === id)?.name ?? "stage";

  const move = (cardId: string, toStage: string) => {
    const card = cards.find((c) => c.id === cardId);
    if (!card || card.stageId === toStage || busy.has(cardId)) return;
    const fromStage = card.stageId;

    // Optimistic: move now, put it back if GHL refuses.
    setCards((cs) =>
      cs.map((c) => (c.id === cardId ? { ...c, stageId: toStage, lastStageChangeAt: new Date().toISOString() } : c)),
    );
    setBusy((b) => new Set(b).add(cardId));
    start(async () => {
      const r = await moveDeal(cardId, toStage);
      setBusy((b) => {
        const n = new Set(b);
        n.delete(cardId);
        return n;
      });
      if (r.error) {
        setCards((cs) => cs.map((c) => (c.id === cardId ? { ...c, stageId: fromStage } : c)));
        setToast({ tone: "error", text: `Couldn't move “${card.name}”: ${r.error}` });
      } else {
        const g = groupOf.get(toStage);
        const otherTab = g && g !== groupOf.get(fromStage) ? ` in ${GROUPS.find((x) => x.id === g)?.label}` : "";
        setToast({ tone: "ok", text: `“${card.contactName ?? card.name}” → ${stageName(toStage)}${otherTab} (saved to GHL)` });
        // moveDeal revalidates /pipeline, so the board's fresh data arrives with the action's response.
      }
    });
  };

  return (
    <>
      {groups.length > 1 && (
        <div className="mb-4">
          <div role="tablist" aria-label="Customer journey: leads, then clients, then members" className="flex [filter:drop-shadow(0_1px_2px_rgba(16,42,67,0.08))_drop-shadow(0_6px_16px_rgba(16,42,67,0.06))]">
            {groups.map((g, i) => {
              const ids = new Set(stages.filter((s) => groupOf.get(s.id) === g.id).map((s) => s.id));
              const list = cards.filter((c) => ids.has(c.stageId) && c.status === "open");
              const total = list.reduce((t, c) => t + c.value, 0);
              const active = tab === g.id;
              const dropping = overTab === g.id && dragId !== null;
              const Icon = g.icon;
              return (
                <button
                  key={g.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="pipeline-board"
                  onClick={() => pickTab(g.id)}
                  // Drop a card on a tab to move it to that tab's first stage.
                  onDragOver={(e) => {
                    if (active) return;
                    e.preventDefault();
                    if (overTab !== g.id) setOverTab(g.id);
                  }}
                  onDragLeave={() => setOverTab(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    const id = e.dataTransfer.getData("text/plain");
                    setOverTab(null);
                    setDragId(null);
                    const first = stages.find((s) => groupOf.get(s.id) === g.id);
                    if (id && first) move(id, first.id);
                  }}
                  style={{ clipPath: segmentShape(i, groups.length), marginLeft: i ? -NOTCH + 4 : 0 }}
                  className={`group relative min-w-0 flex-1 cursor-pointer py-3 text-left transition-colors focus-visible:outline-none md:py-3.5 ${
                    i === 0 ? "rounded-l-2xl pl-3.5 md:pl-5" : "pl-7 md:pl-9"
                  } ${i === groups.length - 1 ? "rounded-r-2xl pr-3.5 md:pr-5" : "pr-6 md:pr-8"} ${
                    active
                      ? "bg-navy text-white"
                      : dropping
                        ? "bg-sky/20 text-ink"
                        : "bg-surface text-ink hover:bg-[#F3F6FA] focus-visible:bg-[#EAF4FB]"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <span
                      aria-hidden
                      className={`hidden size-10 shrink-0 items-center justify-center rounded-xl sm:flex ${active ? "bg-white/12 text-brand-hi" : "bg-field text-ink-2"}`}
                    >
                      <Icon size={19} strokeWidth={2.2} />
                    </span>
                    <span className="min-w-0">
                      <span className="flex items-baseline gap-2">
                        <span className={`font-display text-[24px] leading-none font-extrabold md:text-[28px] ${active ? "text-brand-hi" : "text-ink"}`}>{list.length}</span>
                        <span className="truncate text-[14px] font-extrabold md:text-[15.5px]">{g.label}</span>
                      </span>
                      <span className={`mt-0.5 block truncate text-[11.5px] font-bold md:text-[12px] ${active ? "text-[#B9CCE0]" : "text-muted"}`}>
                        {total ? (
                          <>
                            {money(total)}
                            <span className="max-md:hidden"> · {g.hint}</span>
                          </>
                        ) : (
                          g.hint
                        )}
                      </span>
                    </span>
                  </span>
                  {active && <span aria-hidden className="absolute inset-x-6 bottom-0 h-[3px] rounded-t-full bg-brand md:inset-x-9" />}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[12.5px] font-semibold text-muted">
            <span className="font-extrabold text-ink">{GROUPS.find((g) => g.id === tab)?.label}:</span> {GROUPS.find((g) => g.id === tab)?.about}
          </p>
        </div>
      )}
      {/* Members: swim lanes by how often each service comes around (a member can be in several). */}
      {tab === "members" && <MemberLanes cards={cards.filter((c) => groupOf.get(c.stageId) === "members" && c.status !== "lost")} />}
      {tab !== "members" && (
      <>
      <label className="mb-3 block md:hidden">
        <span className="mb-1.5 block text-[12px] font-extrabold text-ink-2">Stage</span>
        <select
          value={mobileStage}
          onChange={(e) => setMobileStage(e.target.value)}
          className="h-12 w-full rounded-[10px] border border-line-field bg-surface px-3 font-extrabold text-ink"
        >
          {shownStages.map((s) => {
            const list = byStage.get(s.id) ?? [];
            const total = list.reduce((t, c) => t + c.value, 0);
            return (
              <option key={s.id} value={s.id}>
                {s.name} · {list.length}
                {total ? ` · ${money(total)}` : ""}
              </option>
            );
          })}
        </select>
      </label>
      <div id="pipeline-board" role="tabpanel" className="pb-3 md:-mx-7 md:flex md:items-start md:gap-3 md:overflow-x-auto md:px-7">
        {shownStages.map((stage) => {
          const list = byStage.get(stage.id) ?? [];
          const total = list.reduce((s, c) => s + c.value, 0);
          // The flow is unchanged: → goes to the next stage, even when that's in the next tab.
          const next = stages[stages.findIndex((s) => s.id === stage.id) + 1];
          const isOver = overStage === stage.id && dragId !== null;
          return (
            <section
              key={stage.id}
              aria-label={`${stage.name}, ${list.length} deals`}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (overStage !== stage.id) setOverStage(stage.id);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverStage(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData("text/plain");
                setOverStage(null);
                setDragId(null);
                if (id) move(id, stage.id);
              }}
              className={`w-full rounded-[14px] p-2.5 transition-colors md:min-w-[148px] md:max-w-[300px] md:flex-1 md:basis-0 ${stage.id === mobileStage ? "" : "max-md:hidden"} ${
                isOver ? "bg-[#DCE8F5] ring-2 ring-sky" : "bg-[#E7EDF4]"
              }`}
            >
              <header className="px-1.5 pt-0.5 pb-2.5 max-md:hidden">
                <h2 className="text-[11.5px] leading-tight font-extrabold tracking-[0.8px] text-[#3D5570] uppercase">
                  {stage.name} <span className="text-muted">{list.length}</span>
                </h2>
                <div className="mt-0.5 h-4 text-[11px] font-extrabold text-muted">{total ? money(total) : ""}</div>
              </header>

              <ul className="flex min-h-[60px] flex-col gap-2">
                {list.length === 0 && (
                  <li className="px-1.5 py-5 text-center text-[13px] font-semibold text-muted md:hidden">No deals in this stage.</li>
                )}
                {list.map((card) => (
                  <li
                    key={card.id}
                    draggable={!busy.has(card.id)}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", card.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDragId(card.id);
                    }}
                    onDragEnd={() => {
                      setDragId(null);
                      setOverStage(null);
                    }}
                    className={`rounded-[11px] border border-line bg-surface px-3 py-[11px] shadow-[0_1px_3px_rgba(16,42,67,0.06)] ${
                      busy.has(card.id) ? "opacity-60" : "cursor-grab active:cursor-grabbing"
                    } ${dragId === card.id ? "opacity-40" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      {card.contactId ? (
                        <Link
                          href={`/customers/${card.contactId}`}
                          draggable={false}
                          className="text-[13px] leading-tight font-extrabold text-ink hover:text-brand"
                        >
                          {card.contactName ?? card.name}
                        </Link>
                      ) : (
                        <span className="text-[13px] leading-tight font-extrabold text-ink">{card.name}</span>
                      )}
                      {next && (
                        <button
                          type="button"
                          title={`Move to ${next.name}`}
                          aria-label={`Move ${card.contactName ?? card.name} to ${next.name}`}
                          disabled={busy.has(card.id)}
                          onClick={() => move(card.id, next.id)}
                          className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-[9px] border border-line-field bg-surface text-blue md:size-auto md:rounded-[7px] md:px-1.5 md:py-0.5 hover:bg-[#EAF4FB] disabled:opacity-40"
                        >
                          <ArrowRight size={15} aria-hidden />
                        </button>
                      )}
                    </div>
                    {card.contactName && card.name !== card.contactName && (
                      <div className="mt-0.5 text-[11.5px] font-bold text-ink-2">{card.name}</div>
                    )}
                    {card.contactDetail && (
                      <div className="mt-[3px] truncate text-[11.5px] leading-snug font-semibold text-muted">{card.contactDetail}</div>
                    )}
                    <div className="mt-[9px] flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[10.5px] font-bold text-faint">
                        {ago(card.lastStageChangeAt)}
                        {STATUS_STYLE[card.status] && (
                          <span className={`rounded-full px-1.5 py-px text-[10px] font-extrabold uppercase ${STATUS_STYLE[card.status]}`}>
                            {card.status}
                          </span>
                        )}
                      </span>
                      <span className="rounded-md bg-hover px-[7px] py-0.5 text-[12px] font-extrabold text-ink">{money(card.value)}</span>
                    </div>
                    {card.assignee && <div className="mt-1.5 text-[11px] font-bold text-muted">Owner: {card.assignee}</div>}
                    {/* Touch screens can't drag: a stage picker instead. */}
                    <select
                      aria-label={`Move ${card.contactName ?? card.name} to stage`}
                      value={card.stageId}
                      disabled={busy.has(card.id)}
                      onChange={(e) => move(card.id, e.target.value)}
                      className="mt-2.5 h-11 w-full rounded-[9px] border border-line-field bg-field px-2.5 text-[11.5px] font-bold text-ink-2 md:hidden"
                    >
                      {stages.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      </>
      )}

      {toast && (
        <div
          role={toast.tone === "error" ? "alert" : "status"}
          className={`fixed bottom-[calc(72px+env(safe-area-inset-bottom))] left-1/2 md:bottom-5 z-50 max-w-[90vw] -translate-x-1/2 rounded-xl px-4 py-2.5 text-[13px] font-bold shadow-lg ${
            toast.tone === "error" ? "bg-bad text-white" : "bg-ink text-white"
          }`}
        >
          {toast.text}
        </div>
      )}
    </>
  );
}

/* ───────────── Members: swim lanes by service frequency ───────────── */

const LANES: { id: Frequency; label: string; perYear: number; months: number }[] = [
  { id: "monthly", label: "Every month", perYear: 12, months: 1 },
  { id: "bimonthly", label: "Every 2 months", perYear: 6, months: 2 },
  { id: "quarterly", label: "Every 3 months", perYear: 4, months: 3 },
  { id: "semiannual", label: "Every 6 months", perYear: 2, months: 6 },
  { id: "annual", label: "Every year", perYear: 1, months: 12 },
];
const laneOfMonths = (m: number | null | undefined) => LANES.find((l) => l.months === m)?.id ?? null;
const dueFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

interface LaneEntry {
  card: BoardCard;
  services: MemberService[];
  /** Other lanes this member is also in. */
  alsoIn: Frequency[];
  /** Placed from GHL's billing cycle only (no service details in the CRM). */
  fromGhl: boolean;
}

/**
 * A member appears once in every lane where they have a service: windows every 3 months
 * and the roof every year puts the same customer in both lanes, each card saying where
 * else they are. Members set up only in GHL go by their billing cycle, or into
 * "Details missing" when none is recorded.
 */
function MemberLanes({ cards }: { cards: BoardCard[] }) {
  // One entry per customer (their newest deal).
  const members = [...new Map(cards.map((c) => [c.contactId ?? c.id, c])).values()];
  const lanes = new Map<Frequency | "unset", LaneEntry[]>([...LANES.map((l) => [l.id, []] as [Frequency, LaneEntry[]]), ["unset", []]]);
  for (const card of members) {
    if (card.planServices.length) {
      const freqs = [...new Set(card.planServices.map((s) => s.frequency))];
      for (const f of freqs) {
        lanes.get(f)!.push({ card, services: card.planServices.filter((s) => s.frequency === f), alsoIn: freqs.filter((x) => x !== f), fromGhl: false });
      }
    } else {
      const f = laneOfMonths(card.plan?.months);
      lanes.get(f ?? "unset")!.push({ card, services: [], alsoIn: [], fromGhl: true });
    }
  }
  const laneYearly = (list: LaneEntry[], f: Frequency) =>
    list.reduce((t, e) => t + e.services.reduce((u, s) => u + (s.perVisit ?? 0), 0) * (LANES.find((l) => l.id === f)?.perYear ?? 0), 0);
  const shown = LANES.filter((l) => l.id !== "bimonthly" || lanes.get("bimonthly")!.length);
  const totalYear = shown.reduce((t, l) => t + laneYearly(lanes.get(l.id)!, l.id), 0);
  const multi = members.filter((c) => new Set(c.planServices.map((s) => s.frequency)).size > 1).length;
  const unset = lanes.get("unset")!;

  return (
    <div id="pipeline-board" role="tabpanel" data-testid="member-lanes">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px] font-semibold text-muted">
        <span>
          <span className="font-display text-[18px] font-extrabold text-ink">{members.length}</span> member{members.length === 1 ? "" : "s"}
        </span>
        {totalYear > 0 && (
          <span>
            <span className="font-extrabold text-ink">{money(Math.round(totalYear))}</span> a year in member visits
          </span>
        )}
        {multi > 0 && <span>{multi} in more than one lane</span>}
      </div>

      <div className="grid grid-cols-1 gap-3 pb-3 md:-mx-7 md:flex md:items-start md:overflow-x-auto md:px-7">
        {[...shown.map((l) => ({ id: l.id as Frequency | "unset", label: l.label })), ...(unset.length ? [{ id: "unset" as const, label: "Details missing" }] : [])].map((lane) => {
          const list = lanes.get(lane.id)!;
          const yearly = lane.id === "unset" ? 0 : laneYearly(list, lane.id);
          return (
            <section
              key={lane.id}
              aria-label={`${lane.label}, ${list.length} member${list.length === 1 ? "" : "s"}`}
              className="min-w-0 rounded-2xl bg-[#E9EEF4] p-2.5 md:w-[270px] md:shrink-0"
            >
              <header className="mb-2 px-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-[12px] font-extrabold tracking-[0.8px] text-ink-2 uppercase">{lane.label}</h3>
                  <span className="text-[12px] font-extrabold text-muted">{list.length}</span>
                </div>
                {yearly > 0 && <div className="text-[11.5px] font-bold text-muted">{money(Math.round(yearly))} / year</div>}
                {lane.id === "unset" && (
                  <div className="text-[11px] font-semibold text-muted">Members set up in GHL with no plan details yet. Add their plan on a CRM estimate.</div>
                )}
              </header>
              {list.length === 0 ? (
                <p className="px-1.5 pb-1 text-[11.5px] font-semibold text-faint">No one on this schedule yet.</p>
              ) : (
                <ul className="space-y-2">
                  {list.map((e) => (
                    <li key={`${e.card.id}-${lane.id}`} className="rounded-xl bg-surface p-3 shadow-[0_1px_2px_rgba(16,42,67,0.06)]">
                      {e.card.contactId ? (
                        <Link href={`/customers/${e.card.contactId}`} className="block text-[13.5px] leading-tight font-extrabold text-ink hover:text-brand">
                          {e.card.contactName ?? e.card.name}
                        </Link>
                      ) : (
                        <div className="text-[13.5px] leading-tight font-extrabold text-ink">{e.card.contactName ?? e.card.name}</div>
                      )}
                      {e.services.length > 0 ? (
                        <ul className="mt-1.5 space-y-0.5">
                          {e.services.map((sv, k) => (
                            <li key={k} className="flex items-baseline justify-between gap-2 text-[12px] font-semibold text-ink-2">
                              <span className="min-w-0 truncate">{sv.name}</span>
                              {sv.perVisit != null && <span className="shrink-0 font-bold text-ink">{money(sv.perVisit)}/visit</span>}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="mt-1 text-[11.5px] font-semibold text-muted">
                          {e.fromGhl && lane.id !== "unset" ? "Billing cycle from GHL · services not listed" : "No plan details"}
                        </div>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-1 text-[10.5px] font-bold">
                        {e.services[0]?.nextDue && (
                          <span className="rounded-full bg-brand-tint px-2 py-px text-brand-deep">
                            Next due {dueFmt.format(new Date(`${e.services.map((x) => x.nextDue).filter(Boolean).sort()[0]}T12:00:00Z`))}
                          </span>
                        )}
                        {e.alsoIn.map((f) => (
                          <span key={f} className="rounded-full bg-field px-2 py-px text-muted">
                            Also {LANES.find((l) => l.id === f)?.label.toLowerCase()}
                          </span>
                        ))}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
