// ─────────────────────────────────────────────────────────────────────────────────────────────
// The Hiring Docs Tracker's decisions, as pure functions: where everyone who was sent an offer
// stands, and which of the papers they bring are in (owner, 17 Dec 2026: "build a page for talent
// acquisition for tracking the status of everyone we sent offer to regarding hiring docs completion").
//
// ONE ROW IS ONE PERSON, NOT ONE LETTER. The same candidate can hold two letters under two email
// addresses, and one mailbox can hold letters for several people (production, 17 Dec 2026: one address
// held 11), so people are matched by NAME, never by email, and two employee records are never merged.
//
// Free of Supabase so the client component and the tests import it.
// ─────────────────────────────────────────────────────────────────────────────────────────────

import { hasDepartedEmployment, isTerminalEmploymentStatus } from "@/lib/auth/session-lifecycle";
import { todayInCairo } from "@/lib/date-only";
import { tidyAllCapitalsName } from "@/lib/employees/display-name";
import { joinerAttendanceDayLabel } from "@/lib/hiring-documents/joiner-whatsapp";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { joiningDayKey } from "@/lib/hr/talent-acquisition-logic";
import { offerLetterLapsed } from "@/lib/offers/dates";
import { JOINING_DOCUMENT_LABELS, JOINING_FORM_DOCUMENTS } from "@/lib/offers/joining-form";

/**
 * The tracker starts with the offers sent in December 2026 (owner, 17 Dec 2026: "show only for her
 * starting from Dec sent offers"). A fixed first day, so December's people stay on it in January.
 */
export const TRACKER_FIRST_SENT_DAY = "2026-12-01";

/** The offers the tracker follows, judged by the Cairo day each was sent. */
export function trackedOffers<Row extends { sent_at: string | null }>(offers: readonly Row[]): Row[] {
  return offers.filter((offer) => offer.sent_at && todayInCairo(new Date(offer.sent_at)) >= TRACKER_FIRST_SENT_DAY);
}

type Gender = "female" | "male" | null;

/**
 * The papers a joiner brings, in the order they are read. The eight the joining form asks for come from
 * its own list, so a paper added there is tracked here; the ID and the photos have their own place on
 * that form. `slot` is `hiring_document_definitions.joining_form_upload`, never the checklist's name.
 *
 * `holdsHire` is what the joining form refuses to hire without. The photos are collected by hand.
 */
const TRACKED_PAPERS: ReadonlyArray<{
  fields: readonly string[];
  holdsHire: boolean;
  label: string;
  required: "all" | "male" | "optional";
  slot: string;
}> = [
  { fields: ["idFront", "idBack"], holdsHire: true, label: "National ID, front and back", required: "all", slot: "national_id" },
  ...JOINING_FORM_DOCUMENTS.map((document) => ({
    fields: [document.field],
    holdsHire: document.required !== "optional",
    label: JOINING_DOCUMENT_LABELS[document.field],
    required: document.required,
    slot: document.slot as string,
  })),
  { fields: ["photo"], holdsHire: false, label: "Six personal photos", required: "all", slot: "photo" },
];

export type TrackerPaperState =
  /** Handed in and ticked, or uploaded on the joining form before the hire. */
  | "in"
  /** A file is here but nobody has ticked the paper: the one photo against the six prints. */
  | "partial"
  /** Not in, and the day it was promised for has passed. */
  | "late"
  | "missing";

export type TrackerPaper = {
  dueOn: string | null;
  holdsHire: boolean;
  label: string;
  /** "If they have one": shown, and never counted as missing. */
  optional: boolean;
  slot: string;
  state: TrackerPaperState;
};

export type TrackerStage =
  | "hired"
  | "pending_documents"
  | "accepted_no_record"
  | "waiting"
  | "revising"
  | "left"
  | "declined"
  | "withdrawn";

export type TrackerGroup = "before_hire" | "waiting" | "hired_missing" | "complete" | "closed";

export type TrackerOfferRow = {
  candidate_email: string | null;
  candidate_name: string | null;
  employee_hr_id: string | null;
  id: string;
  /** How the letter addresses them ("Dr Mahmoud"); blank on older letters. */
  salutation_name: string | null;
  sent_at: string | null;
  start_date: string | null;
  status: string | null;
  territory: string | null;
  title: string | null;
  valid_until: string | null;
};

export type TrackerEmployee = {
  displayName: string;
  employmentStatus: string | null;
  gender: string | null;
  hireDate: string | null;
  mobile: string | null;
};

