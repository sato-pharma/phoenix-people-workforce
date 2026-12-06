// Phoenix Support — the live reads behind the everyday questions (Phase 2 of docs/phoenix-support.md).
//
// Server only. `self-service.ts` holds the shapes and the small rules about them; this file plugs each
// read into the function the person's own Phoenix page uses, and holds the few pure rules about what may
// leave that function for a chat. The desk reaches it through `SupportSelfServicePorts`.
//
// 🔒 NO PORT THROWS. A read that fails is logged under its own `support_bot_*` event and answered `null`,
// which the desk says as "could not be read" with the page that shows it. Never an empty answer in its
// place: "you have no leave left" and "your line has no Product Manager" would both be believed.
//
// 🔒 NOTHING HERE LOGS WHO ASKED. A log line carries the event and the error and nothing about the person:
// no name, no HR ID, no email, no Telegram number.
//
// 🔒 A LINE ABOUT A REQUEST NEVER CARRIES MONEY, AN HR ID OR SOMEBODY ELSE'S NAME. The page's own title is
// kept only where its shape is known to hold none (`supportRequestLineFrom`); anything else falls back to a
// fixed label, and the page behind the link holds the rest.
//
// The heavy services are imported when a port is called, never when this file is: the rules above are pure
// and are tested with no database, and importing them must not load the leave, approvals and CRM services.

import type { SupabaseClient } from "@supabase/supabase-js";

import { createAccessContext } from "@/lib/auth/permissions";
import { isTerminalEmploymentStatus } from "@/lib/auth/session-lifecycle";
import { temporaryPasswordSignInGate } from "@/lib/auth/temporary-password";
import { resolveEmployeeDisplayName } from "@/lib/employees/display-name";
import { HR_ID_LOOKUP_CHUNK } from "@/lib/employees/names-by-hr-id";
import { hrIdLookupKeys, hrIdsMatch } from "@/lib/hr-id";
import { currentCairoDateOnlyIso } from "@/lib/i18n/format";
import { logError } from "@/lib/observability/log";
import { personKey } from "@/lib/phoenix-crm/scope";
import {
  VISIT_ASK_ASKABLE_ROLES,
  VISIT_ASK_MARKETING_MANAGER_ROLE,
  VISIT_ASK_PRODUCT_MANAGER_ROLES,
  VISIT_ASK_TRAINING_MANAGER_ROLE,
} from "@/lib/phoenix-crm/visit-ask-rules";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { supportLoggable } from "@/lib/support-bot/loggable";
import type {
  SupportRequestLine,
  SupportRequestsReading,
  SupportSelfServicePorts,
  SupportSignInState,
  SupportStuckRequest,
} from "@/lib/support-bot/self-service";

type Row = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function unreadable(event: string, message: string, error: unknown): null {
  logError(message, { error: supportLoggable(error), labels: { event } });
  return null;
}

// ── The person's own sign-in account ────────────────────────────────────────────────────────────

/** What the bot reads off a person's own sign-in account. Never the password, never its hash. */
export type SupportAccount = {
  forcePasswordReset: boolean;
  /** As the row holds it; `supportLockedUntilIso` turns it into an ISO time. */
  lockedUntil: string | null;
  loginId: string | null;
  role: string;
  temporaryPasswordExpiresAt: string | null;
};

const ACCOUNT_COLUMNS = "login_id,role,hr_id,is_active,is_test_persona,force_password_reset,temporary_password_expires_at,locked_until";

/**
 * The one account a person is served through: active, and not a test account — the same row
 * `loadSupportPerson` (store.ts) serves them by. Null when there is none.
 */
export function supportAccountFrom(rows: ReadonlyArray<Row>): SupportAccount | null {
  const row = rows.find((candidate) => candidate.is_active === true && candidate.is_test_persona !== true);
  if (!row) return null;
  return {
    forcePasswordReset: row.force_password_reset === true,
    lockedUntil: text(row.locked_until) || null,
    loginId: text(row.login_id) || null,
    role: text(row.role),
    temporaryPasswordExpiresAt: text(row.temporary_password_expires_at) || null,
  };
}

