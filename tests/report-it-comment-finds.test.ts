import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { AccessContext } from "@/lib/auth/permissions";
import {
  COMMENT_FIND_MOVES,
  commentAsReportText,
  commentFindMoveRefusal,
  type CommentFindStatus,
} from "@/lib/report-it/comment-find-status";
import { changeCommentFindStatus, listCommentFinds, runCommentSafetyScan, visitWords } from "@/lib/report-it/comment-finds";
import { readCommentForSafety } from "@/lib/report-it/comment-side-effects";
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
const NOW = new Date("2026-12-31T08:00:00Z");

function visit(id: string, words: Row): Row {
  return {
    comment: null, customer_id: CUSTOMER, detail_comment: null, detail_edited_at: null, id, imported_from_ireports360_at: null, is_test: false, line_code: "LX",
    objection_note: null, products: ["Product A"], rep_hr_id: "QA-1", seat_id: "SEAT-1", visit_date: "2026-12-30", ...words,
  };
}

function scanScene(): StandIn {
  return {
    rpc: { phx_report_it_save_comment_finds: (args) => (args.p_rows as unknown[]).length },
    tables: {
      phoenix_crm_customers: [{ id: CUSTOMER, name: "Customer One" }],
      phoenix_crm_visits: [
        visit(VISIT, { comment: "الدواء بيعمل صداع" }),
        visit(QUIET_VISIT, { comment: "بيكتبه في حالات الصداع" }),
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
  // Two boxes are two thoughts: a complaint in one never blames a symptom named in the other.
  assert.equal(readCommentForSafety(visitWords({ comment: "اشتكى من السعر", detail_comment: "صداع", objection_note: null })), null);
}

async function testTheScan() {
  const seen = await withPostgrestStandIn(scanScene(), async (requests) => {
    const told: CommentFindNews[][] = [];
    const scan = await runCommentSafetyScan({ now: NOW, tell: async (finds) => { told.push(finds); return true; } });
    assert.deepEqual(scan, { found: 2, read: 3, stored: 2, told: 1 }, "a visit made long ago and written up yesterday is read too; a test visit and one copied from the old system are not");
    assert.deepEqual(told, [[{ areaName: null, lineName: null, quote: "words", version: `${FIND}@2026-12-31T07:00:00Z`, visitDate: "2026-12-30" }]], "told once, about the side effects nobody was told of — never a taste, never one already told");

    const rows = (rpcCalls(requests, "phx_report_it_save_comment_finds")[0].body as { p_rows: Row[] }).p_rows;
    assert.deepEqual(rows.map((row) => row.visit_id).sort(), [VISIT, LATE_VISIT]);
    assert.equal(rows[0].customer_name, "Customer One");
    assert.ok(!JSON.stringify(rows).includes("QA-1"), "the rep who wrote it is never stored with it");
  });
  for (const read of seen.filter((entry) => entry.table === "phoenix_crm_visits")) {
    assert.doesNotMatch(read.params.get("select") ?? "", /hr_id/u, "the scan never even reads who made the visit");
  }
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
  assert.ok(!JSON.stringify(sent[0].input).includes(FIND), "the bell carries a count and the desk's link, and nothing that names a comment");
  // The table: newest visit first, a long list cut at 30 with the rest counted, and the day in words.
  const visits = [news("a", "2026-10-04"), news("b", "2026-12-31"), news("c", "2026-12-30"), ...Array.from({ length: 30 }, (_, index) => news(`old-${index}`, "2026-09-01"))];
  const { rows, under } = commentFindEmailTable(visits, NOW);
  assert.deepEqual(rows.slice(0, 3).map(([visit, line, area]) => [visit.text, visit.sub, line.text, area.text]), [["31 Dec 2026", "today", "Line One", "Area One"], ["30 Dec 2026", "yesterday", "Line One", "Area One"], ["04 Oct 2026", "88 days ago", "Line One", "Area One"]]);
  assert.deepEqual([rows.length, under.length, ...under.slice(0, 3)], [30, 30, "words of b", "words of c", "words of a"], "each comment under its own visit");
  const { html, text } = buildCommentFindEmail({ deskUrl: "https://example.test/admin/report-it", finds: visits, now: NOW });
  assert.match(html, /<th>Visit<\/th><th>Line<\/th><th>Area<\/th>[\s\S]*31 Dec 2026[\s\S]*Area One[\s\S]*words of b[\s\S]*30 Dec 2026[\s\S]*words of c/u);
  assert.match(text, /33 visit comments may describe a side effect\. Read them on your Report It desk and decide\./u);
  assert.match(text, /3 more are on the desk\. The customers' names are on your desk\./u);
  // No work email, or an email the provider refused (it waits in the outbox): the bell still went, so she was told.
  assert.equal(await deliverCommentFindNotice([news(FIND)], { ...deps, readOwners: async () => [{ email: null, hrId: "QA-9", name: "Owner" }] }), true);
  assert.equal(emails.length, 3);
  assert.equal(await deliverCommentFindNotice([news(FIND)], { ...deps, sendEmail: async () => { throw new Error("Queued for retry: provider down"); } }), true);
  assert.equal(await deliverCommentFindNotice([news(FIND)], { ...deps, readOwners: async () => [] }), false);
  assert.match(commentFindNotice(1).message, /^A visit comment may describe a side effect\. Read it on/u);
  assert.match(commentFindNotice(3).message, /^3 visit comments may describe a side effect\. Read them on/u);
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
  await testAReportFiledFromAComment();
  testTheMovesMatchTheDatabase();
}
