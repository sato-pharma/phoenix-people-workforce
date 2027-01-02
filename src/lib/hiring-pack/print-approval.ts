// PRINTING WAITS FOR THE REQUIRED HIRING PAPERS (owner, 2027-01-01, for the Talent Acquisition seat): she prints
// HR Forms for a person whose required hiring documents are all in. For anybody else she asks, and the HR Manager's
// approval opens that one person's papers to her.
//
// The rules, pure: no database and no React, so the screen, the store and the test read the same ones. The store that
// reads the records is `print-approval-store.ts`; the routes that refuse are the boundary.
//
// "ALL IN" IS THE HIRING DOCUMENTS MODULE'S OWN WORD "Complete": every slot in the Required group ticked as received
// AND holding a file. A tick with no file is not an upload. Papers signed on joining (the contract itself) are another
// group and never count, or nobody could print the first contract.

import { hiringDocumentSignal, LAST_EMPLOYER_CLEARANCE } from "@/lib/hiring-documents/readiness-signal";

/** The seat this holds: Talent Acquisition. Every other seat prints as before. */
export function printsOnlyCompletePeople(role: string | null | undefined): boolean {
  return String(role ?? "") === "HR Resourcing";
}

export type RequiredSlot = { id: string; name: string; uploadKey: string | null };

/** What is on record for one slot of one person. */
export type SlotStanding = { files: number; submitted: boolean };

/**
 * The names of the required papers one person still owes. Military service is asked of men only, and the last
 * employer's clearance of nobody in a first job (HR's tick in Hiring Documents; owner, 2027-01-01).
 */
export function missingRequiredPapers(
  slots: readonly RequiredSlot[],
  standing: ReadonlyMap<string, SlotStanding>,
  person: { firstJob: boolean; gender: string | null | undefined },
): string[] {
  const female = String(person.gender ?? "").trim().toLowerCase() === "female";
  return slots
    .filter((slot) => !(female && slot.uploadKey === "military_status"))
    .filter((slot) => !(person.firstJob && slot.uploadKey === LAST_EMPLOYER_CLEARANCE))
    .filter((slot) => {
      const held = standing.get(slot.id);
      return (
        hiringDocumentSignal({
          dueDate: null,
          fileCount: held?.files ?? 0,
          status: held?.submitted ? "submitted" : "pending",
        }) !== "complete"
      );
    })
    .map((slot) => slot.name);
}

export type PrintRequestStatus = "approved" | "pending" | "rejected";

/** Whether one person's papers may be printed by the viewer, and what stands in the way. */
export type PrintLock =
  | { locked: false }
  | { locked: true; missing: string[]; request: { askedAt: string; status: PrintRequestStatus } | null };

/** Complete papers open printing by themselves; otherwise only the newest request, and only when approved. */
export function printLockOf(missing: string[], request: { askedAt: string; status: PrintRequestStatus } | null): PrintLock {
  if (missing.length === 0 || request?.status === "approved") return { locked: false };
  return { locked: true, missing, request };
}

/** What a refused print says. */
export function printRefusal(lock: Extract<PrintLock, { locked: true }>): string {
  return lock.request?.status === "pending"
    ? "This is waiting for the HR Manager's approval to print."
    : `Printing needs the HR Manager's approval. Required documents still missing: ${lock.missing.join(", ")}.`;
}

/** What the HR Manager reads on one waiting request. */
export type WaitingPrintRequest = {
  askedAt: string;
  askedBy: string;
  employee: string;
  employeeHrId: string;
  id: string;
  missing: string[];
  paper: string | null;
};

const BLANK_PRINT_MESSAGE = "Not approved for printing. The required hiring documents are not complete.";

/**
 * The same page, to read and fill, that prints as one line of text. The preview is the paper itself, so without this
 * the browser's own Print would put it on a printer with no approval.
 */
export function withPrintingBlocked(html: string): string {
  const style =
    "<style data-print-blocked>@media print{html body>*{display:none!important}" +
    `html body::before{content:"${BLANK_PRINT_MESSAGE}";display:block!important;font:16px sans-serif;padding:20mm}}</style>`;
  // The LAST </head>: a paper's own text never carries one, and the last rule on the page wins.
  const at = html.lastIndexOf("</head>");
  return at < 0 ? `${html}${style}` : `${html.slice(0, at)}${style}${html.slice(at)}`;
}
