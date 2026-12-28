// Recruitment — the feedback a candidate is sent after an interview that ended in a rejection.
//
// PURE AND CLIENT-SAFE: no database, no clock, no environment. The screen previews the message and the
// server sends it, and both build it here, so the words a person reads before pressing Send are the
// words that go out.
//
// The owner, 2026-12-28: a button per candidate on the Interview Calendar to send interview feedback to
// a rejected one, by e-mail or WhatsApp, from a ready template for the role, with Mr / Dr / Ms chosen
// from a list before it goes.
//
// WHAT THE TEMPLATES MAY SAY. They name what the role needs and give advice that is true for anyone who
// applies for it. They never state why THIS person was turned down: nobody wrote that down for them,
// and a sentence that sounded personal would be invented.

import { invitationLogSentence, type InvitationChannel } from "@/lib/recruitment/interview-invitation";
import { interviewOutcomeGroup, type InterviewOutcome } from "@/lib/recruitment/interview-calendar-types";
import { DEFAULT_CANDIDATE_TITLE, firstNameOf, titledFirstName, type CandidateTitle } from "@/lib/recruitment/candidate-greeting";

/** The value the history table (`ats_interview_invitations.kind`) holds for this message. */
export const INTERVIEW_FEEDBACK_KIND = "rejection_feedback";

export const interviewFeedbackTemplates = [
  "medical_representative",
  "sales_manager",
  "product_manager",
  "training",
  "human_resources",
  "office_coordinator",
  "general",
] as const;
export type InterviewFeedbackTemplate = (typeof interviewFeedbackTemplates)[number];

export function isInterviewFeedbackTemplate(value: unknown): value is InterviewFeedbackTemplate {
  return typeof value === "string" && (interviewFeedbackTemplates as readonly string[]).includes(value);
}

type TemplateWords = {
  /** The name on the list the sender picks from. */
  label: string;
  /** The job as the message names it when the interview carries no title of its own; null names none. */
  role: string | null;
  /** What the role needs. */
  lookedAt: string;
  /** One piece of advice for the next interview. */
  advice: string;
};

export const interviewFeedbackTemplateWords: Record<InterviewFeedbackTemplate, TemplateWords> = {
  general: {
    advice: "For your next interviews, we suggest preparing two or three clear examples from your own work, each with what you did and what came out of it.",
    label: "Any other role",
    lookedAt: "In these interviews we look at experience that fits the position, communication, and how a candidate handles real situations at work.",
    role: null,
  },
  human_resources: {
    advice: "For your next interviews, we suggest preparing examples of cases you handled yourself, from the first step to the result, and refreshing the current labour law and social insurance rules.",
    label: "Human Resources",
    lookedAt: "For this position we look at hands-on HR experience, knowledge of the labour law and social insurance rules, accuracy, and discretion with people's information.",
    role: "Human Resources",
  },
  medical_representative: {
    advice: "For your next interviews, we suggest practising a short product call from opening to close, and preparing clear examples of the doctors, areas and results you have handled.",
    label: "Medical Representative",
    lookedAt: "For this position we look at medical and product knowledge, selling and communication skills, and knowledge of the area.",
    role: "Medical Representative",
  },
  office_coordinator: {
    advice: "For your next interviews, we suggest preparing examples of how you organised a busy day, followed up a task to its end, and used Excel and Word in your work.",
    label: "Office Coordinator",
    lookedAt: "For this position we look at organisation, follow-up, computer skills, and clear communication in writing and on the phone.",
    role: "Office Coordinator",
  },
  product_manager: {
    advice: "For your next interviews, we suggest bringing one product plan you worked on yourself: the market, the message you chose, the activities, and the results.",
    label: "Product Manager",
    lookedAt: "For this position we look at marketing planning, market analysis, product and scientific knowledge, and work with the sales team.",
    role: "Product Manager",
  },
  sales_manager: {
    advice: "For your next interviews, we suggest preparing examples of how you developed a member of your team, planned your area, and brought a target back on track, with the figures.",
    label: "District / Sales Manager",
    lookedAt: "For this position we look at team leadership and coaching, area planning, sales results, and relations with key customers.",
    role: "District Sales Manager",
  },
  training: {
    advice: "For your next interviews, we suggest preparing a short training session you can deliver on the spot, and an example of how you measured what people learned.",
    label: "Training",
    lookedAt: "For this position we look at training delivery, scientific and selling knowledge, coaching in the field, and how the results of training are measured.",
    role: "Training Manager",
  },
};

/**
 * The template a job title opens on. Specific before general: "Training Manager" and "Product Manager"
 * are read before any other manager. A title nothing recognises opens on the general one.
 */
export function interviewFeedbackTemplateFor(jobTitle: string | null | undefined): InterviewFeedbackTemplate {
  const title = String(jobTitle ?? "").toLowerCase();
  if (/train(er|ing)/u.test(title)) return "training";
  if (/product (group )?manager|brand manager|marketing/u.test(title)) return "product_manager";
  if (/\bhr\b|human resource|personnel|payroll|talent|recruit/u.test(title)) return "human_resources";
  if (/(district|area|regional|national|field)( sales)? manager|sales (manager|supervisor)/u.test(title)) return "sales_manager";
  if (/(medical|med|sales) rep/u.test(title)) return "medical_representative";
  if (/coordinator|secretar|receptionist|administrat/u.test(title)) return "office_coordinator";
  return "general";
}

/**
 * The job as the message names it: the interview's own title while the template is the one that title
 * opens on, and the template's own once the sender picks another. "product manager", typed in small
 * letters, is written "Product Manager".
 */
