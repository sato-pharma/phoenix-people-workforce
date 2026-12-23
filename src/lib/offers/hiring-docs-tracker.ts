// ─────────────────────────────────────────────────────────────────────────────────────────────
// The Hiring Docs Tracker's reads (owner, 17 Dec 2026). What each row says is decided in
// `hiring-docs-tracker-logic.ts`; this file only fetches.
//
// STATUS ONLY, NEVER THE PAPERS. The Talent Acquisition seat holds `offers` and NOT
// `employee_documents`: the owner left Hiring Documents and HR Forms off her seat (8 Oct 2026). So
// this reads whether a paper is in and never returns a file, a path or a file name, and the offer
// select is narrow, with none of the letter's money.
//
// EVERY READ THROWS. A failed one would otherwise show a person as owing papers they handed in, so the
// page says the list could not be read instead.
// ─────────────────────────────────────────────────────────────────────────────────────────────

import { assertPermission, type AccessContext } from "@/lib/auth/permissions";
import { todayInCairo } from "@/lib/date-only";
import { resolvePersonDisplayName } from "@/lib/employees/display-name";
import { canonicalHrIdKey, hrIdLookupKeys } from "@/lib/hr-id";
import {
  buildTrackerPeople,
  trackedOffers,
  type TrackerEmployee,
  type TrackerOfferRow,
  type TrackerPending,
  type TrackerPerson,
} from "@/lib/offers/hiring-docs-tracker-logic";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

const OFFER_COLUMNS =
  "id,candidate_name,candidate_email,salutation_name,title,territory,start_date,status,sent_at,valid_until,employee_hr_id";

type EmployeeDbRow = {
  employment_status: string | null;
  full_name: string | null;
  gender: string | null;
  hire_date: string | null;
  hr_id: string;
  mobile_number: string | null;
  nickname: string | null;
};

type PendingDbRow = {
  completed_at: string | null;
  gender: string | null;
  mobile: string | null;
  offer_id: string;
  postponed_until: string | null;
  submitted_at: string | null;
};

type DefinitionDbRow = { document_group: string | null; id: string; joining_form_upload: string | null };

export type HiringDocsTracker = { offersSent: number; people: TrackerPerson[]; todayKey: string };

/**
 * Rows for a long id list, 100 ids a request, so the filter never outgrows the request headers. The first
 * failed batch throws. A local loop: the offers code imports nothing from recruitment (tests/offer-bridge.test.ts).
 *
 * Each batch is PAGED to its last row (`fetchAllRows`): staging and a local database cap a response at
 * 1,000 rows, and one hundred people's checklist rows and files pass that — the cut-off tail then read
 * as papers "missing" that were handed in. `tiebreakColumn` makes the order total, after any order the
 * batch query sets itself.
 */
async function fetchRowsInBatches<Row>(
  ids: readonly string[],
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildBatchQuery: (batch: string[]) => any,
  tiebreakColumn: string,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let index = 0; index < ids.length; index += 100) {
    const batch = ids.slice(index, index + 100);
    rows.push(...(await fetchAllRows<Row>(() => buildBatchQuery(batch), tiebreakColumn)));
  }
  return rows;
}

function keyOf(hrId: string | null | undefined): string {
  return canonicalHrIdKey(hrId) ?? "";
}

