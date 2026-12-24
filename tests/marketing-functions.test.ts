import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { permissionMatrix, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { canonicalHrIdKey } from "../src/lib/hr-id.ts";
import {
  decisionAudience,
  decisionEmailContent,
  midMonthReminderContent,
  monthlySummaryContent,
  needsMidMonthReminder,
  submittedAudience,
  submittedEmailContent,
  summaryLine,
  summaryRecipients,
  type EmailPerson,
} from "../src/lib/marketing-functions/email-content.ts";
import {
  carryForwardItems,
  isItemOverdue,
  missingForSignature,
  monthFigures,
  normalizeFieldFeedbackInput,
  normalizeItem,
  preserveReviewerNotes,
  submitReadiness,
  withoutStatusSentence,
} from "../src/lib/marketing-functions/rules.ts";
import {
  canEditFieldFeedback,
  canEditMonth,
  canNoteMonthItems,
  canReopenMonth,
  canStampMonth,
  canSubmitMonth,
  canViewFieldFeedback,
  canWithdrawMonth,
  FIELD_FEEDBACK_PORTAL_ROLES,
  MARKETING_FUNCTIONS_PORTAL_ROLES,
  resolveFieldFeedbackVisibility,
  resolveMonthAuthor,
} from "../src/lib/marketing-functions/scope.ts";
import { bandRows, reviewerNoteLine } from "../src/lib/marketing-functions/export.ts";
import { buildRepTracks, buildTeamGaps, type TrackedForm } from "../src/lib/marketing-functions/tracking.ts";
import type { MarketingFunctionItem, MarketingMonthSheet } from "../src/lib/marketing-functions/types.ts";
import {
  CALL_RATING_LABELS,
  CALL_REMARKS,
  FIELD_FEEDBACK_LABELS,
  MARKETING_FUNCTION_CATEGORIES,
  MARKETING_FUNCTION_COLUMNS,
  MARKETING_FUNCTION_EMPHASIS_COLOR,
  type CallRating,
  type CallRemarkKey,
} from "../src/lib/marketing-functions/vocabulary.ts";

// Monthly Marketing Functions and the Marketing Field Visit Feedback (owner, 2026-11-10). The people
// are the live chain: Ahmed Sharaf (B-155, Product Manager) → A-8 (Group Product
// Manager) → A-9 (Marketing Manager) → the CEO.

const ABDELNASER = { role: "Product Manager" as PhoenixRole, hrId: "B-155" };
const OTHER_PM = { role: "Product Manager" as PhoenixRole, hrId: "B-200" };
const RAGAB = { role: "Group Product Manager" as PhoenixRole, hrId: "A-8" };
const HAMED = { role: "Marketing Manager" as PhoenixRole, hrId: "A-9" };
const CEO = { role: "CEO" as PhoenixRole, hrId: "AA" };
const NSM = { role: "National Sales Manager" as PhoenixRole, hrId: "AI-0008" };
const REP = { role: "Medical Rep" as PhoenixRole, hrId: "AI-0100" };

function item(overrides: Partial<MarketingFunctionItem> = {}): MarketingFunctionItem {
  return {
    id: null,
    categoryKey: "planning",
    product: "Xerovent",
    description: "IMS analysis",
    dueDate: null,
    origin: "planned",
    statusMid: null,
    noteMid: null,
    statusEnd: null,
    noteEnd: null,
    reviewerNote: null,
    reviewerNoteByHrId: null,
    reviewerNoteAt: null,
    ...overrides,
  };
}

function ratingsAll(rating: CallRating, overrides: Partial<Record<CallRemarkKey, CallRating>> = {}) {
  return { ...Object.fromEntries(CALL_REMARKS.map((remark) => [remark.key, rating])), ...overrides } as Record<CallRemarkKey, CallRating>;
}

/** Her two files, word for word and fill for fill. A drifted label or colour is the regression. */
export function runMarketingFunctionsVocabularyTests() {
  assert.deepEqual(
    MARKETING_FUNCTION_CATEGORIES.map((category) => [category.title, category.detail, category.fill]),
    [
      ["Planning", "(IMS analysis, Activities sheets, Plan review, TOP)", "#D8EACC"],
      ["Promotional materials", "(creation of new materials; printings/ giveaways/ booth… etc.)", "#FFF2CC"],
      ["Trainings", "(new comers training, refreshments, quiz… etc.)", "#E2EFDA"],
      ["Event Preparation", "(events lists revision, reservations, conferences arrangements)", "#DEEBF7"],
      ["Field Activity", "(double visits/conference attendance/ company meetings… etc.)", "#BDD7EE"],
      ["Clinical Trials", "(if any)", "#FFE699"],
      ["Digital activity", "(if any)", "#EDEDED"],
      ["Admin. Work", "(release of materials/ requests approvals… etc.)", "#F4B084"],
    ],
    "her eight categories, in her order, her words and her cell fills",
  );
  const promotional = MARKETING_FUNCTION_CATEGORIES.find((category) => category.key === "promotional")!;
  assert.equal(promotional.emphasis, "creation", "the word she set in red");
  assert.equal(MARKETING_FUNCTION_EMPHASIS_COLOR, "#FF0000");
  assert.equal(MARKETING_FUNCTION_CATEGORIES.find((category) => category.key === "field")?.dueDateFill, "#B4C7E7");
  assert.deepEqual(
    [MARKETING_FUNCTION_COLUMNS.category, MARKETING_FUNCTION_COLUMNS.description, MARKETING_FUNCTION_COLUMNS.descriptionDetail, MARKETING_FUNCTION_COLUMNS.dueDate, MARKETING_FUNCTION_COLUMNS.statusMid, MARKETING_FUNCTION_COLUMNS.statusEnd],
    ["M", "Item Description", "(please specify the product)", "Due Date", "Status/ mid month", "Status/ end of month"],
  );
  assert.deepEqual(
    CALL_REMARKS.map((remark) => remark.label),
    [
      "Conveying message",
      "Grasping of selling points",
      "Medical knowledge",
      "Product knowledge",
      "Competitors knowledge",
      "Sticking to product strategy",
      "Usage/handling of Detail Aid",
      "Usage of samples",
      "Usage of giveaways",
      "Pharmacies visits",
      "Feed back collection",
    ],
    "her eleven call remarks, in her order",
  );
  assert.deepEqual(Object.values(CALL_RATING_LABELS), ["Excellent", "Good", "Average", "Poor"]);
  assert.equal(FIELD_FEEDBACK_LABELS.doctorsComments, "Doctors' comments (if Any)");
  assert.equal(FIELD_FEEDBACK_LABELS.comments, "Comments/ explanation of the call remarks");

  // The export draws from the same vocabulary rather than a second copy of the words.
  const exportSource = readFileSync(new URL("../src/lib/marketing-functions/export.ts", import.meta.url), "utf8");
  assert.match(exportSource, /MARKETING_FUNCTION_CATEGORIES/, "the workbook reads her categories from vocabulary.ts");
  assert.doesNotMatch(exportSource, /Promotianal/, "the one typo fixed stays fixed");
}

/** Who fills, who reads, and the National Sales Manager's narrow window. */
export function runMarketingFunctionsAccessTests() {
  assert.deepEqual(permissionMatrix["Product Manager"].marketing_functions, ["read", "create", "update", "export"]);
  assert.deepEqual(permissionMatrix["Product Manager"].marketing_field_feedback, ["read", "create", "update"]);
  assert.equal(permissionMatrix["National Sales Manager"].marketing_functions, undefined, "the NSM never opens the monthly sheet");
  assert.deepEqual(permissionMatrix["National Sales Manager"].marketing_field_feedback, ["read"]);
  assert.equal(permissionMatrix["Medical Rep"].marketing_functions, undefined, "the rep holds neither");
  assert.equal(permissionMatrix["Medical Rep"].marketing_field_feedback, undefined, "the rep never sees his own feedback");
  assert.ok(permissionMatrix["Group Product Manager"].marketing_functions?.includes("approve"), "Dr. Ragab reviews");
  assert.ok(!permissionMatrix["CEO"].marketing_functions?.includes("approve"), "the CEO reads, he does not stamp");
  assert.ok(!MARKETING_FUNCTIONS_PORTAL_ROLES.includes("National Sales Manager"));
  assert.ok(FIELD_FEEDBACK_PORTAL_ROLES.includes("National Sales Manager"));
  assert.ok(!FIELD_FEEDBACK_PORTAL_ROLES.includes("Medical Rep"));

  assert.equal(resolveMonthAuthor(ABDELNASER, "B-200"), "B-155", "a Product Manager opens his own month whatever a link names");
  assert.equal(resolveMonthAuthor(RAGAB, "B-155"), "B-155");
  assert.equal(resolveMonthAuthor(NSM, "B-155"), null, "the NSM opens no monthly sheet");
  assert.equal(resolveMonthAuthor(REP, "B-155"), null);

  const signedOnLine = { authorHrId: "B-155", repHrId: "AI-0100", signedAt: "2026-11-09T10:00:00Z" };
  const draftOnLine = { ...signedOnLine, signedAt: null };
  const signedOffLine = { ...signedOnLine, repHrId: "B-9999" };
  const nsm = resolveFieldFeedbackVisibility(NSM, new Set([canonicalHrIdKey("AI-0100")!]));
  assert.equal(canViewFieldFeedback(nsm, signedOnLine), true, "the NSM reads a signed form on his own rep");
  assert.equal(canViewFieldFeedback(nsm, draftOnLine), false, "a draft is still the Product Manager's notes");
  assert.equal(canViewFieldFeedback(nsm, signedOffLine), false, "another line's rep is not his");
  const ragab = resolveFieldFeedbackVisibility(RAGAB);
  assert.equal(canViewFieldFeedback(ragab, signedOffLine), true);
  assert.equal(canViewFieldFeedback(ragab, draftOnLine), false);
  assert.equal(canViewFieldFeedback(resolveFieldFeedbackVisibility(ABDELNASER), draftOnLine), true, "his own draft");
  assert.equal(canViewFieldFeedback(resolveFieldFeedbackVisibility(OTHER_PM), signedOnLine), false, "another Product Manager's form");
  assert.equal(resolveFieldFeedbackVisibility(REP).kind, "none");
  assert.equal(resolveFieldFeedbackVisibility(CEO).kind, "all");

  // Every route asserts the permission the access registry declares for it, before it touches data.
  const registry = readFileSync(new URL("../src/lib/security/access-registry.ts", import.meta.url), "utf8");
  const routes: Array<[string, string, string]> = [
    ["app/api/marketing-functions/items/route.ts", "marketing_functions", "update"],
    ["app/api/marketing-functions/submit/route.ts", "marketing_functions", "update"],
    ["app/api/marketing-functions/review/route.ts", "marketing_functions", "approve"],
    ["app/api/marketing-functions/carry-forward/route.ts", "marketing_functions", "update"],
    ["app/api/marketing-functions/export/route.ts", "marketing_functions", "export"],
    ["app/api/marketing-field-feedback/route.ts", "marketing_field_feedback", "create"],
  ];
  for (const [file, resource, action] of routes) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.ok(source.includes(`assertPermission(access, "${resource}", "${action}")`), `${file} asserts ${resource}:${action}`);
    const pattern = "/" + file.replace(/^app\//, "").replace(/\/route\.ts$/, "");
    assert.ok(
      registry.includes(`pattern: "${pattern}", permission: { resource: "${resource}", action: "${action}" }`),
      `${pattern} is registered with ${resource}:${action}`,
    );
  }
  // Since 2026-12-05 the module emails, but only through the durable outbox (createSystemNotification):
  // never a provider call, never sendPhoenixEmail around the policy and the outbox.
  for (const file of ["src/lib/marketing-functions/notify.ts", "src/lib/marketing-functions/service.ts"]) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /sendPhoenixEmail|sendTransactionalEmail|sendTemplatedEmail|resend\./i, `${file} sends no email around the outbox`);
  }
  for (const [file, resource, action] of [
    ["app/api/marketing-functions/withdraw/route.ts", "marketing_functions", "update"],
    ["app/api/marketing-functions/item-note/route.ts", "marketing_functions", "approve"],
  ] as const) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.ok(source.includes(`assertPermission(access, "${resource}", "${action}")`), `${file} asserts ${resource}:${action}`);
    const pattern = "/" + file.replace(/^app\//, "").replace(/\/route\.ts$/, "");
    assert.ok(
      registry.includes(`pattern: "${pattern}", permission: { resource: "${resource}", action: "${action}" }`),
      `${pattern} is registered with ${resource}:${action}`,
    );
  }
}

