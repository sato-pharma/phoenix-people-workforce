/**
 * Phoenix CRM — Managers' plans: the sales, product and training managers' approved weeks side by side, and the Conflict Request
 * (owner, 2026-12-13: "implement this", on Hossam Reda's email "Plan alignment"). The rules are in
 * `manager-plan-sharing-rules.ts`; this file reads the weeks, writes the requests and tells the people.
 *
 * 🔴 It reads the weeks through the module's own row readers and names `phoenix_crm_manager_plan_conflicts` only —
 * never `phoenix_crm_manager_visits`, and nothing here reaches a rep's screen, a KPI or a count.
 * 🔴 Never email: the two notices go in-app, by Telegram and to the phone, as every Phoenix CRM notice does.
 */

import { addDaysIso } from "@/lib/crm/dates";
import { conflictError, forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import { fieldWeekStart } from "@/lib/phoenix-crm/calendar";
import {
  managerAdminActivityLabel,
  managerPlannerTitle,
  managerPlanWeeks,
  managerSeniorPeople,
  managerWeekDays,
  type ManagerHalf,
  type ManagerPlannerKind,
  type ManagerPlanStatus,
} from "@/lib/phoenix-crm/manager-plan-rules";
import {
  CONFLICT_ANSWER_LABEL,
  CONFLICT_MESSAGE_MAX,
  conflictAnswerChoices,
  conflictPriorityLine,
  halfDayPeopleSeats,
  isConflictAnswer,
  isSalesPlannerKind,
  isSharedPlannerKind,
  isWithAPersonKind,
  MANAGER_SHARED_PLANS_PATH,
  overlapLines,
  sameDaySamePerson,
  SHARED_PLANNER_KINDS,
  SHARED_WEEKS_BACK,
  sharedPlansAccess,
  type ConflictAnswer,
  type SharedConflictView,
  type SharedHalfDayPeople,
  type SharedPlanPerson,
  type SharedPlansAccess,
  type SharedPlansView,
} from "@/lib/phoenix-crm/manager-plan-sharing-rules";
import { personKey, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { testModeFor, type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { textOrNull } from "@/lib/phoenix-crm/server/db";
import { managerPlanWriter, managerPlanWriterFor } from "@/lib/phoenix-crm/server/manager-plan-reach";
import { loadManagerPlansInRange } from "@/lib/phoenix-crm/server/manager-plan-readers";
import { loadManagerPlanRow, loadManagerSlotRows, type ManagerSlotRow } from "@/lib/phoenix-crm/server/manager-plan-rows";
import { tellManagerPlan } from "@/lib/phoenix-crm/server/manager-plans";
import { loadPeopleNames, nameOf, type PeopleNames } from "@/lib/phoenix-crm/server/people";
import { getSupabaseAdmin } from "@/lib/supabase/server";

export { MANAGER_SHARED_PLANS_PATH };

const TABLE = "phoenix_crm_manager_plan_conflicts";
const CONFLICT_COLUMNS =
  "id, from_hr_id, from_planner_kind, to_hr_id, to_planner_kind, plan_id, slot_id, week_start, plan_date, half, subject, subject_seat_id, message, status, answer, answer_note, answered_at, answered_by_hr_id, is_test, created_at";


type Row = Record<string, unknown>;

// ── Who may open it ─────────────────────────────────────────────────────────────────────────────

/** The viewer's place in the circle, and the kind he plans as (null for a reader). */
export function sharedPlansViewer(viewer: PhoenixCrmViewer): { access: SharedPlansAccess; kind: ManagerPlannerKind | null } {
  const writer = managerPlanWriter(viewer);
  const access = sharedPlansAccess({ writerKind: writer?.kind ?? null, role: viewer.role, isSuperAdmin: viewer.isSuperAdmin });
  return { access, kind: access === "planner" ? (writer?.kind ?? null) : null };
}

/** Whether the Planning Calendar shows the button. Never throws: a failed read hides it. */
export function mayOpenSharedPlans(viewer: PhoenixCrmViewer): boolean {
  try {
    return sharedPlansViewer(viewer).access !== null;
  } catch {
    return false;
  }
}

// ── The view ────────────────────────────────────────────────────────────────────────────────────

const STATUS_LABEL: Record<ManagerPlanStatus, string> = {
  draft: "Draft — only you see it",
  submitted: "Sent, waiting for approval",
  first_approved: "Approved at the first step",
  approved: "Approved",
  returned: "Returned to you",
};

/** The weeks the picker offers, oldest first: four before this one, this one, and the coming one. */
export function sharedWeeks(cairoToday: string): string[] {
  const thisWeek = fieldWeekStart(cairoToday);
  const weeks = new Set<string>();
  for (let back = SHARED_WEEKS_BACK; back >= 1; back -= 1) weeks.add(addDaysIso(thisWeek, -7 * back));
  weeks.add(thisWeek);
  for (const week of managerPlanWeeks(cairoToday)) weeks.add(week);
  return [...weeks].sort();
}

function weekLabel(weekStart: string, cairoToday: string): string {
  const thisWeek = fieldWeekStart(cairoToday);
  if (weekStart === thisWeek) return "This week";
  if (weekStart > thisWeek) return "Coming week";
  return `Week of ${weekStart}`;
}

/** The areas a half-day's district-manager visit or area covers, every seat of each. */
function areaSeatIdsOf(slot: ManagerSlotRow): string[] {
  return (slot.dmVisit?.areas ?? []).flatMap((area) => area.seatIds);
}

function seatPlace(seat: OrgSeat | undefined): string | null {
  return seat?.areaName ?? seat?.seatLabel ?? null;
}

/** "With Ahmed Ali · Nasr City", in the same words for the column and the request. */
function halfText(slot: ManagerSlotRow, viewer: PhoenixCrmViewer, names: PeopleNames): string {
  const seatOf = (seatId: string | null) => (seatId ? viewer.org.seats.get(seatId) : undefined);
  if (slot.kind === "with_rep") {
    const seat = seatOf(slot.repSeatId);
    const rep = slot.repHrId ?? seat?.occupantHrId ?? null;
    const who = rep ? nameOf(names, rep, "a rep") : "a rep";
    const place = seatPlace(seat) ?? slot.areaName;
    return place ? `With ${who} · ${place}` : `With ${who}`;
  }
  if (slot.kind === "with_dm") {
    const dmSeat = seatOf(slot.scopeDmSeatId);
    const dm = slot.dmVisit?.dmHrId ?? dmSeat?.occupantHrId ?? null;
    const who = dm ? `${nameOf(names, dm, "a district manager")} (district manager)` : "a district manager";
    return slot.areaName ? `With ${who} · ${slot.areaName}` : `With ${who}`;
  }
  if (slot.kind === "with_senior") {
    const people = managerSeniorPeople(slot.seniorVisit).map((person) => nameOf(names, person.hrId, "a manager"));
    const who = people.length > 0 ? people.join(" and ") : "a manager";
    return slot.areaName ? `With ${who} · ${slot.areaName}` : `With ${who}`;
  }
  if (slot.kind === "with_area") return `An area · ${slot.areaName ?? "an area of the region"}`;
  if (slot.kind === "admin") return managerAdminActivityLabel(slot.activityType) ?? "Admin";
  return `Single visit · ${slot.areaName ?? "an area"}`;
}

function lineOf(slot: ManagerSlotRow, viewer: PhoenixCrmViewer): string | null {
  // An area half-day names its area's seat: without it the Training Manager's "An area · Assuit 2" of two lines read the same.
  const seatId = slot.repSeatId ?? slot.scopeDmSeatId ?? slot.areaSeatId;
  const seat = seatId ? viewer.org.seats.get(seatId) : undefined;
  if (seat?.lineName) return seat.lineName;
  return slot.scopeLineCode ? slot.scopeLineCode.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) : null;
}

/** Everyone a slot names, for one names read. */
function peopleOf(slot: ManagerSlotRow, viewer: PhoenixCrmViewer): Array<string | null> {
  const seat = (seatId: string | null) => (seatId ? viewer.org.seats.get(seatId)?.occupantHrId ?? null : null);
  return [
    slot.repHrId,
    seat(slot.repSeatId),
    slot.dmVisit?.dmHrId ?? null,
    seat(slot.scopeDmSeatId),
    ...managerSeniorPeople(slot.seniorVisit).map((person) => person.hrId),
  ];
}

function plannerTitleOf(viewer: PhoenixCrmViewer, hrId: string, kind: ManagerPlannerKind): string {
  const writer = managerPlanWriterFor(viewer, hrId);
  return managerPlannerTitle(kind, writer?.jobTitle ?? null);
}

/** The circle's planners as the viewer's organogram and rosters know them: every regional and national seat holder, every product manager, the Training Manager. */
function circlePlanners(viewer: PhoenixCrmViewer): Map<string, ManagerPlannerKind> {
  const out = new Map<string, ManagerPlannerKind>();
  const consider = (hrId: string | null | undefined) => {
    const key = personKey(hrId);
    if (!key || out.has(key)) return;
    const writer = managerPlanWriterFor(viewer, key);
    if (writer && isSharedPlannerKind(writer.kind)) out.set(key, writer.kind);
  };
  for (const seat of viewer.org.seats.values()) if (seat.tier === "RSM" || seat.tier === "NSM") consider(seat.occupantHrId);
  for (const entry of viewer.productManagers) consider(entry.hrId);
  for (const entry of viewer.trainingManagers ?? []) consider(entry.hrId);
  return out;
}

/** GET: one week of the circle — the viewer's own week whatever its state, everyone else's once approved — and the requests. */
export async function loadSharedManagerPlans(viewer: PhoenixCrmViewer, raw: { week?: unknown }): Promise<SharedPlansView> {
  const { access } = sharedPlansViewer(viewer);
  if (!access) throw forbiddenError("Managers' plans are for the regional and national sales managers, the product managers, the Training Manager, the Marketing Manager and the CEO.");
  const isTest = viewer.isTestPersona;
  const weeks = sharedWeeks(viewer.cairoToday);
  const asked = textOrNull(raw.week);
  const weekStart = asked && weeks.includes(asked) ? asked : (managerPlanWeeks(viewer.cairoToday).at(-1) ?? weeks[weeks.length - 1]);
  const me = personKey(viewer.hrId);

  const plans = (
    await loadManagerPlansInRange({ from: weekStart, to: addDaysIso(weekStart, 6), isTest, plannerKinds: [...SHARED_PLANNER_KINDS] })
  ).filter((plan) => plan.weekStart === weekStart && (plan.status === "approved" || personKey(plan.managerHrId) === me));
  const slots = await loadManagerSlotRows(plans.map((plan) => plan.planId));
  const planOf = new Map(plans.map((plan) => [plan.planId, plan]));

  const requests = await loadConflictRows({ hrId: me, weekStart, isTest });
  const planners = circlePlanners(viewer);
  const names = await loadPeopleNames([
    ...plans.map((plan) => plan.managerHrId),
    ...slots.flatMap((slot) => peopleOf(slot, viewer)),
    ...requests.flatMap((request) => [request.fromHrId, request.toHrId]),
    ...planners.keys(),
  ]);

  const peopleHalves: SharedHalfDayPeople[] = slots.flatMap((slot) => {
    const plan = planOf.get(slot.planId);
    return plan
      ? [{ slotId: slot.slotId, managerHrId: plan.managerHrId, date: slot.date, half: slot.half, kind: slot.kind, repSeatId: slot.repSeatId, scopeDmSeatId: slot.scopeDmSeatId, areaSeatIds: areaSeatIdsOf(slot) }]
      : [];
  });
  const overlaps = sameDaySamePerson(peopleHalves);
  const textOf = new Map(slots.map((slot) => [slot.slotId, halfText(slot, viewer, names)]));
  const ownerOf = new Map(peopleHalves.map((half) => [half.slotId, half.managerHrId]));
  const halfOf = new Map(peopleHalves.map((half) => [half.slotId, half.half]));
  const openAsked = new Set(requests.filter((request) => request.status === "open" && request.fromHrId === me).map((request) => request.slotId));

  const people: SharedPlanPerson[] = plans.map((plan) => {
    const isViewer = personKey(plan.managerHrId) === me;
    const halves = slots
      .filter((slot) => slot.planId === plan.planId)
      .sort((left, right) => left.date.localeCompare(right.date) || left.half.localeCompare(right.half))
      .map((slot) => ({
        slotId: slot.slotId,
        date: slot.date,
        half: slot.half,
        kind: slot.kind,
        text: textOf.get(slot.slotId) ?? "",
        line: lineOf(slot, viewer),
        note: slot.note,
        alsoThere: overlapLines(
          (overlaps.get(slot.slotId) ?? []).map((other) => ({
            name: nameOf(names, ownerOf.get(other.slotId) ?? other.managerHrId, "Another manager"),
            half: halfOf.get(other.slotId) ?? "AM",
            text: textOf.get(other.slotId) ?? "",
          })),
        ),
        canRequest: access === "planner" && !isViewer && plan.status === "approved" && isWithAPersonKind(slot.kind) && slot.date >= viewer.cairoToday,
        requested: openAsked.has(slot.slotId),
      }));
    return {
      hrId: plan.managerHrId,
      name: nameOf(names, plan.managerHrId, "A manager"),
      title: plannerTitleOf(viewer, plan.managerHrId, plan.plannerKind),
      isSales: isSalesPlannerKind(plan.plannerKind),
      isViewer,
      status: plan.status,
      statusLabel: STATUS_LABEL[plan.status],
      halves,
    };
  });
  // The viewer first; then the sales managers (their plan comes first); then by name.
  people.sort((left, right) => Number(right.isViewer) - Number(left.isViewer) || Number(right.isSales) - Number(left.isSales) || left.name.localeCompare(right.name));

  const shown = new Set(plans.filter((plan) => plan.status === "approved").map((plan) => personKey(plan.managerHrId)));
  const notApproved = [...planners.keys()]
    .filter((hrId) => !shown.has(hrId) && hrId !== me)
    .map((hrId) => nameOf(names, hrId, ""))
    .filter((name) => name !== "")
    .sort((left, right) => left.localeCompare(right));

  return {
    access,
    weekStart,
    weeks: weeks.map((week) => ({ weekStart: week, label: weekLabel(week, viewer.cairoToday) })),
    // Saturday to Thursday: a national manager's Saturday shows even to a product manager who has none.
    days: managerWeekDays(weekStart, "nsm"),
    people,
    notApproved,
    requests: requests.map((request) => conflictView(request, me, names, viewer)),
  };
}

// ── The requests ────────────────────────────────────────────────────────────────────────────────

type ConflictRow = {
  id: string;
  fromHrId: string;
  fromKind: ManagerPlannerKind;
  toHrId: string;
  toKind: ManagerPlannerKind;
  planId: string;
  slotId: string | null;
  weekStart: string;
  date: string;
  half: ManagerHalf;
  subject: string;
  message: string | null;
  status: "open" | "answered" | "withdrawn";
  answer: ConflictAnswer | null;
  answerNote: string | null;
  isTest: boolean;
  createdAt: string;
};

function conflictRowOf(raw: Row): ConflictRow | null {
  const id = textOrNull(raw.id);
  const fromHrId = personKey(textOrNull(raw.from_hr_id));
  const toHrId = personKey(textOrNull(raw.to_hr_id));
  const fromKind = textOrNull(raw.from_planner_kind);
  const toKind = textOrNull(raw.to_planner_kind);
  const status = textOrNull(raw.status);
  const half = textOrNull(raw.half);
  if (!id || !fromHrId || !toHrId || !isSharedPlannerKind(fromKind) || !isSharedPlannerKind(toKind)) return null;
  if (status !== "open" && status !== "answered" && status !== "withdrawn") return null;
  if (half !== "AM" && half !== "PM") return null;
  const answer = textOrNull(raw.answer);
  return {
    id,
    fromHrId,
    fromKind,
    toHrId,
    toKind,
    planId: textOrNull(raw.plan_id) ?? "",
    slotId: textOrNull(raw.slot_id),
    weekStart: String(raw.week_start ?? "").slice(0, 10),
    date: String(raw.plan_date ?? "").slice(0, 10),
    half,
    subject: textOrNull(raw.subject) ?? "",
    message: textOrNull(raw.message),
    status,
    answer: isConflictAnswer(answer) ? answer : null,
    answerNote: textOrNull(raw.answer_note),
    isTest: raw.is_test === true,
    createdAt: textOrNull(raw.created_at) ?? "",
  };
}

/** Every request this person sent or received about this week, newest first. */
async function loadConflictRows(input: { hrId: string | null; weekStart: string; isTest: boolean }): Promise<ConflictRow[]> {
  const hrId = input.hrId;
  if (!hrId) return [];
  // Two plain reads, one per side, rather than an or() filter with the id spliced into it.
  const read = async (column: "from_hr_id" | "to_hr_id") => {
    const { data, error } = await getSupabaseAdmin().from(TABLE).select(CONFLICT_COLUMNS).eq("week_start", input.weekStart).eq("is_test", input.isTest).eq(column, hrId);
    if (error) throw error;
    return (data ?? []) as Row[];
  };
  const [sent, received] = await Promise.all([read("from_hr_id"), read("to_hr_id")]);
  const byId = new Map<string, ConflictRow>();
  for (const raw of [...sent, ...received]) {
    const row = conflictRowOf(raw);
    if (row) byId.set(row.id, row);
  }
  return [...byId.values()].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
}

/** One half-day by its own id: its plan first, then the plan's half-days, so the row is read by the module's own reader. */
async function loadSlotById(slotId: string): Promise<ManagerSlotRow | null> {
  const { data, error } = await getSupabaseAdmin().from("phoenix_crm_manager_plan_slots").select("plan_id").eq("id", slotId).maybeSingle();
  if (error) throw error;
  const planId = data ? textOrNull((data as Row).plan_id) : null;
  if (!planId) return null;
  return (await loadManagerSlotRows([planId])).find((row) => row.slotId === slotId) ?? null;
}

async function loadConflictRow(id: string): Promise<ConflictRow | null> {
  const { data, error } = await getSupabaseAdmin().from(TABLE).select(CONFLICT_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? conflictRowOf(data as Row) : null;
}

function conflictView(row: ConflictRow, me: string | null, names: PeopleNames, viewer: PhoenixCrmViewer): SharedConflictView {
  const incoming = row.toHrId === me;
  const other = incoming ? row.fromHrId : row.toHrId;
  const otherKind = incoming ? row.fromKind : row.toKind;
  return {
    id: row.id,
    direction: incoming ? "incoming" : "outgoing",
    otherName: nameOf(names, other, "Another manager"),
    otherTitle: plannerTitleOf(viewer, other, otherKind),
    date: row.date,
    half: row.half,
    subject: row.subject,
    message: row.message,
    status: row.status,
    answer: row.answer,
    answerLabel: row.answer ? CONFLICT_ANSWER_LABEL[row.answer] : null,
    answerNote: row.answerNote,
    priorityLine: conflictPriorityLine(row.fromKind, row.toKind),
    choices: incoming && row.status === "open" ? conflictAnswerChoices(row.toKind, row.fromKind).map((key) => ({ key, label: CONFLICT_ANSWER_LABEL[key] })) : [],
    canWithdraw: !incoming && row.status === "open",
    createdAt: row.createdAt,
  };
}

function trimmedNote(value: unknown, what: string): string | null {
  const text = typeof value === "string" ? value.trim() : "";
  if (text.length > CONFLICT_MESSAGE_MAX) throw validationError(`Keep ${what} under ${CONFLICT_MESSAGE_MAX} characters.`);
  return text || null;
}

/** POST: he sends a Conflict Request about one half-day of another manager's approved week. */
export async function raiseManagerPlanConflict(viewer: PhoenixCrmViewer, raw: { slot?: unknown; message?: unknown; test?: unknown }): Promise<{ id: string }> {
  const { access, kind } = sharedPlansViewer(viewer);
  if (access !== "planner" || !kind || !isSharedPlannerKind(kind)) {
    throw forbiddenError("Only a manager who plans a week here can send a Conflict Request.");
  }
  const isTest = testModeFor(viewer, raw.test);
  const slotId = textOrNull(raw.slot);
  if (!slotId || !/^[0-9a-f-]{36}$/i.test(slotId)) throw validationError("Choose the half-day the request is about.");
  const message = trimmedNote(raw.message, "the message");

  const slot = await loadSlotById(slotId);
  const plan = slot ? await loadManagerPlanRow(slot.planId, isTest) : null;
  if (!slot || !plan || !isSharedPlannerKind(plan.plannerKind) || plan.status !== "approved") {
    throw notFoundError("That half-day is not on an approved week any more. Refresh the page.");
  }
  const me = personKey(viewer.hrId);
  if (personKey(plan.managerHrId) === me) throw validationError("That half-day is on your own week.");
  if (!isWithAPersonKind(slot.kind) || halfDayPeopleSeats({ kind: slot.kind, repSeatId: slot.repSeatId, scopeDmSeatId: slot.scopeDmSeatId, areaSeatIds: areaSeatIdsOf(slot) }).length === 0) {
    throw validationError("A Conflict Request is about a half-day with a rep, a district manager or an area.");
  }
  if (slot.date < viewer.cairoToday) throw validationError("That day has passed.");

  const db = getSupabaseAdmin();
  const { data: open, error: openError } = await db.from(TABLE).select("id").eq("slot_id", slot.slotId).eq("from_hr_id", me).eq("status", "open").limit(1);
  if (openError) throw openError;
  if ((open ?? []).length > 0) throw conflictError("You already sent a request about this half-day. It is waiting for an answer.");

  const names = await loadPeopleNames(peopleOf(slot, viewer));
  const subject = halfText(slot, viewer, names).slice(0, 300);
  const seats = halfDayPeopleSeats({ kind: slot.kind, repSeatId: slot.repSeatId, scopeDmSeatId: slot.scopeDmSeatId, areaSeatIds: areaSeatIdsOf(slot) });
  const { data, error } = await db
    .from(TABLE)
    .insert({
      from_hr_id: me,
      from_planner_kind: kind,
      to_hr_id: personKey(plan.managerHrId),
      to_planner_kind: plan.plannerKind,
      plan_id: plan.planId,
      slot_id: slot.slotId,
      week_start: plan.weekStart,
      plan_date: slot.date,
      half: slot.half,
      subject,
      subject_seat_id: seats[0] ?? null,
      message,
      is_test: isTest,
    })
    .select("id")
    .single();
  if (error) throw error;
  const id = String((data as Row).id);

  await tellManagerPlan(
    viewer,
    plan,
    {
      step: "conflict_waiting",
      recipientHrId: plan.managerHrId,
      actorHrId: me,
      recordId: id,
      version: null,
      note: message,
      customerName: null,
      byAdministrator: false,
      conflict: { date: slot.date, half: slot.half, subject, priorityLine: conflictPriorityLine(kind, plan.plannerKind), answerLabel: null },
    },
    isTest,
  );
  return { id };
}

/** POST: the recipient answers a request, or the sender withdraws it. */
export async function answerManagerPlanConflict(
  viewer: PhoenixCrmViewer,
  raw: { id?: unknown; answer?: unknown; note?: unknown; withdraw?: unknown },
): Promise<{ id: string; status: "answered" | "withdrawn" }> {
  const id = textOrNull(raw.id);
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw validationError("Choose the request.");
  const row = await loadConflictRow(id);
  const me = personKey(viewer.hrId);
  if (!row || (row.toHrId !== me && row.fromHrId !== me) || row.isTest !== viewer.isTestPersona) throw notFoundError("This request could not be found.");
  if (row.status !== "open") throw conflictError("This request has already been answered or withdrawn. Refresh the page.");
  const db = getSupabaseAdmin();

  if (raw.withdraw === true) {
    if (row.fromHrId !== me) throw forbiddenError("Only the manager who sent the request can withdraw it.");
    const { error } = await db.from(TABLE).update({ status: "withdrawn", updated_at: new Date().toISOString() }).eq("id", id).eq("status", "open");
    if (error) throw error;
    return { id, status: "withdrawn" };
  }

  if (row.toHrId !== me) throw forbiddenError("Only the manager the request was sent to can answer it.");
  if (!isConflictAnswer(raw.answer)) throw validationError("Choose an answer.");
  if (!conflictAnswerChoices(row.toKind, row.fromKind).includes(raw.answer)) {
    throw validationError("The sales manager's plan comes first, so choose to change your plan or to go together.");
  }
  const note = trimmedNote(raw.note, "the answer");
  const now = new Date().toISOString();
  const { data: updated, error } = await db
    .from(TABLE)
    .update({ status: "answered", answer: raw.answer, answer_note: note, answered_at: now, answered_by_hr_id: me, updated_at: now })
    .eq("id", id)
    .eq("status", "open")
    .select("id");
  if (error) throw error;
  if ((updated ?? []).length === 0) throw conflictError("This request has already been answered or withdrawn. Refresh the page.");

  const plan = await loadManagerPlanRow(row.planId, null);
  if (plan) {
    await tellManagerPlan(
      viewer,
      plan,
      {
        step: "conflict_answered",
        recipientHrId: row.fromHrId,
        actorHrId: me,
        recordId: id,
        version: null,
        note,
        customerName: null,
        byAdministrator: false,
        conflict: { date: row.date, half: row.half, subject: row.subject, priorityLine: null, answerLabel: CONFLICT_ANSWER_LABEL[raw.answer] },
      },
      plan.isTest,
    );
  }
  return { id, status: "answered" };
}
