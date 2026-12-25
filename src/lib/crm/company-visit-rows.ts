import { isMissingCrmRpcError, queryVisits } from "@/lib/crm/reads";
import { mapWithConcurrency } from "@/lib/reconciliation/concurrency";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * Every CRM visit of a run of whole months, for the whole company, one request a month (25 Dec 2026, "Fix Business
 * Review").
 *
 * The door's day-by-day read answered the review's July to November in 155 requests and 11-13 s of a 14-18 s page.
 * `phx_crm_visit_rows` returns the same view's own rows, in the door's order, a month at a time. It decides
 * nothing: collapsing repeat submissions and every count stay with the caller.
 *
 * 🔴 DEPARTED AGENTS ARE IN IT, because a past month keeps the visits it really had. A reader that scores, judges
 * or pays anybody goes through `queryVisits` / `scanVisitsForRangeCreditingPartners`, which leave them out.
 */
const COMPANY_VISIT_ROWS_RPC = "phx_crm_visit_rows";

/** Months asked at once. The database has two cores, and a month is about a second of one. */
const MONTHS_AT_ONCE = 3;

/** The vendor's unlabelled field visit: it names no customer, so only its comment can say what it was. */
const UNLABELLED_FIELD_VISIT_TYPE = -30;

export type CompanyVisitRow = {
  agent_crm_id: number | null;
  agent_hr_id: string | null;
  agent_name: string | null;
  ampm: string | null;
  /** An unlabelled `-30` field visit's comment; null on every other row, whatever it holds. */
  comment: string | null;
  contact_crm_id: number | null;
  crm_save_date: string | null;
  crm_visit_id: number | null;
  double_crm_id: number | null;
  double_hr_id: string | null;
  double_name: string | null;
  double2_hr_id: string | null;
  double2_name: string | null;
  /** Phoenix CRM's own planned/unplanned mark; null on an iReports360 row. */
  is_unplanned?: boolean | null;
  speciality: string | null;
  visit_date: string | null;
  visit_type: number | null;
};

/** One visit as the function returns it. The order is the function's; `companyVisitFromTuple` is the one reader. */
export type CompanyVisitTuple = [
  agentCrmId: number | null,
  agentHrId: string | null,
  agentName: string | null,
  ampm: string | null,
  contactCrmId: number | null,
  crmSaveDate: string | null,
  crmVisitId: number | null,
  doubleCrmId: number | null,
  doubleHrId: string | null,
  doubleName: string | null,
  double2HrId: string | null,
  double2Name: string | null,
  isUnplanned: boolean | null,
  speciality: string | null,
  visitDate: string | null,
  visitType: number | null,
  comment: string | null,
];

/** The function's tuple as the row the door returns. Pure; exported for its test. */
export function companyVisitFromTuple(tuple: CompanyVisitTuple): CompanyVisitRow {
  return {
    agent_crm_id: tuple[0],
    agent_hr_id: tuple[1],
    agent_name: tuple[2],
    ampm: tuple[3],
    contact_crm_id: tuple[4],
    crm_save_date: tuple[5],
    crm_visit_id: tuple[6],
    double_crm_id: tuple[7],
    double_hr_id: tuple[8],
    double_name: tuple[9],
    double2_hr_id: tuple[10],
    double2_name: tuple[11],
    is_unplanned: tuple[12],
    speciality: tuple[13],
    visit_date: tuple[14],
    visit_type: tuple[15],
    comment: tuple[16],
  };
}

const lastDayOf = (month: string): string => {
  const [year, number] = month.split("-").map(Number);
  return `${month}-${String(new Date(Date.UTC(year, number, 0)).getUTCDate()).padStart(2, "0")}`;
};

/** `months` are "YYYY-MM", ascending and unbroken. Throws when a month cannot be read: never a month short. */
export async function readCompanyVisitRows(months: readonly string[]): Promise<CompanyVisitRow[]> {
  if (months.length === 0) return [];
  const supabase = getSupabaseAdmin();
  const read = await mapWithConcurrency(months, MONTHS_AT_ONCE, async (month) => {
    const { data, error } = await supabase.rpc(COMPANY_VISIT_ROWS_RPC, { p_from: `${month}-01`, p_to: lastDayOf(month) });
    if (error) {
      if (isMissingCrmRpcError(error)) return null;
      throw new Error(`Could not read the visits of ${month}: ${error.message}`);
    }
    // Anything but an array is a broken answer, never "nobody visited anybody": that sentence accuses people.
    if (!Array.isArray(data)) throw new Error(`Could not read the visits of ${month}: the answer was not a list.`);
    return (data as CompanyVisitTuple[]).map(companyVisitFromTuple);
  });
  if (read.some((rows) => rows === null)) return readCompanyVisitRowsByDay(months);
  return (read as CompanyVisitRow[][]).flat();
}

/** The pre-function read, kept only for a database that has not got `phx_crm_visit_rows` yet. */
async function readCompanyVisitRowsByDay(months: readonly string[]): Promise<CompanyVisitRow[]> {
  const window = { dateFrom: `${months[0]}-01`, dateTo: lastDayOf(months[months.length - 1]), includeResignedAgents: true };
  const [rows, unlabelled] = await Promise.all([
    queryVisits<Omit<CompanyVisitRow, "comment">>({
      ...window,
      columns:
        "agent_crm_id, agent_hr_id, agent_name, ampm, contact_crm_id, crm_save_date, crm_visit_id, " +
        "double_crm_id, double_hr_id, double_name, double2_hr_id, double2_name, is_unplanned, speciality, visit_date, visit_type",
    }),
    queryVisits<{ comment: string | null; crm_visit_id: number | null }>({
      ...window,
      columns: "comment, crm_visit_id",
      visitTypes: [UNLABELLED_FIELD_VISIT_TYPE],
    }),
  ]);
  const comments = new Map(unlabelled.map((row) => [row.crm_visit_id, row.comment ?? null]));
  return rows.map((row) => ({
    ...row,
    comment: row.visit_type === UNLABELLED_FIELD_VISIT_TYPE ? comments.get(row.crm_visit_id) ?? null : null,
  }));
}