export async function loadHiringDocsTracker(access: AccessContext): Promise<HiringDocsTracker> {
  await assertPermission(access, "offers", "read");
  const supabase = getSupabaseAdmin();
  const todayKey = todayInCairo();

  const [sentOffers, pendingRows, definitionResult] = await Promise.all([
    fetchAllRows<TrackerOfferRow>(() => supabase.from("offers").select(OFFER_COLUMNS).not("sent_at", "is", null), "id"),
    fetchAllRows<PendingDbRow>(
      () =>
        supabase
          .from("offer_joining_pending")
          .select("offer_id,postponed_until,completed_at,submitted_at,gender:answers->>gender,mobile:answers->>mobileNumber"),
      "offer_id",
    ),
    supabase.from("hiring_document_definitions").select("id,document_group,joining_form_upload").eq("is_active", true),
  ]);
  if (definitionResult.error) throw new Error(definitionResult.error.message);

  const offers = trackedOffers(sentOffers);
  const offerIds = offers.map((offer) => offer.id);
  const spellings = [...new Set(offers.flatMap((offer) => (offer.employee_hr_id ? hrIdLookupKeys(offer.employee_hr_id) : [])))];

  const [stagedRows, acceptanceRows, employeeRows, statusRows, fileRows] = await Promise.all([
    fetchRowsInBatches<{ field: string; offer_id: string }>(
      offerIds,
      (batch) => supabase.from("offer_joining_documents").select("offer_id,field").in("offer_id", batch),
      "id",
    ),
    fetchRowsInBatches<{ mobile: string | null; offer_id: string }>(
      offerIds,
      (batch) =>
        supabase
          .from("offer_acceptances")
          .select("offer_id,mobile:payload->>mobileNumber")
          .in("offer_id", batch)
          .order("submitted_at", { ascending: true }),
      "id",
    ),
    fetchRowsInBatches<EmployeeDbRow>(
      spellings,
      (batch) =>
        supabase
          .from("employees")
          .select("hr_id,full_name,nickname,hire_date,employment_status,gender,mobile_number")
          .in("hr_id", batch),
      "hr_id",
    ),
    // No id column: the key is (employee_hr_id, document_id), so the batch orders by the first itself.
    fetchRowsInBatches<{ document_id: string; due_date: string | null; employee_hr_id: string; status: string | null }>(
      spellings,
      (batch) =>
        supabase
          .from("hiring_document_statuses")
          .select("employee_hr_id,document_id,status,due_date")
          .in("employee_hr_id", batch)
          .order("employee_hr_id", { ascending: true }),
      "document_id",
    ),
    fetchRowsInBatches<{ document_id: string; employee_hr_id: string }>(
      spellings,
      (batch) => supabase.from("hiring_document_files").select("employee_hr_id,document_id").in("employee_hr_id", batch),
      "id",
    ),
  ]);

  const definitions = (definitionResult.data ?? []) as DefinitionDbRow[];
  const slotOf = new Map(definitions.flatMap((row) => (row.joining_form_upload ? [[row.id, row.joining_form_upload] as const] : [])));
  const signedIds = new Set(definitions.filter((row) => row.document_group === "onboarding").map((row) => row.id));

  const entries = new Map<string, Map<string, { dueDate: string | null; fileCount: number; submitted: boolean }>>();
  const signedIn = new Map<string, number>();
  const entryFor = (hrId: string, slot: string) => {
    const key = keyOf(hrId);
    const person = entries.get(key) ?? new Map<string, { dueDate: string | null; fileCount: number; submitted: boolean }>();
    const entry = person.get(slot) ?? { dueDate: null, fileCount: 0, submitted: false };
    person.set(slot, entry);
    entries.set(key, person);
    return entry;
  };
  for (const row of statusRows) {
    if (signedIds.has(row.document_id) && row.status === "submitted") {
      signedIn.set(keyOf(row.employee_hr_id), (signedIn.get(keyOf(row.employee_hr_id)) ?? 0) + 1);
    }
    const slot = slotOf.get(row.document_id);
    if (!slot) continue;
    const entry = entryFor(row.employee_hr_id, slot);
    entry.dueDate = row.due_date ? row.due_date.slice(0, 10) : null;
    entry.submitted = row.status === "submitted";
  }
  for (const row of fileRows) {
    const slot = slotOf.get(row.document_id);
    if (slot) entryFor(row.employee_hr_id, slot).fileCount += 1;
  }

  const staged = new Map<string, Set<string>>();
  for (const row of stagedRows) staged.set(row.offer_id, (staged.get(row.offer_id) ?? new Set<string>()).add(row.field));

  // Oldest first, so the newest form a candidate submitted is the number kept.
  const formMobiles = new Map<string, string>();
  for (const row of acceptanceRows) if (row.mobile?.trim()) formMobiles.set(row.offer_id, row.mobile.trim());

  const people = buildTrackerPeople({
    activeSlots: new Set(slotOf.values()),
    employees: new Map(
      employeeRows.map((row): [string, TrackerEmployee] => [
        keyOf(row.hr_id),
        {
          displayName: resolvePersonDisplayName(row.full_name?.trim() ?? "", row.nickname, row.hr_id),
          employmentStatus: row.employment_status,
          gender: row.gender,
          hireDate: row.hire_date,
          mobile: row.mobile_number?.trim() || null,
        },
      ]),
    ),
    entries,
    formMobiles,
    offers,
    pending: new Map(
      pendingRows.map((row): [string, TrackerPending] => [
        row.offer_id,
        {
          completedAt: row.completed_at,
          gender: row.gender,
          mobile: row.mobile?.trim() || null,
          postponedUntil: row.postponed_until ? row.postponed_until.slice(0, 10) : null,
          submittedAt: row.submitted_at,
        },
      ]),
    ),
    signedIn,
    signedTotal: signedIds.size,
    staged,
    todayKey,
  });

  return { offersSent: offers.length, people, todayKey };
}
