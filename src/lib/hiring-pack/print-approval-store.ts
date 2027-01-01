// Who may print whose HR papers, and the requests that open them (rules: `print-approval.ts`).
//
// A READ THAT FAILS REFUSES THE PRINT. Every function here throws rather than answer "open": the seat is held to
// complete papers, and an outage is not one.

import { writeAuditLog } from "@/lib/admin/audit";
import { raiseApproval } from "@/lib/approvals/raise-approval";
import type { AccessContext } from "@/lib/auth/permissions";
import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { documentLabel, type PrintableDocument } from "@/lib/hiring-pack/document-registry";
import {
  missingRequiredPapers,
  printLockOf,
  printRefusal,
  printsOnlyCompletePeople,
  type PrintLock,
  type PrintRequestStatus,
  type RequiredSlot,
  type SlotStanding,
  type WaitingPrintRequest,
} from "@/lib/hiring-pack/print-approval";
import { canonicalHrIdKey, hrIdForStorage, hrIdLookupKeys } from "@/lib/hr-id";
import { conflictError, forbiddenError, notFoundError } from "@/lib/http/api-errors";
import { afterResponse } from "@/lib/http/after-response";
import { resolveHrIdsForRole } from "@/lib/notifications/role-recipients";
import { logError } from "@/lib/observability/log";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const TABLE = "hr_form_print_requests";
const OPEN: PrintLock = { locked: false };
/** PostgREST puts an .in() list in the address, so a long list is read in parts. */
const CHUNK = 50;

const keyOf = (hrId: string) => canonicalHrIdKey(hrId) ?? hrId;

function rowsOf<T>(result: { data: unknown; error: { message: string } | null }): T[] {
  if (result.error) throw new Error(result.error.message);
  return (result.data ?? []) as T[];
}

type Person = { hrId: string; lock: PrintLock };

/** The lock of each person for one requester, by canonical HR ID. An HR ID that is nobody's is left out. */
async function readPeople(hrIds: readonly string[], requesterHrId: string | null | undefined): Promise<Map<string, Person>> {
  const client = getSupabaseAdmin();
  const slotRows = rowsOf<{ id: string; joining_form_upload: string | null; name: string }>(
    await client
      .from("hiring_document_definitions")
      .select("id,name,joining_form_upload")
      .eq("is_active", true)
      .eq("is_exit_document", false)
      .eq("document_group", "required")
      .order("display_order", { ascending: true }),
  );
  // No required paper at all is a list nobody set up, never "everybody is complete".
  if (slotRows.length === 0) throw new Error("The required hiring documents could not be read.");
  const slots: RequiredSlot[] = slotRows.map((row) => ({ id: row.id, name: row.name.trim(), uploadKey: row.joining_form_upload }));
  const slotIds = slots.map((slot) => slot.id);
  const requester = hrIdForStorage(requesterHrId);

  const people = new Map<string, Person>();
  for (let start = 0; start < hrIds.length; start += CHUNK) {
    const keys = [...new Set(hrIds.slice(start, start + CHUNK).flatMap((hrId) => hrIdLookupKeys(hrId)))];
    if (keys.length === 0) continue;
    const [employees, firstJobs, statuses, files, requests] = await Promise.all([
      client.from("employees").select("hr_id,gender").in("hr_id", keys),
      client.from("hiring_document_employee_notes").select("employee_hr_id").in("employee_hr_id", keys).eq("first_job", true),
      client
        .from("hiring_document_statuses")
        .select("employee_hr_id,document_id,status")
        .in("employee_hr_id", keys)
        .in("document_id", slotIds),
      client
        .from("hiring_document_files")
        .select("employee_hr_id,document_id")
        .in("employee_hr_id", keys)
        .in("document_id", slotIds),
      requester
        ? client
            .from(TABLE)
            .select("employee_hr_id,status,created_at")
            .in("employee_hr_id", keys)
            .eq("requested_by_hr_id", requester)
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ]);

    const standing = new Map<string, Map<string, SlotStanding>>();
    const slotOf = (hrId: string, documentId: string): SlotStanding => {
      const mine = standing.get(keyOf(hrId)) ?? new Map<string, SlotStanding>();
      standing.set(keyOf(hrId), mine);
      const held = mine.get(documentId) ?? { files: 0, submitted: false };
      mine.set(documentId, held);
      return held;
    };
    for (const row of rowsOf<{ document_id: string; employee_hr_id: string; status: string | null }>(statuses)) {
      if (row.status === "submitted") slotOf(row.employee_hr_id, row.document_id).submitted = true;
    }
    for (const row of rowsOf<{ document_id: string; employee_hr_id: string }>(files)) {
      slotOf(row.employee_hr_id, row.document_id).files += 1;
    }
    const newest = new Map<string, { askedAt: string; status: PrintRequestStatus }>();
    for (const row of rowsOf<{ created_at: string; employee_hr_id: string; status: PrintRequestStatus }>(requests)) {
      const key = keyOf(row.employee_hr_id);
      if (!newest.has(key)) newest.set(key, { askedAt: row.created_at, status: row.status });
    }
    const firstJobbers = new Set(rowsOf<{ employee_hr_id: string }>(firstJobs).map((row) => keyOf(row.employee_hr_id)));
    for (const row of rowsOf<{ gender: string | null; hr_id: string }>(employees)) {
      const key = keyOf(row.hr_id);
      const missing = missingRequiredPapers(slots, standing.get(key) ?? new Map(), {
        firstJob: firstJobbers.has(key),
        gender: row.gender,
      });
      people.set(key, { hrId: row.hr_id, lock: printLockOf(missing, newest.get(key) ?? null) });
    }
  }
  return people;
}