/** Reads the account by every spelling of the HR ID, as `loadSupportPerson` does. Throws on a failed read. */
async function loadSupportAccount(hrId: string): Promise<SupportAccount | null> {
  const keys = hrIdLookupKeys(hrId);
  if (keys.length === 0) return null;
  const { data, error } = await getSupabaseAdmin().from("app_auth_users").select(ACCOUNT_COLUMNS).in("hr_id", keys);
  if (error) throw error;
  return supportAccountFrom((data ?? []) as Row[]);
}

/**
 * Has the temporary password this person was sent run out? Decided by the sign-in route's own rule
 * (`temporaryPasswordSignInGate`, the function app/api/auth/login/route.ts asks), never by a second one
 * written here — so the bot says "expired" exactly when signing in would be refused for it. By that rule a
 * marker that cannot be read counts as expired, and a reset with no marker at all is a setup link still
 * waiting, which is not an expired temporary password.
 */
export function supportTemporaryPasswordExpired(
  account: Pick<SupportAccount, "forcePasswordReset" | "temporaryPasswordExpiresAt">,
  now: Date,
): boolean {
  return temporaryPasswordSignInGate(account, now) === "temporary_password_expired";
}

/** A stored lock time as an ISO time, or null for none and for one that is not a time. */
export function supportLockedUntilIso(value: string | null | undefined): string | null {
  const at = value && value.trim() ? Date.parse(value) : Number.NaN;
  return Number.isFinite(at) ? new Date(at).toISOString() : null;
}

/**
 * What stands between this account and signing in. Whether a lock is still running is left to
 * `supportSignInLocked`, which is given the clock; the lock time is handed over whether past or ahead.
 */
export function supportSignInStateFrom(account: SupportAccount, now: Date): SupportSignInState {
  return {
    lockedUntil: supportLockedUntilIso(account.lockedUntil),
    mustChoosePassword: account.forcePasswordReset,
    temporaryPasswordExpired: supportTemporaryPasswordExpired(account, now),
  };
}

// ── The person's own requests ───────────────────────────────────────────────────────────────────

/** How many of the person's latest requests the port hands over; the message shows `SUPPORT_REQUESTS_SHOWN`. */
export const SUPPORT_REQUESTS_KEPT = 10;

/** The little of a "My requests" row (action-center `MyRequestItem`) that a chat line is made from. */
export type SupportRequestSource = {
  /** `<module>:<the request's own id>`, as the action center keys it. */
  id: string;
  module: string;
  statusLabel: string;
  statusTone: string;
  submittedAt: string | null;
  title: string;
};

/** What a request is called when its own title may not be sent. Only these six modules are ever titled. */
const FIXED_REQUEST_TITLES: Record<string, string> = {
  direct_order: "Direct order",
  excuse: "Excuse request",
  leave: "Leave request",
  outstation: "Outstation request",
  resignation: "Resignation",
  weekly_plan: "Weekly plan",
};

/** What a request's standing is called when its own status may not be sent. */
const FIXED_STATUS_BY_TONE: Record<string, string> = {
  approved: "Approved",
  pending: "Waiting for approval",
  rejected: "Closed",
  returned: "Returned to you",
};

const MONEY_WORDS = /\b(?:EGP|USD|EUR|GBP|SAR|AED|pounds?)\b|[$€£]|ج\.\s?م|جنيه/i;
/** "LE", "L.E" and "L.E." in capitals only: in lower case it is an ordinary syllable. */
const MONEY_LETTERS = /\bL\.?E\b/;
/** 1,250 and 12,500.50: a number grouped in thousands is an amount. A date and a count of days never are. */
const GROUPED_NUMBER = /\d{1,3}(?:,\d{3})+/;
/** The shape every HR ID has: a few letters, a hyphen, digits. */
const HR_ID_SHAPE = /\b[A-Za-z]{1,5}-\d{1,6}\b/;

/**
 * May this text leave for a chat? No when it holds a currency, an amount or anything shaped like an HR ID.
 * It errs toward no: a product named like an HR ID is refused too, and the line then falls back to its
 * fixed label — a shorter line, never a wrong one.
 */
