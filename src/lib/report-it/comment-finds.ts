/**
 * Report It — side effects written in visit comments: finds them, shows them to the safety desk, and records what
 * a person decided. What counts as a find is in `comment-side-effects.ts`; what can be decided, in
 * `comment-find-status.ts`.
 *
 * It rides the hourly Phoenix CRM visit job, after the reply, like the other readers of visit comments.
 *
 * 🔴 THE REP IS NEVER TOLD, NEVER ASKED AND NEVER NAMED (Phoenix CRM golden rule 1): nothing here notifies a rep or reads
 * a rep's name or HR ID. The desk sees the customer, the line and the area, because it may have to ask the customer.
 * The same holds for a manager, whose own visits are read beside the reps'.
 *
 * A visit copied from the old system is skipped: a reader that raises an alarm leaves that history alone.
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { namesByHrId, type EmployeeNameIndex } from "@/lib/employees/names-by-hr-id";
import { hrIdForStorage } from "@/lib/hr-id";
import { isUuid } from "@/lib/http/uuid";
import { logError } from "@/lib/observability/log";
import { loadManagerCustomerNames, loadManagerVisitWords } from "@/lib/phoenix-crm/server/manager-plan-readers";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

import {
  COMMENT_FIND_OPEN,
  commentFindMoveRefusal,
  isCommentFindStatus,
  type CommentFindItem,
  type CommentFindStatus,
  type CommentFindsView,
  type DecidedCommentFindsView,
} from "./comment-find-status";
import { readVisitForSafety } from "./comment-side-effects";
import { deliverCommentFindNotice, type CommentFindNews } from "./notify";
import { canViewAllReports, logReportRead } from "./service";

const TABLE = "report_it_comment_finds";
const DAY_MS = 24 * 60 * 60 * 1000;

/** Each hourly pass looks back this far, so an hour that failed, or a phone that sent late, is caught by a later one. */
export const COMMENT_SCAN_DAYS = 3;
const TASTE_WINDOW_DAYS = 90;
const TASTE_SHOWN = 20;
const OPEN_SHOWN = 100;
/** Ids in one `in (…)` filter: a uuid is 36 characters and the whole filter travels in the address. */
const IDS_AT_ONCE = 100;

type VisitRow = {
  comment: string | null;
  customer_id: string | null;
  detail_comment: string | null;
  id: string;
  line_code: string | null;
  objection: string | null;
  objection_note: string | null;
  products: string[] | null;
  seat_id: string | null;
  visit_date: string;
};

/** One visit, whoever made it: the words to read, and what the desk is shown beside them. */
type Visit = {
  customerId: string | null;
  managerCustomerId: string | null;
  objection: string | null;
  /** What was said about the objection, in its own box. */
  objectionNote: string | null;
  /** The columns stored as they are. A rep's visit and a manager's are two tables, so each has its own id column. */
  row: { area_name?: string | null; line_code: string | null; manager_visit_id?: string; products: string[]; seat_id: string | null; visit_date: string; visit_id?: string };
  words: string;
};

function chunks<T>(items: readonly T[]): T[][] {
  return Array.from({ length: Math.ceil(items.length / IDS_AT_ONCE) }, (_, at) => items.slice(at * IDS_AT_ONCE, (at + 1) * IDS_AT_ONCE));
}

/** Everything the rep typed about the visit, each box on its own line so blame never crosses from one to the next. */
export function visitWords(row: Pick<VisitRow, "comment" | "detail_comment" | "objection_note">): string {
  return [row.comment, row.detail_comment, row.objection_note].filter((part) => part?.trim()).join("\n");
}

async function repVisits(since: Date): Promise<Visit[]> {
  const read = (column: "visit_date" | "detail_edited_at", from: string) =>
    fetchAllRowsKeyset<VisitRow>(
      () =>
        getSupabaseAdmin()
          .from("phoenix_crm_visits")
          .select("id,visit_date,customer_id,seat_id,line_code,products,comment,detail_comment,objection,objection_note")
          .eq("is_test", false)
          .is("imported_from_ireports360_at", null)
          .gte(column, from),
      { cursorColumn: "id", cursorOf: (row) => row.id },
    );
  const [visited, writtenUp] = await Promise.all([
    read("visit_date", since.toISOString().slice(0, 10)),
    read("detail_edited_at", since.toISOString()),
  ]);
  return [...new Map([...visited, ...writtenUp].map((row) => [row.id, row])).values()].map((row) => ({
    customerId: row.customer_id,
    managerCustomerId: null,
    objection: row.objection,
    objectionNote: row.objection_note,
    row: { line_code: row.line_code, products: row.products ?? [], seat_id: row.seat_id, visit_date: row.visit_date, visit_id: row.id },
    words: visitWords(row),
  }));
}