/** One person's lock for this viewer. Every seat but Talent Acquisition is open, with no read at all. */
export async function printLockFor(access: AccessContext, hrId: string): Promise<PrintLock> {
  if (!printsOnlyCompletePeople(access.role)) return OPEN;
  const person = (await readPeople([hrId], access.hrId)).get(keyOf(hrId));
  if (!person) throw notFoundError("That employee does not exist.");
  return person.lock;
}

/** Refuses a print the viewer may not make. */
export async function assertPrintOpen(access: AccessContext, hrId: string): Promise<void> {
  const lock = await printLockFor(access, hrId);
  if (lock.locked) throw forbiddenError(printRefusal(lock));
}

/** The same for a paper naming several people: one who is not open refuses the whole paper. */
export async function assertPrintOpenForAll(access: AccessContext, hrIds: readonly string[]): Promise<void> {
  if (!printsOnlyCompletePeople(access.role) || hrIds.length === 0) return;
  const people = await readPeople(hrIds, access.hrId);
  const shut = hrIds.filter((hrId) => people.get(keyOf(hrId))?.lock.locked !== false).length;
  if (shut > 0) {
    throw forbiddenError(
      `${shut} of the chosen people ${shut === 1 ? "has" : "have"} required documents missing. Ask for the HR Manager's approval on HR Forms first.`,
    );
  }
}

/** A paper typed in by hand names nobody on record, so there are no documents to be complete. */
export function assertMayTypePaperByHand(access: Pick<AccessContext, "role">): void {
  if (printsOnlyCompletePeople(access.role)) {
    throw forbiddenError("A paper typed in by hand is not printed from this account. Choose the employee on HR Forms.");
  }
}

/** Ask the HR Manager to open one person's papers. Asking twice while it waits is one request. */
export async function askToPrint(access: AccessContext, hrId: string, document: PrintableDocument | null): Promise<PrintLock> {
  const requester = hrIdForStorage(access.hrId);
  if (!printsOnlyCompletePeople(access.role) || !requester) throw forbiddenError("This account prints without asking.");
  const person = (await readPeople([hrId], requester)).get(keyOf(hrId));
  if (!person) throw notFoundError("That employee does not exist.");
  const { lock } = person;
  if (!lock.locked || lock.request?.status === "pending") return lock;

  const paper = document ? documentLabel(document) : null;
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .insert({
      document,
      document_label: paper,
      employee_hr_id: person.hrId,
      missing_papers: lock.missing,
      requested_by_hr_id: requester,
    })
    .select("id,created_at")
    .single();
  if (error) {
    // Two presses at once: the other one's request is the request.
    if (error.code === "23505") return printLockFor(access, hrId);
    throw new Error(error.message);
  }
  const row = data as { created_at: string; id: string };
  await writeAuditLog({
    actorLoginId: access.loginId ?? requester,
    entityId: row.id,
    entityType: "hr_form_print_request",
    newValues: { document, employeeHrId: person.hrId, missing: lock.missing },
    summary: `Asked to print HR papers for ${person.hrId} with ${lock.missing.length} required documents missing.`,
  });
  await afterResponse("hr_forms.print_request_waiting", () => tellTheHrManager(row.id, person.hrId, requester, lock.missing, paper));
  return { ...lock, request: { askedAt: row.created_at, status: "pending" } };
}

type RequestRow = {
  created_at: string;
  document_label: string | null;
  employee_hr_id: string;
  id: string;
  missing_papers: string[] | null;
  requested_by_hr_id: string;
};

