// Recruitment / ATS — whether a WhatsApp number is a FORWARDER's: a number that sent CVs for several
// different people, so a message to it about one of them would reach the wrong person. Pure, so the
// tests can call it; the read lives in `isForwarderNumber` (whatsapp-rejection-message.ts).
//
// THE BUG THIS ENDS (owner, 19 Dec 2026: "Fix the forwarder check"). The check used to call a number
// a forwarder's as soon as its CVs had become ANY other candidate record. One applicant who sends two
// files — an Arabic and an English CV, a CV and a cover letter — gets two records until somebody
// merges them, and both of them were then refused "Ask again" and the rejection message as if a
// stranger owned their own phone. That night it refused Kamal Shaker and Andrew Magdy, and 15 more
// numbers on production had the same shape.
//
// WHAT TELLS THE TWO APART, measured on production the same night. Every number whose CVs became two
// or more records was read: on the two real forwarders' numbers every record carries a DIFFERENT
// phone and none carries the sender's own; on each of the other 15 every record carries ONE phone,
// and it is the sender's. So another record is the same person only when it, and the candidate being
// written to, both carry the sender's own number as their phone. Anything less stays a forwarder:
// a friend who sends their own CV and then someone else's still keeps the second person out.

import { normalizePhone } from "@/lib/recruitment/candidate-matching";

export type ForwarderCheckRecord = { phone: string | null; whatsapp: string | null };

/** Whether this record's own phone, or its WhatsApp number, IS the sender's number. */
export function recordCarriesNumber(record: ForwarderCheckRecord, waId: string): boolean {
  const sender = normalizePhone(waId);
  if (!sender) return false;
  return [record.phone, record.whatsapp].some((value) => normalizePhone(value) === sender);
}

/**
 * True when the number `waId` sent CVs for somebody other than `candidate`. `others` are the OTHER
 * candidate records this number's CVs became (a record that no longer exists is left out by the
 * caller). No other record: not a forwarder.
 */
export function isForwarderByRecords(input: {
  waId: string;
  candidate: ForwarderCheckRecord;
  others: readonly ForwarderCheckRecord[];
}): boolean {
  if (input.others.length === 0) return false;
  if (!recordCarriesNumber(input.candidate, input.waId)) return true;
  return input.others.some((other) => !recordCarriesNumber(other, input.waId));
}
