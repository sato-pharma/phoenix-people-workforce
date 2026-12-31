/**
 * PV Training Evidence — the signed pharmacovigilance training sheets, for the QPPV only.
 *
 * CLIENT-SAFE: no Supabase import and no server-only module, so the page, the search box and the
 * tests all read the same shapes and the same gate.
 *
 * ── What the owner asked for (2026-11-09) ──────────────────────────────────────────────────────
 *
 *   "In [the QPPV's] account, only in [that] account. Those are evidence of training …
 *    She types a name, any name from this PDF, then the full sheet appear … The photo itself will
 *    appear … and a table will render with the person details … Don't make it over engineer."
 *
 * And, asked how to show the people the employee record cannot place: "don't put status beside
 * anyone. Don't put status. She has a combo box. She type a name, a drop list appear. She choose
 * the name, the page render, only." So the page carries NO employment status for anyone.
 *
 * ── Where the names and the scans are ─────────────────────────────────────────────────────────
 *
 * 🔴 NOT HERE. This repository is public, and a sheet carries names, titles and real signatures
 * (owner, 31 December 2026). This file holds the sessions alone: serial, day, title and place. The
 * scans (`sheet-NN.jpg`) and who signed each one (`attendees.json`: page -> name, title, HR id) are
 * in the private bucket "pv-training-evidence", read by src/lib/pv-training/server.ts. A NEW SHEET is
 * three things: its scan and its names uploaded there, and its session here.
 *
 * ── How a name is tied to a person ────────────────────────────────────────────────────────────
 *
 * `hrId` was matched by hand against the employee master, one row at a time, and is used for one
 * thing only: two spellings on two sheets are one person with two sheets. `null` means the sheet's
 * name matched nobody on the master. A crossed-out row did not attend and is left out. A person
 * re-hired under a new HR id keeps the first one here, so their sheets read as one person.
 */

export { canOpenPvTrainingEvidence, PV_TRAINING_EVIDENCE_HR_IDS } from "@/lib/pv-training/access";

export type PvTrainingAttendee = {
  /** The name exactly as the sheet prints it — what the QPPV types. */
  readonly name: string;
  /** The title as the sheet prints it. */
  readonly title: string;
  /** The employee master's HR id, or null when the name matched nobody on the master. */
  readonly hrId: string | null;
};

/** What a session's sheet says about itself. Nothing personal. */
export type PvTrainingSession = {
  readonly serial: string;
  /** The date as the sheet prints it. */
  readonly date: string;
  readonly time: string;
  readonly title: string;
  readonly location: string;
};

export type PvTrainingSheet = PvTrainingSession & {
  /** The page of the scan, 1-based — also the image file `sheet-NN.jpg`. */
  readonly page: number;
  readonly attendees: readonly PvTrainingAttendee[];
};

