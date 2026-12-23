/**
 * Phoenix CRM — the sales, product and training managers see one another's approved weeks, and send a Conflict Request
 * (owner, 2026-12-13: "implement this", on Hossam Reda's email "Plan alignment" of the same day).
 *
 * His words: "a tab or a button in the calendar plan that shows other team plans, so whoever submit a plan on the
 * system and got approved it shows to others managers (mentioned in this email), so they can either plan or send a
 * Conflict Request, which means he/she have a plan in the same day with the same person … the sales manager plan
 * and view would have an upper hand."
 *
 * 🔴 THE CIRCLE IS THE SENIOR PLANNERS — the regional and national sales managers, the product managers and the
 * Training Manager — plus three readers who plan nothing here: the CEO, the Marketing Manager and the Super Admin.
 * A district manager is not in it (nobody in the email is one) and a rep never sees any of it.
 *
 * 🔴 ONLY AN APPROVED WEEK IS SHOWN TO THE OTHERS ("got approved"). The viewer's own week shows whatever its state,
 * so he can plan around the others.
 *
 * 🔴 TWO MANAGERS WITH THE SAME PERSON ON THE SAME DAY IS SHOWN PLAINLY, NEVER AS A WARNING (owner, 2026-10-24:
 * "show as chain visit, not a warning"). Whether it is a conflict is the managers' call: a Conflict Request is
 * something one of them SENDS, never something the screen raises by itself.
 *
 * 🔴 THE SALES MANAGER'S PLAN COMES FIRST. When a sales manager (regional or national) and a product manager or
 * the Training Manager disagree, the sales manager may keep his plan and the other may not refuse to move: a
 * request a sales manager sends cannot be answered "My plan stays" by the other side.
 *
 * Pure — no database, no notice — so every rule here is tested as it stands.
 */

import { addDaysIso } from "@/lib/crm/dates";
import { fieldWeekStart } from "@/lib/phoenix-crm/calendar";
import type { DailyPlanReportView } from "@/lib/phoenix-crm/daily-plan-report";
import type { ManagerHalf, ManagerPlannerKind, ManagerPlanStatus, ManagerSlotKind } from "@/lib/phoenix-crm/manager-plan-rules";
import { personKey, seatOccupants, TERRITORY_TIER, type OrgSeat } from "@/lib/phoenix-crm/scope";

/** The Managers' plans page: the two notices open it, and the planner's week step and the Planning Calendar link to it. */
export const MANAGER_SHARED_PLANS_PATH = "/employee-portals/plans/managers";

/** The planners whose approved weeks the circle shares. Never a district manager. */
export const SHARED_PLANNER_KINDS: readonly SharedPlannerKind[] = ["rsm", "nsm", "pm", "tm"];

export type SharedPlannerKind = Exclude<ManagerPlannerKind, "dm">;

export function isSharedPlannerKind(kind: unknown): kind is SharedPlannerKind {
  return kind === "rsm" || kind === "nsm" || kind === "pm" || kind === "tm";
}

/** A sales manager — district, regional or national. The other side is the product managers and the Training Manager. */
export function isSalesPlannerKind(kind: ManagerPlannerKind): boolean {
  return kind === "dm" || kind === "rsm" || kind === "nsm";
}

/** The roles who read the circle's weeks without planning one: the CEO, the Marketing Manager (who asked for it) and the Super Admin. */
export const SHARED_PLANS_READER_ROLES: ReadonlySet<string> = new Set(["CEO", "Marketing Manager", "Super Admin"]);

/** planner — sees the weeks and sends and answers requests; reader — sees the weeks only; null — not in the circle. */
export type SharedPlansAccess = "planner" | "reader" | null;

export function sharedPlansAccess(input: { writerKind: ManagerPlannerKind | null; role: string; isSuperAdmin: boolean }): SharedPlansAccess {
  if (input.writerKind && isSharedPlannerKind(input.writerKind)) return "planner";
  if (input.isSuperAdmin || SHARED_PLANS_READER_ROLES.has(input.role)) return "reader";
  return null;
}

