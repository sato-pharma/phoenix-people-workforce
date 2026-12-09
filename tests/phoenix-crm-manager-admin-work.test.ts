import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

import {
  adminWorkDayName,
  adminWorkLimitsBind,
  adminWorkParagraphError,
  DM_ADMIN_WORK_DAYS_PER_MONTH_MAX,
  DM_ADMIN_WORK_DAYS_PER_WEEK_MAX,
  DM_ADMIN_WORK_PARAGRAPH_MIN,
  dmAdminWorkCapError,
  dmAdminWorkSendError,
  isAdminWorkHalf,
  isPlaceholderParagraph,
  managerPlanWriterOf,
  type ManagerSlotKind,
} from "../src/lib/phoenix-crm/manager-plan-rules.ts";
import { buildOrgIndex, type OrgSeat } from "../src/lib/phoenix-crm/scope.ts";

/**
 * A district manager's admin work days (owner, 2026-12-09): "The District Manager can maximum put in the weekly plan
 * 1 admin work day and in the month maximum 2 admin work days" and "must put in a paragraph to tell exactly in
 * details what he will do in the admin day he is planning". Enforced at the half-day save and again at the send.
 */

const PARAGRAPH =
  "Prepare the November closing review for the district, update every rep's target sheet, meet the two new reps in the office to go through their lists, and write the coaching notes from last week's double visits.";
const ARABIC =
  "مراجعة تقارير الزيارات الأسبوعية لكل مندوب في المنطقة، وتحديث خطة الشهر القادم، والاجتماع مع المندوبين الجدد في المكتب لشرح قوائم الأطباء، وكتابة ملاحظات التدريب من زيارات الأسبوع الماضي المزدوجة، ومتابعة الطلبات المعلقة.";

function half(date: string, overrides: { kind?: ManagerSlotKind | null; activityType?: string | null; note?: string | null } = {}) {
  return { date, kind: "admin" as ManagerSlotKind | null, activityType: "admin_work" as string | null, note: PARAGRAPH as string | null, ...overrides };
}

function seat(overrides: Partial<OrgSeat> & Pick<OrgSeat, "seatId" | "tier" | "path">): OrgSeat {
  return {
    parentSeatId: overrides.path.length > 1 ? overrides.path[overrides.path.length - 2] : null,
    occupantHrId: null,
    lineCode: "anti_infective",
    lineName: "Anti Infective",
    areaName: null,
    regionName: null,
    seatLabel: null,
    ...overrides,
  };
}

function source(path: string): string {
  return stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
}