/** The requests waiting for the HR Manager, oldest first. The route admits the Super Admin alone. */
export async function listWaitingPrintRequests(): Promise<WaitingPrintRequest[]> {
  const rows = rowsOf<RequestRow>(
    await getSupabaseAdmin()
      .from(TABLE)
      .select("id,employee_hr_id,requested_by_hr_id,document_label,missing_papers,created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: true }),
  );
  const name = await nameReader(rows.flatMap((row) => [row.employee_hr_id, row.requested_by_hr_id]));
  return rows.map((row) => ({
    askedAt: row.created_at,
    askedBy: name(row.requested_by_hr_id),
    employee: name(row.employee_hr_id),
    employeeHrId: row.employee_hr_id,
    id: row.id,
    missing: row.missing_papers ?? [],
    paper: row.document_label,
  }));
}

/** How many wait. Throws when it cannot be read: a failure is never a zero. */
export async function countWaitingPrintRequests(): Promise<number> {
  const { count, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  if (error) throw new Error(error.message);
  if (count === null) throw new Error("The print requests could not be counted.");
  return count;
}

/** The HR Manager's answer. The Super Admin alone, and only once. */
export async function decidePrintRequest(access: AccessContext, id: string, decision: "approved" | "rejected"): Promise<void> {
  if (access.role !== "Super Admin") throw forbiddenError("Only the HR Manager answers a print request.");
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .update({ decided_at: new Date().toISOString(), decided_by_hr_id: hrIdForStorage(access.hrId), status: decision })
    .eq("id", id)
    .eq("status", "pending")
    .select("id,employee_hr_id,requested_by_hr_id,document_label,missing_papers,created_at")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw conflictError("This request was already answered. Refresh the page.");
  const row = data as RequestRow;
  await writeAuditLog({
    actorLoginId: access.loginId ?? access.hrId ?? "system",
    entityId: row.id,
    entityType: "hr_form_print_request",
    newValues: { employeeHrId: row.employee_hr_id, status: decision },
    summary: `Print request for ${row.employee_hr_id}'s HR papers ${decision}.`,
  });
  await afterResponse("hr_forms.print_request_decided", () => tellWhoAsked(row, decision, access.hrId ?? null));
}

async function nameReader(hrIds: string[]): Promise<(hrId: string) => string> {
  const names = await namesByHrId(hrIds);
  return (hrId) => names.get(hrId) ?? hrId;
}

// The bell and Telegram for the HR Manager, the bell and the phone for whoever asked. Never email.

async function tellTheHrManager(
  id: string,
  employeeHrId: string,
  requester: string,
  missing: string[],
  paper: string | null,
): Promise<void> {
  const [approvers, name] = await Promise.all([
    resolveHrIdsForRole("Super Admin", "HR Forms print request"),
    nameReader([employeeHrId, requester]),
  ]);
  if (approvers.hrIds.length === 0) {
    logError("A print request waits and no HR Manager could be found to tell", {
      error: new Error(`print request ${id}`),
      labels: { event: "hr_form_print_request_no_approver" },
    });
    return;
  }
  await raiseApproval({ module: "hr_forms", step: "waiting" }, { via: "notices", notice: {
      actionUrl: "/hiring-pack?tab=approvals",
      actorId: requester,
      category: "general",
      channels: ["in_app", "telegram"],
      eventType: "print_request_waiting",
      message: `${name(requester)} asks to print ${paper ? `"${paper}"` : "HR papers"} for ${name(employeeHrId)}. Required documents still missing: ${missing.join(", ")}.`,
      metadata: { idempotencyKey: `hr_forms:print_request:${id}` },
      module: "hr_forms",
      priority: "normal",
      recordId: id,
      title: `Approve printing for ${name(employeeHrId)}?`,
    }, recipientHrIds: approvers.hrIds });
}

async function tellWhoAsked(row: RequestRow, decision: "approved" | "rejected", by: string | null): Promise<void> {
  const employee = (await nameReader([row.employee_hr_id]))(row.employee_hr_id);
  const approved = decision === "approved";
  await raiseApproval({ decision, module: "hr_forms", step: "decided" }, { via: "notices", notice: {
      actionUrl: `/hiring-pack?hrId=${encodeURIComponent(row.employee_hr_id)}`,
      actorId: by,
      category: "general",
      channels: ["in_app", "push"],
      eventType: "print_request_decided",
      message: approved
        ? `The HR Manager approved it. You can print the HR papers of ${employee} now.`
        : `The HR Manager refused it. The HR papers of ${employee} print once the required documents are complete.`,
      metadata: { idempotencyKey: `hr_forms:print_request:${row.id}:${decision}` },
      module: "hr_forms",
      priority: "normal",
      recordId: row.id,
      title: approved ? `Printing approved: ${employee}` : `Printing refused: ${employee}`,
    }, recipientHrIds: [row.requested_by_hr_id] });
}
