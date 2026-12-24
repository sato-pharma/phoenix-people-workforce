import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

import {
  buildDayReviewDraft,
  buildDayReviewNoticeLine,
  chargesOnDay,
  DAY_REVIEW_CATEGORY,
  DAY_REVIEW_COMMENT_MAX,
  DAY_REVIEW_SOURCE_SYSTEM,
  dayReviewRefusal,
  dayReviewRemovalRefusal,
  isDayReviewFraction,
  priceDayReview,
  type DayReviewEmployee,
} from "../src/lib/daily-deductions/day-review.ts";
import { dayChargeTarget } from "../src/lib/deductions/cycle.ts";
import {
  buildDeductionEmailMetrics,
  buildDeductionEmailSummary,
  buildDeductionManagerCopySummary,
  deductionNoticeWording,
  notifyDeductionPushed,
} from "../src/lib/deductions/notify-deduction.ts";
import { buildOrgIndex, personKey, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";

/**
 * DAILY DEDUCTIONS — DEDUCT A DAY BY HAND (owner, 2026-11-23: "I choose the person, I choose the date, and
 * then his activity record for this day appear to me. Then I can push deduction for this day to a person
 * with a comment shown to him, and this if approved to payroll, then it is deduction to be added to the
 * payroll").
 *
 * Pins: the refusals (a future day, a day before hire, a leaver's day after the last working day or with
 * none recorded); which existing rows count as "already charged on that day" (never a retired row, a
 * "Do Not Take Action" row, a day the reviewer unticked or a Loan / Other placeholder); the price
 * (Base ÷ that month's calendar days × 1 or ½); the candidate written (category Other, Pending, the
 * comment as its reason, one key per person per day whatever the comment); a one-part employee's 22nd
 * landing on the next payroll month; and the comment reaching the employee's email.
 *
 * And, since 8 Dec 2026 (owner: "in daily deduction and pushed deductions to weam team but no any
 * notification is fi5red" — six reps of one District Manager had a Pending deduction on their page and
 * no bell, no Telegram, no email, because the push called no notifier at all): the push TELLS the
 * employee and the same managers a release tells, at once and after the reply, worded "under review" —
 * never "recorded", because nothing is charged until it is Approved for Payroll.
 *
 * And the way back (owner, 8 Dec 2026: "remove the deduction i put"): a pushed day is RETIRED, never
 * deleted — and never from under payroll, a push to the employee or a published month.
 */

const EMPLOYEE: DayReviewEmployee = {
  hrId: "MR-0101",
  fullName: "Test Person",
  baseSalary: 9300,
  hireDate: "2026-03-01",
  lastWorkingDate: null,
  hasLeft: false,
};

const TODAY = "2026-11-23";

function refusalTests(): void {
  assert.equal(dayReviewRefusal({ employee: EMPLOYEE, date: "2026-11-20", todayIso: TODAY }), null, "a past working day can be deducted");
  assert.equal(dayReviewRefusal({ employee: EMPLOYEE, date: TODAY, todayIso: TODAY }), null, "today can be deducted once it has started");
  assert.match(dayReviewRefusal({ employee: EMPLOYEE, date: "2026-11-24", todayIso: TODAY }) ?? "", /not come yet/, "a future day is refused");
  assert.match(dayReviewRefusal({ employee: EMPLOYEE, date: "2026-02-28", todayIso: TODAY }) ?? "", /before .* joined/, "a day before hire is refused");
  assert.match(dayReviewRefusal({ employee: EMPLOYEE, date: "nonsense", todayIso: TODAY }) ?? "", /Choose a day/, "a malformed day is refused");

  const leaver = { ...EMPLOYEE, hasLeft: true, lastWorkingDate: "2026-11-10" };
  assert.equal(dayReviewRefusal({ employee: leaver, date: "2026-11-10", todayIso: TODAY }), null, "a leaver's last working day can be deducted");
  assert.match(dayReviewRefusal({ employee: leaver, date: "2026-11-11", todayIso: TODAY }) ?? "", /after .* last working day/, "a leaver's day after leaving is refused");
  assert.match(
    dayReviewRefusal({ employee: { ...leaver, lastWorkingDate: null }, date: "2026-11-01", todayIso: TODAY }) ?? "",
    /no last working day is recorded/,
    "a leaver with no last working day is refused, never guessed",
  );
}

function chargesOnDayTests(): void {
  const day = "2026-11-18";
  const base = { category: "fingerprint" as const, sourceSystem: "attendance", monthKey: "2026-11", estimatedAmount: 300 };
  const rows = [
    { ...base, id: "live", dates: [day] },
    { ...base, id: "other-day", dates: ["2026-11-17"] },
    { ...base, id: "retired", dates: [day], supersededAt: "2026-11-19T10:00:00Z" },
    { ...base, id: "dnta", dates: [day], decision: { decisionStatus: "Do Not Take Action" } },
    { ...base, id: "unticked", dates: ["2026-11-17", day], decision: { decisionStatus: "Approved for Payroll", appliedDates: ["2026-11-17"] } },
    { ...base, id: "manual", category: "other" as const, sourceSystem: "manual_hr", dates: [day] },
    { ...base, id: "pushed", category: "other" as const, sourceSystem: DAY_REVIEW_SOURCE_SYSTEM, dates: [day], decision: { decisionStatus: "Approved for Payroll", appliedAmount: 150 } },
  ];
  const found = chargesOnDay(rows, day);
  assert.deepEqual(
    found.map((charge) => charge.candidateId).sort(),
    ["live", "pushed"],
    "only a live row that still charges that day counts — never retired, Do Not Take Action, unticked or a Loan / Other placeholder",
  );
  const live = found.find((charge) => charge.candidateId === "live");
  assert.equal(live?.decisionStatus, "Pending", "an undecided row reads as Pending");
  assert.equal(live?.isDayReview, false);
  const pushed = found.find((charge) => charge.candidateId === "pushed");
  assert.equal(pushed?.isDayReview, true, "a day pushed from this screen is recognised as one");
  assert.equal(pushed?.amount, 150, "the decided amount wins over the estimate");
}

function priceTests(): void {
  // November has 30 days: 9,300 ÷ 30 = 310 a day.
  assert.equal(priceDayReview({ baseSalary: 9300, date: "2026-11-18", fraction: 1 }), 310);
  assert.equal(priceDayReview({ baseSalary: 9300, date: "2026-11-18", fraction: 0.5 }), 155);
  // December has 31 days: the day's OWN month prices it.
  assert.equal(priceDayReview({ baseSalary: 9300, date: "2026-12-01", fraction: 1 }), 300);
  assert.equal(priceDayReview({ baseSalary: null, date: "2026-11-18", fraction: 1 }), null, "no base salary is no price, never 0.00");
  assert.equal(isDayReviewFraction(1), true);
  assert.equal(isDayReviewFraction(0.5), true);
  assert.equal(isDayReviewFraction(2), false, "a day is deducted as one day or half a day, never more");
  assert.equal(isDayReviewFraction("1"), false);
}

function draftTests(): void {
  const target = dayChargeTarget("2026-11-18", false);
  const draft = buildDayReviewDraft({
    employee: EMPLOYEE,
    date: "2026-11-18",
    fraction: 0.5,
    comment: "  Left the area at noon without telling his manager.  ",
    enteredBy: "B-10",
    charge: target,
  });
  assert.equal(draft.category, DAY_REVIEW_CATEGORY);
  assert.equal(draft.category, "other", "charged as an Other deduction, which needs an approval before payroll");
  assert.equal(draft.sourceSystem, "daily_day_review");
  assert.equal(draft.sourceRecordId, "day-review:MR-0101:2026-11-18");
  assert.equal(draft.reason, "Left the area at noon without telling his manager.", "the comment, trimmed, IS the reason the employee reads");
  assert.equal(draft.rawValue, 0.5);
  assert.equal(draft.unit, "days");
  assert.equal(draft.estimatedAmount, 155);
  assert.equal(draft.calculationStatus, "calculated");
  assert.deepEqual(draft.dates, ["2026-11-18"], "it claims the real day, so the publish-time day guard sees it");
  assert.equal(draft.monthKey, "2026-11");
  assert.equal((draft.evidence as Record<string, unknown>).enteredBy, "B-10");

  const again = buildDayReviewDraft({ employee: EMPLOYEE, date: "2026-11-18", fraction: 1, comment: "A different comment", enteredBy: "B-10", charge: target });
  assert.equal(again.sourceRecordId, draft.sourceRecordId, "the comment and the size never change the key: one push per person per day");

  assert.throws(
    () => buildDayReviewDraft({ employee: EMPLOYEE, date: "2026-11-18", fraction: 1, comment: "   ", enteredBy: "B-10", charge: target }),
    /comment the employee will read/,
    "a push without a comment is refused",
  );
  assert.throws(
    () => buildDayReviewDraft({ employee: EMPLOYEE, date: "2026-11-18", fraction: 1, comment: "x".repeat(DAY_REVIEW_COMMENT_MAX + 1), enteredBy: "B-10", charge: target }),
    /keep it to/,
  );

  const noSalary = buildDayReviewDraft({ employee: { ...EMPLOYEE, baseSalary: null }, date: "2026-11-18", fraction: 1, comment: "c", enteredBy: "B-10", charge: target });
  assert.equal(noSalary.estimatedAmount, null);
  assert.equal(noSalary.calculationStatus, "requires_review", "an unpriced day is flagged for review, never written as a zero");

  // A one-part employee's 22nd November belongs to the December payroll month, carrying its cycle.
  const onePart = dayChargeTarget("2026-11-22", true);
  const cycleDraft = buildDayReviewDraft({ employee: EMPLOYEE, date: "2026-11-22", fraction: 1, comment: "c", enteredBy: "B-10", charge: onePart });
  assert.equal(cycleDraft.monthKey, "2026-12", "a one-part 22nd is charged in the next payroll month, where the collection run keys it");
  assert.ok((cycleDraft.evidence as Record<string, unknown>).deductionCycle, "the cycle marker travels with it");
  assert.deepEqual(cycleDraft.dates, ["2026-11-22"]);
  assert.equal(cycleDraft.estimatedAmount, 310, "still priced on the day's own calendar month");
}

function emailTests(): void {
  const line = {
    id: "line-1",
    employeeHrId: "MR-0101",
    employeeName: "Test Person",
    monthKey: "2026-11",
    category: "other" as const,
    amount: 155,
    daysCount: 0.5,
    dates: ["2026-11-18"],
  };
  const withNote = buildDeductionEmailMetrics({ ...line, note: "Left the area at noon." }, "November 2026");
  assert.deepEqual(
    withNote.find((metric) => metric.label === "Comment from HR"),
    { label: "Comment from HR", value: "Left the area at noon." },
    "the employee's email carries HR's comment",
  );
  const withoutNote = buildDeductionEmailMetrics(line, "November 2026");
  assert.equal(withoutNote.some((metric) => metric.label === "Comment from HR"), false, "no comment, no line");

  const push = readFileSync(new URL("../src/lib/deductions/push.ts", import.meta.url), "utf8");
  assert.match(
    push,
    new RegExp(`note: candidate\\.sourceSystem === "${DAY_REVIEW_SOURCE_SYSTEM}" \\? candidate\\.reason`),
    "the push hands a hand-pushed day's comment to the email, keyed on the same source system",
  );
}

/** One seat, every column present, so the real org index decides who is told. */
function seat(overrides: Partial<OrgSeat> & Pick<OrgSeat, "seatId" | "tier" | "path">): OrgSeat {
  return {
    parentSeatId: null,
    occupantHrId: null,
    lineCode: "CNS",
    lineName: "CNS",
    areaName: "Area",
    regionName: "Region",
    seatLabel: overrides.tier,
    ...overrides,
  };
}

/** `Intl` puts a non-breaking space between "EGP" and the figure; compare the words, not the byte. */
function plain(value: string): string {
  return value.replace(/\u00a0/g, " ");
}

/**
 * THE PUSH TELLS THE EMPLOYEE AND THE MANAGERS, AS "UNDER REVIEW" (owner, 2026-12-08).
 *
 * Fed with the night it was reported: half a day on Saturday 7 November 2026 for a Medical Rep, stored
 * at 250.00, comment "Weekly meetings are only on Thursdays."
 */
async function noticeTests(): Promise<void> {
  const COMMENT = "Weekly meetings are only on Thursdays.";
  const pushed = {
    sourceRecordId: "day-review:PD-0100:2026-11-07",
    employeeHrId: "PD-0100",
    employeeName: "Test Rep Full Name",
    monthKey: "2026-11",
    date: "2026-11-07",
    fraction: 0.5 as const,
    comment: `  ${COMMENT}  `,
  };

  // ── The line: the STORED figure, the comment, the day, and a key that is the row's own.
  const line = buildDayReviewNoticeLine({ ...pushed, written: { id: "cand-1", estimatedAmount: 250 } });
  assert.equal(line.stage, "under_review", "a hand-pushed day is announced as under review — it is Pending, nothing is charged yet");
  assert.equal(line.category, DAY_REVIEW_CATEGORY);
  assert.equal(line.amount, 250, "the figure is the stored row's");
  assert.equal(line.daysCount, 0.5);
  assert.deepEqual(line.dates, ["2026-11-07"]);
  assert.equal(line.note, COMMENT, "the comment travels, trimmed as it was stored");
  assert.equal(line.id, "cand-1");
  assert.equal(line.noticeKey, "day-review:cand-1", "keyed on the candidate, so a day pushed again after it was cleared tells the person again");
  assert.equal(line.monthKey, "2026-11");

  // A row that could not be read back names NO figure — never the draft's — and still goes once.
  const unread = buildDayReviewNoticeLine({ ...pushed, written: null });
  assert.equal(unread.amount, null, "no stored row, no figure: a pay email never states an amount nothing holds");
  assert.equal(unread.noticeKey, "day-review:PD-0100:2026-11-07", "it falls back to the push's own record id");
  assert.equal(buildDayReviewNoticeLine({ ...pushed, written: { id: "cand-2", estimatedAmount: null } }).amount, null, "an unpriced row names no figure");

  // ── The words. In-app and Telegram name no amount, no category and no comment in either stage.
  const review = deductionNoticeWording({ employeeName: "Test Rep", monthLabel: "November 2026", stage: "under_review" });
  const recorded = deductionNoticeWording({ employeeName: "Test Rep", monthLabel: "November 2026" });
  assert.equal(review.employeeTitle, "Deduction under review");
  assert.match(review.employeeMessage, /has been raised on your account for November 2026 and is under review/);
  assert.doesNotMatch(review.employeeMessage + review.managerMessage, /recorded|250|Thursdays|Other deduction/, "the bell and the lock screen carry no figure, no reason, and never say 'recorded'");
  assert.equal(recorded.employeeTitle, "Payroll deduction recorded", "a release and a push from the Deductions screen keep their own words");
  assert.match(recorded.managerMessage, /A payroll deduction has been recorded for Test Rep for November 2026\./);

  const summary = plain(buildDeductionEmailSummary(line, "November 2026"));
  assert.match(summary, /^A deduction of EGP 250\.00 · half a day has been raised on your account for November 2026 and is under review\./);
  assert.match(summary, /charged to your salary only once it is approved for payroll/, "the email says when it would be charged");
  assert.doesNotMatch(summary, /has been recorded|deducted/, "an under-review email never says the money was taken");
  assert.match(plain(buildDeductionEmailSummary({ ...line, stage: undefined }, "November 2026")), /^A payroll deduction of EGP 250\.00 · half a day deducted has been recorded/, "the recorded email is unchanged");
  assert.match(
    plain(buildDeductionManagerCopySummary(line, "November 2026", "Test Rep")),
    /^A deduction of EGP 250\.00 · half a day has been raised for Test Rep, a Medical Representative on your team, for November 2026 and is under review\. It is charged only once it is approved for payroll\./,
  );

  const metrics = buildDeductionEmailMetrics(line, "November 2026").map((metric) => ({ ...metric, value: plain(metric.value) }));
  assert.deepEqual(
    metrics,
    [
      { label: "Employee", value: "Test Rep Full Name" },
      { label: "Month", value: "November 2026" },
      { label: "Reason", value: "Other deduction" },
      { label: "Comment from HR", value: COMMENT },
      { label: "Status", value: "Under review — charged only once approved for payroll" },
      { label: "Days under review", value: "half a day" },
      { label: "Amount under review", value: "EGP 250.00" },
      { label: "Day concerned", value: "Saturday, 7 November 2026" },
    ],
    "the email rows name the comment, the size and the day, and none of them says 'deducted' or 'charged'",
  );

  // ── End to end through the real notifier, every sender faked: who is told, on which channel.
  const org = buildOrgIndex([
    seat({ seatId: "CEO", tier: "CEO", path: ["CEO"], occupantHrId: "B-2" }),
    seat({ seatId: "NSM1", tier: "NSM", parentSeatId: "CEO", path: ["CEO", "NSM1"], occupantHrId: "A-12" }),
    seat({ seatId: "RSM1", tier: "RSM", parentSeatId: "NSM1", path: ["CEO", "NSM1", "RSM1"], occupantHrId: "PD-0001" }),
    seat({ seatId: "DM1", tier: "DM", parentSeatId: "RSM1", path: ["CEO", "NSM1", "RSM1", "DM1"], occupantHrId: "PD-0012" }),
    seat({ seatId: "REP1", tier: "REP", parentSeatId: "DM1", path: ["CEO", "NSM1", "RSM1", "DM1", "REP1"], occupantHrId: "PD-0100" }),
  ]);
  type Sent = {
    recipientHrId?: string | null;
    channels?: readonly string[];
    eventType?: string;
    title?: string;
    message?: string;
    email?: { subject?: string; summary?: string; title?: string; metrics?: { label: string; value: string }[] };
    metadata?: Record<string, unknown>;
  };
  const sends: Sent[] = [];
  const ccSends: { input: Sent; recipients: string[] }[] = [];
  const result = await notifyDeductionPushed({
    actorHrId: "B-10",
    line,
    loadDirectManagerHrId: async () => "PD-0012",
    loadOrg: async () => org,
    loadShownName: async () => "Test Rep",
    send: (async (input: Sent) => {
      sends.push(input);
      return { deliveries: [{ status: "sent" }] };
    }) as never,
    sendToRecipients: (async (input: Sent, recipients: string[]) => {
      ccSends.push({ input, recipients });
      return [];
    }) as never,
  });
  assert.equal(result.status, "sent");

  const own = sends.find((sent) => sent.eventType === "deduction_pushed");
  assert.ok(own, "the employee is told");
  assert.equal(own.recipientHrId, "PD-0100");
  assert.deepEqual(own.channels, ["in_app", "email", "telegram"], "in the app, by email and on Telegram — the same three as a release");
  assert.equal(own.title, "Deduction under review");
  assert.doesNotMatch(String(own.message), /250|Thursdays|recorded/, "the employee's bell and lock screen carry no figure and no comment");
  assert.equal(own.email?.subject, "Deduction under review — November 2026");
  assert.equal(own.email?.title, "Deduction under review");
  assert.match(plain(String(own.email?.summary)), /EGP 250\.00 · half a day has been raised on your account/);
  assert.ok((own.email?.metrics ?? []).some((metric) => metric.label === "Comment from HR" && metric.value === COMMENT), "his email carries the comment");
  assert.equal(own.metadata?.idempotencyKey, "deduction-pushed:day-review:cand-1", "one notice per pushed day, however often the task runs");

  assert.equal(ccSends.length, 1, "the manager chain gets one heads-up");
  assert.deepEqual(ccSends[0].recipients, [personKey("PD-0012"), personKey("PD-0001"), personKey("A-12")], "District Manager, Regional Manager, National Sales Manager — never the CEO");
  assert.deepEqual(ccSends[0].input.channels, ["in_app", "telegram"], "the managers are never emailed");
  assert.equal(ccSends[0].input.title, "Deduction under review for a team member");
  assert.equal(ccSends[0].input.message, "A deduction has been raised for Test Rep for November 2026 and is under review.");
  assert.equal(ccSends[0].input.metadata?.idempotencyKey, "deduction-pushed-cc:day-review:cand-1");

  const copies = sends.filter((sent) => sent.eventType === "deduction_pushed_manager_copy");
  assert.equal(copies.length, 1, "the one named email copy (Hafez Shehata, for a rep under him) still goes");
  assert.equal(copies[0].recipientHrId, personKey("PD-0001"));
  assert.deepEqual(copies[0].channels, ["email"]);
  assert.equal(copies[0].email?.subject, "Deduction under review — Test Rep — November 2026");
  assert.equal(sends.length, 2, "nobody else is sent anything");
}

function wiringTests(): void {
  const service = readFileSync(new URL("../src/lib/daily-deductions/day-review-service.ts", import.meta.url), "utf8");
  assert.match(
    service,
    /insertCandidateDrafts\([\s\S]*buildDayReviewNoticeLine\(\{\s*written: written \? \{ id: written\.id, estimatedAmount: written\.estimatedAmount \?\? null \} : null,[\s\S]*afterResponse\("day_review_notice:pushed", \(\) =>\s*notifyDeductionPushed\(\{ actorHrId: input\.access\.hrId \?\? null, line: noticeLine \}\),\s*\);/,
    "the push tells the employee and the managers once the row is written, from the row read back, after the reply (owner, 2026-12-08)",
  );
  assert.doesNotMatch(
    service,
    /buildDayReviewNoticeLine\(\{[^}]*draft\.estimatedAmount/,
    "the notice never states the draft's figure — only the stored row's",
  );
  assert.match(service, /assertDailyDeductionsPublishActor\(input\.access\);[\s\S]*assertDailyDeductionsPublishActor\(input\.access\);/, "both the read and the push are Super Admin only");
  assert.doesNotMatch(service, /autoDecideStatus/, "a pushed day is born Pending — never auto-approved");
  assert.match(service, /existing\.length > 0[\s\S]*throw new Error/, "a day already charged is refused before anything is written");
  assert.match(service, /ledgerClaimMonthKeys\(/, "existing charges are read across the month AND the next payroll month");
  assert.match(
    service,
    /released\.length > 0\) \{\s*throw new Error\(\s*"Conflict:[\s\S]*insertCandidateDrafts\(/,
    "a day already released on the Daily Deductions page is refused before anything is written",
  );
  assert.match(
    service,
    /getActiveDailyPublication\(\)[\s\S]*\.from\("daily_deductions_lines"\)[\s\S]*\.eq\("publication_id", publication\.id\)[\s\S]*\.filter\("dates", "cs", JSON\.stringify\(\[date\]\)\)/,
    "the released read looks at the active snapshot's lines that carry the chosen day",
  );
  assert.match(service, /releasedUnreadable: released === null/, "a failed released read is said, never shown as nothing released");

  const panel = readFileSync(new URL("../src/components/admin/daily-deductions-day-review.tsx", import.meta.url), "utf8");
  assert.match(
    panel,
    /record\.releasedOnDay\.length > 0 \|\| record\.releasedUnreadable/,
    "the panel keeps the push off while the day is released, or while that cannot be read",
  );

  assert.match(
    panel,
    /is being told now, in the app, on Telegram\s+and by email with your comment, and their managers get a heads-up/,
    "the screen says who is told when the push lands",
  );

  const page = readFileSync(new URL("../app/(admin)/admin/daily-deductions/page.tsx", import.meta.url), "utf8");
  assert.match(page, /access\.role === "Super Admin" \? <DailyDeductionsDayReview/, "the panel is mounted for the Super Admin alone");
}

function removalTests(): void {
  const open = { decisionStatus: "Pending", lockedAt: null, hasActivePushedLine: false };
  assert.equal(dayReviewRemovalRefusal(open), null, "a pushed day still Pending can be taken back");
  assert.equal(dayReviewRemovalRefusal({ ...open, decisionStatus: null }), null, "and one with no decision on record at all");
  assert.equal(
    dayReviewRemovalRefusal({ ...open, decisionStatus: "Do Not Take Action" }),
    null,
    "a day he cleared can be taken back — clearing stops the charge and leaves the row on the employee's page",
  );
  assert.match(
    dayReviewRemovalRefusal({ ...open, decisionStatus: "Approved for Payroll" }) ?? "",
    /Approved for Payroll\. Change that decision on the Deductions screen first/,
    "a day payroll is charging is never pulled out from under it",
  );
  assert.match(
    dayReviewRemovalRefusal({ ...open, hasActivePushedLine: true }) ?? "",
    /already pushed to the employee from the Deductions screen/,
    "a day the employee was told is recorded is withdrawn there first",
  );
  assert.match(
    dayReviewRemovalRefusal({ ...open, lockedAt: "2026-12-01T10:00:00Z" }) ?? "",
    /locked in a payroll month that is already published/,
    "a day in a published month is never removed",
  );

  const service = readFileSync(new URL("../src/lib/daily-deductions/day-review-service.ts", import.meta.url), "utf8");
  const at = service.indexOf("export async function removeDayReviewDeduction(");
  assert.ok(at > 0, "the removal is found");
  const removal = service.slice(at);
  const guard = removal.indexOf("assertDailyDeductionsPublishActor(input.access)");
  const judged = removal.indexOf("dayReviewRemovalRefusal({");
  const retired = removal.indexOf("await supersedeCandidate({");
  const refusedAt = removal.indexOf("if (refusal) throw new Error(");
  assert.ok(guard > 0 && guard < removal.indexOf("await loadEmployee("), "the Super Admin alone, checked before anything is read");
  assert.ok(judged > 0 && judged < retired, "the rule is asked about every row before any is retired");
  assert.ok(refusedAt > judged && refusedAt < retired, "and what it refuses stops the run before any row is retired");
  assert.match(removal, /candidate\.sourceSystem === DAY_REVIEW_SOURCE_SYSTEM && candidate\.sourceRecordId === sourceRecordId/, "only this person's hand-pushed row of that day — never another deduction of theirs");
  assert.match(removal, /\.eq\("line_status", "active"\)/, "the pushed lines it reads are the active ones");
  assert.match(removal, /could not be read, so nothing was removed/, "an unreadable pushed-lines list removes nothing");
  assert.doesNotMatch(removal, /\.delete\(/, "the row is retired, never deleted");
  assert.doesNotMatch(removal, /notifyDeduction|afterResponse/, "a removal tells nobody");
}

export async function runDailyDeductionsDayReviewTests(): Promise<void> {
  refusalTests();
  removalTests();
  chargesOnDayTests();
  priceTests();
  draftTests();
  emailTests();
  await noticeTests();
  wiringTests();
}
