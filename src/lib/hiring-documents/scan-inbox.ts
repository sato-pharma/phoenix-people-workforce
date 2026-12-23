// ─────────────────────────────────────────────────────────────────────────────────────────────
// The office scanner's inbox, the server half: a scanned file is read, matched to one employee and one checklist
// slot, and filed through the SAME `attachHiringDocumentFiles` an HR upload uses, so its access check, private
// bucket, tick and audit row are the ones already in force. When Phoenix is not sure it files nothing and keeps
// nothing: the file stays on the scanning computer and the screen asks.
// ─────────────────────────────────────────────────────────────────────────────────────────────

import { DEPARTED_EMPLOYMENT_STATUSES, isTerminalEmploymentStatus } from "@/lib/auth/session-lifecycle";
import type { AccessContext } from "@/lib/auth/permissions";
import { resolveEmployeeDisplayName } from "@/lib/employees/display-name";
import { cleanNationalId } from "@/lib/hiring-documents/document-reader";
import { assertHiringDocumentFileAllowed, downloadHiringDocumentFile } from "@/lib/hiring-documents/file-storage";
import { decideScan, type ScanInboxAnswer, type ScanRosterPerson } from "@/lib/hiring-documents/scan-match";
import { openScan, readScan, type ScanReaderSlot } from "@/lib/hiring-documents/scan-reader";
import { attachHiringDocumentFiles } from "@/lib/hiring-documents/service";
import { canonicalHrIdForDisplay } from "@/lib/hr-id";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type RosterRow = {
  employment_status: string | null;
  full_name: string | null;
  hr_id: string;
  name_ar: string | null;
  national_id: string | null;
  nickname: string | null;
};

export type ScanInboxPerson = ScanRosterPerson & { displayName: string };

/** Everyone a scanned paper can belong to: who works here, and who left. Payroll placeholders are nobody. */
export async function loadScanRoster(): Promise<ScanInboxPerson[]> {
  const db = getSupabaseAdmin();
  const [employees, cards] = await Promise.all([
    db.from("employees").select("hr_id,full_name,nickname,name_ar,national_id,employment_status").order("hr_id", { ascending: true }).limit(5000),
    db.from("employee_id_card_names").select("hr_id,name_ar").limit(5000),
  ]);
  if (employees.error) throw new Error(employees.error.message);
  // A second spelling only: without it the employee record's own Arabic name still matches.
  if (cards.error) logError("Could not read the ID card names for the scan inbox", { error: new Error(cards.error.message), labels: { event: "scan_inbox_card_names_failed" } });
  const cardNames = new Map(((cards.data ?? []) as Array<{ hr_id: string; name_ar: string | null }>).map((row) => [row.hr_id, row.name_ar]));

  return ((employees.data ?? []) as RosterRow[]).flatMap((row) => {
    const fullName = row.full_name?.trim();
    const hrId = canonicalHrIdForDisplay(row.hr_id);
    const status = String(row.employment_status ?? "").trim().toLowerCase();
    const current = !isTerminalEmploymentStatus(status);
    if (!fullName || !hrId || (!current && !DEPARTED_EMPLOYMENT_STATUSES.has(status))) return [];
    return [
      {
        current,
        displayName: resolveEmployeeDisplayName(fullName, row.nickname),
        fullName,
        hrId,
        namesAr: [row.name_ar, cardNames.get(row.hr_id)].filter((value): value is string => Boolean(value?.trim())),
        nationalId: cleanNationalId(row.national_id) || null,
      },
    ];
  });
}

export type ScanInboxSlot = ScanReaderSlot & { needsSignature: boolean };

export async function loadScanSlots(): Promise<ScanInboxSlot[]> {
  const { data, error } = await getSupabaseAdmin()
    .from("hiring_document_definitions")
    .select("id,name,description,document_group,hiring_pack_document,joining_form_upload")
    .eq("is_active", true)
    .order("display_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw new Error(error.message);
  return (
    (data ?? []) as Array<{
      description: string | null;
      document_group: string | null;
      hiring_pack_document: string | null;
      id: string;
      joining_form_upload: string | null;
      name: string;
    }>
  ).map((row) => ({
    description: row.description,
    hiringPackDocument: row.hiring_pack_document,
    id: row.id,
    joiningFormUpload: row.joining_form_upload,
    name: row.name,
    // The papers a person brings are issued by somebody else; the ones the company prints wait for a signature.
    needsSignature: row.document_group === "onboarding" || row.document_group === "offboarding",
  }));
}

/** The same file already in the same place, byte for byte: a folder read twice must not file a paper twice. */
async function findSameFile(employeeHrId: string, documentId: string, bytes: Buffer): Promise<string | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("hiring_document_files")
    .select("id,storage_path")
    .eq("employee_hr_id", employeeHrId)
    .eq("document_id", documentId)
    .eq("size_bytes", bytes.length)
    .limit(3);
  if (error) throw new Error(error.message);
  for (const row of (data ?? []) as Array<{ id: string; storage_path: string }>) {
    if ((await downloadHiringDocumentFile(row.storage_path)).equals(bytes)) return row.id;
  }
  return null;
}

export async function receiveScan(
  access: AccessContext,
  file: { bytes: Buffer; contentType: string; fileName: string },
): Promise<ScanInboxAnswer> {
  const contentType = file.contentType.trim().toLowerCase();
  assertHiringDocumentFileAllowed({ contentType, size: file.bytes.length });

  const [roster, slots] = await Promise.all([loadScanRoster(), loadScanSlots()]);
  // A damaged or locked PDF cannot be opened. That is a question for the person, never an error page.
  const scan = await openScan({ bytes: file.bytes, contentType }).catch(() => null);
  const read = scan ? await readScan({ bytes: scan.bytes, contentType }, slots) : null;
  if (!scan || !read) {
    return { documentId: null, employeeHrId: null, nameOnPaper: null, outcome: "check", reason: "not_read" };
  }

  const decision = decideScan({ pageCount: scan.pageCount, read, roster, slots });
  if (decision.action === "check") {
    return {
      documentId: decision.documentId,
      employeeHrId: decision.employeeHrId,
      nameOnPaper: read.nameAr ?? read.nameEn,
      outcome: "check",
      reason: decision.reason,
    };
  }

  const { documentId, employeeHrId } = decision;
  const filed = {
    documentId,
    documentName: slots.find((slot) => slot.id === documentId)?.name ?? "",
    employeeHrId,
    employeeName: roster.find((person) => person.hrId === employeeHrId)?.displayName ?? "",
    matchedBy: decision.matchedBy,
  };
  const same = await findSameFile(employeeHrId, documentId, file.bytes);
  if (same) return { ...filed, fileId: same, outcome: "already_on_file" };

  const [stored] = await attachHiringDocumentFiles(access, {
    documentId,
    employeeHrId,
    matchedBy: decision.matchedBy,
    mode: "upload",
    pages: [{ bytes: file.bytes, contentType, fileName: file.fileName, pageCount: scan.pageCount }],
    uploadedByHrId: access.hrId ?? null,
  });
  if (!stored) throw new Error("The paper was not stored. Scan it again.");
  return { ...filed, fileId: stored.id, outcome: "filed" };
}