/** Every session, with the pages of the scan it covers. Pages 1–30 are his first scan, 31–32 his second. */
export const PV_TRAINING_SESSIONS: readonly (PvTrainingSession & { readonly pages: readonly number[] })[] = [
  {
    pages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
    serial: "01/2026",
    date: "Wednesday, 25 February 2026",
    time: "2:00 to 3:00 PM",
    title: "PV training for all departments",
    location: "Concorde El Salam Hotel",
  },
  {
    pages: [22],
    serial: "09/2026",
    date: "Wednesday, 14 October 2026",
    time: "12:00 to 12:30 PM",
    title: "Pharmacovigilance (PV) orientation for newly hired medical reps",
    location: "302 labs coworking space",
  },
  {
    pages: [23],
    serial: "05/2026",
    date: "Sunday, 13 September 2026",
    time: "1:00 to 1:30 PM",
    title: "Office services – Pharmacovigilance (PV) Interaction Training",
    location: "Scientific office",
  },
  {
    pages: [24],
    serial: "04/2026",
    date: "Sunday, 13 September 2026",
    time: "12:00 to 12:30 PM",
    title: "Legal and financial – Pharmacovigilance (PV) Interaction Training",
    location: "Scientific office",
  },
  {
    pages: [25],
    serial: "03/2026",
    date: "Thursday, 10 September 2026",
    time: "1:30 to 2:00 PM",
    title: "Sales & Marketing – Pharmacovigilance (PV) Interaction Training",
    location: "Scientific office",
  },
  {
    pages: [26],
    serial: "02/2026",
    date: "Monday, 04 May 2026",
    time: "10:30 to 11:00 AM",
    title: "PV training for newly hired medical representatives",
    location: "Scientific office",
  },
  {
    pages: [27],
    serial: "08/2026",
    date: "Monday, 28 September 2026",
    time: "2:00 to 3:00 PM",
    title: "Pharmacovigilance (PV) and HR department interaction",
    location: "Scientific office",
  },
  {
    pages: [28],
    serial: "07/2026",
    date: "Sunday, 23 September 2026",
    time: "2:00 to 3:00 PM",
    title: "Pharmacovigilance (PV) and HR department interaction",
    location: "Scientific office",
  },
  {
    pages: [29],
    serial: "06/2026",
    date: "Sunday, 16 September 2026",
    time: "10:45 to 11:30 AM",
    title: "Pharmacovigilance (PV) Interaction Training for newly hired",
    location: "Scientific office",
  },
  {
    pages: [30],
    serial: "10/2026",
    date: "Wednesday, 04 November 2026",
    time: "10:00 to 11:30 AM",
    title: "Pharmacovigilance (PV) orientation",
    location: "Scientific office",
  },
  {
    pages: [31, 32],
    serial: "11/2026",
    date: "Wednesday, 11 November 2026",
    time: "10:30 to 11:00 AM",
    title: "Pharmacovigilance (PV) orientation",
    location: "Geo workstation",
  },
];

/** The sheets in page order, each with who signed it. A page with no names on file is an error, never an empty sheet. */
export function buildPvTrainingSheets(attendeesByPage: Readonly<Record<string, readonly PvTrainingAttendee[]>>): PvTrainingSheet[] {
  return PV_TRAINING_SESSIONS.flatMap(({ pages, ...session }) =>
    pages.map((page) => {
      const attendees = attendeesByPage[String(page)];
      if (!attendees?.length) throw new Error(`The names on training sheet ${page} could not be read.`);
      return { ...session, attendees, page };
    }),
  ).sort((a, b) => a.page - b.page);
}

/** One person the QPPV can pick, with every sheet that carries them. */
export type PvTrainingPerson = {
  /** Stable key for the URL: the HR id when there is one, else the folded name. */
  readonly key: string;
  /** The sheet's spelling — the first one met, in sheet order. */
  readonly name: string;
  readonly hrId: string | null;
  readonly appearances: readonly { readonly sheet: PvTrainingSheet; readonly attendee: PvTrainingAttendee }[];
};

function foldName(name: string): string {
  return name.toLowerCase().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
}

/** Every person on every sheet, one entry each — a name on two sheets is one person with two sheets. */
export function listPvTrainingPeople(sheets: readonly PvTrainingSheet[]): PvTrainingPerson[] {
  const byKey = new Map<string, { name: string; hrId: string | null; appearances: PvTrainingPerson["appearances"][number][] }>();
  for (const sheet of sheets) {
    for (const attendee of sheet.attendees) {
      const key = attendee.hrId ? attendee.hrId.toUpperCase() : foldName(attendee.name);
      const existing = byKey.get(key);
      if (existing) {
        existing.appearances.push({ sheet, attendee });
      } else {
        byKey.set(key, { name: attendee.name, hrId: attendee.hrId, appearances: [{ sheet, attendee }] });
      }
    }
  }
  return Array.from(byKey, ([key, value]) => ({ key, ...value })).sort((a, b) => a.name.localeCompare(b.name));
}

export function findPvTrainingPerson(key: string | null | undefined, sheets: readonly PvTrainingSheet[]): PvTrainingPerson | null {
  const wanted = String(key ?? "").trim();
  if (!wanted) return null;
  return listPvTrainingPeople(sheets).find((person) => person.key.toLowerCase() === wanted.toLowerCase()) ?? null;
}

/** The scan's file name for a page — `sheet-07.jpg`. */
export function pvTrainingSheetFileName(page: number): string {
  return `sheet-${String(page).padStart(2, "0")}.jpg`;
}