export async function runPhoenixCrmManagerAdminWorkTests(): Promise<void> {
  // 1. The numbers are the owner's.
  assert.equal(DM_ADMIN_WORK_DAYS_PER_WEEK_MAX, 1);
  assert.equal(DM_ADMIN_WORK_DAYS_PER_MONTH_MAX, 2);
  assert.equal(DM_ADMIN_WORK_PARAGRAPH_MIN, 150);

  // 2. Only Admin with the Admin work activity counts.
  assert.equal(isAdminWorkHalf({ kind: "admin", activityType: "admin_work" }), true);
  assert.equal(isAdminWorkHalf({ kind: "admin", activityType: "training" }), false);
  assert.equal(isAdminWorkHalf({ kind: "single_visit", activityType: null }), false);

  // 3. The paragraph: missing, short and placeholder refused; a real one in English or Arabic accepted.
  assert.match(adminWorkParagraphError(null) ?? "", /Write a paragraph/);
  assert.match(adminWorkParagraphError("   ") ?? "", /Write a paragraph/);
  assert.match(adminWorkParagraphError("Office work and reports.") ?? "", /at least 150 characters/);
  assert.match(adminWorkParagraphError("a".repeat(200)) ?? "", /not repeated letters or words/);
  assert.match(adminWorkParagraphError(Array(40).fill("admin").join(" ")) ?? "", /not repeated letters or words/);
  assert.match(adminWorkParagraphError(". . . . ".repeat(30)) ?? "", /not repeated letters or words/);
  assert.equal(isPlaceholderParagraph(PARAGRAPH), false);
  assert.equal(adminWorkParagraphError(PARAGRAPH), null);
  assert.equal(adminWorkParagraphError(ARABIC), null);
  // Whitespace is collapsed before it is measured: padding cannot reach the minimum.
  assert.match(adminWorkParagraphError(`Reports${" ".repeat(300)}and meetings`) ?? "", /at least 150 characters/);

  // 4. The weekday and full date a refusal names.
  assert.equal(adminWorkDayName("2026-12-12"), "Saturday 12 December 2026");

  // 5. A second admin work day in a week is refused and names the day already used.
  const week = "2026-12-12";
  const second = dmAdminWorkCapError({ date: "2026-12-14", weekStart: week, held: [{ date: "2026-12-13", weekStart: week }] });
  assert.equal(second, "A district manager plans one admin work day a week at most, and this week already holds Sunday 13 December 2026.");
  // The other half of the same date is the same day, never a second one.
  assert.equal(dmAdminWorkCapError({ date: "2026-12-13", weekStart: week, held: [{ date: "2026-12-13", weekStart: week }] }), null);
  assert.equal(dmAdminWorkCapError({ date: "2026-12-13", weekStart: week, held: [] }), null);

  // 6. A third in the calendar month is refused and names both.
  const third = dmAdminWorkCapError({
    date: "2026-12-21",
    weekStart: "2026-12-19",
    held: [
      { date: "2026-12-01", weekStart: "2026-11-28" },
      { date: "2026-12-13", weekStart: week },
    ],
  });
  assert.equal(
    third,
    "A district manager plans two admin work days a month at most, and December 2026 already holds Tuesday 1 December 2026 and Sunday 13 December 2026.",
  );

  // 7. A week straddling two months counts each day in its own month: Saturday 28 November's week reaches 2 December.
  const straddle = [
    { date: "2026-11-03", weekStart: "2026-10-31" },
    { date: "2026-11-10", weekStart: "2026-11-07" },
  ];
  assert.equal(dmAdminWorkCapError({ date: "2026-12-02", weekStart: "2026-11-28", held: straddle }), null, "December has none yet");
  assert.match(dmAdminWorkCapError({ date: "2026-11-30", weekStart: "2026-11-28", held: straddle }) ?? "", /November 2026 already holds/);

  // 8. Who: the district manager kind binds — an acting district manager on a rep title included — nobody else.
  const CEO = seat({ seatId: "SEAT-CEO", tier: "CEO", path: ["SEAT-CEO"], occupantHrId: "B-2", lineCode: null, lineName: null });
  const NSM = seat({ seatId: "SEAT-AIF-NSM", tier: "NSM", path: ["SEAT-CEO", "SEAT-AIF-NSM"], occupantHrId: "B-900" });
  const DM = seat({ seatId: "SEAT-AIF-DM-D1", tier: "DM", path: [...NSM.path, "SEAT-AIF-DM-D1"], occupantHrId: "B-12" });
  const ADM = seat({ seatId: "SEAT-AIF-ADM-UE-1", tier: "ACTING_DM", path: [...NSM.path, "SEAT-AIF-ADM-UE-1"], occupantHrId: "B-1" });
  const UE1 = seat({ seatId: "SEAT-AIF-REP-UE1", tier: "REP", path: [...ADM.path, "SEAT-AIF-REP-UE1"], occupantHrId: "B-1", areaName: "Minia 1" });
  const org = buildOrgIndex([CEO, NSM, DM, ADM, UE1]);
  const kindOf = (hrId: string, productManager = false) => managerPlanWriterOf(org, hrId, { productManager })?.kind ?? null;
  assert.equal(kindOf("B-12"), "dm");
  assert.equal(kindOf("B-1"), "dm", "the acting district manager plans as one");
  assert.equal(kindOf("B-900"), "nsm");
  assert.equal(adminWorkLimitsBind("dm"), true);
  for (const other of ["rsm", "nsm", "pm", "tm"] as const) assert.equal(adminWorkLimitsBind(other), false, `${other} is not capped`);

  // 9. The send re-check: the paragraph, the week cap and the month cap, against his other weeks.
  assert.equal(dmAdminWorkSendError({ weekStart: week, halves: [half("2026-12-13"), half("2026-12-13")], otherWeeks: [] }), null);
  assert.match(dmAdminWorkSendError({ weekStart: week, halves: [half("2026-12-13", { note: "Reports." })], otherWeeks: [] }) ?? "", /for Sunday 13 December 2026/);
  assert.match(
    dmAdminWorkSendError({ weekStart: week, halves: [half("2026-12-13"), half("2026-12-15")], otherWeeks: [] }) ?? "",
    /this week holds Sunday 13 December 2026 and Tuesday 15 December 2026/,
  );
  const twoBefore = [
    { date: "2026-12-01", weekStart: "2026-11-28" },
    { date: "2026-12-06", weekStart: "2026-12-05" },
  ];
  assert.match(dmAdminWorkSendError({ weekStart: week, halves: [half("2026-12-13")], otherWeeks: twoBefore }) ?? "", /December 2026 already holds/);
  // Other half-days and other activities are not read.
  assert.equal(
    dmAdminWorkSendError({ weekStart: week, halves: [half("2026-12-13", { activityType: "training", note: null }), half("2026-12-14", { kind: "single_visit", activityType: null, note: null })], otherWeeks: twoBefore }),
    null,
  );

  // 10. The server asks the rules at the save AND at the send, and counts every week whatever its state.
  const cap = source("src/lib/phoenix-crm/server/manager-admin-work-cap.ts");
  assert.ok(cap.includes("adminWorkLimitsBind(input.plannerKind)"), "the cap binds the district manager kind only");
  assert.ok(!/\.eq\("status"|\.in\("status"|\.neq\("status"/.test(cap), "every week counts: draft, sent, approved or returned");
  assert.ok(cap.includes(".eq(\"is_test\", input.isTest)"), "the test world never counts against the real one");
  const plans = source("src/lib/phoenix-crm/server/manager-plans.ts");
  const save = plans.slice(plans.indexOf("export async function saveManagerPlanSlot"), plans.indexOf("phoenix_crm_save_manager_plan_slot"));
  assert.ok(save.includes("await assertAdminWorkHalfFits("), "the half-day save asks the admin work rules before it writes");
  const submit = plans.slice(plans.indexOf("if (action === \"submit\")"), plans.indexOf("phoenix_crm_manager_plan_transition"));
  assert.ok(submit.includes("await assertAdminWorkWeekSends("), "the send asks them again before it moves the week");

  // 11. The paragraph shows in full, wrapped, on the reviewer's screen.
  const review = source("src/components/approvals-hub/manager-plan-request-detail.tsx");
  assert.ok(/slot\.kind === "admin" && slot\.note \? <p className="[^"]*whitespace-pre-line break-words[^"]*"/.test(review));
  assert.ok(!/line-clamp|truncate/.test(review), "never cut");
}
