/**
 * Visits Report — the reads.
 *
 * WHO MAY RUN IT ON WHOM IS BORROWED, NEVER REWRITTEN. The audience and the scope are Field Activity's
 * (`src/lib/field-activity/access.ts`): the National Sales, Regional, District, Product and Group
 * Product Managers, the SFE Manager, the CEO and the Super Admin, each over the people their org tree
 * gives them — and the Medical Rep over himself alone (owner, 24 Dec 2026), on rows that hold no distance, flag or
 * capture timing for anyone (Phoenix CRM golden rule #1: the rep's app is blind). A second
 * answer to "whom may this viewer see" would drift from that one quietly; this file asks the same one.
 *
 * WHOSE VISITS. A visit belongs to the person when he logged it (`rep_hr_id`), when he was the manager
 * on it (`manager_hr_id`, his double visits and his own single visits), when he was one of the two chain
 * seats above (`senior_hr_id`, `product_manager_hr_id`), or when he is one of the people on it
 * (`phoenix_crm_visit_companions`, the truth about who went). Five reads, each asking for every spelling
 * of his HR id, merged by id — no value is spliced into a filter string.
 *
 * Test rows and archived rows are left out. Visits copied from the old CRM are history and stay in:
 * this is a history screen, and it says which they are.
 */

import { cairoTodayIso } from "@/lib/crm/dates";
import { getDoctorCoverageConfig } from "@/lib/crm/doctor-coverage-config";
import { getEmployeeDirectoryRows } from "@/lib/employees/employee-directory";
import { namesByHrId } from "@/lib/employees/names-by-hr-id";
import { canOpenSubject, type FieldActivityAccess } from "@/lib/field-activity/access";
import { canonicalHrIdKey, hrIdLookupKeys } from "@/lib/hr-id";
import { loadUncountedFarVisitHolds } from "@/lib/phoenix-crm/server/far-visit-safeguards";
import { isUnplannedKind, isUnplannedVisitStatus, type UnplannedVisitStatus } from "@/lib/phoenix-crm/unplanned-rules";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { leaversInScope, visitsReportPeople, type VisitsReportPerson } from "@/lib/visits-list/people";
import {
  brickOptions,
  chosenBrickLabel,
  countByList,
  filterVisitsReportRows,
  listFigures,
  shapeVisitsReportRow,
  sortVisitsReportRows,
  type BrickOption,
  type ListCounts,
  type ListFigure,
  type VisitsReportList,
  type VisitsReportQuery,
  type VisitsReportRow,
  type VisitsReportSource,
} from "@/lib/visits-list/rules";

/** The people this viewer may run the report on, leavers included (people.ts) — the picker IS the scope. */
export async function loadVisitsReportPeople(access: FieldActivityAccess): Promise<VisitsReportPerson[]> {
  const [directory, config] = await Promise.all([getEmployeeDirectoryRows({ includeInactive: true }), getDoctorCoverageConfig()]);
  const leftHisTeam = leaversInScope({ employees: directory, lineOverrides: config.lineOverrides, role: access.role, viewerHrId: access.viewerHrId });
  return visitsReportPeople(directory, (hrId) => canOpenSubject(access, hrId) || leftHisTeam(hrId), cairoTodayIso());
}

export type VisitsReport = {
  person: VisitsReportPerson;
  query: VisitsReportQuery;
  /** Each list over the range and the brick, whichever list is on screen — the three figures the reader switches by. */
  lists: Record<VisitsReportList, ListFigure>;
  bricks: BrickOption[];
  /** The rows after the filters, in the order the days happened. */
  rows: VisitsReportRow[];
  counts: ListCounts;
  brickLabel: string | null;
};

const VISIT_COLUMNS =
  "id, visit_date, captured_at, list_type, kind, rep_hr_id, manager_hr_id, senior_hr_id, product_manager_hr_id, " +
  "customer_id, place_id, pharmacy_name, products, comment, detail_comment, objection, objection_note, next_step, " +
  "next_step_on, is_unplanned, unplanned_kind, imported_from_ireports360_at, ireports360_kpi_counted";

type VisitRow = {
  id: string;
  visit_date: string;
  captured_at: string | null;
  list_type: string | null;
  kind: string | null;
  rep_hr_id: string | null;
  manager_hr_id: string | null;
  senior_hr_id: string | null;
  product_manager_hr_id: string | null;
  customer_id: string | null;
  place_id: string | null;
  pharmacy_name: string | null;
  products: string[] | null;
  comment: string | null;
  detail_comment: string | null;
  objection: string | null;
  objection_note: string | null;
  next_step: string | null;
  next_step_on: string | null;
  is_unplanned: boolean | null;
  unplanned_kind: string | null;
  imported_from_ireports360_at: string | null;
  ireports360_kpi_counted: boolean | null;
};