export type TrackerPending = {
  completedAt: string | null;
  gender: string | null;
  mobile: string | null;
  postponedUntil: string | null;
  submittedAt: string | null;
};

type TrackerEntry = { dueDate: string | null; fileCount: number; submitted: boolean };

export type TrackerReads = {
  /** Every active "brought by the joiner" slot on the checklist. A paper HR switched off is not tracked. */
  activeSlots: ReadonlySet<string>;
  /** Keyed by `canonicalHrIdKey`. */
  employees: ReadonlyMap<string, TrackerEmployee>;
  /** Employee key → slot → what the checklist says. */
  entries: ReadonlyMap<string, ReadonlyMap<string, TrackerEntry>>;
  /** Offer id → mobile the candidate typed on the joining form. */
  formMobiles: ReadonlyMap<string, string>;
  offers: readonly TrackerOfferRow[];
  pending: ReadonlyMap<string, TrackerPending>;
  /** Employee key → how many of the papers signed at the company are in. */
  signedIn: ReadonlyMap<string, number>;
  signedTotal: number;
  /** Offer id → the joining-form fields uploaded and held until the hire. */
  staged: ReadonlyMap<string, ReadonlySet<string>>;
  todayKey: string;
};

export type TrackerPerson = {
  email: string | null;
  /** The offer's answer deadline has passed with no answer. */
  expired: boolean;
  group: TrackerGroup;
  key: string;
  mobile: string | null;
  name: string;
  offersSent: number;
  /** Null when no paper is being collected: no answer yet, or the offer is closed. */
  papers: TrackerPaper[] | null;
  /** How their offer letter addressed them, which the reminder repeats. */
  salutation: string | null;
  /** The day the candidate gave for the missing papers, before the hire. */
  postponedUntil: string | null;
  sentAt: string | null;
  signed: { received: number; total: number } | null;
  stage: TrackerStage;
  startKey: string;
  territory: string | null;
  title: string | null;
};

function genderOf(value: string | null | undefined): Gender {
  const text = String(value ?? "").trim().toLowerCase();
  return text === "female" || text === "male" ? text : null;
}

/** An unknown gender is asked for the military certificate too, as the joining form does. */
function papersAsked(gender: Gender, activeSlots: ReadonlySet<string>) {
  return TRACKED_PAPERS.filter((paper) => activeSlots.has(paper.slot) && !(paper.required === "male" && gender === "female"));
}

function papersBeforeHire(staged: ReadonlySet<string>, pending: TrackerPending | null, reads: TrackerReads): TrackerPaper[] {
  const dueOn = pending?.postponedUntil ?? null;
  return papersAsked(genderOf(pending?.gender), reads.activeSlots).map((paper) => {
    const uploaded = paper.fields.every((field) => staged.has(field));
    const due = paper.holdsHire ? dueOn : null;
    let state: TrackerPaperState = due && due < reads.todayKey ? "late" : "missing";
    if (uploaded) state = paper.holdsHire || paper.required === "optional" ? "in" : "partial";
    return { dueOn: uploaded ? null : due, holdsHire: paper.holdsHire, label: paper.label, optional: paper.required === "optional", slot: paper.slot, state };
  });
}

function papersOnRecord(employeeKey: string, employee: TrackerEmployee, reads: TrackerReads): TrackerPaper[] {
  const entries = reads.entries.get(employeeKey);
  return papersAsked(genderOf(employee.gender), reads.activeSlots).map((paper) => {
    const entry = entries?.get(paper.slot);
    let state: TrackerPaperState = "missing";
    if (entry?.submitted) state = "in";
    else if (entry && entry.fileCount > 0) state = "partial";
    else if (entry?.dueDate && entry.dueDate < reads.todayKey) state = "late";
    return {
      dueOn: state === "in" ? null : (entry?.dueDate ?? null),
      holdsHire: false,
      label: paper.label,
      optional: paper.required === "optional",
      slot: paper.slot,
      state,
    };
  });
}

/** A person at work is "hired" whatever the letter says now: an updated offer goes back to draft. */
export function trackerStage(offer: Pick<TrackerOfferRow, "status">, employee: TrackerEmployee | null, pending: TrackerPending | null): TrackerStage {
  if (employee && !isTerminalEmploymentStatus(employee.employmentStatus)) return "hired";
  if (offer.status === "withdrawn") return "withdrawn";
  if (offer.status === "declined" || employee?.employmentStatus === "declined_offer") return "declined";
  if (employee && (hasDepartedEmployment(employee.employmentStatus) || offer.status === "accepted")) return "left";
  if (offer.status === "accepted") return pending && !pending.completedAt ? "pending_documents" : "accepted_no_record";
  return offer.status === "sent" ? "waiting" : "revising";
}