export function interviewFeedbackRole(template: InterviewFeedbackTemplate, jobTitle: string | null | undefined): string | null {
  const title = String(jobTitle ?? "").trim().replace(/\s+/gu, " ");
  if (!title || interviewFeedbackTemplateFor(title) !== template) return interviewFeedbackTemplateWords[template].role;
  return /[A-Z]/u.test(title) ? title : title.replace(/(^|[\s/(-])([a-z])/gu, (_whole, before: string, letter: string) => before + letter.toUpperCase());
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-21" -> "21 December 2026". */
function longDate(dateKey: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(dateKey);
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : dateKey;
}

export type InterviewFeedbackFacts = {
  candidateName: string;
  dateKey: string;
  jobTitle: string | null;
};

export type InterviewFeedbackMessage = {
  subject: string;
  /** "Dear Dr Nevin," */
  salutation: string;
  paragraphs: string[];
  /** The whole message as plain text — WhatsApp's body and the preview. */
  text: string;
};

/** What the calendar calls somebody with no name on file; never a name to greet with. */
const NO_NAME = "unnamed candidate";

export function buildInterviewFeedbackMessage(input: {
  facts: InterviewFeedbackFacts;
  template: InterviewFeedbackTemplate;
  title: CandidateTitle;
}): InterviewFeedbackMessage {
  const { facts, template, title } = input;
  const words = interviewFeedbackTemplateWords[template];
  const role = interviewFeedbackRole(template, facts.jobTitle);
  const fullName = facts.candidateName.trim().toLowerCase() === NO_NAME ? "" : facts.candidateName;
  const greeting = titledFirstName(firstNameOf(fullName), title);
  const salutation = `Dear ${greeting || "candidate"},`;
  const paragraphs = [
    `Thank you for your interview with Sato Pharma${role ? ` for the ${role} position` : ""} on ${longDate(facts.dateKey)}, and for the time you gave to it.`,
    "After careful consideration, we will not be moving forward with your application for this position.",
    words.lookedAt,
    words.advice,
    "This decision is about this position only, and you are welcome to apply again when a new opening suits you. We wish you every success.",
  ];
  return {
    paragraphs,
    salutation,
    subject: `Your interview with Sato Pharma${role ? ` — ${role}` : ""}`,
    text: [salutation, ...paragraphs, "Regards,\nHuman Resources\nSato Pharma"].join("\n\n"),
  };
}

// ── Who it is for ──────────────────────────────────────────────────────────────────────────────

/**
 * Null when the feedback may be sent, else why not, in words.
 *
 * The interview is over, the candidate CAME, and the answer is no. For somebody in Recruitment the
 * answer is their status today, not the day's outcome: one shortlisted at the interview and rejected
 * later is told, and one marked rejected here and since brought back never is. An outside person has
 * only the interview's own outcome.
 */
export function interviewFeedbackProblem(input: {
  ended: boolean;
  outcome: InterviewOutcome | null;
  /** The candidate's status in Recruitment, or null for a person from outside Phoenix. */
  candidateStatus: string | null;
  external: boolean;
}): string | null {
  if (!input.ended) return "This interview is not over yet.";
  if (interviewOutcomeGroup(input.outcome) !== "attended") {
    return input.outcome ? "They did not come to this interview, so there is no feedback to give." : "Say how the interview went first.";
  }
  const rejected = input.external ? input.outcome === "rejected" : input.candidateStatus === "rejected";
  return rejected ? null : "Feedback is for a rejected candidate, and this one is not rejected.";
}

// ── What the screen and the server pass between them ───────────────────────────────────────────

/** On every booking: whether THIS viewer may send the feedback, and the last one that went or was opened. */
export type InterviewFeedbackState = { last: { at: string; channel: InvitationChannel } | null };

/**
 * Which interviews on screen carry the button: the latest one per candidate. Somebody shortlisted on
 * Sunday and rejected on Wednesday has one button, on Wednesday. Outside people are never matched.
 */
export function interviewsShowingFeedback(
  bookings: ReadonlyArray<{ id: string; candidateId: string | null; startsAt: string; feedback: InterviewFeedbackState | null }>,
): Set<string> {
  const latest = new Map<string, { id: string; startsAt: string }>();
  for (const booking of bookings) {
    if (!booking.feedback) continue;
    const key = booking.candidateId ?? `outside:${booking.id}`;
    const held = latest.get(key);
    if (!held || Date.parse(booking.startsAt) > Date.parse(held.startsAt)) latest.set(key, booking);
  }
  return new Set(Array.from(latest.values(), (booking) => booking.id));
}

export type InterviewFeedbackLogEntry = {
  id: string;
  channel: InvitationChannel;
  status: "sent" | "opened" | "failed";
  destination: string | null;
  detail: string | null;
  sentByName: string | null;
  createdAt: string;
};

export type InterviewFeedbackPlan = {
  bookingId: string;
  facts: InterviewFeedbackFacts;
  template: InterviewFeedbackTemplate;
  title: CandidateTitle;
  email: string | null;
  /** The number to open the chat on, digits only, or null when none can be dialled. */
  whatsappDial: string | null;
  whatsappDisplay: string | null;
  whatsappSource: string | null;
  log: InterviewFeedbackLogEntry[];
};

/** The newest entry that reached or may have reached them; a failed e-mail is not one. */
export function lastInterviewFeedback(log: readonly InterviewFeedbackLogEntry[]): InterviewFeedbackLogEntry | null {
  return log.filter((entry) => entry.status !== "failed").sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
}

export const interviewFeedbackLogSentence = invitationLogSentence;
export { DEFAULT_CANDIDATE_TITLE };