type CustomerRow = { id: string; name: string | null; speciality: string | null; grade: string | null; pharmacy_pin_brick_name: string | null };
type PlaceRow = { id: string; brick_name: string | null; area_name: string | null; address: string | null; label: string | null };
type CompanionRow = { visit_id: string; hr_id: string | null; position: number | null };

const ID_CHUNK = 100;

function chunks<T>(values: readonly T[], size = ID_CHUNK): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < values.length; start += size) out.push(values.slice(start, start + size));
  return out;
}

/** The four columns that can name a person on a visit: the rep, the manager, and the two chain seats above. */
const PERSON_COLUMNS = ["rep_hr_id", "manager_hr_id", "senior_hr_id", "product_manager_hr_id"] as const;

// HR ids are stored in mixed case and PostgREST matches case-sensitively, so every read by person asks
// for every spelling (`hrIdLookupKeys`) — a plain `.eq` on the directory's spelling skips rows silently.
async function visitsWhere(column: (typeof PERSON_COLUMNS)[number], hrId: string, query: VisitsReportQuery): Promise<VisitRow[]> {
  const supabase = getSupabaseAdmin();
  return fetchAllRowsKeyset<VisitRow>(
    () =>
      supabase
        .from("phoenix_crm_visits")
        .select(VISIT_COLUMNS)
        .in(column, hrIdLookupKeys(hrId))
        .gte("visit_date", query.fromIso)
        .lte("visit_date", query.toIso)
        .eq("is_test", false)
        .is("archived_at", null),
    { cursorColumn: "id", cursorOf: (row) => row.id },
  );
}

async function visitsWithCompanion(hrId: string, query: VisitsReportQuery, known: ReadonlySet<string>): Promise<VisitRow[]> {
  const supabase = getSupabaseAdmin();
  const links = await fetchAllRowsKeyset<{ id: string; visit_id: string | null }>(
    () => supabase.from("phoenix_crm_visit_companions").select("id, visit_id").in("hr_id", hrIdLookupKeys(hrId)).not("visit_id", "is", null),
    { cursorColumn: "id", cursorOf: (row) => row.id },
  );
  const ids = [...new Set(links.map((link) => link.visit_id).filter((id): id is string => Boolean(id) && !known.has(id as string)))];
  const rows: VisitRow[] = [];
  for (const part of chunks(ids)) {
    const { data, error } = await supabase
      .from("phoenix_crm_visits")
      .select(VISIT_COLUMNS)
      .in("id", part)
      .gte("visit_date", query.fromIso)
      .lte("visit_date", query.toIso)
      .eq("is_test", false)
      .is("archived_at", null);
    if (error) throw error;
    rows.push(...((data ?? []) as unknown as VisitRow[]));
  }
  return rows;
}

async function byIds<T extends { id: string }>(table: string, columns: string, ids: string[]): Promise<Map<string, T>> {
  const supabase = getSupabaseAdmin();
  const out = new Map<string, T>();
  for (const part of chunks([...new Set(ids)])) {
    const { data, error } = await supabase.from(table).select(columns).in("id", part);
    if (error) throw error;
    for (const row of (data ?? []) as unknown as T[]) out.set(row.id, row);
  }
  return out;
}

async function companionsOf(visitIds: string[]): Promise<Map<string, CompanionRow[]>> {
  const supabase = getSupabaseAdmin();
  const out = new Map<string, CompanionRow[]>();
  for (const part of chunks(visitIds)) {
    const { data, error } = await supabase.from("phoenix_crm_visit_companions").select("visit_id, hr_id, position").in("visit_id", part);
    if (error) throw error;
    for (const row of (data ?? []) as CompanionRow[]) {
      const list = out.get(row.visit_id) ?? [];
      list.push(row);
      out.set(row.visit_id, list);
    }
  }
  return out;
}

/** Where each off-plan visit's approval stands. A failed read throws: a visit nobody approved must never be counted. */
async function unplannedStatuses(visitIds: string[]): Promise<Map<string, UnplannedVisitStatus>> {
  const supabase = getSupabaseAdmin();
  const out = new Map<string, UnplannedVisitStatus>();
  for (const part of chunks(visitIds)) {
    const { data, error } = await supabase.from("phoenix_crm_unplanned_visits").select("visit_id, status").in("visit_id", part);
    if (error) throw error;
    for (const row of data ?? []) if (isUnplannedVisitStatus(row.status)) out.set(String(row.visit_id), row.status);
  }
  return out;
}

/**
 * The report for one person. The caller has already resolved the viewer's Field Activity access; this
 * looks the person up in the picker's own list again, so no route can hand it a person outside the
 * viewer's scope.
 */