/** One half-day as the shared view weighs it. */
export type SharedHalfDayPeople = {
  slotId: string;
  managerHrId: string;
  date: string;
  half: ManagerHalf;
  kind: ManagerSlotKind;
  /** With a rep: the rep's seat. */
  repSeatId: string | null;
  /** With a district manager: the district manager's seat. */
  scopeDmSeatId: string | null;
  /** The areas ticked on With a district manager, or the Training Manager's one area. */
  areaSeatIds: ReadonlyArray<string>;
};

/** The half-day kinds that are spent WITH a person of the field — the only ones a Conflict Request is about. */
export function isWithAPersonKind(kind: ManagerSlotKind): boolean {
  return kind === "with_rep" || kind === "with_dm" || kind === "with_area";
}

/**
 * The seats a half-day is spent with: the rep's seat, or the district manager's seat and every area ticked with him,
 * or the Training Manager's area. A half-day with another manager, a single visit or Admin is with nobody of the field.
 */
export function halfDayPeopleSeats(half: Pick<SharedHalfDayPeople, "kind" | "repSeatId" | "scopeDmSeatId" | "areaSeatIds">): string[] {
  const seats = new Set<string>();
  if (half.kind === "with_rep" && half.repSeatId) seats.add(half.repSeatId);
  if (half.kind === "with_dm" && half.scopeDmSeatId) seats.add(half.scopeDmSeatId);
  if (half.kind === "with_dm" || half.kind === "with_area") for (const seat of half.areaSeatIds) if (seat) seats.add(seat);
  return [...seats];
}

/** Another manager's half-day that meets this one: the same date, someone else, at least one person in common. */
export type SharedOverlap = { slotId: string; managerHrId: string; seatIds: string[] };

/**
 * For every half-day, the OTHER managers' half-days of the same DATE (either half — "the same day") that are with at
 * least one of the same people. Each manager's own half-days never meet each other.
 */
export function sameDaySamePerson(halves: ReadonlyArray<SharedHalfDayPeople>): Map<string, SharedOverlap[]> {
  const out = new Map<string, SharedOverlap[]>();
  const seatsOf = new Map(halves.map((half) => [half.slotId, halfDayPeopleSeats(half)]));
  const byDate = new Map<string, SharedHalfDayPeople[]>();
  for (const half of halves) byDate.set(half.date, [...(byDate.get(half.date) ?? []), half]);
  for (const half of halves) {
    const mine = new Set(seatsOf.get(half.slotId) ?? []);
    if (mine.size === 0) continue;
    const me = personKey(half.managerHrId);
    const found: SharedOverlap[] = [];
    for (const other of byDate.get(half.date) ?? []) {
      if (other.slotId === half.slotId || personKey(other.managerHrId) === me) continue;
      const shared = (seatsOf.get(other.slotId) ?? []).filter((seat) => mine.has(seat));
      if (shared.length > 0) found.push({ slotId: other.slotId, managerHrId: other.managerHrId, seatIds: shared });
    }
    if (found.length > 0) out.set(half.slotId, found);
  }
  return out;
}

// ── The Conflict Request ────────────────────────────────────────────────────────────────────────

export type ConflictAnswer = "i_change" | "together" | "mine_stays";

export function isConflictAnswer(value: unknown): value is ConflictAnswer {
  return value === "i_change" || value === "together" || value === "mine_stays";
}

export const CONFLICT_ANSWER_LABEL: Record<ConflictAnswer, string> = {
  i_change: "I will change my plan",
  together: "We go together",
  mine_stays: "My plan stays",
};

export const CONFLICT_MESSAGE_MAX = 500;

/** Whose plan comes first between two planners: the sales manager's, when exactly one of them is a sales manager. */
export function conflictPriority(senderKind: ManagerPlannerKind, recipientKind: ManagerPlannerKind): "sender" | "recipient" | null {
  const senderSales = isSalesPlannerKind(senderKind);
  const recipientSales = isSalesPlannerKind(recipientKind);
  if (senderSales === recipientSales) return null;
  return senderSales ? "sender" : "recipient";
}

/**
 * The answers the recipient may give. 🔴 When the SENDER is the sales manager and the recipient is not, "My plan
 * stays" is not one of them — the sales manager's plan comes first ("would have an upper hand").
 */
export function conflictAnswerChoices(recipientKind: ManagerPlannerKind, senderKind: ManagerPlannerKind): ConflictAnswer[] {
  return conflictPriority(senderKind, recipientKind) === "sender" ? ["i_change", "together"] : ["i_change", "together", "mine_stays"];
}

