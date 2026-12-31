import { isMissingRpcError } from "@/lib/supabase/errors";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * The CRM doors' rows for a named set of people, one request a read (25 Dec 2026, "Fix KPIs").
 *
 * A national sales manager's line is more people than a request address can safely name: past a few hundred values an
 * `in` list comes back EMPTY with no error, which would read as a team that did no work. So his KPIs board read the
 * whole company's month, a day per request (186 requests, 108,645 rows, 17-23 s for 28 reps). The `phx_crm_people_*`
 * functions take the people as a PARAMETER and answer the doors' own rows, in the doors' own order.
 *
 * And a viewer of every line, who has nobody to name (31 Dec 2026, "fix the slow team visit frequency answer in Fino"):
 * his board still read the company's month a day per request (175 requests, 34 MB, 13.3 s for the Marketing Manager).
 * `phx_crm_company_*` answer the same tuples for everybody.
 *
 * Only the doors call this file (`queryVisits`, `queryCheckins`, `scanPlanEntries`): it decides nothing, and every
 * answer is `null` when the database has not got the function yet, so the door runs its page walk instead.
 */

const PEOPLE_IDS_RPC = "phx_crm_people_ids";
const PEOPLE_VISITS_RPC = "phx_crm_people_visits";
const PEOPLE_CHECKINS_RPC = "phx_crm_people_checkins";
const PEOPLE_PLANS_RPC = "phx_crm_people_plans";
const COMPANY_VISITS_RPC = "phx_crm_company_visits";
const COMPANY_PLANS_RPC = "phx_crm_company_plans";
const DOUBLE_VISITS_RPC = "phx_crm_double_visit_rows";

/** The columns of one tuple, in the function's order. Change one, change the migration. */
export const PEOPLE_VISIT_TUPLE_COLUMNS = [
  "id",
  "agent_crm_id",
  "agent_hr_id",
  "agent_name",
  "ampm",
  "comment",
  "contact_crm_id",
  "crm_contact_grade",
  "crm_save_date",
  "crm_visit_id",
  "double_crm_id",
  "double_hr_id",
  "source",
  "speciality",
  "visit_date",
  "visit_type",
  "visit_type_description",
  "phoenix_customer_validated",
] as const;

export const DOUBLE_VISIT_TUPLE_COLUMNS = [
  "id",
  "crm_visit_id",
  "visit_date",
  "agent_crm_id",
  "agent_hr_id",
  "agent_name",
  "contact_crm_id",
  "contact_name",
  "customer_name",
  "crm_save_date",
  "double_crm_id",
  "double_hr_id",
  "double_name",
  "double2_crm_id",
  "double2_hr_id",
  "double2_name",
  "companion_hr_ids",
  "ampm",
  "visit_type",
  "visit_type_description",
  "speciality",
] as const;

export const PEOPLE_CHECKIN_TUPLE_COLUMNS = ["id", "agent_crm_id", "agent_hr_id", "contact_crm_id", "check_date"] as const;

export const PEOPLE_PLAN_TUPLE_COLUMNS = [
  "crm_plan_entry_id",
  "agent_crm_id",
  "agent_hr_id",
  "contact_crm_id",
  "contact_grade",
  "contact_name",
  "crm_region_name",
  "plan_date",
  "plan_status",
  "speciality",
  "synced_at",
] as const;

/** The people of a read: their CRM ids, and every stored spelling of their hr ids (`expandHrIdFilterValues`). */
export type PeopleIds = { crmIds: readonly number[]; hrIds: readonly string[] };

/**
 * Where each column of a projection sits in the tuple, or `null` when the function does not carry one of them: the
 * door then walks its pages. Pure, exported for its test.
 */
export function tuplePlacesOf(projection: string, tuple: readonly string[]): [column: string, place: number][] | null {
  const places: [string, number][] = [];
  for (const column of projection.split(",").map((part) => part.trim()).filter(Boolean)) {
    const place = tuple.indexOf(column);
    if (place < 0) return null;
    places.push([column, place]);
  }
  return places.length > 0 ? places : null;
}

/** One request, and the projection's own columns of each tuple it answers. `null` = no such function here. */
async function readTuples<Row>(rpc: string, args: Record<string, unknown>, places: readonly [string, number][], what: string): Promise<Row[] | null> {
  const { data, error } = await getSupabaseAdmin().rpc(rpc, args);
  if (error) {
    if (isMissingRpcError(error)) return null;
    throw new Error(`Could not read the ${what}: ${error.message}`);
  }
  // Anything but an array is a broken answer, never "they did nothing": that sentence accuses people.
  if (!Array.isArray(data)) throw new Error(`Could not read the ${what}: the answer was not a list.`);
  return (data as unknown[][]).map((tuple) => {
    const row: Record<string, unknown> = {};
    for (const [column, place] of places) row[column] = tuple[place];
    return row as Row;
  });
}

/** Every CRM id the people's own visits and plans carry in the window, ascending. */
export async function readPeopleCrmIds(input: {
  from: string;
  to: string;
  hrIds: readonly string[];
  excludedCrmIds: readonly number[];
}): Promise<number[] | null> {
  const { data, error } = await getSupabaseAdmin().rpc(PEOPLE_IDS_RPC, {
    p_excluded_crm_ids: [...input.excludedCrmIds],
    p_from: input.from,
    p_hr_ids: [...input.hrIds],
    p_to: input.to,
  });
  if (error) {
    if (isMissingRpcError(error)) return null;
    throw new Error(`Could not read the CRM accounts of these people: ${error.message}`);
  }
  if (!Array.isArray(data)) throw new Error("Could not read the CRM accounts of these people: the answer was not a list.");
  return data.map(Number);
}

