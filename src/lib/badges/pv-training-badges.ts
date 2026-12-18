// Which pharmacovigilance training sheets earn a badge, and for whom (owner, 15 Dec 2026: the "Training
// passed" badge from BOTH an HR-recorded pass and the signed PV training sheets). Pure: reads the sheet
// list the QPPV's evidence page already holds; the issuing is scripts/issue-pv-training-badges.ts.
//
// A sheet records ATTENDANCE, signed by the attendee, so the badge is "Pharmacovigilance training
// completed", never "passed". Only an attendee the sheet list ties to an employee (hrId set by hand
// against the master, 9 Nov 2026) earns one; an unmatched name earns nothing. One badge per person per
// training session (serial): two sheets of the same session never give a person two badges.

import { PV_TRAINING_SHEETS, type PvTrainingSheet } from "@/lib/pv-training/training-sheets";

export type PvTrainingBadgeCandidate = {
  hrId: string;
  /** The badge's source id — the session's serial, e.g. "01/2026". */
  sourceId: string;
  /** Shown on the badge: the session's title and printed date. */
  title: string;
};

const SHORT_MONTH: Record<string, string> = {
  April: "Apr", August: "Aug", December: "Dec", February: "Feb", January: "Jan", July: "Jul", June: "Jun",
  March: "Mar", May: "May", November: "Nov", October: "Oct", September: "Sep",
};

/** "Wednesday, 25 February 2026" → "25 Feb 2026"; anything else is kept as printed. */
export function pvSheetDayLabel(printed: string): string {
  const match = /(\d{1,2}) ([A-Z][a-z]+) (\d{4})/.exec(printed);
  if (!match || !SHORT_MONTH[match[2]]) return printed.trim();
  return `${Number(match[1])} ${SHORT_MONTH[match[2]]} ${match[3]}`;
}

const MONTH_NUMBER: Record<string, string> = {
  April: "04", August: "08", December: "12", February: "02", January: "01", July: "07", June: "06",
  March: "03", May: "05", November: "11", October: "10", September: "09",
};

/** "Wednesday, 25 February 2026" → "2026-02-25", so a sheet sorts beside the passes HR records; null if unreadable. */
export function pvSheetIsoDay(printed: string): string | null {
  const match = /(\d{1,2}) ([A-Z][a-z]+) (\d{4})/.exec(printed);
  if (!match || !MONTH_NUMBER[match[2]]) return null;
  return `${match[3]}-${MONTH_NUMBER[match[2]]}-${match[1].padStart(2, "0")}`;
}

export function pvTrainingBadgeTitle(sheet: Pick<PvTrainingSheet, "title" | "date">): string {
  return `${sheet.title.trim()}, ${pvSheetDayLabel(sheet.date)}`;
}

export function pvTrainingBadgeCandidates(sheets: readonly PvTrainingSheet[] = PV_TRAINING_SHEETS): PvTrainingBadgeCandidate[] {
  const seen = new Set<string>();
  const out: PvTrainingBadgeCandidate[] = [];
  for (const sheet of sheets) {
    for (const attendee of sheet.attendees) {
      const hrId = attendee.hrId?.trim();
      if (!hrId) continue;
      const key = `${sheet.serial}\n${hrId.toUpperCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ hrId, sourceId: sheet.serial, title: pvTrainingBadgeTitle(sheet) });
    }
  }
  return out;
}
