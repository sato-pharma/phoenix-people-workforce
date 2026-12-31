/**
 * Phoenix CRM: the phones each account saves its visits from, and the visits that came from another one.
 *
 * Owner, 26 Dec 2026, on a rep who records visits on a colleague's account: register each rep's phone and *"if the visit
 * came from a phone that is not theirs, we get a notification"*. After every visit Phoenix looks at the account's last
 * three days again, because the proof is often made a minute AFTER the visit, when the account's own phone opens a page.
 * What counts as another phone is pure and lives in `visit-phone-rules.ts`.
 *
 * 🔴 EVIDENCE, NEVER A REFUSAL. The visit is saved, it counts, and no word of this reaches the person or a manager. The
 * Super Admin alone is told, never by email, and he alone says whose phone it is.
 *
 * 🔴 IT NEVER COSTS ANYBODY A VISIT. It runs after the reply, it swallows every failure, and it answers nothing.
 *
 * 🔴 NO INTERNET ADDRESS IS READ HERE: it says where somebody lives. The database answers "the same line or not".
 *
 * Account and measurements: docs/phoenix-crm-visit-phones.md.
 */

import { revokeAppSession } from "@/lib/auth/app-sessions";
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { notFoundError, validationError } from "@/lib/http/api-errors";
import { phoenixCrmChannels } from "@/lib/notifications/phoenix-crm-channel-guard";
import { resolveHrIdsForRole } from "@/lib/notifications/role-recipients";
import { createSystemNotificationForRecipients } from "@/lib/notifications/system";
import { logError } from "@/lib/observability/log";
import { cairoBusinessDay } from "@/lib/phoenix-crm/calendar";
import { lockAskIsOpen } from "@/lib/phoenix-crm/lock-rules";
import { isUuid } from "@/lib/phoenix-crm/plan-rules";
import { ownTerritories, personKey, territoryName, type OrgIndex } from "@/lib/phoenix-crm/scope";
import { type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { selectByIds, throwIfError } from "@/lib/phoenix-crm/server/db";
import { PHOENIX_CRM_NOTIFICATION_CATEGORY, PHOENIX_CRM_NOTIFICATION_MODULE } from "@/lib/phoenix-crm/server/notifications";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { loadPhoenixCrmConfig } from "@/lib/phoenix-crm/server/settings";
import { SUSPICIOUS_VISITS_PATHS } from "@/lib/phoenix-crm/suspicious-paths";
import {
  firstPhoneList,
  judgeVisitPhone,
  OTHER_PHONE_REASONS,
  otherPhoneInWords,
  PHONE_STATUSES,
  phoneNamed,
  strongerReason,
  toldHowOften,
  type KnownPhone,
  type OtherPhoneReason,
  type PhoneStatus,
  type PhoneUse,
  type VisitPhone,
} from "@/lib/phoenix-crm/visit-phone-rules";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

const HOUR = 3_600_000;
/** A visit late on a Thursday is looked at again on Saturday morning. */
const LOOK_BACK_HOURS = 72;
const PHONE_COLUMNS = "id, hr_id, install_id, status, user_agent, phone_model, first_at, last_at, decided_at, told_at, lock_asked_at";
const VISIT_COLUMNS = "visit_id, hr_id, install_id, at, reason, detail, told_at";
const LIST_WORDS: Record<string, string> = { AM: "AM", PM: "PM", Pharmacy: "Pharmacies" };

type AccountPhone = KnownPhone & { id: string; hrId: string; firstAt: string; lastAt: string; decidedAt: string | null; toldAt: string | null; lockAskedAt: string | null };
type Fact = VisitPhone & { visitId: string; hrId: string; seatId: string | null; customerId: string | null; listType: string | null };
type KeptVisit = Fact & { reason: OtherPhoneReason; toldAt: string | null };

const text = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

function toPhone(row: Row): AccountPhone | null {
  const status = PHONE_STATUSES.find((entry) => entry === row.status);
  const [hrId, installId, firstAt, lastAt] = [text(row.hr_id), text(row.install_id), text(row.first_at), text(row.last_at)];
  if (!status || !hrId || !installId || !firstAt || !lastAt) return null;
  return { id: String(row.id ?? ""), hrId, installId, status, userAgent: text(row.user_agent), model: text(row.phone_model), firstAt, lastAt, decidedAt: text(row.decided_at), toldAt: text(row.told_at), lockAskedAt: text(row.lock_asked_at) };
}

function toFact(row: Row): Fact | null {
  const [visitId, hrId, installId, at] = [text(row.visit_id), text(row.hr_id), text(row.install_id), text(row.at)];
  if (!visitId || !hrId || !installId || !at) return null;
  const otherAt = text(row.other_at);
  return {
    visitId, hrId, installId, at,
    seatId: text(row.seat_id), customerId: text(row.customer_id), listType: text(row.list_type),
    userAgent: text(row.user_agent), model: text(row.phone_model),
    numbers14d: Number(row.numbers_14d) || 0, steady14d: Number(row.steady_14d) || 0,
    ownerHrId: text(row.owner_hr_id),
    other: otherAt ? { at: otherAt, userAgent: text(row.other_user_agent), sameLine: typeof row.other_same_line === "boolean" ? row.other_same_line : null } : null,
  };
}

/** What the page needs to say the same words again later. */
function detailOf(fact: Fact): Row {
  return {
    seat_id: fact.seatId, customer_id: fact.customerId, list_type: fact.listType, user_agent: fact.userAgent, phone_model: fact.model, owner_hr_id: fact.ownerHrId,
    other_at: fact.other?.at ?? null, other_user_agent: fact.other?.userAgent ?? null, other_same_line: fact.other?.sameLine ?? null,
  };
}

function toKept(row: Row): KeptVisit | null {
  const reason = OTHER_PHONE_REASONS.find((entry) => entry === row.reason);
  const detail = row.detail && typeof row.detail === "object" ? (row.detail as Row) : {};
  const fact = toFact({ ...detail, visit_id: row.visit_id, hr_id: row.hr_id, install_id: row.install_id, at: row.at });
  return reason && fact ? { ...fact, reason, toldAt: text(row.told_at) } : null;
}

const present = <T,>(entry: T | null): entry is T => entry !== null;

async function readFacts(hrId: string | null, from: Date, to: Date): Promise<Fact[]> {
  const { data, error } = await getSupabaseAdmin().rpc("phoenix_crm_visit_phone_facts", { p_hr_id: hrId, p_from: from.toISOString(), p_to: to.toISOString() });
  throwIfError(error);
  return ((data ?? []) as Row[]).map(toFact).filter(present).sort((left, right) => Date.parse(left.at) - Date.parse(right.at));
}

/** An Arabic name inside an English line keeps its own direction. */
const customerNamed = (name: string | null | undefined, list: string | null): string => {
  const named = name ? `\u2068${name}\u2069` : "a customer whose name was not read";
  const said = LIST_WORDS[list ?? ""];
  return said ? `${named} (${said})` : named;
};

async function tellAdministrator(fact: Fact, reason: OtherPhoneReason, phone: AccountPhone, own: readonly AccountPhone[], org: OrgIndex): Promise<void> {
  const [admins, names, customers] = await Promise.all([
    resolveHrIdsForRole("Super Admin", "Phoenix CRM — a visit came from another phone"),
    loadPeopleNames([fact.hrId, ...(fact.ownerHrId ? [fact.ownerHrId] : [])]),
    fact.customerId ? selectByIds("phoenix_crm_customers", "id, name", "id", [fact.customerId]) : Promise.resolve([]),
  ]);
  const recipients = admins.hrIds.filter((hrId) => !hrId.startsWith("TEST-"));
  if (recipients.length === 0) return;
  const person = nameOf(names, fact.hrId, "Someone");
  const customer = customerNamed(text(customers[0]?.name), fact.listType);
  const seat = fact.seatId ? org.seats.get(fact.seatId) : undefined;
  const lines = [
    `A visit was saved with ${person}'s sign-in from a phone that is not on their list.`,
    `Who: ${person}${seat ? `, ${territoryName(seat)}` : ""}`,
    `Customer: ${customer}`,
    `When: ${cairoDateTime12h(fact.at)}, Cairo`,
    `Phone: ${phoneNamed(fact)}`,
    `Why: ${otherPhoneInWords(reason, fact, fact.ownerHrId ? nameOf(names, fact.ownerHrId, "") : "", usedAfter(own, fact.at))}`,
    ...(own.length > 0 ? [`Their own: ${ownPhonesNamed(own)}`] : []),
    `First used with this sign-in: ${cairoDateTime12h(phone.firstAt)}.`,
    "The visit was saved and counts. Nobody else is told. Say on Suspicious whether the phone is theirs.",
  ];
  await createSystemNotificationForRecipients(
    {
      actionUrl: SUSPICIOUS_VISITS_PATHS.admin,
      category: PHOENIX_CRM_NOTIFICATION_CATEGORY,
      channels: phoenixCrmChannels("visit_other_phone"),
      eventType: "visit_other_phone",
      message: lines.join("\n"),
      // No `subjectHrId`, for the reason in fake-location.ts: it would let the person's manager be copied.
      // Two visits saved in the same second both look at the same three days; the visit and the reason make it one message.
      metadata: { aboutHrId: personKey(fact.hrId), idempotencyKey: `phoenix_crm:visit_other_phone:${fact.visitId}:${reason}` },
      module: PHOENIX_CRM_NOTIFICATION_MODULE,
      priority: "high",
      telegram: { ctaLabel: "Open Suspicious", ctaUrl: SUSPICIOUS_VISITS_PATHS.admin },
      title: `Another phone: ${person}, ${customer}`,
    },
    recipients,
  );
}

const usedAfter = (own: readonly AccountPhone[], at: string): boolean => own.some((phone) => Date.parse(phone.lastAt) > Date.parse(at));
const ownPhonesNamed = (own: readonly AccountPhone[]): string => [...new Set(own.map(phoneNamed))].join("; ");

/** Is this visit news to him? The phone's own last message decides for the reasons that are not told every time. */
function isNews(reason: OtherPhoneReason, visitTold: boolean, at: string, phoneToldAt: string | null): boolean {
  if (visitTold) return false;
  const often = toldHowOften(reason);
  if (often === "every_visit" || phoneToldAt === null) return true;
  return often === "once_a_day" && cairoBusinessDay(new Date(phoneToldAt)) < cairoBusinessDay(new Date(at));
}

/**
 * Look at this account's last three days again, now that one more visit is in them. A phone nobody has seen is kept as a
 * question, its visit beside it, and the Super Admin is told. Never throws and never answers.
 */
export async function watchVisitPhones(hrId: string, org: OrgIndex, now: Date = new Date()): Promise<void> {
  try {
    const holder = hrId.toUpperCase();
    const supabase = getSupabaseAdmin();
    // Five minutes ahead: the database's clock and this one are never the same to the millisecond.
    const facts = await readFacts(holder, new Date(now.getTime() - LOOK_BACK_HOURS * HOUR), new Date(now.getTime() + 300_000));
    if (facts.length === 0) return;
    const [phones, visits] = await Promise.all([
      supabase.from("phoenix_crm_account_phones").select(PHONE_COLUMNS).eq("hr_id", holder),
      supabase.from("phoenix_crm_other_phone_visits").select(VISIT_COLUMNS).in("visit_id", facts.map((fact) => fact.visitId)),
    ]);
    // Unread is not "new": it would tell him again what he was told this morning.
    throwIfError(phones.error);
    throwIfError(visits.error);
    const known = new Map(((phones.data ?? []) as Row[]).map(toPhone).filter(present).map((phone) => [phone.installId, phone]));
    const kept = new Map(((visits.data ?? []) as Row[]).map(toKept).filter(present).map((visit) => [visit.visitId, visit]));
    const seen = new Set<string>();

    for (const fact of facts) {
      const before = known.get(fact.installId);
      // He was asked about the visits before his answer, and they were told as what they were then.
      if (before?.status === "not_own" && before.decidedAt && Date.parse(fact.at) < Date.parse(before.decidedAt)) continue;
      const reason = judgeVisitPhone(fact, [...known.values()]);
      // A phone that changes its number all the time never fills his list with numbers.
      if (!before && reason === null && known.size > 0) continue;
      const phone = before ?? (await keepNewPhone(fact, reason === null ? "own" : "waiting", now));
      known.set(phone.installId, phone);
      if (Date.parse(fact.at) >= Date.parse(phone.lastAt)) {
        Object.assign(phone, { lastAt: fact.at, userAgent: fact.userAgent ?? phone.userAgent, model: fact.model ?? phone.model });
        if (before) seen.add(phone.installId);
      }
      if (reason === null) continue;

      const earlier = kept.get(fact.visitId);
      const strongest = earlier ? strongerReason(earlier.reason, reason) : reason;
      // A quiet reason that turned into proof is news, whatever was said before.
      const risen = earlier !== undefined && toldHowOften(strongest) === "every_visit" && toldHowOften(earlier.reason) !== "every_visit";
      const visitTold = Boolean(earlier?.toldAt) && !risen;
      if (!earlier || earlier.reason !== strongest) {
        const { error } = await supabase
          .from("phoenix_crm_other_phone_visits")
          .upsert({ visit_id: fact.visitId, hr_id: holder, install_id: fact.installId, at: fact.at, reason: strongest, detail: detailOf(fact), told_at: visitTold ? earlier!.toldAt : null, updated_at: now.toISOString() }, { onConflict: "visit_id" });
        throwIfError(error);
      }
      if (!isNews(strongest, visitTold, fact.at, phone.toldAt)) continue;
      await tellAdministrator(fact, strongest, phone, [...known.values()].filter((entry) => entry.status === "own"), org);
      // Marked after the message left, so one that failed is sent again by the next save.
      phone.toldAt = now.toISOString();
      await supabase.from("phoenix_crm_other_phone_visits").update({ told_at: phone.toldAt }).eq("visit_id", fact.visitId);
      await supabase.from("phoenix_crm_account_phones").update({ told_at: phone.toldAt }).eq("hr_id", holder).eq("install_id", phone.installId);
    }

    // Never the status: he may be answering on the page at this very moment.
    for (const installId of seen) {
      const phone = known.get(installId)!;
      await supabase.from("phoenix_crm_account_phones").update({ last_at: phone.lastAt, user_agent: phone.userAgent, phone_model: phone.model, updated_at: now.toISOString() }).eq("hr_id", holder).eq("install_id", installId);
    }
  } catch (error) {
    logError("Phoenix CRM visit phones not looked at", { error, labels: { event: "phoenix_crm_visit_phones_failed" } });
  }
}

/** Kept once: two visits saved together both find it new, and the first row stands. */
async function keepNewPhone(fact: Fact, status: PhoneStatus, now: Date): Promise<AccountPhone> {
  const { error } = await getSupabaseAdmin()
    .from("phoenix_crm_account_phones")
    .upsert(
      { hr_id: fact.hrId, install_id: fact.installId, status, source: status === "own" ? "first_phone" : "visit", user_agent: fact.userAgent, phone_model: fact.model, first_at: fact.at, last_at: fact.at, updated_at: now.toISOString() },
      { onConflict: "hr_id,install_id", ignoreDuplicates: true },
    );
  throwIfError(error);
  return { id: "", hrId: fact.hrId, installId: fact.installId, status, userAgent: fact.userAgent, model: fact.model, firstAt: fact.at, lastAt: fact.at, decidedAt: null, toldAt: null, lockAskedAt: null };
}

// ── The page ─────────────────────────────────────────────────────────────────────────────────────────────────────────

export type AccountPhoneRow = {
  id: string;
  person: string;
  territory: string;
  status: PhoneStatus;
  phone: string;
  /** First and last seen on the account. */
  seen: string;
  /** The phones known to be theirs, or null when there is none. */
  own: string | null;
  /** The latest three visits saved from it that were not taken for theirs, newest first. */
  visits: Array<{ id: string; at: string; customer: string; why: string }>;
  /** How many more there are behind those three. */
  more: number;
  /** When it asked to open Phoenix CRM, while he has not answered (lock-rules.ts). */
  asked: string | null;
  /** The person's fingerprint is on this phone: one phone each, two for whom he named. */
  holdsKey: boolean;
  /** The person opens Phoenix CRM without a fingerprint, by his word. */
  exempt: boolean;
};

/** Every phone on file: the ones that wait for his answer first, the latest seen first. His alone, checked here as well as on the page. */
export async function loadAccountPhones(viewer: PhoenixCrmViewer): Promise<{ waiting: AccountPhoneRow[]; answered: AccountPhoneRow[] }> {
  if (!viewer.isSuperAdmin) throw notFoundError("Not found.");
  const supabase = getSupabaseAdmin();
  const [phoneRows, visitRows, keys, config] = await Promise.all([
    fetchAllRows<Row>(() => supabase.from("phoenix_crm_account_phones").select(PHONE_COLUMNS).order("last_at", { ascending: false }), "id"),
    fetchAllRows<Row>(() => supabase.from("phoenix_crm_other_phone_visits").select(VISIT_COLUMNS).order("at", { ascending: false }), "visit_id"),
    supabase.from("phoenix_crm_lock_keys").select("hr_id, install_id").is("revoked_at", null),
    loadPhoenixCrmConfig(),
  ]);
  throwIfError(keys.error);
  const keyOn = new Set(((keys.data ?? []) as Row[]).map((row) => `${String(row.hr_id)}|${String(row.install_id)}`));
  const exempt = new Set(config.lock?.exempt ?? []);
  const phones = phoneRows.map(toPhone).filter(present);
  if (phones.length === 0) return { waiting: [], answered: [] };
  const keyOf = (entry: { hrId: string; installId: string }) => `${entry.hrId}|${entry.installId}`;
  const byPhone = Map.groupBy(visitRows.map(toKept).filter(present), keyOf);
  // A phone he has said is theirs has nothing left to explain.
  const shown = (phone: AccountPhone) => (phone.status === "own" ? [] : (byPhone.get(keyOf(phone)) ?? []));
  const latest = phones.flatMap((phone) => shown(phone).slice(0, 3));
  const [names, customers] = await Promise.all([
    loadPeopleNames([...phones.map((phone) => phone.hrId), ...latest.map((visit) => visit.ownerHrId)]),
    selectByIds("phoenix_crm_customers", "id, name", "id", latest.map((visit) => visit.customerId)),
  ]);
  const customerNames = new Map(customers.map((row) => [String(row.id), text(row.name)]));
  const ownPhones = Map.groupBy(phones.filter((phone) => phone.status === "own"), (phone) => phone.hrId);

  const rows = phones.map((phone): AccountPhoneRow => {
    const territory = ownTerritories(viewer.org, phone.hrId)[0];
    const visits = shown(phone);
    const own = ownPhones.get(phone.hrId) ?? [];
    return {
      id: phone.id,
      person: nameOf(names, phone.hrId, "Name not found"),
      territory: territory ? territoryName(territory) : "",
      status: phone.status,
      phone: phoneNamed(phone),
      seen: phone.firstAt === phone.lastAt ? `Seen once, ${cairoDateTime12h(phone.lastAt)}.` : `First seen ${cairoDateTime12h(phone.firstAt)}, last ${cairoDateTime12h(phone.lastAt)}.`,
      own: phone.status === "own" || own.length === 0 ? null : ownPhonesNamed(own),
      visits: visits.slice(0, 3).map((visit) => ({
        id: visit.visitId,
        at: cairoDateTime12h(visit.at),
        customer: customerNamed(customerNames.get(visit.customerId ?? ""), visit.listType),
        why: otherPhoneInWords(visit.reason, visit, visit.ownerHrId ? nameOf(names, visit.ownerHrId, "") : "", usedAfter(own, visit.at)),
      })),
      more: Math.max(0, visits.length - 3),
      asked: lockAskIsOpen(phone) ? cairoDateTime12h(phone.lockAskedAt!) : null,
      holdsKey: keyOn.has(keyOf(phone)),
      exempt: exempt.has(phone.hrId),
    };
  });
  // A private window leaves a number a visit: the latest three of a person's own say all there is to say.
  const latestOwn = new Set([...ownPhones.values()].flatMap((own) => own.slice(0, 3).map((phone) => phone.id)));
  const waits = (row: AccountPhoneRow) => row.status === "waiting" || row.asked !== null;
  // Someone who cannot open the CRM is waiting for him now; a visit already saved is not.
  const waiting = [...rows.filter((row) => row.asked !== null), ...rows.filter((row) => row.asked === null && waits(row))];
  return { waiting, answered: rows.filter((row) => !waits(row) && (row.status === "not_own" || row.holdsKey || latestOwn.has(row.id))) };
}

/** His answer about one phone. It can be given again the other way at any time, and it changes no visit. */
export async function decideAccountPhone(viewer: PhoenixCrmViewer, raw: unknown): Promise<{ phoneId: string; status: PhoneStatus }> {
  if (!viewer.isSuperAdmin) throw notFoundError("Not found.");
  const body = (raw && typeof raw === "object" ? raw : {}) as Row;
  if (!isUuid(body.phoneId)) throw validationError("Choose the phone.");
  const status = body.status === "own" || body.status === "not_own" ? body.status : null;
  if (!status) throw validationError("Say whether the phone is theirs.");
  const phoneId = String(body.phoneId).toLowerCase();
  const now = new Date().toISOString();
  const { data, error } = await getSupabaseAdmin()
    .from("phoenix_crm_account_phones")
    .update({ status, decided_by_hr_id: viewer.hrId.toUpperCase(), decided_at: now, updated_at: now })
    .eq("id", phoneId)
    .select("hr_id, install_id")
    .maybeSingle();
  throwIfError(error);
  if (!data) throw notFoundError("This phone is no longer on the list. Reload the page.");
  if (status === "not_own") {
    // The person's own key must not stand on a phone that is not theirs: cleared, its browser would carry a new number. And
    // the sign-in that opened Phoenix CRM there ends now, or it could go on saving for the rest of the day.
    const { hr_id: hrId, install_id: installId } = data as { hr_id: string; install_id: string };
    const revoked = await getSupabaseAdmin().from("phoenix_crm_lock_keys").update({ revoked_at: now, revoked_reason: "not_their_phone" }).eq("hr_id", hrId).eq("install_id", installId).is("revoked_at", null).select("opened_sid");
    throwIfError(revoked.error);
    for (const row of (revoked.data ?? []) as Row[]) await revokeAppSession(text(row.opened_sid), "phoenix_crm_not_their_phone");
  }
  return { phoneId, status };
}

// ── The first list ───────────────────────────────────────────────────────────────────────────────────────────────────

export type FirstList = { people: number; phones: Array<PhoneUse & { hrId: string; status: PhoneStatus }>; visits: KeptVisit[]; skipped: number };

/**
 * The first list, from the visits of the last 30 days: run once by scripts/phoenix-crm-register-phones.ts, before the
 * watch goes live. Every phone and visit is written as already told, so what he knows is not sent to him again. An account
 * that already has a phone on file is left alone, so a second run changes nothing.
 */
export async function fileFirstPhoneList(options: { apply: boolean; now?: Date }): Promise<FirstList> {
  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - 30 * 24 * HOUR);
  const askSince = new Date(now.getTime() - 14 * 24 * HOUR);
  const supabase = getSupabaseAdmin();
  const [use, onFile, admins] = await Promise.all([
    supabase.rpc("phoenix_crm_account_phone_use", { p_hr_id: null }),
    fetchAllRows<Row>(() => supabase.from("phoenix_crm_account_phones").select("id, hr_id"), "id"),
    resolveHrIdsForRole("Super Admin", "Phoenix CRM — the first list of phones"),
  ]);
  throwIfError(use.error);
  const done = new Set([...onFile.map((row) => String(row.hr_id)), ...admins.hrIds.map((hrId) => hrId.toUpperCase())]);
  const byAccount = Map.groupBy(
    ((use.data ?? []) as Row[]).flatMap((row) => {
      const [hrId, installId, firstAt, lastAt] = [text(row.hr_id), text(row.install_id), text(row.first_at), text(row.last_at)];
      return hrId && installId && firstAt && lastAt && !hrId.startsWith("TEST-") ? [{ hrId, installId, firstAt, lastAt, visits: Number(row.visits) || 0, userAgent: text(row.user_agent), model: text(row.phone_model) }] : [];
    }),
    (phone) => phone.hrId,
  );
  const list: FirstList = { people: 0, phones: [], visits: [], skipped: [...byAccount.keys()].filter((hrId) => done.has(hrId)).length };
  for (const [hrId, phones] of byAccount) {
    if (done.has(hrId)) continue;
    const statuses = firstPhoneList(phones, since.toISOString(), askSince.toISOString());
    if (statuses.size > 0) list.people += 1;
    for (const phone of phones) {
      const status = statuses.get(phone.installId);
      if (status) list.phones.push({ ...phone, status });
    }
  }
  const owners = new Map(list.phones.filter((phone) => phone.status === "own").map((phone) => [phone.installId, phone.hrId]));
  for (const hrId of new Set(list.phones.filter((phone) => phone.status === "waiting").map((phone) => phone.hrId))) {
    const theirs = list.phones.filter((phone) => phone.hrId === hrId);
    for (const fact of await readFacts(hrId, since, now)) {
      if (theirs.find((phone) => phone.installId === fact.installId)?.status !== "waiting") continue;
      const owner = owners.get(fact.installId);
      const judged = { ...fact, ownerHrId: owner && owner !== hrId ? owner : null };
      const reason = judgeVisitPhone(judged, theirs);
      if (reason) list.visits.push({ ...judged, reason, toldAt: now.toISOString() });
    }
  }
  if (!options.apply) return list;
  const told = now.toISOString();
  const phones = await supabase.from("phoenix_crm_account_phones").upsert(
    list.phones.map((phone) => ({ hr_id: phone.hrId, install_id: phone.installId, status: phone.status, source: "history", user_agent: phone.userAgent, phone_model: phone.model, first_at: phone.firstAt, last_at: phone.lastAt, told_at: phone.status === "waiting" ? told : null })),
    { onConflict: "hr_id,install_id", ignoreDuplicates: true },
  );
  throwIfError(phones.error);
  if (list.visits.length === 0) return list;
  const visits = await supabase.from("phoenix_crm_other_phone_visits").upsert(
    list.visits.map((visit) => ({ visit_id: visit.visitId, hr_id: visit.hrId, install_id: visit.installId, at: visit.at, reason: visit.reason, detail: detailOf(visit), told_at: told })),
    { onConflict: "visit_id", ignoreDuplicates: true },
  );
  throwIfError(visits.error);
  return list;
}