/** The visits door's rows for these people, in its id order. */
export async function readPeopleVisitRows<Row>(input: {
  from: string;
  to: string;
  people: PeopleIds;
  excludedCrmIds: readonly number[];
  projection: string;
  visitTypes: readonly number[] | null;
  kpiOnly: boolean;
  keepAwaitingValidation: boolean;
}): Promise<Row[] | null> {
  const places = tuplePlacesOf(input.projection, PEOPLE_VISIT_TUPLE_COLUMNS);
  if (!places) return null;
  return readTuples<Row>(
    PEOPLE_VISITS_RPC,
    {
      p_crm_ids: [...input.people.crmIds],
      p_excluded_crm_ids: [...input.excludedCrmIds],
      p_from: input.from,
      p_hr_ids: [...input.people.hrIds],
      p_keep_awaiting: input.keepAwaitingValidation,
      p_kpi_only: input.kpiOnly,
      p_to: input.to,
      p_visit_types: input.visitTypes ? [...input.visitTypes] : null,
    },
    places,
    "visits of these people",
  );
}

/** The visits door's rows for the whole company, in its id order: the tuple of {@link readPeopleVisitRows}. */
export async function readCompanyVisitRows<Row>(input: {
  from: string;
  to: string;
  excludedCrmIds: readonly number[];
  projection: string;
  visitTypes: readonly number[] | null;
  kpiOnly: boolean;
  keepAwaitingValidation: boolean;
}): Promise<Row[] | null> {
  const places = tuplePlacesOf(input.projection, PEOPLE_VISIT_TUPLE_COLUMNS);
  if (!places) return null;
  return readTuples<Row>(
    COMPANY_VISITS_RPC,
    {
      p_excluded_crm_ids: [...input.excludedCrmIds],
      p_from: input.from,
      p_keep_awaiting: input.keepAwaitingValidation,
      p_kpi_only: input.kpiOnly,
      p_to: input.to,
      p_visit_types: input.visitTypes ? [...input.visitTypes] : null,
    },
    places,
    "company's visits",
  );
}

/**
 * The company's double visits of a stretch of days, in the visits door's id order (25 Dec 2026, "Fix Training
 * Manager"): a week was a request of its own, and the double-visit panel reads most of the year.
 */
export async function readDoubleVisitRows<Row>(input: {
  from: string;
  to: string;
  excludedCrmIds: readonly number[];
  projection: string;
  visitTypes: readonly number[];
  kpiOnly: boolean;
}): Promise<Row[] | null> {
  const places = tuplePlacesOf(input.projection, DOUBLE_VISIT_TUPLE_COLUMNS);
  if (!places) return null;
  return readTuples<Row>(
    DOUBLE_VISITS_RPC,
    {
      p_excluded_crm_ids: [...input.excludedCrmIds],
      p_from: input.from,
      p_kpi_only: input.kpiOnly,
      p_to: input.to,
      p_visit_types: [...input.visitTypes],
    },
    places,
    "double visits",
  );
}

/** The check-in door's iReports360 rows for these people, in its (check_date, id) order. */
export async function readPeopleCheckinRows<Row>(input: {
  from: string;
  to: string;
  people: PeopleIds;
  excludedCrmIds: readonly number[];
  projection: string;
}): Promise<Row[] | null> {
  const places = tuplePlacesOf(input.projection, PEOPLE_CHECKIN_TUPLE_COLUMNS);
  if (!places) return null;
  return readTuples<Row>(
    PEOPLE_CHECKINS_RPC,
    {
      p_crm_ids: [...input.people.crmIds],
      p_excluded_crm_ids: [...input.excludedCrmIds],
      p_from: `${input.from}T00:00:00Z`,
      p_hr_ids: [...input.people.hrIds],
      p_to: `${input.to}T23:59:59Z`,
    },
    places,
    "check-ins of these people",
  );
}

/** The plan view's rows for these people, in entry order. */
export async function readPeoplePlanRows<Row>(input: { from: string; to: string; people: PeopleIds; projection: string }): Promise<Row[] | null> {
  const places = tuplePlacesOf(input.projection, PEOPLE_PLAN_TUPLE_COLUMNS);
  if (!places) return null;
  return readTuples<Row>(
    PEOPLE_PLANS_RPC,
    { p_crm_ids: [...input.people.crmIds], p_from: input.from, p_hr_ids: [...input.people.hrIds], p_to: input.to },
    places,
    "plans of these people",
  );
}

/** The plan view's rows for the whole company, in entry order: the tuple of {@link readPeoplePlanRows}. */
export async function readCompanyPlanRows<Row>(input: { from: string; to: string; projection: string }): Promise<Row[] | null> {
  const places = tuplePlacesOf(input.projection, PEOPLE_PLAN_TUPLE_COLUMNS);
  if (!places) return null;
  return readTuples<Row>(COMPANY_PLANS_RPC, { p_from: input.from, p_to: input.to }, places, "company's plans");
}
