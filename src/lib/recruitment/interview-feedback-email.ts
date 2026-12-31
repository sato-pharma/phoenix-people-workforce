// Recruitment — the interview feedback as an e-mail, in the SATO letter (SATO-DIS-2026-01), like every
// e-mail the Interview Calendar sends (owner, 2026-09-19). PURE: no database, no clock.

import { escapeHtml } from "@/lib/hiring-pack/render-shared";
import { INTERVIEW_FEEDBACK_SIGNATURE, type InterviewFeedbackMessage } from "@/lib/recruitment/interview-feedback";
import { renderSatoEmail } from "@/lib/sato-email/render";

export function renderInterviewFeedbackEmail(message: InterviewFeedbackMessage): { html: string; text: string } {
  // The signature is the owner's own three lines, so it is part of the body: the letter's built-in
  // sign-off opens "Regards,".
  const [regards, department, company] = INTERVIEW_FEEDBACK_SIGNATURE;
  return renderSatoEmail({
    bodyHtml:
      [message.salutation, ...message.paragraphs].map((line) => `<p>${escapeHtml(line)}</p>`).join("") +
      `<p>${escapeHtml(regards)}<br><strong>${escapeHtml(department)}</strong><br>${escapeHtml(company)}</p>`,
    footnote: "This message was sent to you personally by Sato Pharma Human Resources.",
    kicker: "Human Resources",
    signOff: "",
    subject: message.subject,
  });
}