export async function loadVisitsReport(access: FieldActivityAccess, query: VisitsReportQuery): Promise<VisitsReport | null> {
  const people = await loadVisitsReportPeople(access);
  const subjectKey = canonicalHrIdKey(query.personHrId);
  const person = people.find((entry) => canonicalHrIdKey(entry.hrId) === subjectKey);
  if (!person) return null;

  // All four columns, not only the first two: an older chain visit names its National Sales Manager or
  // product manager in `senior_hr_id` / `product_manager_hr_id` and has no companion row for him.
  const own = await Promise.all(PERSON_COLUMNS.map((column) => visitsWhere(column, person.hrId, query)));
  const byId = new Map<string, VisitRow>();
  for (const row of own.flat()) byId.set(row.id, row);
  for (const row of await visitsWithCompanion(person.hrId, query, new Set(byId.keys()))) byId.set(row.id, row);
  const visits = [...byId.values()];

  const [customers, places, companions, approvals, farHolds] = await Promise.all([
    byIds<CustomerRow>("phoenix_crm_customers", "id, name, speciality, grade, pharmacy_pin_brick_name", visits.map((v) => v.customer_id).filter((id): id is string => Boolean(id))),
    byIds<PlaceRow>("phoenix_crm_places", "id, brick_name, area_name, address, label", visits.map((v) => v.place_id).filter((id): id is string => Boolean(id))),
    companionsOf(visits.map((v) => v.id)),
    unplannedStatuses(visits.filter((v) => v.is_unplanned).map((v) => v.id)),
    loadUncountedFarVisitHolds({ from: query.fromIso, to: query.toIso }),
  ]);

  const peopleIds = new Set<string>();
  for (const visit of visits) {
    for (const id of [visit.rep_hr_id, visit.manager_hr_id, visit.senior_hr_id, visit.product_manager_hr_id]) if (id) peopleIds.add(id);
  }
  for (const list of companions.values()) for (const row of list) if (row.hr_id) peopleIds.add(row.hr_id);
  const names = await namesByHrId(peopleIds);

  const isSubject = (hrId: string | null | undefined) => canonicalHrIdKey(hrId ?? null) === subjectKey;
  const nameOf = (hrId: string | null | undefined) => (hrId ? names.get(hrId) ?? "Name not on record" : null);

  const shaped = visits.map((visit) => {
    const customer = visit.customer_id ? customers.get(visit.customer_id) : undefined;
    const place = visit.place_id ? places.get(visit.place_id) : undefined;
    // Everyone else on the visit: the companions table first, then the visit's own columns for an
    // older row the table never listed. The person the report is about is never named back to himself.
    const others: string[] = [];
    const seen = new Set<string>();
    const add = (hrId: string | null | undefined) => {
      const key = canonicalHrIdKey(hrId ?? null);
      if (!key || seen.has(key) || isSubject(hrId)) return;
      seen.add(key);
      const name = nameOf(hrId);
      if (name) others.push(name);
    };
    add(visit.rep_hr_id);
    const repName = others.shift() ?? null;
    for (const row of [...(companions.get(visit.id) ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) add(row.hr_id);
    add(visit.manager_hr_id);
    add(visit.senior_hr_id);
    add(visit.product_manager_hr_id);

    const isUnplanned = Boolean(visit.is_unplanned);
    const unplannedKind = isUnplanned ? (isUnplannedKind(visit.unplanned_kind) ? visit.unplanned_kind : "out_of_plan") : null;
    const source: VisitsReportSource = {
      address: place?.address ?? place?.label ?? null,
      areaName: place?.area_name ?? null,
      brickName: place?.brick_name ?? customer?.pharmacy_pin_brick_name ?? null,
      capturedAt: visit.captured_at,
      comment: visit.comment,
      companions: others,
      copiedFromOldCrm: Boolean(visit.imported_from_ireports360_at),
      count: {
        copiedFromOldSystem: Boolean(visit.imported_from_ireports360_at),
        farHoldStatus: farHolds.get(visit.id) ?? null,
        isUnplanned,
        oldSystemKpiCounted: visit.ireports360_kpi_counted === true,
        unplannedKind,
        unplannedStatus: approvals.get(visit.id) ?? null,
      },
      customerId: visit.customer_id,
      customerName: customer?.name ?? null,
      detailComment: visit.detail_comment,
      grade: customer?.grade ?? null,
      id: visit.id,
      kind: visit.kind,
      listType: visit.list_type,
      nextStep: visit.next_step,
      nextStepOn: visit.next_step_on,
      objection: visit.objection,
      objectionNote: visit.objection_note,
      pharmacyName: visit.pharmacy_name,
      products: visit.products,
      repName,
      speciality: customer?.speciality ?? null,
      visitDate: visit.visit_date,
    };
    return shapeVisitsReportRow(source);
  });

  const all = sortVisitsReportRows(shaped);
  const rows = filterVisitsReportRows(all, query);
  const bricks = brickOptions(all);
  return {
    brickLabel: chosenBrickLabel(query.brick, bricks),
    bricks,
    counts: countByList(rows),
    lists: listFigures(filterVisitsReportRows(all, { brick: query.brick, list: null })),
    person,
    query,
    rows,
  };
}
