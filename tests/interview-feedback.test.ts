import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { candidateGreetingName } from "../src/lib/recruitment/candidate-greeting.ts";
import {
  buildInterviewFeedbackMessage,
  interviewFeedbackProblem,
  interviewFeedbackTemplateFor,
  interviewFeedbackTemplates,
  interviewFeedbackTemplateWords,
  interviewsShowingFeedback,
  lastInterviewFeedback,
  type InterviewFeedbackLogEntry,
  type InterviewFeedbackTemplate,
  type InterviewFeedbackTitle,
} from "../src/lib/recruitment/interview-feedback.ts";
import { renderInterviewFeedbackEmail } from "../src/lib/recruitment/interview-feedback-email.ts";
import { maySendInterviewFeedback } from "../src/lib/recruitment/interview-calendar.ts";
import { interviewOutcomeLabels } from "../src/lib/recruitment/interview-calendar-types.ts";
import { feedbackRowsFor, type FeedbackLogRow } from "../src/lib/recruitment/interview-feedback-log.ts";
import { interviewFeedbackRetryVerdict } from "../src/lib/recruitment/interview-feedback-retry.ts";
import { whatsAppSendUrl } from "../src/lib/recruitment/whatsapp-templates/send-link.ts";
import { stripComments } from "./support/comment-strip.ts";

const read = (relative: string) => stripComments(readFileSync(join(process.cwd(), relative), "utf8"));

/**
 * Interview feedback for a candidate who was not selected — the owner's request of 2026-12-28: a button
 * per candidate on the Interview Calendar, by e-mail or WhatsApp, his own nine templates, the title
 * chosen before it goes, pressed by HR or Talent Acquisition and never automatic.
 */
