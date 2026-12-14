/**
 * Digits as 0–9, whatever keyboard typed them — the one copy every phone cleaner starts from.
 *
 * An Arabic keyboard types a phone as ٠١٢٢… (Arabic-Indic) or ۰۱۲۲… (Persian), and can leave invisible
 * direction marks around it. A cleaner that strips "every non-digit" with `\D` throws those digits away
 * and keeps NOTHING, so the number is lost, not merely left unformatted (14 Dec 2026: the recruitment and
 * WhatsApp-approvals cleaners both did this).
 *
 * This file imports nothing, so a "use client" component may use it without carrying the phone library.
 */

const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
/** The invisible direction marks an Arabic keyboard can leave around a number. */
const DIRECTION_MARKS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** The text with Arabic-Indic and Persian digits as 0–9 and no invisible direction marks. */
export function westernDigits(value: string | null | undefined): string {
  return (value ?? "").replace(DIRECTION_MARKS, "").replace(ARABIC_DIGITS, (d) => String((d.charCodeAt(0) & 0xf) % 10));
}