export function supportLineTextAllowed(value: string): boolean {
  return !(MONEY_WORDS.test(value) || MONEY_LETTERS.test(value) || GROUPED_NUMBER.test(value) || HR_ID_SHAPE.test(value));
}

/** An outstation claim's title as the action center writes it: the trip's first day and nothing else. */
const OUTSTATION_TITLE = /^Outstation · \d{4}-\d{2}-\d{2}$/;
const DIRECT_ORDER_PREFIX = "Direct order · ";
const DIRECT_ORDER_ARROW = " → ";

function requestTitle(item: SupportRequestSource): string {
  const fixed = FIXED_REQUEST_TITLES[item.module];
  // A module this file has not been taught is never titled from its own row.
  if (!fixed) return "Request";
  const title = item.title.trim();
  // The two modules whose records hold money keep their own title only in the exact shape known to carry
  // none. An outstation claim's amount lives beside its title today; a title that ever gains it is dropped.
  if (item.module === "outstation") return OUTSTATION_TITLE.test(title) ? title : fixed;
  // A direct order is titled "Direct order · <products> → <pharmacy>". The pharmacy is a customer, and many
  // are named after a person, so it never leaves: the products are kept, the rest is on the page.
  if (item.module === "direct_order") {
    const arrow = title.indexOf(DIRECT_ORDER_ARROW);
    if (!title.startsWith(DIRECT_ORDER_PREFIX) || arrow < DIRECT_ORDER_PREFIX.length) return fixed;
    const products = title.slice(DIRECT_ORDER_PREFIX.length, arrow).trim();
    return products && supportLineTextAllowed(products) ? `${fixed} · ${products}` : fixed;
  }
  return title && supportLineTextAllowed(title) ? title : fixed;
}

function requestStatus(item: SupportRequestSource): string {
  const status = item.statusLabel.trim();
  // A direct order waiting on a manager nobody could resolve is labelled with that manager's HR ID.
  return status && supportLineTextAllowed(status) ? status : (FIXED_STATUS_BY_TONE[item.statusTone] ?? "In progress");
}

/** The Cairo calendar day of a stored time, or null when the record carries none that can be read. */
export function supportCairoDay(value: string | null | undefined): string | null {
  const at = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(at) ? currentCairoDateOnlyIso(new Date(at)) : null;
}

/**
 * One of the person's own requests as a chat line: the page's own title and status where they may be sent,
 * a fixed label where they may not, and the Cairo day it was sent. It reads the title, the status and the
 * time and nothing else of the row — never its detail lines, which is where an amount and the people on a
 * request live.
 */
export function supportRequestLineFrom(item: SupportRequestSource): SupportRequestLine {
  return { status: requestStatus(item), submittedOn: supportCairoDay(item.submittedAt), title: requestTitle(item) };
}

/** The latest requests as lines, in the page's own order (newest first), at most `SUPPORT_REQUESTS_KEPT`. */
export function supportLatestRequestLines(items: ReadonlyArray<SupportRequestSource>): SupportRequestLine[] {
  return items.slice(0, SUPPORT_REQUESTS_KEPT).map((item) => supportRequestLineFrom(item));
}

/** A request that was returned to the person for changes: the key it is remembered by, and its chat line. */
export type SupportReturnedRequest = { key: string; line: SupportRequestLine };

/**
 * The person's own requests that are waiting for THEM: returned for changes. Pure. The key is the action
 * center's own (`<module>:<the request's id>`), so one request is one key for as long as it exists.
 */
export function supportReturnedRequests(items: ReadonlyArray<SupportRequestSource>): SupportReturnedRequest[] {
  return items.filter((item) => item.statusTone === "returned" && item.id.trim()).map((item) => ({ key: item.id.trim(), line: supportRequestLineFrom(item) }));
}

// ── A request that cannot move ──────────────────────────────────────────────────────────────────

/** The little of a stranded request (approvals `OrphanedRequest`) the match below reads. */
export type SupportStrandedRequest = {
  actorHrId: string;
  actorName: string;
  actorRole: string;
  module: string;
  requestKey: string;
};

/** The detector's module, as the action center prefixes that module's ids. Marketing is in no "My requests". */
const STRANDED_MODULE_PREFIX: Record<string, string> = { "direct-order": "direct_order", vacation: "leave" };