/** The one line both sides read on a request between a sales manager and the other side; null when neither comes first. */
export function conflictPriorityLine(senderKind: ManagerPlannerKind, recipientKind: ManagerPlannerKind): string | null {
  const first = conflictPriority(senderKind, recipientKind);
  if (first === null) return null;
  return first === "sender"
    ? "The sales manager's plan comes first, so the other plan moves or the two go together."
    : "The sales manager's plan comes first, so it may stay as it is.";
}

/** "morning" or "afternoon". */
export function halfWords(half: ManagerHalf): string {
  return half === "AM" ? "morning" : "afternoon";
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Saturday 13 Dec" from an ISO day — built from digits, so the server and the browser print the same bytes. */
export function sharedDayHeading(isoDay: string): string {
  const [year, month, day] = isoDay.split("-").map(Number);
  if (!year || !month || !day) return isoDay;
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return `${WEEKDAYS[weekday]} ${day} ${MONTHS[month - 1]}`;
}

// ── What the page reads ────────────────────────────────────────────────────────────────────────

/** One other manager on the same day with the same person: "Ali Mohamed (AM and PM) — With Osama Mohamed · Assuit 2". */
export type SharedOverlapView = { name: string; halves: string; text: string };

/**
 * The overlap lines of one half-day, one per other manager and plan: his two halves with the same person on the same
 * day are ONE line naming both halves ("AM and PM"), never the same line twice (preview of PR 1090, 2026-12-13).
 */
export function overlapLines(entries: ReadonlyArray<{ name: string; half: ManagerHalf; text: string }>): SharedOverlapView[] {
  const grouped = new Map<string, { name: string; text: string; halves: Set<ManagerHalf> }>();
  for (const entry of entries) {
    const key = `${entry.name}|${entry.text}`;
    const line = grouped.get(key) ?? { name: entry.name, text: entry.text, halves: new Set<ManagerHalf>() };
    line.halves.add(entry.half);
    grouped.set(key, line);
  }
  return [...grouped.values()].map((line) => ({
    name: line.name,
    halves: line.halves.has("AM") && line.halves.has("PM") ? "AM and PM" : [...line.halves][0] ?? "",
    text: line.text,
  }));
}

export type SharedHalfView = {
  slotId: string;
  date: string;
  half: ManagerHalf;
  kind: string;
  /** "With Ahmed Ali · Nasr City" — the line the Conflict Request names too. */
  text: string;
  line: string | null;
  note: string | null;
  /** Other managers with the same person on the same day — shown plainly, never as a warning. */
  alsoThere: SharedOverlapView[];
  /** The viewer may send a Conflict Request about this half-day. */
  canRequest: boolean;
  /** The viewer already has an open request about it. */
  requested: boolean;
};

export type SharedPlanPerson = {
  hrId: string;
  name: string;
  title: string;
  isSales: boolean;
  isViewer: boolean;
  status: ManagerPlanStatus | null;
  statusLabel: string;
  halves: SharedHalfView[];
};

export type SharedConflictView = {
  id: string;
  direction: "incoming" | "outgoing";
  otherName: string;
  otherTitle: string;
  date: string;
  half: ManagerHalf;
  subject: string;
  message: string | null;
  status: "open" | "answered" | "withdrawn";
  answer: ConflictAnswer | null;
  answerLabel: string | null;
  answerNote: string | null;
  priorityLine: string | null;
  /** Open and incoming: the answers he may give. Empty otherwise. */
  choices: Array<{ key: ConflictAnswer; label: string }>;
  canWithdraw: boolean;
  createdAt: string;
};

export type SharedPlansView = {
  access: "planner" | "reader";
  weekStart: string;
  /** Cairo's today, so the screen marks today's column and says where the week stands. */
  cairoToday: string;
  /** The tabs: four weeks before this one, this one and the coming one. */
  weeks: Array<{ weekStart: string; label: string }>;
  days: string[];
  people: SharedPlanPerson[];
  /** Planners of the circle with no approved week yet, by name — so an empty column is never read as a free week. */
  notApproved: string[];
  requests: SharedConflictView[];
  /** The company browser: any week, and line → regional manager → district manager → rep. */
  browse: PlanBrowseView;
  /** The one person picked in the browser; null while the circle is shown. */
  focus: PlanBrowseFocus | null;
};

// ── The company browser (owner, 13 Dec 2026, on Hossam Reda's email) ───────────────────────────
//
// His words: "marketing and training managers see all company plans … filter by district manager, medical rep, regional
// manager … and of course he can see the plan of his team. Regarding the product manager, the same, but for the line,
// national sales manager, the same, but for the line … a drop list … choose whatever week you want … the line, after
// the line, cascading the managers … I got the plan of the district manager. If I want a medical rep, then I drop
// list … and when you show a plan for a rep, show it with the doctor full data. Visits, location, clickable."

/** Who reads the whole company in the browser: the Super Admin, the CEO and the Marketing Manager — and the Training Manager, by her planner kind. */
export const PLAN_BROWSE_COMPANY_ROLES: ReadonlySet<string> = new Set(["Super Admin", "CEO", "Marketing Manager"]);

/** How far the browser reaches: the whole company, some lines, or the viewer's own organogram tree. */
export type PlanBrowseReach = { kind: "company" } | { kind: "lines"; lineCodes: string[] } | { kind: "tree" };

/**
 * The Marketing Manager, the Training Manager, the CEO and the Super Admin read the company; a product manager and a
 * national sales manager read their line(s); a regional sales manager reads his own tree. Null for anyone else.
 */
export function planBrowseReach(input: {
  role: string;
  isSuperAdmin: boolean;
  writerKind: ManagerPlannerKind | null;
  writerLineCodes: ReadonlyArray<string>;
}): PlanBrowseReach | null {
  if (input.isSuperAdmin || PLAN_BROWSE_COMPANY_ROLES.has(input.role) || input.writerKind === "tm") return { kind: "company" };
  const lineCodes = [...new Set(input.writerLineCodes.filter((code) => code.trim() !== ""))].sort();
  if ((input.writerKind === "pm" || input.writerKind === "nsm") && lineCodes.length > 0) return { kind: "lines", lineCodes };
  if (input.writerKind === "rsm" || input.writerKind === "nsm") return { kind: "tree" };
  return null;
}

export type PlanBrowseOption = { value: string; label: string };

/** What the browser was asked for, from the address: seat ids, never an HR ID. */
export type PlanBrowseChoice = { line: string | null; rsm: string | null; dm: string | null; rep: string | null };

export type PlanBrowseView = {
  /** Every week since the first plan, newest first — the drop list beside the tabs. */
  allWeeks: Array<{ weekStart: string; label: string }>;
  lines: PlanBrowseOption[];
  rsms: PlanBrowseOption[];
  dms: PlanBrowseOption[];
  reps: PlanBrowseOption[];
  /** What stands after the impossible picks were dropped: a lower pick never survives a higher one it is not under. */
  choice: PlanBrowseChoice;
};

/** A district manager's or a regional manager's week, or a rep's week with every doctor in it. */
export type PlanBrowseFocus =
  | { kind: "manager"; role: "dm" | "rsm"; name: string; title: string; person: SharedPlanPerson | null; emptyText: string }
  | { kind: "rep"; name: string; territory: string; report: DailyPlanReportView | null; emptyText: string | null };

const DM_TIERS: ReadonlySet<string> = new Set(["DM", "ACTING_DM"]);

/** A seat under the per-line "Others" bucket holds no reps and is no team. */
function underOthers(seats: ReadonlyMap<string, OrgSeat>, seat: OrgSeat): boolean {
  return seat.path.some((ancestorId) => seats.get(ancestorId)?.isOtherPseudoDm === true);
}

/** The occupied seats of one tier above some territories, each once, by name. */
function seatsAbove(
  seats: ReadonlyMap<string, OrgSeat>,
  territories: ReadonlyArray<OrgSeat>,
  tiers: ReadonlySet<string>,
  nameOf: (hrId: string) => string,
): PlanBrowseOption[] {
  const found = new Map<string, PlanBrowseOption>();
  for (const territory of territories) {
    for (const ancestorId of territory.path) {
      if (ancestorId === territory.seatId || found.has(ancestorId)) continue;
      const seat = seats.get(ancestorId);
      if (!seat || !tiers.has(seat.tier) || seat.isOtherPseudoDm || !seat.occupantHrId) continue;
      const place = seat.areaName ?? seat.regionName ?? seat.seatLabel;
      const who = seatOccupants(seat).map(nameOf).join(" and ");
      found.set(ancestorId, { value: ancestorId, label: place ? `${who} · ${place}` : who });
    }
  }
  return [...found.values()].sort((left, right) => left.label.localeCompare(right.label));
}

/**
 * The cascade: the lines of the territories the viewer reaches; once a line is picked, its regional managers and its
 * district managers (only those under the regional manager, when one is picked — a district straight under the
 * national manager has none above it); once a district manager is picked, his reps. A pick that is not among the
 * options is dropped, and so is every pick below it.
 */
export function planBrowseCascade(input: {
  seats: ReadonlyMap<string, OrgSeat>;
  territories: ReadonlyArray<OrgSeat>;
  asked: PlanBrowseChoice;
  nameOf: (hrId: string) => string;
}): Omit<PlanBrowseView, "allWeeks"> {
  const territories = input.territories.filter((seat) => seat.tier === TERRITORY_TIER && seat.lineCode && !underOthers(input.seats, seat));
  const lineNames = new Map<string, string>();
  for (const seat of territories) if (seat.lineCode && !lineNames.has(seat.lineCode)) lineNames.set(seat.lineCode, seat.lineName ?? seat.lineCode);
  const lines = [...lineNames].map(([value, label]) => ({ value, label })).sort((left, right) => left.label.localeCompare(right.label));
  const line = lines.some((option) => option.value === input.asked.line) ? input.asked.line : null;
  if (!line) return { lines, rsms: [], dms: [], reps: [], choice: { line: null, rsm: null, dm: null, rep: null } };

  const inLine = territories.filter((seat) => seat.lineCode === line);
  const rsms = seatsAbove(input.seats, inLine, new Set(["RSM"]), input.nameOf);
  const rsm = rsms.some((option) => option.value === input.asked.rsm) ? input.asked.rsm : null;
  const underRsm = rsm ? inLine.filter((seat) => seat.path.includes(rsm)) : inLine;
  const dms = seatsAbove(input.seats, underRsm, DM_TIERS, input.nameOf);
  const dm = dms.some((option) => option.value === input.asked.dm) ? input.asked.dm : null;
  const reps = dm
    ? underRsm
        .filter((seat) => seat.path.includes(dm) && seatOccupants(seat).length > 0)
        .map((seat) => {
          const place = seat.areaName ?? seat.seatLabel ?? seat.seatId;
          return { value: seat.seatId, label: `${seatOccupants(seat).map(input.nameOf).join(" and ")} · ${place}` };
        })
        .sort((left, right) => left.label.localeCompare(right.label))
    : [];
  const rep = reps.some((option) => option.value === input.asked.rep) ? input.asked.rep : null;
  return { lines, rsms, dms, reps, choice: { line, rsm, dm, rep } };
}

/** The territories the browser reaches: the company's, the lines', or the viewer's own tree (`treeTerritories`). */
export function planBrowseTerritories(
  reach: PlanBrowseReach,
  all: ReadonlyArray<OrgSeat>,
  treeTerritories: ReadonlyArray<OrgSeat>,
): OrgSeat[] {
  if (reach.kind === "company") return [...all];
  if (reach.kind === "lines") return all.filter((seat) => seat.lineCode !== null && reach.lineCodes.includes(seat.lineCode));
  return [...treeTerritories];
}

/** The longest the drop list reaches back: two years of weeks. */
export const PLAN_BROWSE_MAX_WEEKS = 104;

/** Every field week from the first one with a plan to the coming one, newest first. */
export function planBrowseWeeks(firstPlanDay: string | null, cairoToday: string): string[] {
  const coming = addDaysIso(fieldWeekStart(cairoToday), 7);
  const floor = addDaysIso(coming, -7 * (PLAN_BROWSE_MAX_WEEKS - 1));
  const first = firstPlanDay ? fieldWeekStart(firstPlanDay) : fieldWeekStart(cairoToday);
  const start = first < floor ? floor : first;
  const weeks: string[] = [];
  for (let week = coming; week >= start; week = addDaysIso(week, -7)) weeks.push(week);
  return weeks;
}

// ── The page's figures (owner, 13 Dec 2026: "premium polish the page gomode") ──────────────────────

/** The half-day kinds in the order the colour key lists them. */
export const SHARED_KIND_ORDER: ReadonlyArray<ManagerSlotKind> = ["with_rep", "with_dm", "with_senior", "with_area", "single_visit", "admin"];

export type SharedPlansTotals = {
  /** Every planner of the circle on the page: the weeks shown plus the ones named as not approved. */
  planners: number;
  approved: number;
  /** Named as not approved, plus the viewer's own week while it is not approved yet. */
  notApproved: number;
  halves: number;
  /** Half-days by kind, every kind present, zero included. */
  byKind: Record<ManagerSlotKind, number>;
  /** Half-days where another manager has the same person the same day — information, never a warning. */
  samePerson: number;
};

/** The four tiles: counted from the people the page shows, never a second read. */
export function sharedPlansTotals(view: Pick<SharedPlansView, "people" | "notApproved">): SharedPlansTotals {
  const byKind = Object.fromEntries(SHARED_KIND_ORDER.map((kind) => [kind, 0])) as Record<ManagerSlotKind, number>;
  let halves = 0;
  let samePerson = 0;
  for (const person of view.people) {
    for (const half of person.halves) {
      halves += 1;
      const kind = half.kind as ManagerSlotKind;
      if (kind in byKind) byKind[kind] += 1;
      if (half.alsoThere.length > 0) samePerson += 1;
    }
  }
  const approved = view.people.filter((person) => person.status === "approved").length;
  const ownNotApproved = view.people.length - approved;
  return { planners: view.people.length + view.notApproved.length, approved, notApproved: view.notApproved.length + ownNotApproved, halves, byKind, samePerson };
}

/** "This week, running" / "The coming week" / "Ended" — where the picked week stands against Cairo's today. */
export function sharedWeekPosition(weekStart: string, cairoToday: string): "past" | "current" | "ahead" {
  const thisWeek = fieldWeekStart(cairoToday);
  if (weekStart < thisWeek) return "past";
  return weekStart === thisWeek ? "current" : "ahead";
}

/** The page's address for a week and a set of picks — only the picks that stand, in cascade order. */
export function planBrowseHref(week: string, choice: PlanBrowseChoice): string {
  const params = new URLSearchParams({ week });
  if (choice.line) {
    params.set("line", choice.line);
    if (choice.rsm) params.set("rsm", choice.rsm);
    if (choice.dm) {
      params.set("dm", choice.dm);
      if (choice.rep) params.set("rep", choice.rep);
    }
  }
  return `?${params.toString()}`;
}

/** A rep's week shows once he has sent it: a draft is still his own. */
export function repWeekShown(state: string): boolean {
  return state === "submitted" || state === "approved" || state === "returned";
}

/** A district manager's week shows once he has sent it; a regional manager's, like every circle week, once approved. */
export function browsedManagerWeekShown(role: "dm" | "rsm", status: ManagerPlanStatus): boolean {
  if (role === "rsm") return status === "approved";
  return status !== "draft";
}


/**
 * The one of a manager's weeks the browser opens: the first that may be shown, else the first there is, whose state the
 * empty text names. A test account reads two worlds, real first, and a real draft never hides an approved test week.
 */
export function browsedManagerWeek<T extends { status: ManagerPlanStatus }>(role: "dm" | "rsm", weeks: readonly T[]): T | undefined {
  return weeks.find((week) => browsedManagerWeekShown(role, week.status)) ?? weeks[0];
}

/** The weeks the view offers: four before this one, this one, and the coming one. Saturdays, oldest first. */
export const SHARED_WEEKS_BACK = 4;

/**
 * An area half-day in the reader's words: the rep who covers that area, by name, then the place — "With Rana Adel ·
 * Assuit 2" (owner, 13 Dec 2026: "show the rep name, not an area"). A vacant area, or one that is not a rep's, keeps
 * "An area · <place>".
 */
export function withAreaText(place: string, repNames: readonly string[]): string {
  return repNames.length > 0 ? `With ${repNames.join(" and ")} · ${place}` : `An area · ${place}`;
}
