// SAVE A COLLEAGUE TO THE PHONE'S CONTACTS IN ONE TAP — a vCard (owner, 15 Dec 2026, free integration #2).
//
// The admin topbar's quick card already shows a colleague's work email and mobile. "Save contact" hands
// the phone a .vcf file built from THAT SAME CARD (`toQuickCard`), so it can carry nothing the card does
// not already show: no pay, no bank, no national ID, no personal email — the guard the quick card's own
// test pins applies here unchanged. Who may fetch whose card is decided by the route, with the
// directory's own read check and filter (app/api/employees/quick-card/vcard/route.ts).
//
// vCard 3.0, not 4.0: it is the version every phone imports without asking (iOS Contacts, Android's
// Contacts and Google Contacts, Outlook). Lines end in CRLF and long lines fold at 75 octets (RFC 6350
// §3.2 and RFC 2426 §2.6), and text values escape backslash, comma, semicolon and newline.

import type { EmployeeQuickCard } from "@/lib/employees/quick-card";
import { egyptianMobile } from "@/lib/phone/egypt-phone";

export const VCARD_ORGANISATION = "Sato Pharma";

export type ContactVCardSource = Pick<EmployeeQuickCard, "displayName" | "email" | "jobTitle" | "mobile" | "placeLabel">;

function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

/** Fold a content line at 75 octets, never inside a UTF-8 character (Arabic names are 2 bytes a letter). */
function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    const limit = parts.length === 0 ? 75 : 74; // a continuation line starts with one space
    if (currentBytes + size > limit) {
      parts.push(current);
      current = "";
      currentBytes = 0;
    }
    current += char;
    currentBytes += size;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

/** The international form a phone stores best: +20 for an Egyptian mobile, the number as written otherwise. */
export function vCardPhone(mobile: string | null): string | null {
  if (!mobile) return null;
  return egyptianMobile(mobile) ?? (mobile.replace(/[^\d+]/g, "") || null);
}

/** The .vcf text for one colleague's quick card. */
export function buildContactVCard(card: ContactVCardSource): string {
  const name = card.displayName.trim();
  const words = name.split(/\s+/).filter(Boolean);
  const family = words.length > 1 ? words[words.length - 1] : "";
  const given = words.length > 1 ? words.slice(0, -1).join(" ") : name;
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN;CHARSET=UTF-8:${escapeText(name)}`,
    `N;CHARSET=UTF-8:${escapeText(family)};${escapeText(given)};;;`,
    `ORG;CHARSET=UTF-8:${escapeText(VCARD_ORGANISATION)}${card.placeLabel ? `;${escapeText(card.placeLabel)}` : ""}`,
  ];
  if (card.jobTitle) lines.push(`TITLE;CHARSET=UTF-8:${escapeText(card.jobTitle)}`);
  const phone = vCardPhone(card.mobile);
  if (phone) lines.push(`TEL;TYPE=CELL,VOICE:${phone}`);
  if (card.email) lines.push(`EMAIL;TYPE=INTERNET,WORK:${card.email}`);
  lines.push("END:VCARD");
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

/** A plain file name for the download, e.g. "Rana Adel.vcf"; Arabic letters kept, path characters out. */
export function vCardFileName(displayName: string): string {
  const clean = displayName.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim();
  return `${clean || "Contact"}.vcf`;
}