/** Strengths, recurring gaps and the trend, from signed forms only. */
export function runMarketingFunctionsTrackingTests() {
  const form = (id: string, visitDate: string, ratings: Record<CallRemarkKey, CallRating>, signed = true): TrackedForm => ({
    id,
    repHrId: "AI-0100",
    repName: "Mona Adel",
    repArea: "Giza",
    visitDate,
    signedAt: signed ? `${visitDate}T12:00:00Z` : null,
    ratings,
  });
  const forms = [
    form("a", "2026-11-01", ratingsAll("good", { samples: "poor", pharmacies_visits: "average" })),
    form("b", "2026-11-05", ratingsAll("excellent", { samples: "average", pharmacies_visits: "good" })),
    form("c", "2026-11-09", ratingsAll("good", { samples: "good", medical_knowledge: "poor" })),
    form("d", "2026-11-10", ratingsAll("poor"), false),
  ];
  const [track] = buildRepTracks(forms);
  assert.equal(track.visits, 3, "the unsigned draft does not count");
  assert.equal(track.lastVisitDate, "2026-11-09");
  assert.ok(track.recurringGaps.includes("samples"), "Average or Poor on 2 of the last 3 is a recurring gap");
  assert.ok(!track.recurringGaps.includes("pharmacies_visits"), "one Average in three is not recurring");
  assert.ok(track.strengths.includes("conveying_message"), "Excellent or Good on the last two is a strength");
  assert.ok(!track.strengths.includes("samples"));
  assert.ok(track.latestGaps.includes("medical_knowledge"), "a gap on the latest visit that is not yet recurring");
  const samples = track.remarks.find((remark) => remark.key === "samples")!;
  assert.equal(samples.trend, "up", "Good after Average is better than last visit");
  const medical = track.remarks.find((remark) => remark.key === "medical_knowledge")!;
  assert.equal(medical.trend, "down");

  const gaps = buildTeamGaps([track]);
  const medicalGap = gaps.find((gap) => gap.key === "medical_knowledge");
  assert.equal(medicalGap?.owner, "marketing", "medical knowledge is worked on from the Marketing side");
  assert.equal(medicalGap?.reps, 1);
  assert.equal(gaps.find((gap) => gap.key === "samples")?.recurring, 1);
}