/** Which letter speaks for a person holding several: the one furthest along, then the newest. */
const STAGE_RANK: Record<TrackerStage, number> = {
  accepted_no_record: 2,
  declined: 6,
  hired: 0,
  left: 5,
  pending_documents: 1,
  revising: 4,
  waiting: 3,
  withdrawn: 7,
};

export function papersCount(papers: readonly TrackerPaper[]): { received: number; total: number } {
  const asked = papers.filter((paper) => !paper.optional);
  return { received: asked.filter((paper) => paper.state === "in").length, total: asked.length };
}

/** The papers still owed: never one that is only wanted "if they have it". */
export function papersOwed(papers: readonly TrackerPaper[]): TrackerPaper[] {
  return papers.filter((paper) => !paper.optional && paper.state !== "in");
}

function groupOf(stage: TrackerStage, papers: readonly TrackerPaper[] | null): TrackerGroup {
  if (stage === "hired") return papers && papersOwed(papers).length === 0 ? "complete" : "hired_missing";
  if (stage === "pending_documents" || stage === "accepted_no_record") return "before_hire";
  if (stage === "waiting" || stage === "revising") return "waiting";
  return "closed";
}

const GROUP_ORDER: readonly TrackerGroup[] = ["before_hire", "waiting", "hired_missing", "complete", "closed"];

function nameKey(name: string | null): string {
  return String(name ?? "").trim().replace(/\s+/gu, " ").toLowerCase();
}

type ReadOffer = {
  employee: TrackerEmployee | null;
  employeeKey: string;
  offer: TrackerOfferRow;
  pending: TrackerPending | null;
  stage: TrackerStage;
};

/** Letters to one person, together. Two different employee records are two people, whatever the name. */
function lettersByPerson(letters: readonly ReadOffer[]): Map<string, ReadOffer[]> {
  const byName = new Map<string, ReadOffer[]>();
  for (const letter of letters) {
    const key = nameKey(letter.offer.candidate_name) || letter.offer.id;
    byName.set(key, [...(byName.get(key) ?? []), letter]);
  }
  const people = new Map<string, ReadOffer[]>();
  for (const [name, group] of byName) {
    const records = new Set(group.map((letter) => letter.employeeKey).filter(Boolean));
    for (const letter of group) {
      const key = records.size > 1 && letter.employeeKey ? `${name}|${letter.employeeKey}` : name;
      people.set(key, [...(people.get(key) ?? []), letter]);
    }
  }
  return people;
}

export function buildTrackerPeople(reads: TrackerReads): TrackerPerson[] {
  const hireDates = new Map<string, string>();
  for (const [key, employee] of reads.employees) if (employee.hireDate) hireDates.set(key, employee.hireDate);

  const letters = trackedOffers(reads.offers).map((offer): ReadOffer => {
    const employeeKey = canonicalHrIdKey(offer.employee_hr_id) ?? "";
    const employee = reads.employees.get(employeeKey) ?? null;
    const pending = reads.pending.get(offer.id) ?? null;
    return { employee, employeeKey, offer, pending, stage: trackerStage(offer, employee, pending) };
  });

  const people = [...lettersByPerson(letters)].map(([key, group]): TrackerPerson => {
    const [lead] = [...group].sort(
      (left, right) =>
        STAGE_RANK[left.stage] - STAGE_RANK[right.stage] || String(right.offer.sent_at).localeCompare(String(left.offer.sent_at)),
    );
    const { employee, employeeKey, offer, pending, stage } = lead;
    let papers: TrackerPaper[] | null = null;
    if (stage === "hired" && employee) papers = papersOnRecord(employeeKey, employee, reads);
    if (stage === "pending_documents" || stage === "accepted_no_record") {
      papers = papersBeforeHire(reads.staged.get(offer.id) ?? new Set(), pending, reads);
    }
    return {
      email: offer.candidate_email?.trim() || null,
      expired: stage === "waiting" && offerLetterLapsed(offer.valid_until, reads.todayKey),
      group: groupOf(stage, papers),
      key,
      mobile: reads.formMobiles.get(offer.id) ?? pending?.mobile ?? employee?.mobile ?? null,
      name: employee?.displayName || tidyAllCapitalsName(String(offer.candidate_name ?? "").trim()) || "No name on the offer",
      offersSent: group.length,
      papers,
      salutation: offer.salutation_name?.trim() || null,
      postponedUntil: stage === "pending_documents" ? (pending?.postponedUntil ?? null) : null,
      sentAt: offer.sent_at,
      signed: stage === "hired" ? { received: reads.signedIn.get(employeeKey) ?? 0, total: reads.signedTotal } : null,
      stage,
      startKey: joiningDayKey({ employeeHrId: offer.employee_hr_id, startDate: offer.start_date ?? "" }, hireDates),
      territory: offer.territory?.trim() || null,
      title: offer.title?.trim() || null,
    };
  });

  // Whoever is held up before the hire first, then the newest joiners: the closer the first day, the
  // easier a paper is to get.
  return people.sort(
    (left, right) =>
      GROUP_ORDER.indexOf(left.group) - GROUP_ORDER.indexOf(right.group) ||
      right.startKey.localeCompare(left.startKey) ||
      left.name.localeCompare(right.name),
  );
}