export async function runInterviewFeedbackTests() {
  const build = (template: InterviewFeedbackTemplate, title: InterviewFeedbackTitle, withPraise = true, candidateName = "NEVIN Adel Hassan") =>
    buildInterviewFeedbackMessage({ candidateName, template, title, withPraise });

  // 1 · The owner's words, to the letter: a field template with "Dr.", and the general one with none.
  assert.equal(
    build("medical_representative", "Dr").text,
    `Dear Dr. Nevin,

We truly appreciate your time and effort throughout the interview process. We were impressed by your communication skills, potential, and enthusiasm for the Medical Representative position.

Although you left a very positive impression, we have decided to proceed with another candidate whose profile is more closely aligned with our current business and territory requirements.

We would be delighted to keep your profile in our talent pool and consider you for the next suitable opportunity at Sato Pharma.

Thank you once again, and we wish you continued success in your career.

Best regards,
Human Resources Department
Sato Pharma`,
  );
  assert.equal(
    build("general", "none").text,
    `Dear Nevin,

Thank you for your valuable time and effort throughout our interview process.

We truly appreciate your qualifications, professional capabilities, and the positive impression you left during our discussions.

Although we believe you have valuable potential, we have decided to proceed with another candidate whose profile is more closely aligned with our current business requirements.

This decision does not diminish our appreciation of your capabilities. It would be our pleasure to keep your profile in our talent pool and consider you for the next suitable opportunity at Sato Pharma.

Thank you once again, and we wish you continued success in your professional journey.

Best regards,
Human Resources Department
Sato Pharma`,
  );
  assert.equal(build("training", "Ms").subject, "Interview Feedback | Sato Pharma");
  assert.equal(build("training", "Ms").salutation, "Dear Ms. Nevin,");
  assert.equal(build("general", "Mr", true, "Unnamed candidate").salutation, "Dear candidate,", "a missing name is never greeted as one");
  assert.equal(candidateGreetingName("Nevin Adel"), "Dr Nevin", "every other message keeps the owner's Dr");

  // 2 · The praise is only for a candidate it is true of; without it every template still reads whole.
  assert.equal(interviewFeedbackTemplates.length, 9);
  for (const template of interviewFeedbackTemplates) {
    const plain = build(template, "none", false).text;
    assert.match(plain, /\n\nWe have decided to proceed with another candidate whose /, `${template} keeps the decision`);
    assert.match(plain, /talent pool|consider your profile/, `${template} keeps the door open`);
    assert.doesNotMatch(plain, /impress|although|while |potential|highly|knowledge|capabilit|diminish/iu, `${template} leaves every compliment out`);
    for (const text of [plain, build(template, "Dr").text]) assert.doesNotMatch(text, /undefined|\[Name\]|Phoenix|  |\n\n\n/u, `${template} has no gap`);
  }

  // 3 · The template and its title open on the interview's own role.
  const expected: Array<[string | null, InterviewFeedbackTemplate, InterviewFeedbackTitle]> = [
    ["Medical Representative", "medical_representative", "Dr"],
    ["District Sales Manager", "sales_manager", "Dr"],
    ["district manager", "sales_manager", "Dr"],
    ["product manager", "product_manager", "Dr"],
    ["Field Force Trainer / Training Manager", "training", "Dr"],
    ["HR Personnel", "human_resources", "none"],
    ["Talent Acquisition Specialist", "human_resources", "none"],
    ["Office Coordinator", "office_coordinator", "none"],
    ["Senior Accountant", "finance", "none"],
    ["Finance Manager", "finance", "none"],
    ["Key Account Manager", "general", "none"],
    ["IT Specialist", "information_technology", "none"],
    ["Software Developer", "information_technology", "none"],
    ["Warehouse Keeper", "general", "none"],
    [null, "general", "none"],
  ];
  for (const [job, template, title] of expected) {
    assert.equal(interviewFeedbackTemplateFor(job), template, String(job));
    assert.equal(interviewFeedbackTemplateWords[template].title, title, String(job));
  }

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
  const message = build("medical_representative", "Ms");
  const mail = renderInterviewFeedbackEmail(message);
  assert.match(mail.html, /SATO-DIS-2026-01 v1\.0/);
  assert.match(mail.html, /Best regards,<br\s*\/?>/);
  assert.equal(mail.text.match(/regards/giu)?.length, 1, "signed once, with the owner's signature");
  assert.ok(mail.html.includes("Dear Ms. Nevin,") && mail.text.includes("Dear Ms. Nevin,"));
  assert.ok(!/phoenix/i.test(mail.html.replace(/<[^>]+>/gu, " ")), "nothing a reader sees says Phoenix");
  const hostile = build("general", "Mr", true, "<b>x</b>");
  assert.doesNotMatch(renderInterviewFeedbackEmail(hostile).html, /<b>x/);
  assert.equal(new URL(whatsAppSendUrl("01012345678", message.text)).searchParams.get("text"), message.text, "WhatsApp opens with the whole message");

  // 8 · Who presses: HR and Talent Acquisition, signed in — never an Editor the calendar was shared with.
  const caller = (own: "owner" | "editor" | "viewer" | null, role: string) =>
    ({ access: { hrId: "HR-1", loginId: "x", role, scope: "company", source: "session" }, own }) as unknown as Parameters<typeof maySendInterviewFeedback>[0];
  assert.equal(maySendInterviewFeedback(caller("owner", "HR Resourcing")), true);
  assert.equal(maySendInterviewFeedback(caller("editor", "District Manager")), false);
  assert.equal(maySendInterviewFeedback(caller("viewer", "HR Administration")), false);
  assert.equal(interviewOutcomeLabels.rejected, "Not Selected – Retained in Talent Pool");

  // 9 · Wiring: the gate, the Talent Acquisition fence, WhatsApp never "sent", and no job sends it.
  const send = read("src/lib/recruitment/interview-feedback-send.ts");
  assert.match(send, /if \(!maySendInterviewFeedback\(caller\)\) throw new Error\([^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*if \(!booking\.feedback\) throw/);
  assert.match(send, /channel: "whatsapp", destination: plan\.whatsappDisplay, detail: null, status: "opened"/);
  assert.match(send, /input\.again !== true && lastInterviewFeedback\(plan\.log\)/, "a second one needs the sender's own word");
  const route = read("app/api/recruitment/interview-calendar/bookings/[id]/feedback/route.ts");
  assert.equal(route.match(/assertInterviewBookingVisible\(access, id\)/gu)?.length, 2, "both verbs pass the fence");
  assert.match(route, /assertSameOriginMutation\(request\)/);
  assert.match(read("supabase/migrations/20261228104039_interview_rejection_feedback_kind.sql"), /'invitation', 'company_details', 'rejection_feedback'/);
  assert.match(read("src/lib/recruitment/interview-invitations.ts"), /\.in\("kind", \["invitation", "company_details"\]\)/, "the invitation's own history does not show feedback");
}