/**
 * Is anything of this person's waiting on an approver at all? Only then is the stranded-request detector
 * asked. Leave and direct orders are the two kinds it judges that a person's own list holds, and a request
 * that is approved, closed or back with the person waits on no approver.
 */
export function supportWaitsOnAnApprover(items: ReadonlyArray<SupportRequestSource>): boolean {
  return items.some((item) => (item.module === "leave" || item.module === "direct_order") && item.statusTone === "pending");
}

/**
 * The first of the person's own requests that waits on an approver who has left, or null. A stranded
 * request is theirs only when its module and id are those of a request on their own list — the detector
 * names the approver, never the requester, so nothing else can tie one to a person. The name is for the
 * owner's ticket; when the employee record holds no name the detector falls back to the HR ID, and that is
 * handed over as no name at all.
 */
export function supportStuckRequest(
  items: ReadonlyArray<SupportRequestSource>,
  stranded: ReadonlyArray<SupportStrandedRequest>,
): SupportStuckRequest | null {
  const waiting = new Map<string, SupportStrandedRequest>();
  for (const request of stranded) {
    const prefix = STRANDED_MODULE_PREFIX[request.module];
    if (!prefix || request.actorRole !== "approver") continue;
    const id = `${prefix}:${request.requestKey}`;
    if (!waiting.has(id)) waiting.set(id, request);
  }
  for (const item of items) {
    const request = waiting.get(item.id);
    if (!request) continue;
    const name = request.actorName.trim();
    return { title: requestTitle(item), waitingOn: name && !hrIdsMatch(name, request.actorHrId) ? name : null };
  }
  return null;
}

type SupportFilteredRead = { in(column: string, values: string[]): SupportFilteredRead };
/** The little of a database client the stranded-request detector reads through. */
export type SupportReadClient = { from(table: string): { select(columns: string): SupportFilteredRead } };

/** The column that names whose request a row is, on each table the detector reads requests from. */
const REQUESTER_COLUMN: Record<string, string> = {
  direct_order_requests: "requester_hr_id",
  marketing_requests: "requester_hr_id",
  v2_vacation_requests: "employee_hr_id",
};

/**
 * The detector's own reads, narrowed to one person's requests.
 *
 * `findOrphanedRequests` reads every open request in the company, because the Needs You board asks about
 * all of them. One person asking about their own needs only theirs: this hands the detector a client whose
 * three request reads also filter on the requester, and passes every other read (the approval steps, the
 * employee master) through untouched. The rules stay the detector's — nothing of them is copied here.
 *
 * It is a saving and never the guard: `supportStuckRequest` still matches each answer to a request on the
 * person's own list, so if the detector ever reads its requests another way the answer stays right and
 * only the saving is lost.
 */
export function supportOwnRequestsClient(client: SupportReadClient, hrIdKeys: ReadonlyArray<string>): SupportReadClient {
  return {
    from(table) {
      const real = client.from(table);
      const column = REQUESTER_COLUMN[table];
      if (!column) return real;
      return { select: (columns) => real.select(columns).in(column, [...hrIdKeys]) };
    },
  };
}

/** Never throws: a detector that cannot be read leaves the list standing and names no stuck request. */
async function strandedRequestOf(hrId: string, items: ReadonlyArray<SupportRequestSource>): Promise<SupportStuckRequest | null> {
  if (!supportWaitsOnAnApprover(items)) return null;
  const keys = hrIdLookupKeys(hrId);
  if (keys.length === 0) return null;
  try {
    const { findOrphanedRequests } = await import("@/lib/approvals/orphaned-requests");
    const own = supportOwnRequestsClient(getSupabaseAdmin() as unknown as SupportReadClient, keys);
    return supportStuckRequest(items, await findOrphanedRequests(own as unknown as SupabaseClient));
  } catch (error) {
    return unreadable("support_bot_stuck_request_failed", "Phoenix Support could not check whether a request waits on someone who has left — listing the requests without it.", error);
  }
}

// ── The Product Managers of the person's own line ───────────────────────────────────────────────

