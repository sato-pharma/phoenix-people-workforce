import { normalizeContactName } from "@/lib/crm/campaign-contact-match";
import { isLinkableName, specialityConflicts } from "@/lib/customer-identity/suggestions";
import type { IdentityCandidate, IdentityKind } from "@/lib/customer-identity/types";
import { mergeRefusalText, planMerge, type MergeCandidate } from "@/lib/phoenix-crm/duplicate-merge-rules";
import { distanceMeters, type GeoPoint } from "@/lib/phoenix-crm/geo";
import { parseListType } from "@/lib/phoenix-crm/pharmacy-call-rules";
import { territoryName } from "@/lib/phoenix-crm/scope";
import { oneGivenNameSpelling } from "@/lib/phoenix-crm/signboard-name-spelling";
import { type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { callPhoenixCrm } from "@/lib/phoenix-crm/server/db";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { customerKindForMatching, customerKindText } from "@/lib/phoenix-crm/speciality-list";
import { mapWithConcurrency } from "@/lib/reconciliation/concurrency";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

/**
 * One rep, one doctor, two rows on his own list — for the Super Admin and the SFE Manager.
 *
 * 🔴 IT IS HOUSEKEEPING, NOT AN ACCUSATION, AND THAT IS WHY IT IS NOT ON THE INTEGRITY BOARD. The
 * board exists because somebody may have been dishonest; this exists because somebody typed a name
 * twice. Filing a clerical double-entry beside a mock-location flag would put a rep under
 * suspicion for a typing mistake — and the owner's standing rule is that a false positive accuses
 * a real person, which is worse than a missed catch. Same two readers, deliberately separate page,
 * and the wording here never implies intent.
 *
 * 🔴 THE REP IS NEVER SHOWN IT (Golden Rule #1). It lives under `/admin`, which no rep can open at
 * all — the same structural reason the integrity board is a page rather than a CRM tab: the CRM
 * tabs are the component tree the field app renders, and one wrong role check there would put this
 * in front of the one person it is about. There is no tree here to get wrong.
 *
 * 🔴 TWO WAYS IN, AND THEY DO NOT WEIGH THE SAME (owner, 25 Dec 2026). A pair with one spelling is
 * `groupSameRepDuplicates`, the set the merge script may take. A short name beside a full one at one door
 * (`pairShortForms` + `SAME_DOOR_METERS`) is a question for whoever reads the two signs, and carries `door`.
 *
 * 🔴 NOTHING ON IT ACTS. Removing a duplicate is the existing two-step request — the district
 * manager, then SFE — and a list that could drop a customer would be a third path into a decision
 * the owner gave to those two seats. Reading it is the whole feature.
 *
 * WHY THE SAME SEAT AND NOT THE SAME LINE. Measured on production 2026-10-02 over the identity
 * engine's 624 Phoenix-CRM-to-Phoenix-CRM pairs: **594 straddle two lines** and are the owner's
 * treasure — one doctor worked by two lines is correct and must never be merged — **30 sit on one
 * line**, and **26 of those are one rep's own list holding the same doctor twice**. A list keyed on
 * the line would therefore be 96% wrong, and keyed on the company it would be worse. The seat is
 * the only grain where a second row is certainly a mistake: nobody is asked to visit one doctor
 * twice under two records.
 */

type Row = Record<string, unknown>;

const PAGE = 1000;

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** `phoenix_crm_customers.list_type` as the identity engine's kind — AM, PM and Pharmacy never mix. */
function identityKindOf(listType: unknown): IdentityKind {
  const parsed = parseListType(listType);
  return parsed === "Pharmacy" ? "pharmacy" : parsed;
}

/** One row of a rep's list, as this report reads it. */
type DuplicateCustomerEntry = {
  customerId: string;
  grade: string | null;
  listType: string | null;
  name: string;
  speciality: string | null;
};

/**
 * What the one-off merge (owner, 2026-10-08) would do with this group — a SENTENCE, never a button.
 * The board still acts on nothing; this only makes the backlog readable without running the script.
 */
type DuplicateMergeVerdict = { kind: "keep"; keptName: string; why: string } | { kind: "refused"; why: string };

export type DuplicateCustomerGroup = {
  /** The kind and the folded name the rows share — or, for two rows found at one door, their two ids. A key, never shown as a label. */
  nameKey: string;
  /** Set when the pair was found at one door rather than by its spelling, so the page says what to check first. */
  door: { meters: number; sameName: boolean; specialitiesDiffer: boolean } | null;
  /** The merge's verdict on this group, by the one keep rule the script uses (`planMerge`). */
  verdict: DuplicateMergeVerdict;
  entries: DuplicateCustomerEntry[];
  repName: string | null;
  seatId: string;
  territoryName: string | null;
};

export type DuplicateCustomerView = {
  groups: DuplicateCustomerGroup[];
  /** How many rows are involved in total, which is always more than the number of groups. */
  rows: number;
};

/**
 * The pure rule: which of ONE seat's customers are the same doctor entered twice.
 *
 * 🔴 IT MATCHES ON `normalizeContactName`, NOT ON THE IDENTITY ENGINE'S `identityNameKey`, AND THE
 * DIFFERENCE IS 24 REAL PEOPLE. `identityNameKey` folds through `placeNameKey`, which is built for
 * PLACES — it treats emphatic consonants as interchangeable, which is right for a pharmacy's
 * signboard and catastrophic for a person: measured on production 2026-10-02 it collapses
 * **محمود اسماعيل into محمد اسماعيل**, **محمود هدرس into محمد هدرس** and **محمد سعيد into محمد
 * سعد** — different doctors, each of whom this page would have invited the SFE to delete. It
 * returned **52 groups over 106 rows** where only a handful were real.
 *
 * `normalizeContactName` returns **28 groups over 56 rows**, and it still catches the variant that
 * actually matters here — **احمد زغبى / احمد زغبي**, the ى-versus-ي ending that raw text misses
 * (23 groups). That is the bar: the same name spelled two ways, never two names that rhyme.
 *
 * 🔴 A ONE-WORD NAME IS NOT EVIDENCE, and that is the identity engine's rule rather than a new one
 * — `isLinkableName` is imported, not re-implemented. "محمد" on a rep's list twice is two doctors
 * named Mohamed far more often than it is one doctor typed twice, and a report that said otherwise
 * would send the SFE to drop a real customer.
 *
 * 🔴 A SPECIALITY CONFLICT ENDS IT, for the same reason it vetoes a pair in the engine: two rows
 * with one name and two specialities are two people, and on one rep's list that is ordinary — a
 * paediatrician and a dermatologist can share a name in one town. A missing speciality on either
 * side is not a conflict, because unknown is not disagreement.
 *
 * 🔴 A CLINIC AND A POLYCLINIC ARE NOT TWO SPECIALITIES. Every caller hands over
 * `customerKindForMatching`, never the printed `customerKindText`: "Polyclinic · ENT" beside "ENT" read
 * as a conflict, and a doctor a rep added once as each was missed here (owner, 25 Dec 2026, "Fix the page").
 *
 * 🔴 ALL OF A GROUP MUST AGREE, not just one pair. Three rows where the third conflicts with the
 * other two is not one duplicate of three; it is a pair plus a stranger. Admitting the group whole
 * would name an innocent third row on a list that invites someone to remove it.
 */
export function groupSameRepDuplicates(
  candidates: readonly (IdentityCandidate & { sourceId: string })[],
): Map<string, (IdentityCandidate & { sourceId: string })[]> {
  const byName = new Map<string, (IdentityCandidate & { sourceId: string })[]>();
  for (const candidate of candidates) {
    if (!isLinkableName(candidate.name)) continue;
    const key = normalizeContactName(candidate.name);
    if (!key) continue;
    // 🔴 THE KIND IS PART OF THE KEY — PM, AM AND PHARMACY NEVER MIX (the identity engine's own rule,
    //    owner 2026-09-30). A doctor a rep sees in his clinic in the afternoon and in a hospital in
    //    the morning is two rows on purpose; so is a pharmacy that happens to be named after him. This
    //    page invites the SFE to have a row removed, so folding two kinds together would ask him to
    //    delete one half of a pair the owner himself ruled correct.
    const held = byName.get(`${candidate.kind}:${key}`) ?? [];
    held.push(candidate);
    byName.set(`${candidate.kind}:${key}`, held);
  }

  const out = new Map<string, (IdentityCandidate & { sourceId: string })[]>();
  for (const [key, group] of byName) {
    if (group.length < 2) continue;
    const clashes = group.some((left, i) => group.slice(i + 1).some((right) => specialityConflicts(left, right)));
    if (clashes) continue;
    out.set(key, group);
  }
  return out;
}

/**
 * How close two clinics of one rep's list stand to count as one door.
 *
 * Measured on production 25 Dec 2026: the 24 pairs he merged that day after both photographs were read
 * stood 0 to 64 m apart, one more pair stands at 84 m, and the next is 400 m away. Nothing sits near the line.
 */
export const SAME_DOOR_METERS = 100;

/**
 * A doctor's name as the words that carry it: the titles and spellings `normalizeContactName` folds, then
 * "عبد الحافظ" as the one word it is, then a word written twice side by side as once — a rep fills the third
 * name box by repeating the second ("نبيل حسن حسن" for "نبيل حسن").
 *
 * 🔴 ONE NAME WRITTEN TWO WAYS IS ONE WORD HERE (owner, 26 Dec 2026): رؤف and رؤوف, داود and داوود, and the closed
 * list the sign comparison already keeps (شرين and شيرين). It was found by the statistical matcher Splink, tried
 * over 15,954 customers: of its 18 strongest pairs this was the only sure one the page did not list, and most of the
 * rest were two different people, many of them relatives in one clinic. So the page learnt the spelling and Splink
 * was not taken. Read by a person and only at one door; `normalizeContactName`, which the merge script keys on, is
 * unchanged.
 */
function doctorNameWords(name: string): string[] {
  const words: string[] = [];
  const typed = normalizeContactName(name).split(" ").filter(Boolean);
  for (let index = 0; index < typed.length; index += 1) {
    let word = typed[index]!;
    if (word === "عبد" && index + 1 < typed.length) word += typed[(index += 1)];
    word = oneGivenNameSpelling(word.replaceAll("ؤ", "و").replaceAll("وو", "و"));
    if (words.at(-1) !== word) words.push(word);
  }
  return words;
}

/** Whether every word of the shorter name is in the longer one, in the same order. The caller holds the first name equal. */
function isShortFormOf(shorter: readonly string[], longer: readonly string[]): boolean {
  let matched = 0;
  for (const word of longer) if (word === shorter[matched]) matched += 1;
  return matched === shorter.length;
}

/**
 * The pairs of ONE seat's doctors where one name is the other's short form — "سامي فريد" beside "سامي علي
 * فريد" (owner, 25 Dec 2026: "Make the page list them"). The name alone proves nothing; the page lists a
 * pair only when both also stand at one door (`nearestDoorMeters`).
 *
 * 🔴 DOCTORS ONLY. An account is named after its town, so "مستشفى العياط" sits inside "مستشفى صدر العياط", two
 * different hospitals 112 m apart.
 * 🔴 IN ORDER, AND EVERY WORD COUNTED. "علي حسن علي" is not the short form of "علي حسن الصاوي": production held a
 * neurologist and an internist of that shape in one building, and a bag-of-words test joined them.
 * 🔴 THIS IS FOR A PERSON TO READ, NEVER FOR A MACHINE TO ACT ON. The merge script and the manager's picker stay
 * on `groupSameRepDuplicates`; neither may take a pair from here.
 */
export function pairShortForms<T extends Pick<IdentityCandidate, "kind" | "name">>(candidates: readonly T[]): [T, T][] {
  const byFirstName = new Map<string, { one: T; words: string[] }[]>();
  for (const one of candidates) {
    if (one.kind !== "PM") continue;
    const words = doctorNameWords(one.name);
    if (words.length < 2) continue;
    const held = byFirstName.get(words[0]!) ?? [];
    held.push({ one, words });
    byFirstName.set(words[0]!, held);
  }
  const pairs: [T, T][] = [];
  for (const held of byFirstName.values()) {
    held.forEach((left, index) => {
      for (const right of held.slice(index + 1)) {
        const [shorter, longer] = left.words.length <= right.words.length ? [left, right] : [right, left];
        if (isShortFormOf(shorter.words, longer.words)) pairs.push([shorter.one, longer.one]);
      }
    });
  }
  return pairs;
}

/** The metres between the two nearest doors of two doctors, or null when either has none. */
export function nearestDoorMeters(left: readonly GeoPoint[], right: readonly GeoPoint[]): number | null {
  let nearest: number | null = null;
  for (const one of left) {
    for (const other of right) {
      const meters = distanceMeters(one, other);
      if (nearest === null || meters < nearest) nearest = meters;
    }
  }
  return nearest;
}

/** The row a picker shows of one doctor entered twice: active before not-validated-yet, then the older, then the lower id. */
function shownFirst(left: Row | undefined, right: Row | undefined): number {
  const rank = (row: Row | undefined) => (text(row?.status) === "active" ? 0 : 1);
  return (
    rank(left) - rank(right) ||
    text(left?.created_at).localeCompare(text(right?.created_at)) ||
    text(left?.id).localeCompare(text(right?.id))
  );
}

/**
 * One doctor, one row, in a manager's picker — the rep lists a manager chooses from show a doctor entered
 * twice on one rep's list ONCE (owner, 2026-10-28: "WHEN PICKING WITH A MANGER I THINK THEIR IS A
 * DUPLICATION HERE SOMETHING IS WRONG", then "Merge and hide").
 *
 * The rows stay as they are — this hides, it never drops: removing a customer is still the two-step
 * request, and a merge is still `phoenix_crm_merge_duplicate_customer`. 🔴 THE BAR IS
 * `groupSameRepDuplicates` AND NOTHING LOOSER — one seat, one kind (AM never folds into PM), the same
 * name spelled the same way, no speciality conflict. Measured on production 2026-10-28: 38 doctors on 8
 * real seats were listed twice, almost all an active row beside a not-validated copy added again later.
 */
export function oneRowPerDoctor<T extends Row>(rows: readonly T[]): T[] {
  const bySeat = new Map<string, (IdentityCandidate & { sourceId: string })[]>();
  const byId = new Map<string, T>();
  for (const row of rows) {
    const seatId = text(row.seat_id);
    const id = text(row.id);
    const name = text(row.name);
    if (!seatId || !id || !name) continue;
    byId.set(id, row);
    const held = bySeat.get(seatId) ?? [];
    held.push({ kind: identityKindOf(row.list_type), name, source: "phoenix_crm", sourceId: id, speciality: customerKindForMatching(text(row.customer_type), text(row.speciality)) });
    bySeat.set(seatId, held);
  }
  const hidden = new Set<string>();
  for (const candidates of bySeat.values()) {
    for (const group of groupSameRepDuplicates(candidates).values()) {
      const [shown] = [...group].sort((a, b) => shownFirst(byId.get(a.sourceId), byId.get(b.sourceId)));
      for (const one of group) if (one.sourceId !== shown?.sourceId) hidden.add(one.sourceId);
    }
  }
  return rows.filter((row) => !hidden.has(text(row.id)));
}

/**
 * Who reads this list: the Super Admin and the SFE Manager.
 *
 * 🔴 ITS OWN PREDICATE SINCE 2026-10-02, NOT THE INTEGRITY BOARD'S. It shared the board's two readers
 * through `canReadIntegrityBoard` until the owner split the board that day — the position cases are
 * now the Super Admin's alone — and a clerical double-entry must never inherit a rule written for
 * evidence of dishonesty, in either direction.
 */
export function canReadDuplicateCustomers(viewer: PhoenixCrmViewer): boolean {
  return viewer.isSuperAdmin || viewer.isSfeManager;
}

/**
 * Every rep's own duplicates, across the whole company.
 *
 * The scope is deliberately not the viewer's territory: both readers are company-scope roles, and a
 * housekeeping list that showed one region's duplicates would hide the rest without saying so.
 */
export async function loadDuplicateCustomers(viewer: PhoenixCrmViewer): Promise<DuplicateCustomerView> {
  // The page asks the same predicate, so the screen can never be more generous than the service.
  if (!canReadDuplicateCustomers(viewer)) return { groups: [], rows: 0 };

  // Seats come from the viewer's own org scope, which for these two company roles IS the company —
  // there is no seats table to read, and inventing one would be a second answer to "whose list is
  // this" beside the one every other report here uses.
  const seats = new Map<string, { rep: string | null; territory: string | null }>();
  for (const seat of viewer.scopeTerritories) {
    seats.set(seat.seatId, { rep: seat.occupantHrId ?? null, territory: territoryName(seat) });
  }
  // The reps' names need nothing from the lists, so they are read beside them rather than after
  // (Phoenix CRM performance audit, 2026-10-16).
  const [customers, names] = await Promise.all([
    readListedCustomers(),
    loadPeopleNames([...seats.values()].map((seat) => seat.rep)),
  ]);

  const bySeat = new Map<string, (IdentityCandidate & { sourceId: string })[]>();
  for (const row of customers) {
    const seatId = text(row.seat_id);
    const name = text(row.name);
    if (!seatId || !name) continue;
    const held = bySeat.get(seatId) ?? [];
    held.push({
      // The row's OWN kind, never a flat "PM". A pharmacy is not a contact and an AM contact is not a
      // PM one; `parseListType` is the single reader of that column, so a value nobody expected lands
      // as PM here exactly as it does everywhere else rather than inventing a fourth kind.
      kind: identityKindOf(row.list_type),
      name,
      source: "phoenix_crm",
      sourceId: text(row.id),
      speciality: customerKindForMatching(text(row.customer_type), text(row.speciality)),
    });
    bySeat.set(seatId, held);
  }

  const detail = new Map<string, Row>();
  for (const row of customers) detail.set(text(row.id), row);

  type Grouped = Pick<DuplicateCustomerGroup, "seatId" | "nameKey" | "door"> & { group: (IdentityCandidate & { sourceId: string })[] };
  const grouped: Grouped[] = [...bySeat].flatMap(([seatId, candidates]) =>
    [...groupSameRepDuplicates(candidates)].map(([nameKey, group]) => ({ seatId, nameKey, door: null, group })),
  );
  // A pair already listed by its spelling is not listed a second time by its door.
  const listedTogether = new Set(grouped.flatMap(({ group }) => group.flatMap((one) => group.map((other) => `${one.sourceId}:${other.sourceId}`))));
  const shortForms = [...bySeat].flatMap(([seatId, candidates]) =>
    pairShortForms(candidates)
      .filter(([left, right]) => !listedTogether.has(`${left.sourceId}:${right.sourceId}`))
      .map((pair) => ({ seatId, pair })),
  );
  const shortFormIds = shortForms.flatMap(({ pair }) => pair.map((one) => one.sourceId));
  const [facts, doors] = await Promise.all([
    loadMergeFacts([...grouped.flatMap((entry) => entry.group.map((one) => one.sourceId)), ...shortFormIds]),
    readOwnDoors(shortFormIds),
  ]);
  for (const { seatId, pair } of shortForms) {
    const [left, right] = pair;
    const meters = nearestDoorMeters(doors.get(left.sourceId) ?? [], doors.get(right.sourceId) ?? []);
    if (meters === null || meters > SAME_DOOR_METERS) continue;
    grouped.push({
      seatId,
      nameKey: `door:${left.sourceId}:${right.sourceId}`,
      door: {
        meters,
        sameName: doctorNameWords(left.name).join(" ") === doctorNameWords(right.name).join(" "),
        specialitiesDiffer: specialityConflicts(left, right),
      },
      group: [...pair],
    });
  }

  const groups: DuplicateCustomerGroup[] = [];
  const rowIds = new Set<string>();
  for (const { seatId, nameKey, door, group } of grouped) {
    const seat = seats.get(seatId);
    const plan = planMerge(group.map((one) => mergeCandidateOf(one.sourceId, one.name, detail.get(one.sourceId), facts)));
    for (const one of group) rowIds.add(one.sourceId);
    groups.push({
      door,
      entries: group.map((one) => {
        const row = detail.get(one.sourceId);
        return {
          customerId: one.sourceId,
          grade: text(row?.grade) || null,
          listType: text(row?.list_type) || null,
          name: one.name,
          // Printed with its type, so a Clinic row beside a Polyclinic one shows what differs.
          speciality: customerKindText(text(row?.customer_type), text(row?.speciality)),
        };
      }),
      nameKey,
      verdict: plan.ok
        ? { kind: "keep", keptName: plan.keeper.name, why: plan.why }
        : { kind: "refused", why: mergeRefusalText(plan.refused) },
      // 🔴 NULL FOR A VACANT SEAT, WHICH IS WHAT THE PAGE READS. `nameOf` answers "Unknown person"
      //    for an id it cannot resolve AND for no id at all, and the page prints "Seat vacant" only
      //    on null — so a territory with nobody in it was filed under a phrase that reads like a data
      //    fault. A vacant seat is a fact about the organogram, not a missing name.
      repName: seat?.rep ? nameOf(names, seat.rep) : null,
      seatId,
      territoryName: seat?.territory ?? null,
    });
  }

  // The rep's name first, then the doctor's, so one rep's housekeeping reads together.
  groups.sort(
    (a, b) =>
      (a.repName ?? "").localeCompare(b.repName ?? "") ||
      (a.territoryName ?? "").localeCompare(b.territoryName ?? "") ||
      (a.entries[0]?.name ?? "").localeCompare(b.entries[0]?.name ?? ""),
  );
  return { groups, rows: rowIds.size };
}

/**
 * The uuid space cut into sixteen slices by an id's first hex digit, in ascending order.
 *
 * Each slice stops exactly where the next begins — the first is open below, the last open above — so
 * every id falls in exactly one, and the slices' rows laid end to end ARE the whole table in `id`
 * order. Postgres orders a uuid by its bytes, which is the order of its lowercase hex text, so a cut
 * at `"10000000-0000-0000-0000-000000000000"` is a real boundary in that order and not an approximation.
 * Exported so the test can hold the cover to that promise; a gap here would hide a doctor's second row.
 */
export function customerIdSlices(): { from: string | null; below: string | null }[] {
  const cut = (digit: number): string => `${digit.toString(16)}0000000-0000-0000-0000-000000000000`;
  return Array.from({ length: 16 }, (_, digit) => ({
    from: digit === 0 ? null : cut(digit),
    below: digit === 15 ? null : cut(digit + 1),
  }));
}

/** How many of the sixteen slices are read at once — four, as everywhere else this module fans out. */
const SLICES_AT_ONCE = 4;

/**
 * Every customer a rep can be asked to visit, company-wide, in `id` order.
 *
 * Paged, because production holds more than 11,000 of these and an unbounded PostgREST read stops at
 * 1,000 with no error and no marker — which here would quietly hide most duplicates.
 *
 * 🔴 KEYSET, IN SIXTEEN SLICES READ FOUR AT A TIME, SINCE 2026-10-16. It was an offset walk, a dozen
 * pages one after another across the Atlantic (Phoenix CRM performance audit), and an offset walk over
 * a table the field app writes to while it reads can repeat a row or skip one at a page seam. Each
 * slice is keyset-paged on `id` (`fetchAllRowsKeyset`), and the slices come back in their own order,
 * so the rows reach the grouping below in exactly the order the single walk delivered them — the
 * groups, their entries and their order are unchanged. Any slice failing fails the read, loudly.
 */
async function readListedCustomers(): Promise<Row[]> {
  const admin = getSupabaseAdmin();
  const slices = await mapWithConcurrency(customerIdSlices(), SLICES_AT_ONCE, async (slice) => {
    try {
      return await fetchAllRowsKeyset<Row>(
        () => {
          let query = admin
            .from("phoenix_crm_customers")
            .select("id, name, speciality, customer_type, grade, potential_grade, phone, primary_pharmacy_name, list_type, seat_id, validated_at, created_at")
            .eq("is_test", false)
            // 🔴 THE ARCHIVE IS LEFT OUT, OR THE LIST NEVER CLEARS. Removing a duplicate means dropping one
            //    row, and a dropped row is `dropped` — it stays in the database for ever, so a group that
            //    counted it reappeared the morning after the SFE had already dealt with it. The three
            //    statuses here are the rows a rep can actually be asked to visit: on his list, carried over
            //    and waiting to be validated, and met outside it and waiting to be added.
            .in("status", ["active", "pending", "outside"]);
          if (slice.from) query = query.gte("id", slice.from);
          if (slice.below) query = query.lt("id", slice.below);
          return query;
        },
        { cursorColumn: "id", cursorOf: (row) => text(row.id) || null, pageSize: PAGE },
      );
    } catch (error) {
      throw new Error(`phoenix-crm: reading the customer lists failed — ${messageOf(error)}`);
    }
  });
  return slices.flat();
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  const message = error && typeof error === "object" ? (error as { message?: unknown }).message : null;
  return typeof message === "string" ? message : String(error);
}

/** How many customers one read of their doors names; at five active places each it stays under a page. */
const DOOR_IDS = 100;

/**
 * Where each of these doctors' OWN clinics stands. A seating in a shared building is left out: its point is
 * the building's, so every doctor in it stands at one door and the distance says nothing.
 */
async function readOwnDoors(ids: readonly string[]): Promise<Map<string, GeoPoint[]>> {
  const admin = getSupabaseAdmin();
  const unique = [...new Set(ids)];
  const parts = Array.from({ length: Math.ceil(unique.length / DOOR_IDS) }, (_, index) => unique.slice(index * DOOR_IDS, (index + 1) * DOOR_IDS));
  const read = await mapWithConcurrency(parts, SLICES_AT_ONCE, async (part) => {
    try {
      return await fetchAllRowsKeyset<Row>(
        () => admin.from("phoenix_crm_places").select("id, customer_id, lat, lon").in("customer_id", part).eq("status", "active").is("shared_place_id", null),
        { cursorColumn: "id", cursorOf: (row) => text(row.id) || null, pageSize: PAGE },
      );
    } catch (error) {
      throw new Error(`phoenix-crm: reading the doors for the duplicates failed — ${messageOf(error)}`);
    }
  });
  const doors = new Map<string, GeoPoint[]>();
  for (const row of read.flat()) {
    const customerId = text(row.customer_id);
    const held = doors.get(customerId) ?? [];
    held.push({ lat: Number(row.lat), lon: Number(row.lon) });
    doors.set(customerId, held);
  }
  return doors;
}

type MergeFacts = { activePlaces: Map<string, number>; visits: Map<string, number>; moves: Map<string, number>; ownerSplit: Set<string> };

/**
 * Per-customer counts the keep rule reads: active places, visits and moves.
 *
 * 🔴 COUNTED IN THE DATABASE SINCE 2026-10-16. This read every place, visit and move row of every
 * duplicate — a doctor with a year of visits is hundreds of rows — only to add them up here (Phoenix
 * CRM performance audit). `phoenix_crm_customer_merge_counts` counts the same rows — places with status
 * `active`, every visit, every move, no `is_test` narrowing on any, as before — and answers one jsonb
 * object, which PostgREST's silent 1,000-row cap cannot cut short. A customer absent from a count has
 * none, which `mergeCandidateOf` already reads as zero. A failure throws, as the row reads did: a keep
 * rule judged on missing counts would name the wrong keeper.
 */
async function loadMergeFacts(ids: readonly string[]): Promise<MergeFacts> {
  if (ids.length === 0) return { activePlaces: new Map(), visits: new Map(), moves: new Map(), ownerSplit: new Set() };
  let counted: Record<string, unknown> | null;
  try {
    counted = await callPhoenixCrm<Record<string, unknown> | null>("phoenix_crm_customer_merge_counts", {
      p_customer_ids: [...new Set(ids)],
    });
  } catch (error) {
    throw new Error(`phoenix-crm: reading the merge counts for the duplicates failed — ${messageOf(error)}`);
  }
  const countsOf = (key: string): Map<string, number> => {
    const counts = new Map<string, number>();
    const byCustomer = counted?.[key];
    if (!byCustomer || typeof byCustomer !== "object") return counts;
    for (const [customerId, value] of Object.entries(byCustomer as Record<string, unknown>)) {
      const count = Number(value);
      if (Number.isFinite(count)) counts.set(customerId, count);
    }
    return counts;
  };
  // The owner's split of a merge (20261123101851). An older database answers no key, read as none split.
  const split = counted?.owner_split;
  const ownerSplit = new Set(split && typeof split === "object" ? Object.keys(split as Record<string, unknown>) : []);
  return { activePlaces: countsOf("active_places"), visits: countsOf("visits"), moves: countsOf("moves"), ownerSplit };
}

function mergeCandidateOf(id: string, name: string, row: Row | undefined, facts: MergeFacts): MergeCandidate {
  return {
    customerId: id,
    name,
    listType: text(row?.list_type),
    activePlaces: facts.activePlaces.get(id) ?? 0,
    validatedAt: text(row?.validated_at) || null,
    visits: facts.visits.get(id) ?? 0,
    createdAt: text(row?.created_at),
    hasMoves: (facts.moves.get(id) ?? 0) > 0,
    ownerSplit: facts.ownerSplit.has(id),
    grade: text(row?.grade) || null,
    potentialGrade: text(row?.potential_grade) || null,
    phone: text(row?.phone) || null,
    primaryPharmacyName: text(row?.primary_pharmacy_name) || null,
  };
}
