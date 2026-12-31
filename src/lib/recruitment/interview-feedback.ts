// Recruitment — the feedback a candidate is sent after an interview they were not selected from.
//
// PURE AND CLIENT-SAFE: no database, no clock, no environment. The screen previews the message and the
// server sends it, and both build it here, so the words a person reads before pressing Send are the
// words that go out.
//
// THE WORDING IS THE OWNER'S, given in chat on 2026-12-28: nine templates, one subject and one
// signature. Change a sentence only on his word.
//
// THE PRAISE IS CONDITIONAL, and that is his line too: "All role-specific compliments should be used
// only when they genuinely reflect the interviewer's assessment." Each compliment is marked with
// `praise()`, and the sender switches them off for a candidate they are not true of; what remains still
// reads as a whole message.

import { invitationLogSentence, type InvitationChannel } from "@/lib/recruitment/interview-invitation";
import { interviewOutcomeGroup, type InterviewOutcome } from "@/lib/recruitment/interview-calendar-types";
import { firstNameOf } from "@/lib/recruitment/candidate-greeting";

/** The value the history table (`ats_interview_invitations.kind`) holds for this message. */
export const INTERVIEW_FEEDBACK_KIND = "rejection_feedback";

export const interviewFeedbackTemplates = [
  "medical_representative",
  "sales_manager",
  "product_manager",
  "training",
  "human_resources",
  "office_coordinator",
  "finance",
  "information_technology",
  "general",
] as const;
export type InterviewFeedbackTemplate = (typeof interviewFeedbackTemplates)[number];

export function isInterviewFeedbackTemplate(value: unknown): value is InterviewFeedbackTemplate {
  return typeof value === "string" && (interviewFeedbackTemplates as readonly string[]).includes(value);
}

/** What stands before the first name. "none" greets by the name alone, as five of his templates do. */
export const interviewFeedbackTitles = ["Mr", "Dr", "Ms", "none"] as const;
export type InterviewFeedbackTitle = (typeof interviewFeedbackTitles)[number];

export const interviewFeedbackTitleLabels: Record<InterviewFeedbackTitle, string> = { Dr: "Dr", Mr: "Mr", Ms: "Ms", none: "No title" };

export function isInterviewFeedbackTitle(value: unknown): value is InterviewFeedbackTitle {
  return typeof value === "string" && (interviewFeedbackTitles as readonly string[]).includes(value);
}

/** A compliment, and the words that stand in its place when it is left out. */
type Praise = { praise: string; otherwise: string };
const praise = (words: string, otherwise = ""): Praise => ({ otherwise, praise: words });

type TemplateWords = {
  /** The name on the list the sender picks from. */
  label: string;
  /** The title the list opens on. */
  title: InterviewFeedbackTitle;
  /** Each paragraph as its sentences, joined by one space. */
  paragraphs: ReadonlyArray<ReadonlyArray<string | Praise>>;
};