/** The visits managers recorded alone, through the one door out of that table. */
async function managerVisits(since: Date): Promise<Visit[]> {
  return (await loadManagerVisitWords({ since })).map((visit) => ({
    customerId: visit.customerId,
    managerCustomerId: visit.managerCustomerId,
    objection: null,
    objectionNote: null,
    row: { area_name: visit.areaName, line_code: visit.lineCode, manager_visit_id: visit.id, products: visit.products, seat_id: visit.seatId, visit_date: visit.visitDate },
    words: visitWords({ comment: visit.comment, detail_comment: visit.detailComment, objection_note: null }),
  }));
}

async function recentVisits(since: Date): Promise<Visit[]> {
  return (await Promise.all([repVisits(since), managerVisits(since)])).flat();
}

async function customerNames(wanted: Array<string | null>): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (const ids of chunks([...new Set(wanted.filter((id): id is string => id !== null))])) {
    const { data, error } = await getSupabaseAdmin().from("phoenix_crm_customers").select("id,name").in("id", ids);
    if (error) throw new Error(`Failed to read the customers' names: ${error.message}`);
    for (const row of (data ?? []) as Array<{ id: string; name: string | null }>) if (row.name) names.set(row.id, row.name);
  }
  return names;
}

/** Tells the desk's owners about these comments; false when nobody could be told. */
type Tell = (finds: CommentFindNews[]) => Promise<boolean>;

export type CommentScan = { found: number; read: number; stored: number; told: number };

/**
 * One pass over the recent visits. Storing is safe to repeat: a visit already on the desk keeps its decision unless
 * its words changed. The desk's owners are then told once about whatever nobody was told about yet.
 */
export async function runCommentSafetyScan(
  input: { days?: number; now?: Date; /** Who is told, and how; `null` tells nobody. */ tell?: Tell | null } = {},
): Promise<CommentScan> {
  const now = input.now ?? new Date();
  const visits = await recentVisits(new Date(now.getTime() - (input.days ?? COMMENT_SCAN_DAYS) * DAY_MS));
  const found = visits.flatMap((visit) => {
    const find = readVisitForSafety(visit.words, visit.objection, visit.objectionNote);
    return find ? [{ find, visit }] : [];
  });

  const [customers, managersOwn] = await Promise.all([
    customerNames(found.map(({ visit }) => visit.customerId)),
    loadManagerCustomerNames(found.map(({ visit }) => visit.managerCustomerId)),
  ]);

  let stored = 0;
  for (const part of chunks(found)) {
    const { data, error } = await getSupabaseAdmin().rpc("phx_report_it_save_comment_finds", {
      p_rows: part.map(({ find, visit }) => ({
        ...visit.row,
        customer_name: customers.get(visit.customerId ?? "") ?? managersOwn.get(visit.managerCustomerId ?? "") ?? null,
        kind: find.kind,
        quote: find.quote,
      })),
    });
    if (error) throw new Error(`Failed to store the comments: ${error.message}`);
    stored += Number(data ?? 0);
  }

  const tell = input.tell === undefined ? deliverCommentFindNotice : input.tell;
  const told = tell ? await tellOwners(now, tell) : 0;
  return { found: found.length, read: visits.length, stored, told };
}