/**
 * The roles that own a line's products: the Product Manager and the Group Product Manager on every line,
 * and the Marketing Manager where the CRM's own rule offers him (CNS, which has neither of the other two).
 */
const PRODUCT_SIDE_ROLES: ReadonlySet<string> = new Set([...VISIT_ASK_PRODUCT_MANAGER_ROLES, VISIT_ASK_MARKETING_MANAGER_ROLE]);

/**
 * 🔒 PRODUCT AND MEDICAL KNOWLEDGE BELONG TO THE PRODUCT MANAGER, NEVER THE TRAINING MANAGER (owner's
 * golden rule). The CRM offers her beside the product managers on every line, for a visit; asked "who is
 * my product manager" she is never the answer. Kept by a list of who IS one, so a role the CRM offers
 * later is left out until it is named here. Each person once, in the order given.
 */
export function supportProductManagersOnly<Person extends { hrId: string; role: string }>(offered: ReadonlyArray<Person>): Person[] {
  const seen = new Set<string>();
  const kept: Person[] = [];
  for (const person of offered) {
    if (person.role === VISIT_ASK_TRAINING_MANAGER_ROLE || !PRODUCT_SIDE_ROLES.has(person.role)) continue;
    const key = personKey(person.hrId);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    kept.push(person);
  }
  return kept;
}

/** A line as the organogram names it on a seat. */
export type SupportLine = { lineCode: string | null; lineName: string };

/** The lines of the seats a person holds, each once. A seat with no line names none. */
export function supportLinesOf(seats: ReadonlyArray<{ lineCode: string | null; lineName: string | null }>): SupportLine[] {
  const lines = new Map<string, SupportLine>();
  for (const seat of seats) {
    const lineName = text(seat.lineName);
    if (!lineName) continue;
    const key = lineName.toLowerCase();
    if (!lines.has(key)) lines.set(key, { lineCode: seat.lineCode, lineName });
  }
  return [...lines.values()];
}

/**
 * The people as names: the name the company shows for each (the nickname where there is one), only for
 * somebody whose employment has not ended, in the order given, each name once. A person with no employee
 * record or no name on it is left out — an HR ID is never sent in a name's place.
 */