export const interviewFeedbackTemplateWords: Record<InterviewFeedbackTemplate, TemplateWords> = {
  finance: {
    label: "Finance / Accounting",
    paragraphs: [
      ["Thank you for your valuable time and participation in our interview process.", praise("We truly appreciate your technical knowledge, attention to detail, and professional experience.")],
      [
        praise("Although your profile made a positive impression, we have", "We have"),
        "decided to proceed with another candidate whose experience is more closely aligned with our current financial and operational requirements.",
      ],
      ["We would be pleased to consider your profile for future suitable opportunities at Sato Pharma."],
    ],
    title: "none",
  },
  general: {
    label: "Any other position",
    paragraphs: [
      ["Thank you for your valuable time and effort throughout our interview process."],
      [praise("We truly appreciate your qualifications, professional capabilities, and the positive impression you left during our discussions.")],
      [
        praise("Although we believe you have valuable potential, we have", "We have"),
        "decided to proceed with another candidate whose profile is more closely aligned with our current business requirements.",
      ],
      [
        praise("This decision does not diminish our appreciation of your capabilities."),
        "It would be our pleasure to keep your profile in our talent pool and consider you for the next suitable opportunity at Sato Pharma.",
      ],
      ["Thank you once again, and we wish you continued success in your professional journey."],
    ],
    title: "none",
  },
  human_resources: {
    label: "Human Resources",
    paragraphs: [
      ["Thank you for your time and participation in our recruitment process.", praise("We truly appreciate your HR knowledge, professional approach, and understanding of people management.")],
      [
        praise("Although you left a very positive impression, we have", "We have"),
        "decided to proceed with another candidate whose profile is more closely aligned with our current organizational needs and HR priorities.",
      ],
      ["It would be our pleasure to keep your profile in our talent pool for future opportunities within our Human Resources Department."],
    ],
    title: "none",
  },
  information_technology: {
    label: "IT / Software Development",
    paragraphs: [
      ["Thank you for your time and effort throughout our recruitment process.", praise("We highly appreciate your technical capabilities, problem-solving approach, and professional experience.")],
      [
        praise("While your profile demonstrated strong potential, we have", "We have"),
        "decided to proceed with another candidate whose skills are more closely aligned with our current technical requirements and project priorities.",
      ],
      ["We would be delighted to keep your profile in our talent pool for future opportunities."],
    ],
    title: "none",
  },
  medical_representative: {
    label: "Medical Representative",
    paragraphs: [
      ["We truly appreciate your time and effort throughout the interview process.", praise("We were impressed by your communication skills, potential, and enthusiasm for the Medical Representative position.")],
      [
        praise("Although you left a very positive impression, we have", "We have"),
        "decided to proceed with another candidate whose profile is more closely aligned with our current business and territory requirements.",
      ],
      ["We would be delighted to keep your profile in our talent pool and consider you for the next suitable opportunity at Sato Pharma."],
      ["Thank you once again, and we wish you continued success in your career."],
    ],
    title: "Dr",
  },
  office_coordinator: {
    label: "Office Coordinator",
    paragraphs: [
      ["Thank you for your time and effort throughout the interview process.", praise("We highly appreciate your professionalism, communication skills, and organizational capabilities.")],
      [
        praise("While you demonstrated valuable potential, we have", "We have"),
        "decided to proceed with another candidate whose profile is more closely aligned with our current administrative and operational requirements.",
      ],
      ["We would be delighted to keep your profile in our talent pool for the next suitable opportunity."],
    ],
    title: "none",
  },
  product_manager: {
    label: "Product Manager",
    paragraphs: [
      [
        "Thank you for the time and effort you invested throughout our interview process.",
        praise("We truly appreciate your marketing knowledge, strategic thinking, and professional experience."),
      ],
      [
        praise("Although you made a very positive impression, we have", "We have"),
        "decided to proceed with another candidate whose profile is more closely aligned with our current portfolio requirements and marketing strategy.",
      ],
      ["We would be delighted to consider your profile for the next suitable opportunity within our Marketing Department."],
    ],
    title: "Dr",
  },
  sales_manager: {
    label: "District Manager / Sales Manager",
    paragraphs: [
      [
        "Thank you for your valuable time and participation in our interview process.",
        praise("We highly appreciate your professional experience, leadership capabilities, and commercial mindset."),
      ],
      [
        praise("While your profile is highly valued, we have", "We have"),
        "decided to proceed with another candidate whose experience is more closely aligned with our current business priorities and sales objectives.",
      ],
      ["It would be our pleasure to keep your profile in our talent pool for future managerial opportunities at Sato Pharma."],
      ["We wish you continued professional success."],
    ],
    title: "Dr",
  },
  training: {
    label: "Training Department",
    paragraphs: [
      [
        "Thank you for your valuable time and effort.",
        praise("We were pleased to learn more about your training experience, presentation skills, and approach to employee development."),
      ],
      [
        praise("While we highly appreciate your capabilities, we have", "We have"),
        "decided to proceed with another candidate whose profile is more closely aligned with our current learning and development requirements.",
      ],
      ["We would be happy to keep your profile in our talent pool and reconnect when a suitable opportunity becomes available."],
    ],
    title: "Dr",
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
  if (/financ|accountant|accounting|accounts (payable|receivable)|treasur|auditor/u.test(title)) return "finance";
  if (/\bit\b|information technology|software|developer|programmer|system(s)? administrator/u.test(title)) return "information_technology";
  if (/(district|area|regional|national|field)( sales)? manager|sales (manager|supervisor)/u.test(title)) return "sales_manager";
  if (/(medical|med|sales) rep/u.test(title)) return "medical_representative";
  if (/coordinator|secretar|receptionist|administrat/u.test(title)) return "office_coordinator";
  return "general";
}

export const INTERVIEW_FEEDBACK_SUBJECT = "Interview Feedback | Sato Pharma";
/** The unified signature, a line each. */
export const INTERVIEW_FEEDBACK_SIGNATURE = ["Best regards,", "Human Resources Department", "Sato Pharma"] as const;

export type InterviewFeedbackMessage = {
  subject: string;
  /** "Dear Dr. Nevin," */
  salutation: string;
  paragraphs: string[];
  /** The whole message as plain text — WhatsApp's body and the preview. */
  text: string;
};

/** What the calendar calls somebody with no name on file; never a name to greet with. */
const NO_NAME = "unnamed candidate";

export function buildInterviewFeedbackMessage(input: {
  candidateName: string;
  template: InterviewFeedbackTemplate;
  title: InterviewFeedbackTitle;
  /** Whether the compliments are true of this candidate. */
  withPraise: boolean;
}): InterviewFeedbackMessage {
  const { candidateName, template, title, withPraise } = input;
  const name = candidateName.trim().toLowerCase() === NO_NAME ? "" : firstNameOf(candidateName).trim();
  const salutation = `Dear ${!name ? "candidate" : title === "none" ? name : `${title}. ${name}`},`;
  const paragraphs = interviewFeedbackTemplateWords[template].paragraphs
    .map((parts) =>
      parts
        .map((part) => (typeof part === "string" ? part : withPraise ? part.praise : part.otherwise))
        .filter(Boolean)
        .join(" "),
    )
    .filter(Boolean);
  return {
    paragraphs,
    salutation,
    subject: INTERVIEW_FEEDBACK_SUBJECT,
    text: [salutation, ...paragraphs, INTERVIEW_FEEDBACK_SIGNATURE.join("\n")].join("\n\n"),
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
  candidateName: string;
  /** The template the interview's own role opens on. */
  template: InterviewFeedbackTemplate;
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
