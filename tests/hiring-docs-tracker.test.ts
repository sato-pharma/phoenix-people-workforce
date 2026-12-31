import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { JOINING_DOCUMENT_LABELS, JOINING_FORM_DOCUMENTS } from "../src/lib/offers/joining-form.ts";
import {
  buildTrackerPeople,
  filterTrackerPeople,
  papersCount,
  papersOwed,
  trackerDay,
  trackerGaps,
  politeName,
  trackerReminder,
  trackedOffers,
  type TrackerEmployee,
  type TrackerOfferRow,
  type TrackerPending,
  type TrackerReads,
} from "../src/lib/offers/hiring-docs-tracker-logic.ts";
import { permissionMatrix } from "../src/lib/auth/permissions.ts";
import { isPageFencedForRole } from "../src/lib/auth/seat-page-fences.ts";
import { canonicalHrIdKey } from "../src/lib/hr-id.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * THE HIRING DOCS TRACKER (owner, 2026-12-17: "build a page for talent acquisition for tracking the
 * status of everyone we sent offer to regarding hiring docs completion tracking"). Who a row is, where
 * they stand, which papers count as owed, and that the read carries no pay and no file.
 */

const TODAY = "2026-12-17";
const ALL_SLOTS = ["national_id", ...JOINING_FORM_DOCUMENTS.map((document) => document.slot as string), "photo"];
const REQUIRED_OF_A_MAN = ["national_id", ...JOINING_FORM_DOCUMENTS.filter((document) => document.required !== "optional").map((document) => document.slot as string), "photo"];

let nextId = 0;
function offer(over: Partial<TrackerOfferRow>): TrackerOfferRow {
  nextId += 1;
  return {
    candidate_email: `person${nextId}@example.com`,
    candidate_name: `Person ${nextId}`,
    employee_hr_id: null,
    id: `offer-${nextId}`,
    salutation_name: null,
    sent_at: `2026-12-${String((nextId % 9) + 1).padStart(2, "0")}T09:00:00Z`,
    start_date: "20 December 2026",
    status: "accepted",
    territory: null,
    title: "Medical Representative",
    valid_until: null,
    ...over,
  };
}

function employee(over: Partial<TrackerEmployee> = {}): TrackerEmployee {
  return { displayName: "Dr Someone Hired", employmentStatus: "active", gender: "male", hireDate: "2026-12-01", mobile: null, ...over };
}

function pending(over: Partial<TrackerPending> = {}): TrackerPending {
  return { completedAt: null, gender: "male", mobile: "01000000000", postponedUntil: "2026-12-30", submittedAt: "2026-12-10T10:00:00Z", ...over };
}

/** The key the loader files a person under. */
const CN = canonicalHrIdKey("CN-0001") ?? "";
const PD = canonicalHrIdKey("PD-0002") ?? "";

type Entry = { dueDate: string | null; fileCount: number; submitted: boolean };
function entry(over: Partial<Entry> = {}): Entry {
  return { dueDate: null, fileCount: 0, submitted: false, ...over };
}

function read(over: Partial<TrackerReads>): TrackerReads {
  return {
    activeSlots: new Set(ALL_SLOTS),
    employees: new Map(),
    entries: new Map(),
    formMobiles: new Map(),
    offers: [],
    pending: new Map(),
    signedIn: new Map(),
    signedTotal: 10,
    staged: new Map(),
    todayKey: TODAY,
    ...over,
  };
}