/** A reviewed month locks, a reopened one comes back, a signed form locks. */
export function runMarketingFunctionsLifecycleTests() {
  const subject = (status: "draft" | "submitted" | "reviewed" | null) => ({ authorHrId: "B-155", status });
  assert.equal(canEditMonth(ABDELNASER, subject(null)), true, "a month not started yet is his to fill");
  assert.equal(canEditMonth(ABDELNASER, subject("draft")), true);
  assert.equal(canEditMonth(ABDELNASER, subject("submitted")), false, "submitted is out of his hands");
  assert.equal(canEditMonth(ABDELNASER, subject("reviewed")), false, "reviewed is the record");
  assert.equal(canEditMonth(OTHER_PM, subject("draft")), false, "never another Product Manager's month");
  assert.equal(canEditMonth(RAGAB, subject("draft")), false, "the reviewer reads, she does not fill");
  assert.equal(canSubmitMonth(ABDELNASER, { ...subject("draft"), itemCount: 0 }), false, "an empty month is not submitted");
  assert.equal(canSubmitMonth(ABDELNASER, { ...subject("draft"), itemCount: 3 }), true);

  assert.equal(canStampMonth(RAGAB, subject("submitted")), true);
  assert.equal(canStampMonth(HAMED, subject("submitted")), true, "the Marketing Manager covers a sheet with no GPM above it");
  assert.equal(canStampMonth(RAGAB, subject("draft")), false, "only a submitted month is stamped");
  assert.equal(canStampMonth(CEO, subject("submitted")), false);
  assert.equal(canStampMonth(NSM, subject("submitted")), false);
  assert.equal(canReopenMonth(RAGAB, subject("reviewed")), true, "a reviewed month can be handed back");
  assert.equal(canReopenMonth(RAGAB, subject("draft")), false);

  const carried = carryForwardItems(
    [
      item({ description: "done", statusEnd: "done" }),
      item({ description: "cancelled", statusMid: "cancelled" }),
      item({ description: "late", statusMid: "in_progress", dueDate: "2026-11-20", origin: "actual" }),
      item({ description: "next", statusEnd: "postponed", dueDate: "2026-12-05", id: "x" }),
    ],
    "2026-12-01",
  );
  assert.deepEqual(carried.map((entry) => entry.description), ["late", "next"], "done and cancelled stay behind");
  assert.equal(carried[0].dueDate, null, "a past due date is not a plan");
  assert.equal(carried[1].dueDate, "2026-12-05");
  assert.ok(carried.every((entry) => entry.id === null && entry.origin === "planned" && entry.statusMid === null && entry.statusEnd === null));
  assert.deepEqual(monthFigures([item({ statusEnd: "done" }), item({ origin: "actual" })]), { planned: 1, actual: 1, done: 1, donePercent: 50 });

  const parsed = normalizeFieldFeedbackInput({
    repHrId: "AI-0100",
    visitDate: "2026-11-09",
    amClinics: "6",
    pmClinics: 4,
    pharmacies: 3,
    ratings: { samples: "good", nonsense: "excellent", product_knowledge: "great" },
    actionOwners: ["training", "nobody", "marketing"],
  });
  assert.deepEqual([parsed.amClinics, parsed.pmClinics, parsed.pharmacies], [6, 4, 3], "AM, PM and pharmacies stay three numbers");
  assert.deepEqual(parsed.ratings, { samples: "good" }, "only her remarks and her four words are kept");
  assert.deepEqual(parsed.actionOwners, ["marketing", "training"]);
  assert.equal(parsed.visitType, "double");
  assert.equal(missingForSignature({ objectives: null, ratings: {} }).length, 2);
  assert.deepEqual(missingForSignature({ objectives: "Launch message", ratings: ratingsAll("good") }), []);

  assert.equal(canEditFieldFeedback(ABDELNASER, { authorHrId: "B-155", signedAt: null }), true);
  assert.equal(canEditFieldFeedback(ABDELNASER, { authorHrId: "B-155", signedAt: "2026-11-09T12:00:00Z" }), false, "a signed form is locked");
  assert.equal(canEditFieldFeedback(OTHER_PM, { authorHrId: "B-155", signedAt: null }), false);
  assert.equal(canEditFieldFeedback(RAGAB, null), false, "only a Product Manager starts a form");

  // Saving a month writes the new items BEFORE removing the old ones: a delete first left a failed insert
  // with an empty month (a carry-forward empties next month, which no screen holds to save again).
  const service = readFileSync(new URL("../src/lib/marketing-functions/service.ts", import.meta.url), "utf8");
  const replace = service.slice(service.indexOf("async function replaceItems("), service.indexOf("async function touchMonth("));
  assert.ok(replace.includes(".insert(rows)") && replace.includes(".delete()"), "replaceItems writes and removes items");
  assert.ok(replace.indexOf(".insert(rows)") < replace.indexOf(".delete()"), "a month's new items go in before its old ones leave");
  // A form signed between the check and the write is refused, never answered "saved".
  assert.ok(service.includes(`.is("signed_at", null).select("id")`), "the unsigned-only update reads back what it changed");
}