export function supportActiveNames(people: ReadonlyArray<{ hrId: string }>, employees: ReadonlyArray<Row>): string[] {
  const names: string[] = [];
  for (const person of people) {
    const row = employees.find((candidate) => hrIdsMatch(text(candidate.hr_id), person.hrId));
    if (!row || isTerminalEmploymentStatus(text(row.employment_status))) continue;
    const fullName = text(row.full_name);
    if (!fullName) continue;
    const name = resolveEmployeeDisplayName(fullName, text(row.nickname) || null, person.hrId).trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/** The employee rows of a handful of people, by every spelling of each HR ID. Throws on a failed read. */
async function loadEmployeeRows(hrIds: ReadonlyArray<string>): Promise<Row[]> {
  const keys = [...new Set(hrIds.flatMap((hrId) => hrIdLookupKeys(hrId)))];
  const rows: Row[] = [];
  // A filter too long for its request answers no rows and no error (names-by-hr-id.ts), so it is cut there.
  for (let index = 0; index < keys.length; index += HR_ID_LOOKUP_CHUNK) {
    const { data, error } = await getSupabaseAdmin()
      .from("employees")
      .select("hr_id,full_name,nickname,employment_status")
      .in("hr_id", keys.slice(index, index + HR_ID_LOOKUP_CHUNK));
    if (error) throw error;
    rows.push(...((data ?? []) as Row[]));
  }
  return rows;
}

/**
 * The requests returned to one person, read exactly as their own "My requests" tab reads them (the same
 * function, their own role and sign-in, marked as a system read). Null when the person has no account to
 * read as, or the list could not be read — the caller then reminds nobody rather than guess.
 */
export async function loadSupportReturnedRequests(hrId: string): Promise<SupportReturnedRequest[] | null> {
  try {
    const account = await loadSupportAccount(hrId);
    if (!account) return null;
    const access = createAccessContext({ hrId, loginId: account.loginId, role: account.role, source: "system" });
    const { getMyRequestItems } = await import("@/lib/action-center/service");
    const items: SupportRequestSource[] = await getMyRequestItems(access);
    return supportReturnedRequests(items);
  } catch (error) {
    return unreadable("support_bot_returned_requests_failed", "Phoenix Support could not read a person's returned requests — reminding nobody about them this time.", error);
  }
}

// ── The ports ───────────────────────────────────────────────────────────────────────────────────

export function liveSupportSelfService(): SupportSelfServicePorts {
  return {
    /** The leave module's own answer to "what may this person ask for today" — no leave rule is repeated here. */
    async leaveBalanceDays(hrId) {
      try {
        const { getEmployeeAnnualLeaveBalanceDays } = await import("@/lib/vacation/service");
        const days = await getEmployeeAnnualLeaveBalanceDays(hrId);
        return typeof days === "number" && Number.isFinite(days) ? days : null;
      } catch (error) {
        return unreadable("support_bot_leave_balance_failed", "Phoenix Support could not read a leave balance — saying so, with the page that shows it.", error);
      }
    },

    /**
     * The Product Managers of the person's own line, as the rep's own Add visit screen offers them
     * (`loadLineProductManagers`): by the products each one owns, never by the line written on his record —
     * one Product Manager owns products on two lines, and his line label names only one of them.
     */
    async productManagers(hrId) {
      try {
        const [{ loadPhoenixCrmOrg }, { loadLineProductManagers }, { lineProductsByFamily }, { activeRoleSignIns }] = await Promise.all([
          import("@/lib/phoenix-crm/server/org"),
          import("@/lib/phoenix-crm/server/visit-asks"),
          import("@/lib/phoenix-crm/server/products"),
          import("@/lib/employees/role-lookup"),
        ]);
        const key = personKey(hrId);
        const org = await loadPhoenixCrmOrg();
        const lines = supportLinesOf(key ? (org.seatsByOccupant.get(key) ?? []) : []);
        const offered: Array<{ hrId: string; role: string }> = [];
        for (const line of lines) {
          const people = await loadLineProductManagers(line);
          // That reader never throws: a list it could not read comes back as nobody, exactly like a line
          // that has nobody. The two reads under it do throw, so a line that answers nobody at all is
          // asked through them once more, and a failure lands below as unreadable instead of as "none".
          if (people.length === 0) await Promise.all([activeRoleSignIns(VISIT_ASK_ASKABLE_ROLES), lineProductsByFamily(line.lineName)]);
          offered.push(...people);
        }
        const managers = supportProductManagersOnly(offered);
        if (managers.length === 0) return [];
        return supportActiveNames(managers, await loadEmployeeRows(managers.map((manager) => manager.hrId)));
      } catch (error) {
        return unreadable("support_bot_product_managers_failed", "Phoenix Support could not read a line's Product Managers — saying so instead of naming nobody.", error);
      }
    },

    /**
     * The person's own latest requests, by the function their "My requests" tab uses, read as THEM: their
     * own role and sign-in, marked as a system read (the bot is not a session). Never with a wider scope —
     * the access check short-circuits on one.
     */
    async requests(hrId) {
      try {
        const account = await loadSupportAccount(hrId);
        if (!account) return null;
        const access = createAccessContext({ hrId, loginId: account.loginId, role: account.role, source: "system" });
        const { getMyRequestItems } = await import("@/lib/action-center/service");
        const items: SupportRequestSource[] = await getMyRequestItems(access);
        // `strandedRequestOf` catches its own failure, so a detector that cannot be read never costs the list.
        const reading: SupportRequestsReading = { requests: supportLatestRequestLines(items), stuck: await strandedRequestOf(hrId, items) };
        return reading;
      } catch (error) {
        return unreadable("support_bot_requests_failed", "Phoenix Support could not read a person's own requests — saying so, with the page that lists them.", error);
      }
    },

    /** What the person's own account records about signing in. Null when they have no account to read. */
    async signInState(hrId) {
      try {
        const account = await loadSupportAccount(hrId);
        return account ? supportSignInStateFrom(account, new Date()) : null;
      } catch (error) {
        return unreadable("support_bot_sign_in_state_failed", "Phoenix Support could not read a sign-in account — answering with the general sign-in help.", error);
      }
    },
  };
}
