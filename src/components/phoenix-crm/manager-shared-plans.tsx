"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Users } from "lucide-react";

import { KpiSection, KpiTile } from "@/components/crm/kpis-chrome";
import { DailyPlanSection } from "@/components/phoenix-crm/daily-plan-report";
import { FormActions, FormError, FormField } from "@/components/ui/form-kit";
import { phxButtonGhostClassName, phxButtonPrimaryClassName, phxSelectClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import { managerSlotKindLabel, type ManagerSlotKind } from "@/lib/phoenix-crm/manager-plan-rules";
import {
  CONFLICT_MESSAGE_MAX,
  halfWords,
  sharedDayHeading,
  planBrowseHref,
  SHARED_KIND_ORDER,
  sharedPlansTotals,
  sharedWeekPosition,
  type ConflictAnswer,
  type PlanBrowseChoice,
  type PlanBrowseFocus,
  type PlanBrowseOption,
  type SharedConflictView,
  type SharedHalfView,
  type SharedPlanPerson,
  type SharedPlansView,
} from "@/lib/phoenix-crm/manager-plan-sharing-rules";

/**
 * Managers' plans (owner, 2026-12-13, Hossam Reda's "Plan alignment"): the sales, product and training managers' approved weeks side by
 * side, one section a person, each day's morning and afternoon under it. Two managers with the same person the same
 * day is a sky line with the people icon — never red, never a warning (owner, 2026-10-24). A Conflict Request is
 * sent from a half-day, and answered in the requests panel on top.
 */

const LABEL = "text-phx-xs font-black uppercase tracking-[0.12em] text-slate-500";
const LINK = "border border-slate-300 bg-white px-3 py-1.5 text-phx-sm font-black uppercase tracking-[0.1em] text-slate-700 hover:bg-slate-50";
const LINK_ON = "border border-slate-900 bg-slate-900 px-3 py-1.5 text-phx-sm font-black uppercase tracking-[0.1em] text-white";

/** The edge colour of each half-day kind — the same as District Managers' Plans. */
const KIND_EDGE: Record<string, string> = {
  admin: "border-l-slate-400",
  single_visit: "border-l-violet-700",
  with_area: "border-l-teal-700",
  with_dm: "border-l-indigo-700",
  with_rep: "border-l-sky-700",
  with_senior: "border-l-indigo-700",
};

async function post(url: string, body: unknown): Promise<string | null> {
  try {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const answer = (await response.json().catch(() => null)) as { success?: boolean; error?: { message?: string } | string } | null;
    if (response.ok && answer?.success) return null;
    const error = answer?.error;
    return (typeof error === "string" ? error : error?.message) || "That did not go through. Try again.";
  } catch {
    return "No connection. Try again.";
  }
}

function RequestForm({ half, ownerName, onDone }: { half: SharedHalfView; ownerName: string; onDone: () => void }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `conflict-${half.slotId}`;
  async function send() {
    setBusy(true);
    setError(null);
    const failed = await post("/api/phoenix-crm/manager-plans/conflicts", { slot: half.slotId, message });
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    onDone();
    router.refresh();
  }
  return (
    <div className="grid gap-2 border border-slate-200 bg-slate-50 p-3">
      <p className="break-words text-phx-sm text-slate-700">
        {ownerName} is told you also have a plan on {sharedDayHeading(half.date)} with the same person, in-app, by Telegram and on the phone.
      </p>
      <FormField htmlFor={id} label="Message (optional)" hint={`Up to ${CONFLICT_MESSAGE_MAX} characters.`}>
        <textarea className={phxTextareaClassName} id={id} maxLength={CONFLICT_MESSAGE_MAX} onChange={(event) => setMessage(event.target.value)} rows={2} value={message} />
      </FormField>
      <FormError>{error}</FormError>
      <FormActions
        left={
          <button className={phxButtonGhostClassName} disabled={busy} onClick={onDone} type="button">
            Cancel
          </button>
        }
        right={
          <button className={phxButtonPrimaryClassName} disabled={busy} onClick={send} type="button">
            {busy ? "Sending" : "Send Conflict Request"}
          </button>
        }
      />
    </div>
  );
}

function Half({ half, ownerName }: { half: SharedHalfView; ownerName: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <div className={`grid min-w-0 gap-1 border-l-2 pl-3 ${KIND_EDGE[half.kind] ?? "border-l-slate-400"}`}>
      <p className="break-words text-phx-md font-black text-slate-900">
        <span className="mr-1.5 text-phx-xs font-black uppercase tracking-[0.12em] text-slate-500">{half.half}</span>
        {half.text}
      </p>
      <p className="break-words text-phx-xs font-semibold uppercase tracking-[0.1em] text-slate-400">
        {managerSlotKindLabel(half.kind as ManagerSlotKind)}
        {half.line ? ` · ${half.line}` : ""}
      </p>
      {half.note ? <p className="break-words text-phx-sm text-slate-600">{half.note}</p> : null}
      {half.alsoThere.map((other) => (
        <p className="flex items-start gap-1.5 break-words text-phx-sm font-semibold text-sky-800" key={`${other.name}|${other.text}`}>
          <Users aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Same person that day: {other.name} ({other.halves}) — {other.text}
          </span>
        </p>
      ))}
      {half.requested ? (
        <p className="text-phx-sm font-semibold text-slate-500">You sent a Conflict Request about this half-day</p>
      ) : half.canRequest && !asking ? (
        <div>
          <button className={phxButtonGhostClassName} onClick={() => setAsking(true)} type="button">
            Conflict Request
          </button>
        </div>
      ) : null}
      {asking ? <RequestForm half={half} onDone={() => setAsking(false)} ownerName={ownerName} /> : null}
    </div>
  );
}

function PersonWeek({ person, days, today }: { person: SharedPlanPerson; days: string[]; today: string }) {
  const count = person.halves.length;
  const status = person.isViewer ? `Your week · ${person.statusLabel}` : person.statusLabel;
  return (
    <KpiSection description={`${person.title} · ${status} · ${count} half-${count === 1 ? "day" : "days"} planned`} title={person.isViewer ? `${person.name} (you)` : person.name}>
      <div className="grid gap-px bg-slate-100 sm:grid-cols-2 xl:grid-cols-3">
        {days.map((date) => {
          const halves = person.halves.filter((half) => half.date === date);
          const isToday = date === today;
          return (
            <div className={`grid content-start gap-2 p-4 ${isToday ? "border-t-2 border-t-orange-500 bg-orange-50/40" : "bg-white"}`} key={date}>
              <p className={isToday ? `${LABEL} text-orange-700` : LABEL}>{isToday ? `Today · ${sharedDayHeading(date)}` : sharedDayHeading(date)}</p>
              {halves.length === 0 ? <p className="text-phx-sm text-slate-500">Nothing planned</p> : null}
              {halves.map((half) => (
                <Half half={half} key={half.slotId} ownerName={person.name} />
              ))}
            </div>
          );
        })}
      </div>
    </KpiSection>
  );
}

const STATUS_WORDS: Record<SharedConflictView["status"], string> = { open: "Waiting for an answer", answered: "Answered", withdrawn: "Withdrawn" };

function RequestRow({ request }: { request: SharedConflictView }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = `answer-${request.id}`;
  async function send(body: { answer?: ConflictAnswer; withdraw?: boolean }) {
    setBusy(true);
    setError(null);
    const failed = await post("/api/phoenix-crm/manager-plans/conflicts/answer", { id: request.id, note, ...body });
    setBusy(false);
    if (failed) setError(failed);
    else router.refresh();
  }
  const incoming = request.direction === "incoming";
  return (
    <li className="grid gap-2 px-4 py-3">
      <p className="break-words text-phx-md font-black text-slate-900">
        {incoming ? `From ${request.otherName}` : `To ${request.otherName}`}
        <span className="ml-1.5 text-phx-sm font-semibold text-slate-500">{request.otherTitle}</span>
      </p>
      <p className="break-words text-phx-sm text-slate-700">
        {sharedDayHeading(request.date)} {halfWords(request.half)} · {request.subject}
      </p>
      {request.message ? <p className="break-words text-phx-sm text-slate-600">&ldquo;{request.message}&rdquo;</p> : null}
      {request.priorityLine ? <p className="break-words text-phx-sm font-semibold text-slate-700">{request.priorityLine}</p> : null}
      <p className={LABEL}>
        {STATUS_WORDS[request.status]}
        {request.answerLabel ? ` · ${request.answerLabel}` : ""}
      </p>
      {request.answerNote ? <p className="break-words text-phx-sm text-slate-600">&ldquo;{request.answerNote}&rdquo;</p> : null}
      {request.choices.length > 0 ? (
        <div className="grid gap-2">
          <FormField htmlFor={id} label="Note with your answer (optional)">
            <textarea className={phxTextareaClassName} id={id} maxLength={CONFLICT_MESSAGE_MAX} onChange={(event) => setNote(event.target.value)} rows={2} value={note} />
          </FormField>
          <div className="flex flex-wrap gap-2">
            {request.choices.map((choice) => (
              <button className={phxButtonGhostClassName} disabled={busy} key={choice.key} onClick={() => send({ answer: choice.key })} type="button">
                {choice.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {request.canWithdraw ? (
        <div>
          <button className={phxButtonGhostClassName} disabled={busy} onClick={() => send({ withdraw: true })} type="button">
            Withdraw
          </button>
        </div>
      ) : null}
      <FormError>{error}</FormError>
    </li>
  );
}

/** The colour of each half-day kind in the key — the same as each half-day's own edge. */
const KIND_SWATCH: Record<ManagerSlotKind, string> = {
  admin: "bg-slate-400",
  single_visit: "bg-violet-700",
  with_area: "bg-teal-700",
  with_dm: "bg-indigo-700",
  with_rep: "bg-sky-700",
  with_senior: "bg-indigo-700",
};

/** The kinds that share a colour are keyed once: with a district manager and with a senior manager are both indigo. */
const KEYED_KINDS = SHARED_KIND_ORDER.filter((kind) => kind !== "with_senior");

const POSITION_WORDS = { past: "This week has ended.", current: "This week is running.", ahead: "This week is still ahead." } as const;

/** The empty card names the week picked: "the coming week", "this week" or "the week of Saturday 5 Dec". */
function emptyWeekText(view: SharedPlansView): string {
  const position = sharedWeekPosition(view.weekStart, view.cairoToday);
  const week = position === "current" ? "this week" : position === "ahead" ? "the coming week" : `the week of ${sharedDayHeading(view.weekStart)}`;
  return `No approved week for ${week} yet.`;
}

/** The week label in the drop list: "This week", "Coming week" or "Week of Saturday 14 Nov". */
function weekOptionLabel(week: { weekStart: string; label: string }): string {
  return week.label === `Week of ${week.weekStart}` ? `Week of ${sharedDayHeading(week.weekStart)}` : week.label;
}

function BrowseSelect({
  id,
  label,
  empty,
  options,
  value,
  onPick,
}: {
  id: string;
  label: string;
  empty: string;
  options: PlanBrowseOption[];
  value: string | null;
  onPick: (value: string | null) => void;
}) {
  return (
    <FormField htmlFor={id} label={label}>
      <select className={phxSelectClassName} id={id} onChange={(event) => onPick(event.target.value || null)} value={value ?? ""}>
        <option value="">{empty}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FormField>
  );
}

/** The names of what is picked, line first: "Pedia › Hany Saad › Nermeen Salah · Delta (1)". */
function pickedPath(view: SharedPlansView): string[] {
  const { browse } = view;
  const labelOf = (options: PlanBrowseOption[], value: string | null) => (value ? (options.find((option) => option.value === value)?.label ?? null) : null);
  return [
    labelOf(browse.lines, browse.choice.line),
    labelOf(browse.rsms, browse.choice.rsm),
    labelOf(browse.dms, browse.choice.dm),
    labelOf(browse.reps, browse.choice.rep),
  ].filter((label): label is string => label !== null);
}

/**
 * The one toolbar (owner, 13 Dec 2026: "premium polish the page gomode") — the sibling District Managers' Plans
 * toolbar: the week and where it stands, the half-day colours, Previous week · This week · Next week beside a drop list
 * of every week, then line → regional manager → district manager → medical rep, each cascading from the one before, and
 * the path picked with a way back to everyone.
 */
function PlanToolbar({ view }: { view: SharedPlansView }) {
  const router = useRouter();
  const { browse } = view;
  const choice = browse.choice;
  const go = (week: string, next: PlanBrowseChoice) => router.push(planBrowseHref(week, next), { scroll: false });
  const at = browse.allWeeks.findIndex((week) => week.weekStart === view.weekStart);
  // The drop list runs newest first, so the week before is the next entry and the week after the one before it.
  const previous = at >= 0 ? (browse.allWeeks[at + 1]?.weekStart ?? null) : null;
  const next = at > 0 ? (browse.allWeeks[at - 1]?.weekStart ?? null) : null;
  const thisWeek = view.weeks.find((week) => week.label === "This week")?.weekStart ?? null;
  const first = view.days[0];
  const last = view.days[view.days.length - 1];
  const path = pickedPath(view);
  const none: PlanBrowseChoice = { line: null, rsm: null, dm: null, rep: null };
  const weekLink = (week: string | null, words: string, on = false) =>
    week ? (
      <Link aria-current={on ? "true" : undefined} className={on ? LINK_ON : LINK} href={planBrowseHref(week, choice)} scroll={false}>
        {words}
      </Link>
    ) : (
      <span aria-disabled className={`${LINK} cursor-default opacity-40 hover:bg-white`}>
        {words}
      </span>
    );
  return (
    <div className="grid gap-4 border border-slate-200 bg-white px-4 py-4 shadow-none sm:px-5">
      <div className="min-w-0">
        <p className="text-phx-md font-black text-slate-900">
          Week · {first ? sharedDayHeading(first) : ""} – {last ? sharedDayHeading(last) : ""}
        </p>
        <p className="mt-0.5 break-words text-phx-sm text-slate-500">
          {POSITION_WORDS[sharedWeekPosition(view.weekStart, view.cairoToday)]}{" "}
          {view.access === "planner"
            ? "Another manager's week shows once it is approved, yours in any state. Send a Conflict Request from a half-day where you have the same person; the sales manager's plan comes first."
            : "A manager's week shows once it is approved."}
        </p>
        <ul aria-label="Half-day colours" className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          {KEYED_KINDS.map((kind) => (
            <li className="flex items-center gap-1.5 text-phx-sm font-semibold text-slate-700" key={kind}>
              <span aria-hidden className={`inline-block h-3 w-[3px] ${KIND_SWATCH[kind]}`} />
              {kind === "with_dm" ? "With a manager" : managerSlotKindLabel(kind)}
            </li>
          ))}
          <li className="flex items-center gap-1.5 text-phx-sm font-semibold text-sky-800">
            <Users aria-hidden className="h-3.5 w-3.5" />
            Same person that day
          </li>
        </ul>
      </div>

      <div className="grid gap-3 border-t border-slate-100 pt-4 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-end">
        <div className="flex flex-wrap items-center gap-2">
          <span className={LABEL}>Week</span>
          {weekLink(previous, "Previous week")}
          {weekLink(thisWeek, "This week", thisWeek === view.weekStart)}
          {weekLink(next, "Next week")}
        </div>
        <div className="lg:max-w-xs lg:justify-self-end lg:w-full">
          <FormField htmlFor="plan-browse-week" label="Any week">
            <select className={phxSelectClassName} id="plan-browse-week" onChange={(event) => go(event.target.value, choice)} value={view.weekStart}>
              {browse.allWeeks.map((week) => (
                <option key={week.weekStart} value={week.weekStart}>
                  {weekOptionLabel(week)}
                </option>
              ))}
            </select>
          </FormField>
        </div>
      </div>

      <div className="grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 xl:grid-cols-4">
        <BrowseSelect
          empty={browse.lines.length > 0 ? "All lines" : "No line in your reach"}
          id="plan-browse-line"
          label="Line"
          onPick={(line) => go(view.weekStart, { line, rsm: null, dm: null, rep: null })}
          options={browse.lines}
          value={choice.line}
        />
        {choice.line ? (
          <>
            <BrowseSelect
              empty={browse.rsms.length > 0 ? "Every regional manager" : "No regional manager on this line"}
              id="plan-browse-rsm"
              label="Regional manager"
              onPick={(rsm) => go(view.weekStart, { line: choice.line, rsm, dm: null, rep: null })}
              options={browse.rsms}
              value={choice.rsm}
            />
            <BrowseSelect
              empty={browse.dms.length > 0 ? "Choose a district manager" : "No district manager here"}
              id="plan-browse-dm"
              label="District manager"
              onPick={(dm) => go(view.weekStart, { line: choice.line, rsm: choice.rsm, dm, rep: null })}
              options={browse.dms}
              value={choice.dm}
            />
            {choice.dm ? (
              <BrowseSelect
                empty={browse.reps.length > 0 ? "Choose a medical rep" : "No rep under this district manager"}
                id="plan-browse-rep"
                label="Medical rep"
                onPick={(rep) => go(view.weekStart, { ...choice, rep })}
                options={browse.reps}
                value={choice.rep}
              />
            ) : null}
          </>
        ) : null}
      </div>

      {path.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-3">
          <span className={LABEL}>Showing</span>
          <span className="break-words text-phx-sm font-black text-slate-900">{path.join(" › ")}</span>
          <Link className="text-phx-sm font-black uppercase tracking-[0.1em] text-orange-700 underline-offset-4 hover:underline" href={planBrowseHref(view.weekStart, none)} scroll={false}>
            Clear
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/** "6 with a rep · 2 admin": every kind the week holds, in the key's order. */
function kindsLine(byKind: Record<ManagerSlotKind, number>): string {
  const parts = SHARED_KIND_ORDER.filter((kind) => byKind[kind] > 0).map((kind) => `${byKind[kind]} ${managerSlotKindLabel(kind).toLowerCase()}`);
  return parts.length > 0 ? parts.join(" · ") : "Nothing planned in the weeks shown";
}

/** Four tiles over the managers' weeks — counted from what the page shows, never a second read. */
function PlanTiles({ view }: { view: SharedPlansView }) {
  const totals = sharedPlansTotals(view);
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile caption="Sales, product and training managers" label="Weeks approved" value={`${totals.approved} of ${totals.planners}`} />
      <KpiTile caption={view.notApproved.length > 0 ? view.notApproved.join(", ") : "Every week shown is approved"} label="Not approved yet" value={String(totals.notApproved)} />
      <KpiTile caption={kindsLine(totals.byKind)} label="Half-days planned" value={String(totals.halves)} />
      <KpiTile caption="Half-days another manager has the same person — information only" label="Same person, same day" value={String(totals.samePerson)} />
    </div>
  );
}

/** The person picked in the browser: a manager's week as the circle shows it, or a rep's week with every doctor in it. */
function BrowseFocus({ focus, days, today }: { focus: PlanBrowseFocus; days: string[]; today: string }) {
  if (focus.kind === "manager") {
    if (focus.person) return <PersonWeek days={days} person={focus.person} today={today} />;
    return (
      <KpiSection description={focus.title} title={focus.name}>
        <p className="break-words px-4 py-3 text-phx-md font-semibold text-slate-500">{focus.emptyText}</p>
      </KpiSection>
    );
  }
  const report = focus.report;
  return (
    <KpiSection description={`Medical rep · ${focus.territory}`} title={focus.name}>
      {report ? (
        <DailyPlanSection
          idPrefix="plan-browse"
          needsTerritory={false}
          problem={null}
          resource={{ data: report, error: null, loading: false, reload: () => undefined, replace: () => undefined }}
          showIntro={false}
        />
      ) : (
        <p className="break-words px-4 py-3 text-phx-md font-semibold text-slate-500">{focus.emptyText ?? "This week could not be read."}</p>
      )}
    </KpiSection>
  );
}

export function ManagerSharedPlans({ view }: { view: SharedPlansView }) {
  const open = view.requests.filter((request) => request.status === "open" && request.direction === "incoming").length;
  const lineName = view.browse.choice.line ? (view.browse.lines.find((line) => line.value === view.browse.choice.line)?.label ?? null) : null;
  return (
    <div className="grid gap-5">
      <PlanToolbar view={view} />

      <PlanTiles view={view} />

      {view.requests.length > 0 ? (
        <KpiSection description={open > 0 ? `${open} waiting for your answer` : "Sent and received this week"} title="Conflict Requests">
          <ul className="grid divide-y divide-slate-100">
            {view.requests.map((request) => (
              <RequestRow key={request.id} request={request} />
            ))}
          </ul>
        </KpiSection>
      ) : null}

      {view.focus ? <BrowseFocus days={view.days} focus={view.focus} today={view.cairoToday} /> : null}

      <p className={LABEL}>{lineName ? `Managers' weeks · ${lineName}` : "Managers' weeks"}</p>
      {view.people.length === 0 ? (
        <p className="border border-slate-200 bg-white px-4 py-3 text-phx-md font-semibold text-slate-500">{emptyWeekText(view)}</p>
      ) : (
        <div className="grid gap-5">
          {view.people.map((person) => (
            <PersonWeek days={view.days} key={person.hrId} person={person} today={view.cairoToday} />
          ))}
        </div>
      )}
    </div>
  );
}
