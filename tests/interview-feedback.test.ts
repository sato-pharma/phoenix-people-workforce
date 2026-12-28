import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { candidateGreetingName } from "../src/lib/recruitment/candidate-greeting.ts";
import {
  buildInterviewFeedbackMessage,
  interviewFeedbackProblem,
  interviewFeedbackRole,
  interviewFeedbackTemplateFor,
  interviewFeedbackTemplates,
  interviewFeedbackTemplateWords,
  interviewsShowingFeedback,
  lastInterviewFeedback,
  type InterviewFeedbackLogEntry,
} from "../src/lib/recruitment/interview-feedback.ts";
import { renderInterviewFeedbackEmail } from "../src/lib/recruitment/interview-feedback-email.ts";
import { feedbackRowsFor, type FeedbackLogRow } from "../src/lib/recruitment/interview-feedback-log.ts";
import { interviewFeedbackRetryVerdict } from "../src/lib/recruitment/interview-feedback-retry.ts";
import { whatsAppSendUrl } from "../src/lib/recruitment/whatsapp-templates/send-link.ts";
import { stripComments } from "./support/comment-strip.ts";

const read = (relative: string) => stripComments(readFileSync(join(process.cwd(), relative), "utf8"));

/**
 * Interview feedback for a rejected candidate — the owner's request of 2026-12-28: a button per
 * candidate on the Interview Calendar, by e-mail or WhatsApp, a ready template per role, and Mr / Dr /
 * Ms chosen before it goes.
 */
