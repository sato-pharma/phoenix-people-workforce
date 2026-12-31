import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { AccessContext } from "@/lib/auth/permissions";
import { resolveEmployeePortalNavVisibility } from "@/lib/employee-portal/navigation";
import {
  COMMENT_FIND_MOVES,
  commentAsReportText,
  commentFindMoveRefusal,
  type CommentFindStatus,
} from "@/lib/report-it/comment-find-status";
import { changeCommentFindStatus, decidedCommentFindsForPage, listCommentFinds, listDecidedCommentFinds, runCommentSafetyScan, visitWords } from "@/lib/report-it/comment-finds";
import { readCommentForSafety, readVisitForSafety } from "@/lib/report-it/comment-side-effects";
import { forgetDeskHoldersForTests, holdsReportItDesk } from "@/lib/report-it/desk-holders";
import { buildCommentFindEmail, commentFindEmailTable, commentFindNotice, deliverCommentFindNotice, type CommentFindNews, type ReportItNoticeDeps } from "@/lib/report-it/notify";

import { POST as submitRoute } from "../app/api/report-it/submit/route.ts";
import { stripSqlComments } from "./support/comment-strip.ts";
import { DEV_AUTH_ENV, devAuthRequest, RATE_LIMIT_ALLOWS, rpcCalls, withPostgrestStandIn, writesTo, writtenRow, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * SIDE EFFECTS WRITTEN IN VISIT COMMENTS REACH THE REPORT IT DESK (31 Dec 2026).
 *
 * Plain rules find the sentence, a person decides. A symptom alone is never a find, because most comments name what
 * a medicine treats. Every comment below is made up in the field's own style; no real one is copied here.
 */

const MIGRATION = "supabase/migrations/20261231044213_report_it_comment_finds.sql";

const SIDE_EFFECTS = [
  // Something causes it.
  "الدكتور قالي ان الدواء بيعمل صداع نصفي مع المرضى",
  "قالت ان المادة بتسبب نعاس شديد",
  "بيعمل راش عند السيدات",
  "the doctor said it causes dizziness in old patients",
  "ذكر انه بيعمل rupture in the tendon",
  // Somebody complained of it, or got it.
  "فيه شكوى من المغص مع اللبن العادي",
  "شكاوى جاتلي من الأمهات زي الإمساك والترجيع",
  "شاف مشكلة في موضوع الترجيع مع الطفل",
  "العيان جاله إسهال من أول يوم",
  "المريض بيدوخ عليه",
  // It was stopped for it.
  "وقف العلاج عشان الحموضة",
  // The words "side effect" themselves, in the field's spellings.
  "مش بيكتبه لكل الناس علشان السايد افيكتس",
  "قالي ان فيه سايد ايفكت مع البيشنت",
  "قالت إن في أعراض جانبية بتحصل",
  "patients reported side effects",
  // A pain counts in the place a medicine is blamed for.
  "بيعمل ألم في المعدة",
  // The verb is the effect itself: it raises the pressure, makes sleepy, keeps awake, harms an organ.
  "الدكتور قال ان الشراب بيعلى الضغط",
  "التركيز العالي بيرفع ضغط العيان",
  "المادة دي بتنيم المريض",
  "بيسهره طول الليل",
  "قالت انه بيتعب المعدة",
  "بيعمل تقلصات شديدة",
];

const NOTHING = [
  // What the medicine is FOR.
  "كونفيبان كخيار مناسب للصداع النصفي والتشنجات",
  "بيكتبه في حالات الدوخة والدوار",
  "عملت زيارة وناقشنا المنتج لعلاج الإمساك",
  "أي مشاكل الدوخة بيكتبله الدواء ده",
  "حالاته دلوقتي حساسية شديدة",
  "الدواء بيعمل نتيجة كويسة لحالات الصداع",
  // Denied.
  "أكدت ان الدواء مش بيعمل صداع",
  "قال اللبن ميعملش مغص خالص",
  "كان بيشتكي زمان بس الجديد ميعملش مغص",
  "محدش اشتكى من صداع",
  "ملوش أعراض جانبية",
  "no side effects with it",
  // Asked about, feared or only possible.
  "سأل عن الأعراض الجانبية",
  "كان سؤال الدكتور عن أي أعراض جانبية",
  "خايف من السايد ايفكت",
  "تخوفها من الآثار الجانبية المحتملة",
  // Ordinary words that hold a symptom's letters: "became", "a difference", "will go back to writing it".
  "الناس بتشتكي زي الأول وبقي متوفر",
  "الدعم اللي بيعمله فارق معانا",
  "اشتكى من التوفير وهيرجع يكتبه تاني",
  "تعبان النهاردة",
  // The same verbs asked about, denied, only possible, or about something else: "by name", a pressure on pharmacies.
  "هو الدواء ده بيعلى الضغط؟",
  "سأل اذا كان بينيم او لا",
  "قالي مش بيتعب المعدة خالص",
  "مفيش علاقة بين الدواء وما هو بيزود الضغط",
  "ممكن يسهر العيان فناخده بدري",
  "بيكتبه باي نيم",
  "النقص بيزود الضغط على الصيدليات",
  "بيكتب دواء ضغط",
  // Blame does not cross a full stop.
  "اشتكى من السعر. وبيكتبه للصداع",
  "",
];

const TASTE = [
  "الدكتور قالي طعمه وحش",
  "الناس اشتكت من الطعم",
  "طعمه مش حلو مع الأطفال",
  "المريض رافض طعمه",
  "Guamusin still has a bad taste, the taste is bad",
];

const TASTE_FINE = [
  "طعمه كويس جدا والأطفال حبته",
  "محدش اشتكى من الطعم",
  "الناس مبقتش تشتكي من طعمه زي الأول",
  "قولتله اننا حلينا مشكلة الطعم",
  "عاوز سامبل يجرب الطعم الجديد",
  "سألته لو في أي شكوى من الطعم",
];

function access(overrides: Partial<AccessContext> = {}): AccessContext {
  return { hrId: "QA-77", role: "Medical Rep", scope: "self", source: "session", ...overrides } as unknown as AccessContext;
}

const VISIT = "11111111-1111-4111-8111-111111111111";
const QUIET_VISIT = "22222222-2222-4222-8222-222222222222";
const LATE_VISIT = "33333333-3333-4333-8333-333333333333";
const CUSTOMER = "44444444-4444-4444-8444-444444444444";
const FIND = "55555555-5555-4555-8555-555555555555";
const MARKED_VISIT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const MANAGER_VISIT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MANAGER_CUSTOMER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const NOW = new Date("2026-12-31T08:00:00Z");

function visit(id: string, words: Row): Row {
  return {
    comment: null, customer_id: CUSTOMER, detail_comment: null, detail_edited_at: null, id, imported_from_ireports360_at: null, is_test: false, line_code: "LX",
    objection: null, objection_note: null, products: ["Product A"], rep_hr_id: "QA-1", seat_id: "SEAT-1", visit_date: "2026-12-30", ...words,
  };
}

/** A visit a manager recorded alone: another table, a customer of his own, and the area written on the visit. */
function managerVisit(id: string, words: Row): Row {
  return {
    area_name: "Area Nine", comment: null, customer_id: null, detail_comment: null, detail_edited_at: null, id, is_test: false, line_code: "LX",
    manager_customer_id: MANAGER_CUSTOMER, manager_hr_id: "QA-2", manager_seat_id: "SEAT-9", products: [], visit_date: "2026-12-30", ...words,
  };
}

function scanScene(): StandIn {
  return {
    rpc: { phx_report_it_save_comment_finds: (args) => (args.p_rows as unknown[]).length },
    tables: {
      phoenix_crm_customers: [{ id: CUSTOMER, name: "Customer One" }],
      phoenix_crm_manager_customers: [{ id: MANAGER_CUSTOMER, name: "Customer Nine" }],
      phoenix_crm_manager_visits: [
        managerVisit(MANAGER_VISIT, { comment: "الدواء بيعمل صداع" }),
        managerVisit("dddddddd-dddd-4ddd-8ddd-dddddddddddd", { comment: "زيارة كويسة" }),
        managerVisit("eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", { comment: "الدواء بيعمل صداع", is_test: true }),
      ],
      phoenix_crm_visits: [
        visit(VISIT, { comment: "الدواء بيعمل صداع" }),
        visit(QUIET_VISIT, { comment: "بيكتبه في حالات الصداع", objection: "price" }),
        // No rule finds a thing in its words: the rep picked "Side effects or safety" from the list.
        visit(MARKED_VISIT, { comment: "زيارة كويسة", objection: "safety" }),
        // Made long ago, and written up yesterday: only its second box says it.
        visit(LATE_VISIT, { comment: "زيارة كويسة", detail_comment: "المريض بيدوخ عليه", detail_edited_at: "2026-12-30T10:00:00Z", visit_date: "2026-11-01" }),
        visit("66666666-6666-4666-8666-666666666666", { comment: "الدواء بيعمل صداع", is_test: true }),
        visit("99999999-9999-4999-8999-999999999999", { comment: "الدواء بيعمل صداع", imported_from_ireports360_at: "2026-11-06T10:00:00Z" }),
      ],
      report_it_comment_finds: [
        { id: FIND, kind: "side_effect", quote: "words", seat_id: null, status: "new", told_at: null, updated_at: "2026-12-31T07:00:00Z", visit_date: "2026-12-30" },
        { id: "77777777-7777-4777-8777-777777777777", kind: "taste", status: "new", told_at: null },
        { id: "88888888-8888-4888-8888-888888888888", kind: "side_effect", status: "new", told_at: "2026-12-30T08:00:00Z" },
      ],
    },
  };
}

function deskScene(): StandIn {
  const row = { customer_name: "Customer One", decided_by_hr_id: null, line_code: "LX", products: ["Product A"], quote: "words", seat_id: null, visit_date: "2026-12-30" };
  return {
    rpc: { phx_report_it_set_find_status: () => true },
    tables: {
      employees: [],
      report_it_audit_logs: [],
      report_it_comment_finds: [
        { ...row, id: FIND, kind: "side_effect", status: "new" },
        { ...row, id: "77777777-7777-4777-8777-777777777777", kind: "side_effect", status: "done" },
        { ...row, id: "88888888-8888-4888-8888-888888888888", kind: "taste", status: "new" },
      ],
      report_it_dashboard_access: [{ hr_id: "qa-9" }],
    },
  };
}

function testTheWords() {
  for (const comment of SIDE_EFFECTS) {
    assert.equal(readCommentForSafety(comment)?.kind, "side_effect", `a side effect was missed: ${comment}`);
  }
  for (const comment of NOTHING) assert.equal(readCommentForSafety(comment), null, `not a side effect, but found: ${comment}`);
  for (const comment of TASTE) assert.equal(readCommentForSafety(comment)?.kind, "taste", `a taste complaint was missed: ${comment}`);
  for (const comment of TASTE_FINE) assert.equal(readCommentForSafety(comment), null, `not a complaint, but found: ${comment}`);

  // A comment that says both is a side effect: that is the one somebody must act on.
  assert.equal(readCommentForSafety("طعمه وحش وبيعمل ترجيع")?.kind, "side_effect");
  // The quote is the rep's own words, untouched, and two far apart are both kept.
  const filler = Array.from({ length: 60 }, (_, index) => `كلمة${index}`).join(" ");
  const both = readCommentForSafety(`الأول بيعمل صداعٌ، ${filler} والتاني بيعمل راش`);
  assert.equal(both?.quote.split("\n").length, 2, "both sentences are kept");
  assert.ok(both?.quote.startsWith("الأول بيعمل صداعٌ،"), "the words are shown exactly as they were typed");
  assert.ok(both?.quote.endsWith("والتاني بيعمل راش"));
  // The rep's own pick from the list. His sentence is shown when a rule found one; a taste complaint never hides the pick.
  assert.equal(readVisitForSafety("زيارة كويسة", "price"), null);
  assert.equal(readVisitForSafety("الدواء بيعمل صداع", "safety")?.quote, "الدواء بيعمل صداع");
  assert.equal(readVisitForSafety("طعمه وحش", "safety")?.kind, "side_effect");
  assert.equal(readVisitForSafety("زيارة كويسة\nسألت عن المخاطر", "safety", "سألت عن المخاطر")?.quote, "Objection picked on the visit: Side effects or safety\nسألت عن المخاطر", "what was said about it is shown without the rest");
  assert.equal(readVisitForSafety("", "safety")?.quote, "Objection picked on the visit: Side effects or safety");
  assert.equal(readVisitForSafety(`${filler}\nتاني`, "safety")?.quote.split("\n").at(1)?.split(" ").length, 45, "a long comment is cut at a word");
  // Two boxes are two thoughts: a complaint in one never blames a symptom named in the other.
  assert.equal(readCommentForSafety(visitWords({ comment: "اشتكى من السعر", detail_comment: "صداع", objection_note: null })), null);
}

async function testTheScan() {
  const seen = await withPostgrestStandIn(scanScene(), async (requests) => {
    const told: CommentFindNews[][] = [];
    const scan = await runCommentSafetyScan({ now: NOW, tell: async (finds) => { told.push(finds); return true; } });
    assert.deepEqual(scan, { found: 4, read: 6, stored: 4, told: 1 }, "a visit made long ago and written up yesterday is read too; a test visit and one copied from the old system are not");
    assert.deepEqual(told, [[{ areaName: null, lineName: null, quote: "words", version: `${FIND}@2026-12-31T07:00:00Z`, visitDate: "2026-12-30" }]], "told once, about the side effects nobody was told of — never a taste, never one already told");

    const rows = (rpcCalls(requests, "phx_report_it_save_comment_finds")[0].body as { p_rows: Row[] }).p_rows;
    assert.deepEqual(rows.flatMap((row) => row.visit_id ?? []).sort(), [VISIT, LATE_VISIT, MARKED_VISIT]);
    assert.equal(rows.find((row) => row.visit_id === VISIT)?.customer_name, "Customer One");
    assert.deepEqual(rows.find((row) => row.visit_id === MARKED_VISIT)?.quote, "Objection picked on the visit: Side effects or safety\nزيارة كويسة");
    const { quote, ...managers } = (rows.find((row) => row.manager_visit_id) ?? {}) as Row;
    assert.deepEqual(managers, { area_name: "Area Nine", customer_name: "Customer Nine", kind: "side_effect", line_code: "LX", manager_visit_id: MANAGER_VISIT, products: [], seat_id: "SEAT-9", visit_date: "2026-12-30" }, "a manager's own visit is read too, and names its own table");
    assert.equal(quote, "الدواء بيعمل صداع");
    assert.doesNotMatch(JSON.stringify(rows), /QA-[12]/u, "whoever wrote it is never stored with it");
  });
  const visitReads = seen.filter((entry) => entry.table === "phoenix_crm_visits" || entry.table === "phoenix_crm_manager_visits");
  assert.equal(visitReads.length, 4);
  for (const read of visitReads) assert.doesNotMatch(read.params.get("select") ?? "", /hr_id/u, "the scan never even reads who made the visit");
  const marked = writesTo(seen, "report_it_comment_finds");
  assert.equal(marked.length, 1);
  assert.deepEqual(marked[0].body, { told_at: NOW.toISOString() });

  // Nobody could be told: it is not marked, so the next hour tries again.
  const untold = await withPostgrestStandIn(scanScene(), async () => {
    assert.equal((await runCommentSafetyScan({ now: NOW, tell: async () => false })).told, 0);
  });
  assert.equal(writesTo(untold, "report_it_comment_finds").length, 0);
}

async function testTheDesk() {
  // Somebody who does not read every report is refused before the comments are touched.
  const refused = await withPostgrestStandIn(deskScene(), async () => {
    await assert.rejects(() => listCommentFinds(access()), /^Error: Forbidden:/u);
    await assert.rejects(() => changeCommentFindStatus(access(), { findId: FIND, from: "new", to: "following_up" }), /^Error: Forbidden:/u);
  });
  assert.ok(!refused.some((entry) => entry.table === "report_it_comment_finds" || entry.kind === "rpc" && entry.rpc?.startsWith("phx_report_it")));

  const owner = access({ hrId: "QA-9" });
  const shown = await withPostgrestStandIn(deskScene(), async () => {
    const view = await listCommentFinds(owner, NOW);
    assert.deepEqual(view.open.map((item) => item.id), [FIND], "a decided comment leaves the desk");
    assert.equal(view.openTotal, 1);
    assert.equal(view.taste.length, 1);
  });
  const log = writesTo(shown, "report_it_audit_logs");
  assert.equal(log.length, 1, "the read is logged");
  assert.equal((log[0].body as Row).action, "comments_listed");

  // No log, no list.
  await withPostgrestStandIn(
    { ...deskScene(), failWrites: { report_it_audit_logs: { body: { message: "down" }, status: 500 } } },
    async () => { await assert.rejects(() => listCommentFinds(owner, NOW), /Unavailable:/u); },
  );

  const decided = await withPostgrestStandIn(deskScene(), async () => {
    assert.deepEqual(await changeCommentFindStatus(owner, { findId: FIND, from: "new", to: "not_side_effect" }), { status: "not_side_effect" });
    await assert.rejects(() => changeCommentFindStatus(owner, { findId: FIND, from: "new", to: "done" }), /Validation:/u);
    await assert.rejects(() => changeCommentFindStatus(owner, { findId: "not-an-id", from: "new", to: "following_up" }), /Validation:/u);
  });
  assert.equal(rpcCalls(decided, "phx_report_it_set_find_status").length, 1, "a refused move never reaches the database");

  await withPostgrestStandIn({ ...deskScene(), rpc: { phx_report_it_set_find_status: () => false } }, async () => {
    await assert.rejects(() => changeCommentFindStatus(owner, { findId: FIND, from: "new", to: "following_up" }), /just decided by someone else/u);
  });
}

async function testTheNotice() {
  const sent: Array<{ input: Record<string, unknown>; to: string[] }> = [];
  const emails: Array<Parameters<ReportItNoticeDeps["sendEmail"]>> = [];
  const deps: ReportItNoticeDeps = {
    notifyInApp: async (input, to) => { sent.push({ input: input as unknown as Record<string, unknown>, to }); },
    readOwners: async () => [{ email: "owner@example.com", hrId: "QA-9", name: "Owner" }],
    sendEmail: async (...email) => { emails.push(email); return { skipped: false }; },
  };
  const news = (version: string, visitDate = "2026-12-30"): CommentFindNews => ({ areaName: "Area One", lineName: "Line One", quote: `words of ${version}`, version, visitDate });
  assert.equal(await deliverCommentFindNotice([news(FIND), news(VISIT)], deps), true);
  assert.equal(await deliverCommentFindNotice([news(VISIT), news(FIND)], deps), true);
  assert.deepEqual(sent[0].to, ["QA-9"], "only whoever holds Report It access is told");
  assert.deepEqual(sent[0].input.channels, ["in_app"], "the bell; the email is its own durable send");
  const [message, options] = emails[0];
  const email = message.sender === "phoenix" ? message.input : null;
  assert.deepEqual([emails.length, email?.to, email?.cc, email?.bcc, email?.subject], [2, ["owner@example.com"], undefined, undefined, "2 visit comments to read"], "and one email to the same person, with no copy to anyone");
  assert.equal(options.dedupeKey, emails[1][1].dedupeKey, "the same comments are one email, whatever their order");
  assert.equal(email?.origin?.recipientHrId, "QA-9", "the address is checked against its owner");
  assert.deepEqual(sent[0].input.metadata, sent[1].input.metadata, "the same comments are one notice, whatever their order");
  await deliverCommentFindNotice([news(`${FIND}@2`), news(VISIT)], deps);
  assert.notDeepEqual(sent[0].input.metadata, sent[2].input.metadata, "a comment whose words changed is told again, never taken as already sent");
  assert.notEqual(options.dedupeKey, emails[2][1].dedupeKey);
  assert.ok(!JSON.stringify(sent[0].input).includes(FIND), "the bell carries a count and a link, and nothing that names a comment");
  assert.equal(sent[0].input.actionUrl, "/employee-portals/visit-side-effects", "it opens the page of these comments");
  // The email layout the tests load draws no button, so its address is read from the code that makes it.
  const notify = readFileSync("src/lib/report-it/notify.ts", "utf8");
  assert.ok(notify.includes("buildCommentFindEmail({ finds, pageUrl: absoluteUrl(VISIT_SIDE_EFFECTS_PATH) })") && notify.includes("const action = { href: input.pageUrl,"), "and so does the email's button");
  // The table: newest visit first, a long list cut at 30 with the rest counted, and the day in words.
  const visits = [news("a", "2026-10-04"), news("b", "2026-12-31"), news("c", "2026-12-30"), ...Array.from({ length: 30 }, (_, index) => news(`old-${index}`, "2026-09-01"))];
  const { rows, under } = commentFindEmailTable(visits, NOW);
  assert.deepEqual(rows.slice(0, 3).map(([visit, line, area]) => [visit.text, visit.sub, line.text, area.text]), [["31 Dec 2026", "today", "Line One", "Area One"], ["30 Dec 2026", "yesterday", "Line One", "Area One"], ["04 Oct 2026", "88 days ago", "Line One", "Area One"]]);
  assert.deepEqual([rows.length, under.length, ...under.slice(0, 3)], [30, 30, "words of b", "words of c", "words of a"], "each comment under its own visit");
  const { html, text } = buildCommentFindEmail({ finds: visits, now: NOW, pageUrl: "https://example.test/visit-side-effects" });
  assert.match(html, /<th>Visit<\/th><th>Line<\/th><th>Area<\/th>[\s\S]*31 Dec 2026[\s\S]*Area One[\s\S]*words of b[\s\S]*30 Dec 2026[\s\S]*words of c/u);
  assert.match(text, /33 visit comments may describe a side effect\. Read them on Visit Side Effects and decide\./u);
  assert.match(text, /3 more are on the page\. The customers' names are on the page\./u);
  // No work email, or an email the provider refused (it waits in the outbox): the bell still went, so she was told.
  assert.equal(await deliverCommentFindNotice([news(FIND)], { ...deps, readOwners: async () => [{ email: null, hrId: "QA-9", name: "Owner" }] }), true);
  assert.equal(emails.length, 3);
  assert.equal(await deliverCommentFindNotice([news(FIND)], { ...deps, sendEmail: async () => { throw new Error("Queued for retry: provider down"); } }), true);
  assert.equal(await deliverCommentFindNotice([news(FIND)], { ...deps, readOwners: async () => [] }), false);
  assert.match(commentFindNotice(1).message, /^A visit comment may describe a side effect\. Read it on/u);
  assert.match(commentFindNotice(3).message, /^3 visit comments may describe a side effect\. Read them on/u);
}

/** Visit Side Effects, the page of whoever holds the desk (owner, 31 Dec 2026: "build a page for her for such cases"). */
async function testThePage() {
  const DONE = "77777777-7777-4777-8777-777777777777";
  const CLOSED = "66666666-6666-4666-8666-666666666666";
  const DISMISSED = "99999999-9999-4999-8999-999999999999";
  const row = { customer_name: "Customer One", decided_by_hr_id: "QA-9", kind: "side_effect", line_code: "LX", products: ["Product A"], quote: "words", seat_id: null, visit_date: "2026-12-30" };
  const scene = (): StandIn => ({
    tables: {
      employees: [{ full_name: "Owner", hr_id: "QA-9", name: "Owner" }],
      report_it_audit_logs: [
        // The first move of every comment names no report, and another comment's number is never borrowed.
        { action: "comment_status_changed", created_at: "2026-12-30T07:00:00Z", metadata: { findId: DONE, role: "Manager" } },
        { action: "comment_status_changed", created_at: "2026-12-31T06:00:00Z", metadata: { findId: DONE, reportNumber: "ADR-2026-0001" } },
        { action: "status_changed", created_at: "2026-12-31T06:00:00Z", metadata: { findId: CLOSED, reportNumber: "ADR-2026-0009" } },
      ],
      report_it_comment_finds: [
        { ...row, decided_at: "2026-12-30T07:00:00Z", id: CLOSED, status: "done" },
        { ...row, decided_at: "2026-12-31T06:00:00Z", id: DONE, status: "done" },
        { ...row, decided_at: "2026-12-29T07:00:00Z", id: DISMISSED, status: "not_side_effect" },
        { ...row, area_name: "Area Nine", decided_at: null, id: FIND, status: "new" },
        { ...row, decided_at: "2026-12-31T07:00:00Z", id: VISIT, status: "following_up" },
        { ...row, decided_at: "2026-12-31T07:00:00Z", id: LATE_VISIT, kind: "taste", status: "done" },
      ],
      report_it_dashboard_access: [{ hr_id: "qa-9" }],
    },
  });
  const owner = access({ hrId: "QA-9" });
  const seen = await withPostgrestStandIn(scene(), async () => {
    const open = (await listCommentFinds(owner, NOW)).open.map((item) => [item.id, item.areaName]);
    assert.deepEqual(open.find(([id]) => id === FIND), [FIND, "Area Nine"], "the area written on a manager's visit is the one shown");
  });
  assert.equal(writesTo(seen, "report_it_audit_logs").length, 1);
  const decidedRead = await withPostgrestStandIn(scene(), async () => {
    const view = await listDecidedCommentFinds(owner);
    assert.deepEqual(view.items.map((item) => [item.id, item.status, item.reportNumber]), [[DONE, "done", "ADR-2026-0001"], [CLOSED, "done", null], [DISMISSED, "not_side_effect", null]], "what was decided, newest first, each with its own report and no other");
    assert.deepEqual([view.total, view.items[0].decidedAt, view.items[0].customerName], [3, "2026-12-31T06:00:00Z", "Customer One"]);
  });
  const log = writesTo(decidedRead, "report_it_audit_logs");
  assert.deepEqual([log.length, (log[0].body as Row).action], [1, "comments_listed"], "this read is logged like every other");
  for (const read of decidedRead.filter((entry) => entry.table === "report_it_comment_finds")) assert.doesNotMatch(read.params.get("select") ?? "", /rep_hr_id/u);

  const refused = await withPostgrestStandIn(scene(), async () => {
    await assert.rejects(() => listDecidedCommentFinds(access()), /^Error: Forbidden:/u);
  });
  assert.ok(!refused.some((entry) => entry.table === "report_it_comment_finds"), "nobody else reads one word of it");
  await withPostgrestStandIn({ ...scene(), failWrites: { report_it_audit_logs: { body: { message: "down" }, status: 500 } } }, async () => {
    assert.equal(await decidedCommentFindsForPage(owner), null, "no log, no list: the page says it could not be read");
  });

  // The menu row: the desk's own list, one read in five minutes, and a read that failed is asked again.
  forgetDeskHoldersForTests();
  const at = NOW.getTime();
  const reads = await withPostgrestStandIn(scene(), async () => {
    assert.deepEqual([await holdsReportItDesk("QA-9", at), await holdsReportItDesk("QA-77", at + 1), await holdsReportItDesk(null, at)], [true, false, false]);
    await holdsReportItDesk("QA-9", at + 4 * 60_000);
  });
  assert.equal(reads.filter((entry) => entry.table === "report_it_dashboard_access").length, 1, "the menu is on every page, so the list is kept");
  forgetDeskHoldersForTests();
  await withPostgrestStandIn({ ...scene(), failReads: { report_it_dashboard_access: { body: { message: "down" }, status: 500 } } }, async () => {
    assert.equal(await holdsReportItDesk("QA-9", at), false, "a failed read costs the row, never the page");
  });
  await withPostgrestStandIn(scene(), async () => { assert.equal(await holdsReportItDesk("QA-9", at + 1), true); });
  forgetDeskHoldersForTests();

  for (const role of ["Medical Rep", "District Manager", "Manager", "Super Admin"]) {
    assert.equal(resolveEmployeePortalNavVisibility(role, role).showVisitSideEffectsTab, false, `${role}: the row follows the list, never the role`);
  }
  const flags = Array.from({ length: 14 }, () => undefined);
  assert.equal(resolveEmployeePortalNavVisibility("Manager", "Manager", null, null, "QA-9", ...flags, true).showVisitSideEffectsTab, true);

  // The gate comes before the first word is read, on the page itself.
  const page = readFileSync("app/employee-portals/visit-side-effects/page.tsx", "utf8");
  const gate = page.indexOf('if (!(await canViewAllReports(access))) redirect("/employee-portals");');
  assert.ok(gate > 0 && gate < page.indexOf("commentFindsForPage(access)"), "whoever does not hold the desk is sent home first");
}

async function testAReportFiledFromAComment() {
  const words = commentAsReportText({ areaName: null, customerName: "Customer One", followedUpBy: "Owner", id: FIND, lineName: null, products: ["Product A", "Product B"], quote: "الدواء بيعمل صداع", status: "following_up", visitDate: "2026-12-30" });
  assert.equal(words, "From a comment written after a visit.\nCustomer: Customer One.\nVisit: 30 Dec 2026.\nProducts on the visit: Product A, Product B.\nWhat was written: الدواء بيعمل صداع");

  const payload = { additionalComments: words, medicines: [{ name: "Product A" }], patientInitials: "J.D.", reactions: [{ symptom: "Headache" }] };
  const OWNER = { hrId: "QA-9", role: "Manager" };
  type Scene = { moved?: boolean; status?: string; who?: { hrId: string; role: string } };
  async function file(body: Row, { moved = true, status = "following_up", who = OWNER }: Scene = {}) {
    const scene = deskScene();
    scene.tables.report_it_comment_finds[0].status = status;
    scene.rpc = { ...RATE_LIMIT_ALLOWS, phx_report_it_set_find_status: () => moved };
    // The number and the time are the database's own; the reply is made up in their shape.
    scene.failWrites = { report_it_reports: { body: { created_at: NOW.toISOString(), id: "report-1", report_number: "ADR-2026-0001" }, status: 201 } };
    let answer: { body: Row; status: number } = { body: {}, status: 0 };
    const seen = await withPostgrestStandIn(scene, async () => {
      const response = await submitRoute(devAuthRequest("POST", "/api/report-it/submit", who, { payload, ...body }));
      answer = { body: (await response.json()) as Row, status: response.status };
    }, { env: DEV_AUTH_ENV });
    return { answer, moves: rpcCalls(seen, "phx_report_it_set_find_status"), reports: writesTo(seen, "report_it_reports") };
  }

  const filed = await file({ commentFindId: FIND });
  assert.deepEqual([filed.answer.status, filed.answer.body.reportNumber, filed.answer.body.commentDone], [201, "ADR-2026-0001", true], JSON.stringify(filed.answer.body));
  assert.equal((writtenRow(filed.reports[0]).report_payload as Row).additionalComments, words);
  assert.deepEqual(filed.moves.map((move) => move.body), [{ p_actor_hr_id: "QA-9", p_find_id: FIND, p_from: "following_up", p_metadata: { reportNumber: "ADR-2026-0001", role: "Manager" }, p_to: "done" }], "the comment is done, and the log says which report it became");

  // The report is stored: a comment that did not move is said, and never answered as a report that failed.
  const stuck = await file({ commentFindId: FIND }, { moved: false });
  assert.deepEqual([stuck.answer.status, stuck.answer.body.commentDone, stuck.reports.length], [201, false, 1]);

  // Not being followed up any more, not a comment at all, or not the desk: refused before a report is stored.
  for (const [body, scene, status] of [
    [{ commentFindId: FIND }, { status: "done" }, 400],
    [{ commentFindId: FIND }, { status: "new" }, 400],
    [{ commentFindId: "88888888-8888-4888-8888-888888888888" }, {}, 400],
    [{ commentFindId: null }, {}, 400],
    [{ commentFindId: FIND }, { who: { hrId: "QA-77", role: "Medical Rep" } }, 403],
  ] as Array<[Row, Scene, number]>) {
    const refused = await file(body, scene);
    assert.deepEqual([refused.answer.status, refused.reports.length, refused.moves.length], [status, 0, 0], `${JSON.stringify(body)} ${JSON.stringify(scene)}: ${JSON.stringify(refused.answer.body)}`);
  }

  // Everybody else's form names no comment, and nothing about it changed.
  const plain = await file({}, { who: { hrId: "QA-77", role: "Medical Rep" } });
  assert.deepEqual([plain.answer.status, "commentDone" in plain.answer.body, plain.moves.length], [201, false, 0]);
}

function testTheMovesMatchTheDatabase() {
  const sql = stripSqlComments(readFileSync(MIGRATION, "utf8")).replace(/\s+/gu, " ");
  for (const [from, moves] of Object.entries(COMMENT_FIND_MOVES) as Array<[CommentFindStatus, readonly CommentFindStatus[]]>) {
    assert.ok(sql.includes(`'${from}'`), `the table knows the status ${from}`);
    if (moves.length > 0) {
      assert.ok(sql.includes(`p_from = '${from}' and p_to in (${moves.map((to) => `'${to}'`).join(", ")})`), `the database allows exactly the moves from ${from}`);
      for (const to of moves) assert.equal(commentFindMoveRefusal(from, to), null);
    }
  }
  assert.ok(commentFindMoveRefusal("done", "new"), "nothing reopens by hand");
  assert.ok(commentFindMoveRefusal("new", "toString"), "a word that is not a status is refused");
  assert.match(sql, /where f\.quote is distinct from excluded\.quote/u, "an unchanged comment keeps its decision when it is read again");
}

export async function runReportItCommentFindsTests() {
  testTheWords();
  await testTheScan();
  await testTheDesk();
  await testTheNotice();
  await testThePage();
  await testAReportFiledFromAComment();
  testTheMovesMatchTheDatabase();
}
