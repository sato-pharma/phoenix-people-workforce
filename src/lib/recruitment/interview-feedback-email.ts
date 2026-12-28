// Recruitment — the interview feedback as an e-mail, in the SATO letter (SATO-DIS-2026-01), like every
// e-mail the Interview Calendar sends (owner, 2026-09-19). PURE: no database, no clock.

import { escapeHtml } from "@/lib/hiring-pack/render-shared";
import type { InterviewFeedbackMessage } from "@/lib/recruitment/interview-feedback";
import { renderSatoEmail } from "@/lib/sato-email/render";

export function renderInterviewFeedbackEmail(message: InterviewFeedbackMessage): { html: string; text: string } {
  return renderSatoEmail({
    bodyHtml: [message.salutation, ...message.paragraphs].map((line) => `<p>${escapeHtml(line)}</p>`).join(""),
    footnote: "This message was sent to you personally by Sato Pharma Human Resources.",
    kicker: "Interview feedback",
    signOff: "Human Resources",
    subject: message.subject,
  });
}