/**
 * The owner's 2026-12-05 round: the emails (who gets them, what they carry), the check before submit,
 * the author's own withdraw, the overdue tag and the reviewer's note on one item.
 */
export function runMarketingFunctionsEmailAndSubmitTests() {
  // ── the check before submit: B-155's December, 15 items, 2 with a status ──────────────────────
  const december = [
    item({ statusMid: "in_progress", dueDate: "2026-12-20" }),
    item({ statusEnd: "done", dueDate: "2026-12-01" }),
    ...Array.from({ length: 13 }, (_, index) => item({ description: `Item ${index}`, dueDate: index < 2 ? "2026-12-02" : "2026-12-24" })),
  ];
  const readiness = submitReadiness(december, "2026-12-03");
  assert.equal(readiness.total, 15);
  assert.equal(readiness.withoutStatus, 13, "13 of his 15 items carried no status");
  assert.equal(readiness.ready, false, "so the submit asks first");
  assert.equal(readiness.overdue, 2, "two were due on 2 December and are not done");
  assert.equal(withoutStatusSentence(readiness), "13 of 15 items have no status yet.");
  assert.equal(submitReadiness([item({ statusMid: "not_started" })], "2026-12-03").ready, true, "any status counts as set");
  assert.equal(withoutStatusSentence({ total: 1, withoutStatus: 1 }), "1 of 1 item has no status yet.");

  // ── overdue ────────────────────────────────────────────────────────────────────────────────────
  assert.equal(isItemOverdue(item({ dueDate: "2026-12-02" }), "2026-12-03"), true);
  assert.equal(isItemOverdue(item({ dueDate: "2026-12-03" }), "2026-12-03"), false, "due today is not overdue yet");
  assert.equal(isItemOverdue(item({ dueDate: "2026-12-02", statusMid: "done" }), "2026-12-03"), false, "done is never overdue");
  assert.equal(isItemOverdue(item({ dueDate: "2026-12-02", statusEnd: "cancelled" }), "2026-12-03"), false, "cancelled is never overdue");
  assert.equal(isItemOverdue(item({ dueDate: "2026-12-02", statusMid: "done", statusEnd: "postponed" }), "2026-12-03"), true, "the end-of-month status wins");
  assert.equal(isItemOverdue(item({ dueDate: null }), "2026-12-03"), false, "no due date, never overdue");

  // ── withdraw: his own, only while it waits ─────────────────────────────────────────────────────
  assert.equal(canWithdrawMonth(ABDELNASER, { authorHrId: "B-155", status: "submitted" }), true);
  assert.equal(canWithdrawMonth(ABDELNASER, { authorHrId: "B-155", status: "reviewed" }), false, "a reviewed month is the record");
  assert.equal(canWithdrawMonth(ABDELNASER, { authorHrId: "B-155", status: "draft" }), false);
  assert.equal(canWithdrawMonth(ABDELNASER, { authorHrId: "B-200", status: "submitted" }), false, "never another author's");
  assert.equal(canWithdrawMonth(RAGAB, { authorHrId: "B-155", status: "submitted" }), false, "the reviewer reopens; she does not withdraw");

  // ── the reviewer's note on one item ────────────────────────────────────────────────────────────
  assert.equal(canNoteMonthItems(RAGAB, { authorHrId: "B-155", status: "submitted" }), true);
  assert.equal(canNoteMonthItems(RAGAB, { authorHrId: "B-155", status: "draft" }), false, "only while it waits for review");
  assert.equal(canNoteMonthItems(RAGAB, { authorHrId: "B-155", status: "reviewed" }), false, "the record does not change");
  assert.equal(canNoteMonthItems(ABDELNASER, { authorHrId: "B-155", status: "submitted" }), false, "the author never writes it");
  assert.equal(canNoteMonthItems(CEO, { authorHrId: "B-155", status: "submitted" }), false, "the CEO reads");
  const fromBrowser = normalizeItem({ ...item({ id: "a" }), reviewerNote: "forged", reviewerNoteByHrId: "B-155" });
  assert.equal(fromBrowser?.reviewerNote, null, "the browser can never write a reviewer's note through a save");
  const stored = new Map([["a", { reviewerNote: "Add the IMS figures.", reviewerNoteByHrId: "A-8", reviewerNoteAt: "2026-12-04T09:00:00Z" }]]);
  const carried = preserveReviewerNotes([item({ id: "a" }), item({ id: "b" }), item({ id: null })], stored);
  assert.equal(carried[0].reviewerNote, "Add the IMS figures.", "a save keeps the note on the same item");
  assert.equal(carried[0].reviewerNoteByHrId, "A-8");
  assert.equal(carried[1].reviewerNote, null);
  assert.equal(carried[2].reviewerNote, null, "a new item carries none");

  // ── who each email goes to ─────────────────────────────────────────────────────────────────────
  const person = (hrId: string, name: string, jobTitle: string, managerHrId: string | null, email: string | null = `${hrId.toLowerCase()}@satopharma.com`): EmailPerson => ({
    hrId,
    name,
    email,
    jobTitle,
    managerHrId,
    active: true,
  });
  const abdelnaser = person("B-155", "Abdelnaser SharafEldeen", "Product Manager", "A-8");
  const nermeen = person("A-10", "Nermeen Tawfik", "Product Manager", "A-9");
  const ragab = person("A-8", "Ragab Sheeba", "Group Product Manager", "A-9");
  const hamed = person("A-9", "Hamed AboElftouh", "Marketing Manager", "AA");
  const owner = "omayma.anwar@satopharma.com";
  assert.deepEqual(
    submittedAudience({ author: abdelnaser, manager: ragab, marketingManager: hamed, ownerBcc: owner }),
    { to: ["a-8@satopharma.com"], cc: ["a-9@satopharma.com"], bcc: [owner] },
    "submitted: To his manager, CC the Marketing Manager, BCC Omayma Gaweesh",
  );
  assert.deepEqual(
    submittedAudience({ author: nermeen, manager: hamed, marketingManager: hamed, ownerBcc: owner }),
    { to: ["a-9@satopharma.com"], cc: [], bcc: [owner] },
    "the Marketing Manager is never copied on his own To",
  );
  assert.deepEqual(
    submittedAudience({ author: abdelnaser, manager: { ...ragab, email: null }, marketingManager: hamed, ownerBcc: owner }),
    { to: [], cc: [], bcc: [] },
    "no manager address, no email: the copies never stand in for a missing To",
  );
  assert.deepEqual(
    submittedAudience({ author: abdelnaser, manager: person("X-1", "Omayma", "CEO", null, owner), marketingManager: hamed, ownerBcc: owner }).bcc,
    [],
    "the owner is not blind-copied where he is already the To",
  );
  assert.deepEqual(decisionAudience(abdelnaser), { to: ["b-155@satopharma.com"], cc: [], bcc: [] }, "reviewed / reopened: To him alone");
  assert.deepEqual(decisionAudience({ ...abdelnaser, email: null }).to, []);
  assert.deepEqual(
    summaryRecipients([abdelnaser, ragab, hamed, { ...person("A-99", "Old GPM", "Group Product Manager", null), active: false }]).map((p) => p.hrId),
    ["A-8", "A-9"],
    "the summary goes to the Group Product Manager and the Marketing Manager, active seats only",
  );

  // ── what they say ──────────────────────────────────────────────────────────────────────────────
  const submitted = submittedEmailContent({
    authorName: "Abdelnaser SharafEldeen",
    items: december,
    monthTitle: "December 2026",
    submittedAtLabel: "3 Dec 2026, 11:53",
    todayIso: "2026-12-03",
  });
  assert.match(submitted.subject, /Monthly Marketing Functions · December 2026 · Abdelnaser SharafEldeen submitted for your review/);
  const metric = (content: { metrics: Array<{ label: string; value: string }> }, label: string) =>
    content.metrics.find((entry) => entry.label === label)?.value;
  assert.equal(metric(submitted, "Without a status"), "13 of 15 items have no status yet.", "the manager sees what was left unset");
  assert.equal(metric(submitted, "Overdue"), "2");
  assert.equal(metric(submitted, "Planning"), "15 items, 1 done", "her category title, with its figures");

  const reopened = decisionEmailContent({
    decision: "reopen",
    items: [item({ description: "Guamusin Tools.", product: "Guamusin", reviewerNote: "Add the printing quote." }), item()],
    monthTitle: "December 2026",
    note: "Please set the statuses.",
    reviewerName: "Ragab Sheeba",
  });
  assert.match(reopened.subject, /reopened by Ragab Sheeba for changes/);
  assert.equal(metric(reopened, "Note"), "Please set the statuses.");
  assert.equal(metric(reopened, "Guamusin: Guamusin Tools."), "Add the printing quote.", "every per-item note travels in the email");
  assert.match(reopened.status, /Read the note on your items/);

  // ── the summary on the 1st ─────────────────────────────────────────────────────────────────────
  assert.equal(summaryLine({ authorName: "Nermeen Tawfik", status: null, items: [] }, "2026-12-01"), "No sheet for this month");
  assert.equal(
    summaryLine({ authorName: "Abdelnaser", status: "reviewed", items: [item({ statusEnd: "done" }), item({ dueDate: "2026-11-20" })] }, "2026-12-01"),
    "Reviewed · 2 items · 1 done (50%) · 1 overdue · 1 without a status",
  );
  const summary = monthlySummaryContent({
    asOfIso: "2026-12-01",
    authors: [
      { authorName: "Abdelnaser SharafEldeen", status: "submitted", items: [item()] },
      { authorName: "Nermeen Tawfik", status: null, items: [] },
    ],
    monthTitle: "November 2026",
  });
  assert.match(summary.subject, /November 2026 summary · 1 of 2 submitted/);
  assert.equal(summary.status, "Not submitted yet: Nermeen Tawfik.", "who has not submitted is named");

  // ── wiring: the BCC is the owner's address, the summary runs on the 1st only ───────────────────
  const notify = readFileSync(new URL("../src/lib/marketing-functions/notify.ts", import.meta.url), "utf8");
  assert.match(notify, /MARKETING_FUNCTIONS_SUBMITTED_OWNER_BCC = ADMIN_STANDING_EMAIL/, "the submitted email's BCC is Omayma Gaweesh");
  assert.match(notify, /createSystemNotification\(/, "every email goes through the durable outbox");

  // ── the reminder on the 15th (owner, 2026-12-05, "Mid-month reminder") ────────────────────────
  const midItems = [
    item({ statusMid: "in_progress" }),
    item({ product: "Guamusin", description: "Guamusin Tools.", dueDate: "2026-12-10" }),
    item({ product: null, description: "Round table", dueDate: "2026-12-20", categoryKey: "events" }),
  ];
  assert.equal(needsMidMonthReminder({ status: "draft", items: midItems }), true, "a draft with items lacking a status is reminded");
  assert.equal(needsMidMonthReminder({ status: "submitted", items: midItems }), false, "a submitted month is no longer his to change");
  assert.equal(needsMidMonthReminder({ status: "reviewed", items: midItems }), false);
  assert.equal(needsMidMonthReminder({ status: "draft", items: [item({ statusMid: "done" })] }), false, "every item has a status: nothing to say");
  assert.equal(needsMidMonthReminder({ status: null, items: [] }), false, "no sheet is left to the summary on the 1st");
  const reminder = midMonthReminderContent({ authorName: "Abdelnaser SharafEldeen", items: midItems, monthTitle: "December 2026", todayIso: "2026-12-15" });
  assert.equal(reminder.subject, "Monthly Marketing Functions · December 2026 · 2 items need a mid-month status");
  assert.equal(metric(reminder, "Without a status"), "2 of 3 items have no status yet.");
  assert.equal(metric(reminder, "Overdue"), "1");
  assert.match(metric(reminder, "Guamusin: Guamusin Tools.") ?? "", /Overdue$/, "an item past its due date says so");
  assert.ok(metric(reminder, "Round table"), "every item without a status is listed by name");
  assert.equal(metric(reminder, "Xerovent: IMS analysis"), undefined, "an item with a status is not listed");
  const many = midMonthReminderContent({
    authorName: "Abdelnaser",
    items: Array.from({ length: 33 }, (_, index) => item({ description: `Item ${index}` })),
    monthTitle: "December 2026",
    todayIso: "2026-12-15",
  });
  assert.equal(metric(many, "And"), "3 more on the sheet", "a long list is capped and the rest counted");
  assert.match(notify, /isMidMonthReminderDay[\s\S]*?slice\(8, 10\) === "15"/, "the reminder goes on the 15th only");
  assert.match(notify, /mid_month_reminder:\$\{monthKey\}:/, "keyed per month and person: a re-run sends nothing twice");
  const runners = readFileSync(new URL("../app/api/cron/daily/_lib/daily-job-runners.ts", import.meta.url), "utf8");
  assert.match(runners, /runMarketingFunctionsMorning\(\)/, "the morning job runs both the summary and the reminders");

  // ── the Excel export carries the reviewer's notes and the Overdue flag, in her five columns ─────
  const sheet = {
    monthKey: "2026-12",
    authorHrId: "B-155",
    authorName: "Abdelnaser SharafEldeen",
    month: null,
    items: [
      item({ dueDate: "2026-12-02", reviewerNote: "Add the printing quote.", reviewerNoteByHrId: "A-8" }),
      item({ description: "Done early", dueDate: "2026-12-02", statusEnd: "done" }),
    ],
    fieldActivity: [],
    canEdit: false,
    canSubmit: false,
    canReview: false,
    canReopen: false,
    canCarryForward: false,
    canWithdraw: false,
    canNoteItems: false,
    reviewerNames: { "A-8": "Ragab Sheeba" },
  } as MarketingMonthSheet;
  const planning = MARKETING_FUNCTION_CATEGORIES.find((category) => category.key === "planning");
  assert.ok(planning);
  const exported = bandRows(sheet, planning, "2026-12-15");
  assert.equal(exported[0].reviewerNote, "Note from Ragab Sheeba: Add the printing quote.", "the note prints with the reviewer's name");
  assert.equal(exported[0].overdue, true, "past its due date and not done: Overdue");
  assert.equal(exported[1].overdue, false, "a done item is never overdue");
  assert.equal(exported[1].reviewerNote, null);
  assert.equal(
    reviewerNoteLine(item({ reviewerNote: "Check.", reviewerNoteByHrId: "Z-1" }), {}),
    "Note from the reviewer: Check.",
    "an unknown reviewer is never printed as a raw HR id",
  );
  const exportSource = readFileSync(new URL("../src/lib/marketing-functions/export.ts", import.meta.url), "utf8");
  assert.match(exportSource, /worksheet\.columns = \[\{ width: 30 \}, \{ width: 62 \}, \{ width: 18 \}, \{ width: 24 \}, \{ width: 24 \}\]/, "still her five columns");
}