/** One notice for everything nobody was told about yet, so a notice that failed goes out the next hour. */
async function tellOwners(now: Date, tell: Tell): Promise<number> {
  const { data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("id,updated_at,visit_date,seat_id,area_name,quote")
    .eq("kind", "side_effect")
    .eq("status", "new")
    .is("told_at", null)
    .order("id", { ascending: true })
    .limit(IDS_AT_ONCE);
  if (error) throw new Error(`Failed to read the new comments: ${error.message}`);
  const rows = (data ?? []) as Array<{ area_name: string | null; id: string; quote: string; seat_id: string | null; updated_at: string; visit_date: string }>;
  if (rows.length === 0) return 0;
  const ids = rows.map((row) => row.id);
  const places = await seatPlaces();
  // The version travels with the id: a comment whose words changed is a new notice, never "already sent".
  const finds = rows.map((row): CommentFindNews => {
    const place = row.seat_id ? places.get(row.seat_id) : undefined;
    return { areaName: row.area_name ?? place?.areaName ?? null, lineName: place?.lineName ?? null, quote: row.quote, version: `${row.id}@${row.updated_at}`, visitDate: row.visit_date };
  });
  if (!(await tell(finds))) return 0;
  const { error: writeError } = await getSupabaseAdmin().from(TABLE).update({ told_at: now.toISOString() }).in("id", ids);
  if (writeError) throw new Error(`Failed to record the notice: ${writeError.message}`);
  return ids.length;
}

type FindRow = {
  /** Written only for a manager's visit, whose seat has no area. */
  area_name: string | null;
  customer_name: string | null;
  decided_by_hr_id: string | null;
  id: string;
  line_code: string | null;
  products: string[] | null;
  quote: string;
  seat_id: string | null;
  status: string;
  visit_date: string;
};

/** Where each seat is, in words. A failed read leaves the area out; it never hides a side effect. */
async function seatPlaces(): Promise<Map<string, { areaName: string | null; lineName: string | null }>> {
  try {
    const org = await loadPhoenixCrmOrg();
    return new Map([...org.seats.values()].map((seat) => [seat.seatId, { areaName: seat.areaName ?? null, lineName: seat.lineName }]));
  } catch (error) {
    logError("Report It: the areas could not be read for the visit comments", { error, labels: { event: "report_it_comment_areas_failed" } });
    return new Map();
  }
}

type Places = Awaited<ReturnType<typeof seatPlaces>>;

function findItem(row: Omit<FindRow, "line_code">, places: Places, names: EmployeeNameIndex): CommentFindItem {
  return {
    areaName: row.area_name ?? (row.seat_id ? places.get(row.seat_id)?.areaName : null) ?? null,
    customerName: row.customer_name,
    followedUpBy: row.status === "following_up" && row.decided_by_hr_id ? names.get(row.decided_by_hr_id) ?? null : null,
    id: row.id,
    lineName: (row.seat_id ? places.get(row.seat_id)?.lineName : null) ?? null,
    products: row.products ?? [],
    quote: row.quote,
    status: isCommentFindStatus(row.status) ? row.status : "new",
    visitDate: row.visit_date,
  };
}

/**
 * The sentences waiting on the desk, newest visit first, and the latest taste complaints. Only someone who reads
 * every report may ask, and the read is logged like every other: if the log cannot be written, nothing is shown.
 */
export async function listCommentFinds(access: AccessContext, now: Date = new Date()): Promise<CommentFindsView> {
  if (!(await canViewAllReports(access))) {
    throw new Error("Forbidden: only the Report It desk can read these comments.");
  }
  const columns = "id,visit_date,customer_name,seat_id,area_name,line_code,products,quote,status,decided_by_hr_id";
  const [openRes, tasteRes] = await Promise.all([
    getSupabaseAdmin().from(TABLE).select(columns, { count: "exact" }).eq("kind", "side_effect").in("status", [...COMMENT_FIND_OPEN])
      .order("visit_date", { ascending: false }).order("id", { ascending: true }).limit(OPEN_SHOWN),
    getSupabaseAdmin().from(TABLE).select(columns, { count: "exact" }).eq("kind", "taste")
      .gte("visit_date", new Date(now.getTime() - TASTE_WINDOW_DAYS * DAY_MS).toISOString().slice(0, 10))
      .order("visit_date", { ascending: false }).order("id", { ascending: true }).limit(TASTE_SHOWN),
  ]);
  if (openRes.error) throw new Error(`Failed to read the visit comments: ${openRes.error.message}`);
  if (tasteRes.error) throw new Error(`Failed to read the taste complaints: ${tasteRes.error.message}`);
  const open = (openRes.data ?? []) as FindRow[];
  const taste = (tasteRes.data ?? []) as FindRow[];

  if (open.length + taste.length > 0) {
    await logReportRead(access, {
      action: "comments_listed",
      metadata: { count: open.length + taste.length, findIds: open.map((row) => row.id), scope: "all" },
      reportId: null,
    });
  }

  const [places, names] = await Promise.all([seatPlaces(), namesByHrId(open.map((row) => row.decided_by_hr_id))]);
  const item = (row: FindRow) => findItem(row, places, names);
  return {
    open: open.map(item),
    openTotal: openRes.count ?? open.length,
    taste: taste.map(item),
    tasteTotal: tasteRes.count ?? taste.length,
  };
}

/** What was decided, newest first, with the number of the report a comment became. Logged like every other read. */
export async function listDecidedCommentFinds(access: AccessContext): Promise<DecidedCommentFindsView> {
  if (!(await canViewAllReports(access))) {
    throw new Error("Forbidden: only the Report It desk can read these comments.");
  }
  const { count, data, error } = await getSupabaseAdmin()
    .from(TABLE)
    .select("id,visit_date,customer_name,seat_id,area_name,products,quote,status,decided_by_hr_id,decided_at", { count: "exact" })
    .eq("kind", "side_effect")
    .in("status", ["done", "not_side_effect"])
    .order("decided_at", { ascending: false })
    .order("id", { ascending: true })
    .limit(OPEN_SHOWN);
  if (error) throw new Error(`Failed to read the decided comments: ${error.message}`);
  const rows = (data ?? []) as Array<FindRow & { decided_at: string | null }>;
  if (rows.length === 0) return { items: [], total: count ?? 0 };

  await logReportRead(access, {
    action: "comments_listed",
    metadata: { count: rows.length, findIds: rows.map((row) => row.id), scope: "decided" },
    reportId: null,
  });

  // The number is in the log beside the move that closed the comment.
  const oldest = rows.reduce((first, row) => (row.decided_at && row.decided_at < first ? row.decided_at : first), rows[0].decided_at ?? new Date().toISOString());
  const { data: moves, error: movesError } = await getSupabaseAdmin()
    .from("report_it_audit_logs")
    .select("metadata")
    .eq("action", "comment_status_changed")
    .gte("created_at", oldest)
    .order("created_at", { ascending: true });
  if (movesError) throw new Error(`Failed to read the reports filed from comments: ${movesError.message}`);
  const reports = new Map(
    ((moves ?? []) as Array<{ metadata: { findId?: string; reportNumber?: string } | null }>).flatMap(({ metadata }) =>
      metadata?.findId && metadata.reportNumber ? [[metadata.findId, metadata.reportNumber] as const] : [],
    ),
  );

  const [places, names] = await Promise.all([seatPlaces(), namesByHrId(rows.map((row) => row.decided_by_hr_id))]);
  return {
    items: rows.map((row) => ({
      ...findItem(row, places, names),
      decidedAt: row.decided_at,
      decidedBy: row.decided_by_hr_id ? names.get(row.decided_by_hr_id) ?? null : null,
      reportNumber: row.status === "done" ? reports.get(row.id) ?? null : null,
    })),
    total: count ?? rows.length,
  };
}

/** The decided list for a page, or null when it could not be read. */
export async function decidedCommentFindsForPage(access: AccessContext): Promise<DecidedCommentFindsView | null> {
  try {
    return await listDecidedCommentFinds(access);
  } catch (error) {
    logError("Report It: the decided visit comments could not be shown", { error, labels: { event: "report_it_comment_finds_read_failed" } });
    return null;
  }
}

/** The desk's list for a page, or null when it could not be read: the page then says so and never shows "none". */
export async function commentFindsForPage(access: AccessContext): Promise<CommentFindsView | null> {
  try {
    return await listCommentFinds(access);
  } catch (error) {
    logError("Report It: the visit comments could not be shown", { error, labels: { event: "report_it_comment_finds_read_failed" } });
    return null;
  }
}

/**
 * Before a report is filed from a comment: only the desk may, and only while the comment is still being followed
 * up. Without this, two people on the desk, or one press sent twice, would file the same case twice.
 */
export async function assertCommentFindAwaitsReport(access: AccessContext, findId: unknown): Promise<string> {
  if (!(await canViewAllReports(access))) {
    throw new Error("Forbidden: only the Report It desk can file a report from a comment.");
  }
  if (typeof findId !== "string" || !isUuid(findId)) throw new Error("Validation: choose a comment.");
  const { data, error } = await getSupabaseAdmin().from(TABLE).select("status").eq("id", findId).eq("kind", "side_effect").maybeSingle();
  if (error) throw new Error(`Failed to read the comment: ${error.message}`);
  if ((data as { status: string } | null)?.status !== "following_up") {
    throw new Error("Validation: This comment is no longer being followed up. Reload the desk.");
  }
  return findId;
}

/**
 * Moves one sentence one step. Who may do it is checked before the sentence is even read. `reportNumber` is the
 * report filed from it, kept in the log beside the move.
 */
export async function changeCommentFindStatus(
  access: AccessContext,
  input: { findId: string; from: unknown; reportNumber?: string; to: unknown },
): Promise<{ status: CommentFindStatus }> {
  if (!(await canViewAllReports(access))) {
    throw new Error("Forbidden: only the Report It desk can decide on these comments.");
  }
  const actor = hrIdForStorage(access.hrId);
  if (!actor) throw new Error("Authentication is required.");
  const findId = String(input.findId ?? "").trim();
  if (!isUuid(findId)) throw new Error("Validation: choose a comment.");
  const refusal = commentFindMoveRefusal(input.from, input.to);
  if (refusal) throw new Error(`Validation: ${refusal}`);

  // The database moves it only if it still has the status the person was looking at, and logs the move with it.
  const { data, error } = await getSupabaseAdmin().rpc("phx_report_it_set_find_status", {
    p_actor_hr_id: actor,
    p_find_id: findId,
    p_from: input.from as string,
    p_metadata: { role: access.role, ...(input.reportNumber ? { reportNumber: input.reportNumber } : {}) },
    p_to: input.to as string,
  });
  if (error) throw new Error(`Failed to save the decision: ${error.message}`);
  if (data !== true) throw new Error("Validation: this comment was just decided by someone else. Reload the desk.");
  return { status: input.to as CommentFindStatus };
}