export function runHiringDocsTrackerTests() {
  // ── 1. Only an offer that went out is tracked ──────────────────────────────────────────────
  assert.deepEqual(buildTrackerPeople(read({ offers: [offer({ sent_at: null, status: "draft" })] })), [], "a draft never sent is nobody to track");
  // ...from December 2026 on (owner, 2026-12-17), by the Cairo day: 22:30 UTC on 30 November is 00:30 on 1 December.
  assert.deepEqual(
    trackedOffers([
      { sent_at: "2026-11-30T21:30:00Z" },
      { sent_at: "2026-11-30T22:30:00Z" },
      { sent_at: "2027-01-05T09:00:00Z" },
      { sent_at: null },
    ]).map((row) => row.sent_at),
    ["2026-11-30T22:30:00Z", "2027-01-05T09:00:00Z"],
    "an offer sent before December is not on the tracker, and December's stay on it in January",
  );
  assert.deepEqual(buildTrackerPeople(read({ offers: [offer({ sent_at: "2026-11-20T09:00:00Z" })] })), [], "a November offer makes no row");

  // ── 2. One row is one person, found by name and never by email ─────────────────────────────
  const shared = "one.mailbox@example.com";
  const two = buildTrackerPeople(
    read({
      offers: [
        offer({ candidate_email: shared, candidate_name: "Mona Adel" }),
        offer({ candidate_email: shared, candidate_name: "Hany Samir" }),
      ],
    }),
  );
  assert.equal(two.length, 2, "two people in one mailbox are two rows");
  const again = buildTrackerPeople(
    read({
      offers: [
        offer({ candidate_email: "a@example.com", candidate_name: "Mona  Adel", status: "withdrawn" }),
        offer({ candidate_email: "b@example.com", candidate_name: "mona adel", status: "sent" }),
      ],
    }),
  );
  assert.equal(again.length, 1, "one person sent two letters is one row");
  assert.equal(again[0].offersSent, 2);
  assert.equal(again[0].stage, "waiting", "the live letter speaks for the person, not the withdrawn one");
  const namesakes = buildTrackerPeople(
    read({
      employees: new Map([
        [CN, employee({ displayName: "Ahmed Abdelbaky" })],
        [PD, employee({ displayName: "Ahmed Abdelbaky" })],
      ]),
      offers: [
        offer({ candidate_name: "Ahmed Abdelbaky", employee_hr_id: "CN-0001" }),
        offer({ candidate_name: "Ahmed Abdelbaky", employee_hr_id: "PD-0002" }),
      ],
    }),
  );
  assert.equal(namesakes.length, 2, "two employee records are never merged because they share a name");

  // ── 3. Where each person stands ────────────────────────────────────────────────────────────
  const standing = (row: Partial<TrackerOfferRow>, reads: Partial<TrackerReads> = {}) =>
    buildTrackerPeople(read({ offers: [offer({ id: "the-offer", ...row })], ...reads }))[0];
  const held = { pending: new Map([["the-offer", pending()]]) };
  const atWork = { employees: new Map([[CN, employee()]]) };
  assert.deepEqual([standing({ status: "sent" }).stage, standing({ status: "sent" }).group], ["waiting", "waiting"]);
  assert.deepEqual([standing({}, held).stage, standing({}, held).group], ["pending_documents", "before_hire"]);
  assert.equal(standing({}).stage, "accepted_no_record", "accepted with nobody on the Employee Master is said, not hidden");
  assert.deepEqual([standing({ status: "declined" }).group, standing({ status: "withdrawn" }).group], ["closed", "closed"]);
  for (const status of ["accepted", "draft", "sent", "withdrawn"]) {
    assert.equal(standing({ employee_hr_id: "CN-0001", status }, atWork).stage, "hired", `somebody at work is hired when the letter says ${status}`);
  }
  for (const employmentStatus of ["resigned", "terminated"]) {
    const left = standing({ employee_hr_id: "CN-0001" }, { employees: new Map([[CN, employee({ employmentStatus })]]) });
    assert.deepEqual([left.stage, left.papers], ["left", null], `${employmentStatus}: nobody is chased for papers after leaving`);
  }
  assert.equal(standing({ status: "sent", valid_until: "10 December 2026" }).expired, true, "an answer date gone by is said");
  assert.equal(standing({ status: "sent", valid_until: "30 December 2026" }).expired, false);

  // ── 4. Before the hire: what the joining form holds decides ────────────────────────────────
  const staged = (fields: string[]) => standing({}, { ...held, staged: new Map([["the-offer", new Set(fields)]]) });
  const stateOf = (person: { papers: ReturnType<typeof staged>["papers"] }, slot: string) => person.papers?.find((paper) => paper.slot === slot)?.state;
  assert.equal(stateOf(staged(["idFront"]), "national_id"), "missing", "one side of the ID is not the ID");
  assert.equal(stateOf(staged(["idFront", "idBack"]), "national_id"), "in");
  assert.equal(stateOf(staged(["photo"]), "photo"), "partial", "the form's one photo is not the six prints");
  const work = JOINING_FORM_DOCUMENTS.find((document) => document.field === "workRecord");
  assert.ok(work, "the work record is on the joining form");
  assert.equal(stateOf(staged([]), work.slot as string), "missing");
  const overdue = standing({}, { pending: new Map([["the-offer", pending({ postponedUntil: "2026-12-16" })]]) });
  assert.equal(stateOf(overdue, work.slot as string), "late", "the day they promised has gone by");
  const dueToday = standing({}, { pending: new Map([["the-offer", pending({ postponedUntil: TODAY })]]) });
  assert.equal(stateOf(dueToday, work.slot as string), "missing", "the promised day itself is not late");

  // ── 5. After the hire: HR's tick decides, and a file alone is not a tick ───────────────────
  const record = (entries: Record<string, Entry>, person: Partial<TrackerEmployee> = {}, over: Partial<TrackerReads> = {}) =>
    standing(
      { employee_hr_id: "CN-0001" },
      { employees: new Map([[CN, employee(person)]]), entries: new Map([[CN, new Map(Object.entries(entries))]]), ...over },
    );
  assert.equal(stateOf(record({ photo: entry({ fileCount: 1 }) }), "photo"), "partial");
  assert.equal(stateOf(record({ national_id: entry({ submitted: true }) }), "national_id"), "in", "ticked by HR with no scan still counts");
  assert.equal(stateOf(record({ national_id: entry({ dueDate: "2026-12-16" }) }), "national_id"), "late");
  assert.equal(stateOf(record({ national_id: entry({ dueDate: TODAY }) }), "national_id"), "missing");

  // ── 6. What is asked of whom, and what counts ──────────────────────────────────────────────
  const man = record({});
  assert.deepEqual(man.papers && papersOwed(man.papers).map((paper) => paper.slot), REQUIRED_OF_A_MAN, "every required paper, in the form's order");
  assert.deepEqual(man.papers && papersCount(man.papers), { received: 0, total: REQUIRED_OF_A_MAN.length });
  assert.equal(man.papers?.some((paper) => paper.optional), true, "a paper wanted only if they have one is still shown");
  const military = JOINING_FORM_DOCUMENTS.find((document) => document.required === "male");
  assert.ok(military, "one paper is asked of men only");
  assert.equal(record({}, { gender: "female" }).papers?.some((paper) => paper.slot === military.slot), false, "a woman is never asked for the military certificate");
  assert.equal(record({}, { gender: null }).papers?.some((paper) => paper.slot === military.slot), true, "unknown is asked, as the joining form does");
  const everything = Object.fromEntries(REQUIRED_OF_A_MAN.map((slot) => [slot, entry({ submitted: true })]));
  assert.equal(record(everything).group, "complete", "complete without the papers wanted only if they have them");
  assert.equal(record({ ...everything, photo: entry({ fileCount: 1 }) }).group, "hired_missing", "one photo on file is not complete");
  const switchedOff = record({}, {}, { activeSlots: new Set(ALL_SLOTS.filter((slot) => slot !== "photo")) });
  assert.equal(switchedOff.papers?.some((paper) => paper.slot === "photo"), false, "a paper HR switched off the checklist is not chased");

  // ── 7. The order, the filters and the gaps ─────────────────────────────────────────────────
  const people = buildTrackerPeople(
    read({
      employees: new Map([[CN, employee({ displayName: "Hired Person" })]]),
      offers: [
        offer({ candidate_name: "Closed Person", status: "declined" }),
        offer({ candidate_name: "Hired Person", employee_hr_id: "CN-0001", territory: "Delta 2" }),
        offer({ candidate_name: "Waiting Person", status: "sent" }),
        offer({ candidate_name: "Held Person", id: "held-offer" }),
      ],
      pending: new Map([["held-offer", pending()]]),
      staged: new Map([["held-offer", new Set(["idFront", "idBack"])]]),
    }),
  );
  assert.deepEqual(people.map((person) => person.name), ["Held Person", "Waiting Person", "Hired Person", "Closed Person"], "whoever is held up is read first");
  const names = (filter: Partial<Parameters<typeof filterTrackerPeople>[1]>) =>
    filterTrackerPeople(people, { group: "all", search: "", slot: null, ...filter }).map((person) => person.name);
  assert.deepEqual(names({ group: "hired_missing" }), ["Hired Person"]);
  assert.deepEqual(names({ search: "delta 2" }), ["Hired Person"]);
  assert.deepEqual(names({ slot: "national_id" }), ["Hired Person"], "choosing a paper lists only who still owes it");
  const gap = trackerGaps(people).find((item) => item.slot === "national_id");
  assert.deepEqual([gap?.owed, gap?.people], [1, 2], "one of the two people asked still owes the ID");
  assert.equal(trackerGaps(people).some((item) => item.slot === JOINING_FORM_DOCUMENTS.find((document) => document.required === "optional")?.slot), false);

  // ── 8. The reminder ────────────────────────────────────────────────────────────────────────
  assert.equal(trackerDay("2026-12-30"), "30 December 2026");
  const heldMessage = trackerReminder(people[0], "The Company") ?? "";
  assert.match(heldMessage, /same link in your offer email by 30 December 2026/);
  assert.ok(heldMessage.includes(JOINING_DOCUMENT_LABELS.workRecord), "it names what is missing");
  assert.doesNotMatch(heldMessage, /National ID|photos/, "never a paper already in, nor the photos, which do not hold the hire");
  assert.match(trackerReminder(people[2], "The Company") ?? "", /bring them to HR/);
  assert.equal(trackerReminder(record(everything), "The Company"), null, "nobody is chased once everything is in");
  assert.equal(trackerReminder(people[1], "The Company"), null, "nor before they have answered");
  const greeted = buildTrackerPeople(read({ offers: [offer({ candidate_name: "Mosheer Abdelbaky Fouda", salutation_name: " Dr Mosheer " })] }))[0];
  assert.equal(greeted.salutation, "Dr Mosheer", "the row carries how the offer letter addressed them");
  assert.match(trackerReminder({ ...people[0], salutation: "Dr Mosheer" }, "The Company") ?? "", /^Hello Dr Mosheer,/, "the reminder greets them as their offer letter did");
  assert.match(heldMessage, /^Hello Held Person,/, "and by their own name when the letter named nobody");
  assert.match(trackerReminder({ ...people[0], salutation: "OMAYMA ATTA" }, "The Company") ?? "", /^Hello Omayma Atta,/, "a name typed in capitals is greeted politely");
  assert.equal(politeName("mubark  shoukry"), "Mubark Shoukry");
  assert.equal(politeName("Dr McAdam"), "Dr McAdam", "a name typed with care is left as typed");

  // ── 9. Status only: no pay, no file, and a failed read is never a list of missing papers ───
  const loader = stripComments(readFileSync("src/lib/offers/hiring-docs-tracker.ts", "utf8"));
  assert.match(loader, /await assertPermission\(access, "offers", "read"\);/, "the loader asks for itself");
  assert.match(loader, /const offers = trackedOffers\(sentOffers\);/, "the offers counted at the top are the ones listed");
  assert.doesNotMatch(loader, /salary|net_pay|gross|allowance|national_id_number|storage_path|file_name|createSignedUrl/i, "no pay, no ID number, no file leaves this read");
  assert.equal(permissionMatrix["HR Resourcing"].offers?.includes("read"), true, "Talent Acquisition can open it");
  assert.equal(isPageFencedForRole("HR Resourcing", "/hiring-documents"), true, "and Hiring Documents stays shut to her");
  const page = stripComments(readFileSync("app/(admin)/recruitment/hiring-docs-tracker/page.tsx", "utf8"));
  assert.match(page, /if \(!\(await canAccess\(access, "offers", "read"\)\)\) redirect\(/, "the page is gated before it reads");
  assert.match(page, /could not be read just now/, "a failed read says so");
}