export async function runInterviewFeedbackTests() {
  const facts = { candidateName: "NEVIN Adel Hassan", dateKey: "2026-12-21", jobTitle: "Medical Representative" };

  // 1 · The title the sender chose, on the first name; everywhere else a candidate is still "Dr".
  for (const title of ["Mr", "Dr", "Ms"] as const) {
    const message = buildInterviewFeedbackMessage({ facts, template: "medical_representative", title });
    assert.equal(message.salutation, `Dear ${title} Nevin,`);
    assert.ok(message.text.startsWith(`Dear ${title} Nevin,\n\n`));
  }
  assert.equal(candidateGreetingName("Nevin Adel"), "Dr Nevin", "the other messages keep the owner's Dr");
  assert.equal(
    buildInterviewFeedbackMessage({ facts: { ...facts, candidateName: "Unnamed candidate" }, template: "general", title: "Ms" }).salutation,
    "Dear candidate,",
    "a missing name is never greeted as one",
  );

  // 2 · The template opens on the interview's own role. The titles are the ones on the calendar today.
  const expected: Array<[string | null, string]> = [
    ["Medical Representative", "medical_representative"],
    ["Medical Rep", "medical_representative"],
    ["District Sales Manager", "sales_manager"],
    ["district manager", "sales_manager"],
    ["product manager", "product_manager"],
    ["Field Force Trainer / Training Manager", "training"],
    ["HR Personnel", "human_resources"],
    ["HR Section Head", "human_resources"],
    ["Talent Acquisition Specialist", "human_resources"],
    ["Office Coordinator", "office_coordinator"],
    ["Warehouse Keeper", "general"],
    [null, "general"],
  ];
  for (const [title, template] of expected) assert.equal(interviewFeedbackTemplateFor(title), template, String(title));

  // 3 · The job is named as the interview names it, and as the template does once another is chosen.
  assert.equal(interviewFeedbackRole("sales_manager", "District Manager"), "District Manager");
  assert.equal(interviewFeedbackRole("product_manager", "product manager"), "Product Manager");
  assert.equal(interviewFeedbackRole("sales_manager", "Medical Representative"), "District Sales Manager");
  assert.equal(interviewFeedbackRole("general", null), null);
  for (const template of interviewFeedbackTemplates) {
    const message = buildInterviewFeedbackMessage({ facts: { ...facts, jobTitle: null }, template, title: "Mr" });
    assert.match(message.text, /on 21 December 2026/);
    assert.match(message.text, /we will not be moving forward with your application/, `${template} says the decision plainly`);
    assert.ok(message.text.includes(interviewFeedbackTemplateWords[template].advice), `${template} carries its own advice`);
    assert.doesNotMatch(message.text, /undefined|null|\{\{|Phoenix/, `${template} has no gap and no system name`);
  }
  assert.equal(new Set(interviewFeedbackTemplates.map((key) => interviewFeedbackTemplateWords[key].advice)).size, interviewFeedbackTemplates.length, "every role has its own words");

  // 4 · Who it is for: came, and rejected TODAY.
  const base = { candidateStatus: "rejected", ended: true, external: false, outcome: "rejected" as const };
  assert.equal(interviewFeedbackProblem(base), null);
  assert.equal(interviewFeedbackProblem({ ...base, outcome: "shortlisted" }), null, "shortlisted that day and rejected later is told");
  assert.ok(interviewFeedbackProblem({ ...base, candidateStatus: "shortlisted" }), "brought back since: never told no");
  assert.ok(interviewFeedbackProblem({ ...base, candidateStatus: "hired" }));
  assert.ok(interviewFeedbackProblem({ ...base, outcome: "no_answer" as never }), "nobody is thanked for an interview they missed");
  assert.ok(interviewFeedbackProblem({ ...base, outcome: null as never }));
  assert.ok(interviewFeedbackProblem({ ...base, ended: false }));
  assert.equal(interviewFeedbackProblem({ ...base, candidateStatus: null, external: true }), null, "an outside person has only the outcome");
  assert.ok(interviewFeedbackProblem({ ...base, candidateStatus: null, external: true, outcome: "shortlisted" as never }));

  // 5 · Told once, whichever round it was sent from; an older round's feedback says nothing of a later one.
  const row = (id: string, booking: string, candidate: string | null, at: string, status = "sent"): FeedbackLogRow => ({
    ats_interview_bookings: { candidate_id: candidate },
    booking_id: booking,
    channel: "email",
    created_at: at,
    destination: null,
    detail: null,
    id,
    sent_by_hr_id: null,
    status,
  });
  const rows = [row("r1", "b2", "c1", "2026-12-22T10:00:00Z"), row("r2", "b9", "c9", "2026-12-22T10:00:00Z")];
  const ids = (booking: { id: string; candidate_id: string | null; starts_at: string }) => feedbackRowsFor(booking, rows).map((entry) => entry.id);
  assert.deepEqual(ids({ candidate_id: "c1", id: "b1", starts_at: "2026-12-10T10:00:00Z" }), ["r1"], "sent from the second round marks the first");
  assert.deepEqual(ids({ candidate_id: "c1", id: "b3", starts_at: "2027-03-01T10:00:00Z" }), [], "a later interview starts clean");
  assert.deepEqual(ids({ candidate_id: null, id: "b4", starts_at: "2026-12-10T10:00:00Z" }), [], "two outside people are never one");
  const entry = (id: string, status: "sent" | "opened" | "failed", createdAt: string): InterviewFeedbackLogEntry => ({ channel: "email", createdAt, destination: null, detail: null, id, sentByName: null, status });
  assert.equal(lastInterviewFeedback([entry("a", "failed", "2026-12-23T10:00:00Z")]), null, "a failed e-mail did not reach them");
  assert.equal(lastInterviewFeedback([entry("a", "sent", "2026-12-21T10:00:00Z"), entry("b", "opened", "2026-12-22T10:00:00Z")])?.id, "b");

  const shown = (id: string, candidateId: string | null, startsAt: string, feedback: { last: null } | null = { last: null }) => ({ candidateId, feedback, id, startsAt });
  assert.deepEqual(
    [...interviewsShowingFeedback([shown("sun", "c1", "2026-12-20T09:00:00Z"), shown("wed", "c1", "2026-12-23T09:00:00Z"), shown("x", null, "2026-12-20T09:00:00Z"), shown("y", null, "2026-12-20T09:00:00Z"), shown("z", "c2", "2026-12-20T09:00:00Z", null)])].sort(),
    ["wed", "x", "y"],
    "one button per candidate, on the latest interview",
  );

  // 6 · The outbox reads the candidate again before a late send.
  assert.equal(interviewFeedbackRetryVerdict({ ats_candidates: { status: "rejected" }, candidate_id: "c1", outcome: "rejected" }).decision, "proceed");
  assert.equal(interviewFeedbackRetryVerdict({ ats_candidates: { status: "shortlisted" }, candidate_id: "c1", outcome: "rejected" }).decision, "skip");
  assert.equal(interviewFeedbackRetryVerdict(null).decision, "skip");

  // 7 · The e-mail is the SATO letter with the same words, and a name is text, never markup.
  const message = buildInterviewFeedbackMessage({ facts, template: "medical_representative", title: "Ms" });
  const mail = renderInterviewFeedbackEmail(message);
  assert.match(mail.html, /SATO-DIS-2026-01 v1\.0/);
  assert.match(mail.html, />Interview feedback</);
  assert.ok(mail.html.includes("Dear Ms Nevin,") && mail.text.includes("Dear Ms Nevin,"));
  assert.ok(!/phoenix/i.test(mail.html.replace(/<[^>]+>/gu, " ")), "nothing a reader sees says Phoenix");
  const hostile = buildInterviewFeedbackMessage({ facts: { ...facts, candidateName: "<b>x</b>" }, template: "general", title: "Mr" });
  assert.doesNotMatch(renderInterviewFeedbackEmail(hostile).html, /<b>x/);
  assert.equal(new URL(whatsAppSendUrl("01012345678", message.text)).searchParams.get("text"), message.text, "WhatsApp opens with the whole message");

  // 8 · Wiring: the book gate, the Talent Acquisition fence, WhatsApp never "sent", and no job sends it.
  const send = read("src/lib/recruitment/interview-feedback-send.ts");
  assert.match(send, /requireCalendarAccess\(caller, "book", weekStartFor\(booking\.dateKey\)\);\s*if \(!booking\.feedback\) throw/);
  assert.match(send, /channel: "whatsapp", destination: plan\.whatsappDisplay, detail: null, status: "opened"/);
  assert.match(send, /input\.again !== true && lastInterviewFeedback\(plan\.log\)/, "a second one needs the sender's own word");
  const route = read("app/api/recruitment/interview-calendar/bookings/[id]/feedback/route.ts");
  assert.equal(route.match(/assertInterviewBookingVisible\(access, id\)/gu)?.length, 2, "both verbs pass the fence");
  assert.match(route, /assertSameOriginMutation\(request\)/);
  assert.match(read("supabase/migrations/20261228104039_interview_rejection_feedback_kind.sql"), /'invitation', 'company_details', 'rejection_feedback'/);
  assert.match(read("src/lib/recruitment/interview-invitations.ts"), /\.in\("kind", \["invitation", "company_details"\]\)/, "the invitation's own history does not show feedback");
}
