/**
 * Phoenix CRM — what the database says NOW about each photograph a signboard case was filed on.
 *
 * Owner, 25 Dec 2026 ("Build it"): a finished sign case leaves his board by itself. The rule is
 * `judgeSignboardCase` (`@/lib/phoenix-crm/location-integrity`); this file is its I/O and nothing else.
 *
 * 🔴 ONE READ, THREE READERS. The board, Phoenix Ranks and the weekly scan each used to read
 * `signboard_check` for themselves. They must agree about a withdrawn case, or a rep is charged on one
 * screen for a finding another has already dropped, so all three call this.
 *
 * 🔴 IT FAILS TOWARDS KEEPING THE CASE, FACT BY FACT. A read that fails leaves its fact at "not known"
 * (null, or not replaced), and nothing unknown ever withdraws a case. It never throws: the board is about
 * the flags, and a missing place row must never blank it. Read-only.
 */

import {
  readStoredSignboardVerdict,
  type SignboardCaseFacts,
} from "@/lib/phoenix-crm/location-integrity";
import { mapWithConcurrency } from "@/lib/reconciliation/concurrency";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** An over-long `.in()` comes back empty with no error, so every id list here goes out in fifties. */
const IDS_PER_READ = 50;
const READS_AT_ONCE = 4;

const textOrNull = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null);

/** The rows of every chunk up to the first that failed: a hole is "not known", never "nothing there". */
async function inFifties(ids: ReadonlyArray<string>, read: (part: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<Row[]> {
  const parts: string[][] = [];
  for (let index = 0; index < ids.length; index += IDS_PER_READ) parts.push(ids.slice(index, index + IDS_PER_READ));
  const pages = await mapWithConcurrency(parts, READS_AT_ONCE, async (part) => await read(part));
  const rows: Row[] = [];
  for (const { data, error } of pages) {
    if (error) break;
    rows.push(...((data ?? []) as Row[]));
  }
  return rows;
}

/** The facts per PLACE id. A place that could not be read is simply absent, which leaves its case standing. */
export async function loadSignboardCaseFacts(placeIds: ReadonlyArray<string>): Promise<Map<string, SignboardCaseFacts>> {
  const facts = new Map<string, SignboardCaseFacts>();
  const ids = [...new Set(placeIds.filter(Boolean))];
  if (ids.length === 0) return facts;

  const supabase = getSupabaseAdmin();
  const places = await inFifties(ids, (part) =>
    supabase.from("phoenix_crm_places").select("id, customer_id, status, retired_at, signboard_check").in("id", part),
  );
  const customerIds = [...new Set(places.map((place) => String(place.customer_id ?? "")).filter(Boolean))];
  // Only a retired photograph can have been replaced, so only those customers are asked for another one.
  const retiredCustomerIds = [...new Set(places.filter((place) => place.status === "retired").map((place) => String(place.customer_id ?? "")).filter(Boolean))];

  const [customers, inUse] = await Promise.all([
    inFifties(customerIds, (part) => supabase.from("phoenix_crm_customers").select("id, status, status_changed_at").in("id", part)),
    inFifties(retiredCustomerIds, (part) =>
      supabase.from("phoenix_crm_places").select("id, customer_id").in("customer_id", part).eq("status", "active").eq("is_test", false).not("photo_path", "is", null),
    ),
  ]);
  const customerById = new Map(customers.map((customer) => [String(customer.id), customer]));
  const hasPhotoInUse = new Set(inUse.map((place) => String(place.customer_id)));

  for (const place of places) {
    const customerId = String(place.customer_id ?? "");
    const customer = customerById.get(customerId);
    facts.set(String(place.id), {
      stored: readStoredSignboardVerdict(place.signboard_check),
      placeStatus: textOrNull(place.status),
      retiredAt: textOrNull(place.retired_at),
      replaced: place.status === "retired" && hasPhotoInUse.has(customerId),
      customerStatus: textOrNull(customer?.status),
      customerStatusAt: textOrNull(customer?.status_changed_at),
    });
  }
  return facts;
}