export type TrackerFilter = { group: TrackerGroup | "all"; search: string; slot: string | null };

export function filterTrackerPeople(people: readonly TrackerPerson[], filter: TrackerFilter): TrackerPerson[] {
  const wanted = nameKey(filter.search);
  return people.filter((person) => {
    if (filter.group !== "all" && person.group !== filter.group) return false;
    if (filter.slot && !(person.papers && papersOwed(person.papers).some((paper) => paper.slot === filter.slot))) return false;
    if (!wanted) return true;
    return [person.name, person.title, person.territory, person.email, person.mobile].some((value) => nameKey(value).includes(wanted));
  });
}

export type TrackerGap = { label: string; owed: number; people: number; slot: string };

/** For each paper, how many of the people it is asked of still owe it. The most missing first. */
export function trackerGaps(people: readonly TrackerPerson[]): TrackerGap[] {
  const gaps = new Map<string, TrackerGap>();
  for (const person of people) {
    for (const paper of person.papers ?? []) {
      if (paper.optional) continue;
      const gap = gaps.get(paper.slot) ?? { label: paper.label, owed: 0, people: 0, slot: paper.slot };
      gap.people += 1;
      if (paper.state !== "in") gap.owed += 1;
      gaps.set(paper.slot, gap);
    }
  }
  return [...gaps.values()].sort((left, right) => right.owed - left.owed);
}

/** "20 December 2026", or null when the day is not a real one. */
export function trackerDay(key: string | null): string | null {
  return joinerAttendanceDayLabel(key)?.replace(/^\S+ /u, "") ?? null;
}

/**
 * A name typed all in capitals or all in small letters ("OMAR ANWAR", "mina shehata") is greeted with
 * capitals on each word; a name typed with care ("Dr Mahmoud", "McAdam") is left exactly as typed.
 */
export function politeName(name: string): string {
  const trimmed = name.trim().replace(/\s+/gu, " ");
  if (trimmed !== trimmed.toUpperCase() && trimmed !== trimmed.toLowerCase()) return trimmed;
  return trimmed.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_match, lead: string, letter: string) => lead + letter.toUpperCase());
}

/**
 * The reminder, written so it never has to be typed. A prepared WhatsApp chat that a person reads and
 * sends, never a send. Null when nothing is owed, so nobody is chased for a paper already in.
 */
export function trackerReminder(person: Pick<TrackerPerson, "name" | "papers" | "postponedUntil" | "salutation" | "stage">, companyName: string): string | null {
  const owed = person.papers ? papersOwed(person.papers) : [];
  if (owed.length === 0) return null;
  // The name the offer letter used, else the person's own. The offers code greets on its own terms and
  // borrows nothing from recruitment (tests/offer-bridge.test.ts).
  const name = politeName(person.salutation || person.name);
  const beforeHire = person.stage === "pending_documents";
  const holding = beforeHire ? owed.filter((paper) => paper.holdsHire) : owed;
  const listed = holding.length > 0 ? holding : owed;
  const day = trackerDay(person.postponedUntil);
  return [
    name ? `Hello ${name},` : "Hello,",
    "",
    `This is the HR team at ${companyName}, about your joining papers. We still need:`,
    ...listed.map((paper, index) => `${index + 1}. ${paper.label}`),
    "",
    beforeHire
      ? `Please upload them from the same link in your offer email${day ? ` by ${day}` : ""}. Your joining is confirmed once they are in.`
      : "Please bring them to HR, or reply here if anything is not clear.",
  ].join("\n");
}
