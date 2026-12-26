/**
 * Phoenix CRM — what stood before Phoenix refused a fake location: the visits that were saved with one and that the owner
 * ruled out (`phoenix_crm_visits_left_out`), person by person, on his own Suspicious report.
 *
 * 🔴 THE SUPER ADMIN'S ALONE (owner, 26 Dec 2026: "don't show any historical for district managers. Show it to me"). A manager
 * reads usage from that day on (`MANAGERS_READ_FROM`, suspicious-visits.ts) and is never told that this list exists.
 *
 * Reads only. A visit he rules out later joins the list by itself, and one he puts back leaves it.
 */

import { cairoDate, cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { notFoundError } from "@/lib/http/api-errors";
import { mapLink } from "@/lib/phoenix-crm/fake-location-notice";
import { personKey, territoryName } from "@/lib/phoenix-crm/scope";
import { type PhoenixCrmViewer } from "@/lib/phoenix-crm/server/access";
import { numberOrNull, selectByIds } from "@/lib/phoenix-crm/server/db";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

export type SuspiciousHistoryPerson = {
  /** His HR id, for the link that opens his visits. Never printed. */
  key: string;
  person: string;
  territory: string;
  /** Three counts apart, never one sum (the AM · PM · Pharmacies golden rule). */
  am: number;
  pm: number;
  pharmacies: number;
  first: string;
  last: string;
  reasons: string[];
};

export type SuspiciousHistoryVisit = {
  id: string;
  customer: string;
  list: string;
  at: string;
  reason: string;
  error: string | null;
  map: string | null;
};

export type SuspiciousHistory = {
  people: SuspiciousHistoryPerson[];
  /** The person whose visits are open, newest first, or null when none is. */
  open: { person: SuspiciousHistoryPerson; visits: SuspiciousHistoryVisit[] } | null;
};

const LIST_WORDS: Record<string, string> = { AM: "AM", PM: "PM", Pharmacy: "Pharmacies" };

const senderOf = (visit: Row): string => personKey(String(visit.entered_by_hr_id ?? visit.rep_hr_id ?? visit.manager_hr_id ?? "")) ?? "";

/** The reasons were written as "Fake location: …" on a page that already says so. */
function reasonInWords(reason: string): string {
  const said = reason.replace(/^Fake location:\s*/i, "").trim();
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** The history, and one person's visits when `openPerson` names somebody on it. Checked here as well as on the page. */
export async function loadSuspiciousHistory(viewer: PhoenixCrmViewer, openPerson: string | null): Promise<SuspiciousHistory> {
  if (!viewer.isSuperAdmin) throw notFoundError("Not found.");
  const ruledOut = await fetchAllRows<Row>(() => getSupabaseAdmin().from("phoenix_crm_visits_left_out").select("visit_id, reason"), "visit_id");
  if (ruledOut.length === 0) return { people: [], open: null };
  const reasons = new Map(ruledOut.map((row) => [String(row.visit_id), reasonInWords(String(row.reason ?? ""))]));

  const visits = await selectByIds("phoenix_crm_visits", "id, seat_id, list_type, customer_id, captured_at, rep_hr_id, manager_hr_id, entered_by_hr_id, lat, lon, accuracy_meters", "id", [...reasons.keys()], (query) => query.eq("is_test", false).is("imported_from_ireports360_at", null));
  visits.sort((left, right) => Date.parse(String(right.captured_at)) - Date.parse(String(left.captured_at)));

  const byPerson = new Map<string, Row[]>();
  for (const visit of visits) {
    const key = senderOf(visit);
    byPerson.set(key, [...(byPerson.get(key) ?? []), visit]);
  }
  const names = await loadPeopleNames(byPerson.keys());
  const people = [...byPerson]
    .map(([key, theirs]): SuspiciousHistoryPerson => {
      const seat = viewer.org.seats.get(String(theirs[0]!.seat_id ?? ""));
      const of = (list: string) => theirs.filter((visit) => visit.list_type === list).length;
      return {
        key,
        person: nameOf(names, key) || "Name not found",
        territory: seat ? territoryName(seat) : "",
        am: of("AM"),
        pm: of("PM"),
        pharmacies: of("Pharmacy"),
        first: cairoDate(String(theirs.at(-1)!.captured_at)),
        last: cairoDate(String(theirs[0]!.captured_at)),
        reasons: [...new Set(theirs.map((visit) => reasons.get(String(visit.id)) ?? ""))].filter((reason) => reason !== ""),
      };
    })
    .sort((left, right) => (byPerson.get(right.key)?.length ?? 0) - (byPerson.get(left.key)?.length ?? 0) || left.person.localeCompare(right.person));

  const wanted = personKey(openPerson);
  const person = wanted ? people.find((entry) => entry.key === wanted) : undefined;
  if (!person) return { people, open: null };

  const theirs = byPerson.get(person.key) ?? [];
  const customers = new Map((await selectByIds("phoenix_crm_customers", "id, name", "id", theirs.map((visit) => String(visit.customer_id ?? "")))).map((row) => [String(row.id), String(row.name ?? "")]));
  return {
    people,
    open: {
      person,
      visits: theirs.map((visit) => {
        const lat = numberOrNull(visit.lat);
        const lon = numberOrNull(visit.lon);
        const error = numberOrNull(visit.accuracy_meters);
        return {
          id: String(visit.id),
          customer: customers.get(String(visit.customer_id ?? "")) || "Name not read",
          list: LIST_WORDS[String(visit.list_type)] ?? String(visit.list_type ?? ""),
          at: cairoDateTime12h(String(visit.captured_at)),
          reason: reasons.get(String(visit.id)) ?? "",
          error: error === null ? null : `${error} m`,
          map: lat === null || lon === null ? null : mapLink({ lat, lon }),
        };
      }),
    },
  };
}
