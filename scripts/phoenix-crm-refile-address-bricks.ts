/**
 * ONE-OFF OPS SCRIPT — re-file the active places whose Google address names one of their seat's own
 * bricks, under the filing rule that reads the address first.
 *
 * Owner, 2026-12-21 ("Address picks the brick"): a clinic between two brick centres was filed in the
 * slightly nearer one even when its address named the other (Dr. محمود ربيع حكمت, "Ain Shams
 * Sharkeya", filed in المطريه). `fileBrickForPoint` now reads the address's neighbourhood first
 * (`brickNamedByAddress`, src/lib/crm/address-brick-name.ts). This script asks that SAME function, with
 * the address the row already holds — no Google lookup is spent and no point moves, so no visit is
 * measured again.
 *
 * A row is planned ONLY when the address is what changes its answer: today's rule without the address
 * gives the brick the row holds, and with the address gives another. A row whose brick already differs
 * from today's rule (a centre moved since it was captured, a hand ruling) is listed as `drifted` and
 * left exactly as it is. A place seated in a venue is never filed on its own: its venue is filed by the
 * venue's own seat, and every place seated in it takes the venue's answer (`sharedPlaceForSeating`).
 *
 * IT ONLY WRITES FILES, into F:\PHX backup\phoenix-crm-address-brick-refile-<date>\ :
 *   plan.json      — every planned place and venue, with its old and new brick, and the drifted ones;
 *   pre-image.sql  — copies the whole rows into phoenix_crm_backup_<date> (never `public`);
 *   apply.sql      — one guarded update per row (`... and brick_id = '<old>'`), in one transaction.
 * Applying is a BULK PRODUCTION CHANGE: announce it in plain words (AGENTS.md §8), then run
 *   node scripts/apply-sql-file.mjs <folder>/pre-image.sql production
 *   node scripts/apply-sql-file.mjs <folder>/apply.sql production
 * each with PHOENIX_POOLER_HOST=aws-1-eu-central-1.pooler.supabase.com.
 *
 * Usage:
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-refile-address-bricks.ts [--out=<folder>]
 */
import fs from "node:fs";
import path from "node:path";

import { fileBrickForPoint, loadBrickCentroids } from "@/lib/crm/brick-geo";
import { BRICK_TRUST_KM, OWN_AREA_REACH_KM } from "@/lib/phoenix-crm/server/place-location";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

const DATE = "20261221";
const BACKUP_SCHEMA = `phoenix_crm_backup_${DATE}`;

const known = new Set(["out"]);
for (const entry of process.argv.slice(2)) {
  const name = entry.replace(/^--/, "").split("=")[0];
  if (!known.has(name)) throw new Error(`Unknown flag ${entry} — refused rather than ignored.`);
}
const outArg = process.argv.find((entry) => entry.startsWith("--out="));

const text = (value: unknown): string | null => {
  const trimmed = typeof value === "string" ? value.trim() : value == null ? "" : String(value);
  return trimmed.length > 0 ? trimmed : null;
};
const sqlText = (value: string | null): string => (value === null ? "null" : `'${value.replace(/'/g, "''")}'`);

type Filing = {
  brickId: string;
  brickName: string | null;
  brickDistanceKm: number;
  areaCode: string | null;
  areaName: string | null;
  regionCode: string | null;
  regionName: string | null;
};
type Entry = {
  id: string;
  seatId: string;
  label: string;
  address: string | null;
  fromBrickId: string | null;
  fromBrickName: string | null;
  /** The distance to the brick today's rule gives without the address. */
  fromKm: number | null;
  filing: Filing | null;
  /** The row's brick no longer matches today's rule without the address — left alone. */
  drifted: boolean;
};

const LOCATION_COLUMNS = "id, seat_id, lat, lon, address, brick_id, brick_name, status, is_test";

function setClause(filing: Filing): string {
  return [
    "brick_lookup = 'matched'",
    `brick_id = ${sqlText(filing.brickId)}`,
    `brick_name = ${sqlText(filing.brickName)}`,
    `brick_distance_km = ${filing.brickDistanceKm}`,
    `area_code = ${sqlText(filing.areaCode)}`,
    `area_name = ${sqlText(filing.areaName)}`,
    `region_code = ${sqlText(filing.regionCode)}`,
    `region_name = ${sqlText(filing.regionName)}`,
    "updated_at = now()",
  ].join(", ");
}

async function main(): Promise<void> {
  const [places, venues, seats, centroids] = await Promise.all([
    fetchAllRows<Row>(
      () =>
        getSupabaseAdmin()
          .from("phoenix_crm_places")
          .select(`${LOCATION_COLUMNS}, shared_place_id, customer:phoenix_crm_customers!customer_id(name)`)
          .eq("status", "active")
          .eq("is_test", false),
      "id",
    ),
    fetchAllRows<Row>(
      () => getSupabaseAdmin().from("phoenix_crm_shared_places").select(`${LOCATION_COLUMNS}, name`).eq("status", "active").eq("is_test", false),
      "id",
    ),
    fetchAllRows<Row>(() => getSupabaseAdmin().from("au_v_org_tree").select("seat_id, area_code"), "seat_id"),
    loadBrickCentroids(),
  ]);
  // 🔴 An empty brick list is the resolver's ONLY sign it could not read the master — never plan on it.
  if (centroids.length === 0) throw new Error("The brick master could not be read; nothing was planned.");
  const seatAreas = new Map(seats.map((row) => [String(row.seat_id), text(row.area_code)]));

  const file = (row: Row, label: string): Entry => {
    const lat = Number(row.lat);
    const lon = Number(row.lon);
    const areaCode = seatAreas.get(String(row.seat_id)) ?? null;
    const rule = { areaCodes: areaCode ? [areaCode] : [], trustKm: BRICK_TRUST_KM, reachKm: OWN_AREA_REACH_KM };
    const address = text(row.address);
    const withoutRead = fileBrickForPoint(lat, lon, centroids, rule);
    const without = withoutRead.filed;
    const fromKm = withoutRead.measured ? Math.round(withoutRead.measured.distanceKm * 100) / 100 : null;
    const withAddress = fileBrickForPoint(lat, lon, centroids, rule, address).filed;
    const fromBrickId = text(row.brick_id);
    const base = { id: String(row.id), seatId: String(row.seat_id), label, address, fromBrickId, fromBrickName: text(row.brick_name), fromKm };
    // The address changes nothing here.
    if (!withAddress || withAddress.brickId === (without?.brickId ?? null)) return { ...base, filing: null, drifted: false };
    // The address would change it, but the row no longer holds what today's rule gives: never guessed at.
    if (fromBrickId !== (without?.brickId ?? null)) return { ...base, filing: null, drifted: true };
    return {
      ...base,
      drifted: false,
      filing: {
        brickId: withAddress.brickId,
        brickName: withAddress.brickName,
        brickDistanceKm: Math.round(withAddress.distanceKm * 100) / 100,
        areaCode: withAddress.areaCode,
        areaName: withAddress.areaName,
        regionCode: withAddress.regionCode,
        regionName: withAddress.regionName,
      },
    };
  };

  const venueEntries = venues.map((row) => file(row, text(row.name) ?? "A venue with no name"));
  const venueById = new Map(venueEntries.map((venue) => [venue.id, venue]));
  const ownDoor: Entry[] = [];
  const seated: (Entry & { venueId: string })[] = [];
  for (const row of places) {
    const customer = (Array.isArray(row.customer) ? row.customer[0] : row.customer) as Row | null | undefined;
    const label = text(customer?.name) ?? "A customer with no name";
    const venueId = text(row.shared_place_id);
    if (!venueId) {
      ownDoor.push(file(row, label));
      continue;
    }
    const venue = venueById.get(venueId);
    if (!venue?.filing) continue;
    // A seated place takes its venue's answer, and only when it holds the brick the venue is leaving.
    const fromBrickId = text(row.brick_id);
    seated.push({
      id: String(row.id),
      seatId: String(row.seat_id),
      label,
      address: text(row.address),
      fromBrickId,
      fromBrickName: text(row.brick_name),
      fromKm: venue.fromKm,
      filing: fromBrickId === venue.fromBrickId ? venue.filing : null,
      drifted: fromBrickId !== venue.fromBrickId,
      venueId,
    });
  }

  const plannedPlaces = [...ownDoor, ...seated].filter((entry) => entry.filing !== null);
  const plannedVenues = venueEntries.filter((entry) => entry.filing !== null);
  const drifted = [...ownDoor, ...seated, ...venueEntries].filter((entry) => entry.drifted);

  const outDir = outArg ? outArg.slice("--out=".length) : path.join("F:\\PHX backup", `phoenix-crm-address-brick-refile-${DATE}`);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    path.join(outDir, "plan.json"),
    JSON.stringify({ date: DATE, backupSchema: BACKUP_SCHEMA, plannedVenues, plannedPlaces, drifted }, null, 2),
  );
  const idList = (entries: readonly Entry[]) => entries.map((entry) => `'${entry.id}'`).join(",\n  ");
  fs.writeFileSync(
    path.join(outDir, "pre-image.sql"),
    `-- Pre-image for scripts/phoenix-crm-refile-address-bricks.ts (${DATE}): the whole rows, before any brick is re-written.
begin;
create schema if not exists ${BACKUP_SCHEMA};
revoke all on schema ${BACKUP_SCHEMA} from public, anon, authenticated;
create table ${BACKUP_SCHEMA}.address_brick_places as select * from public.phoenix_crm_places where id in (
  ${idList(plannedPlaces) || "null"}
);
create table ${BACKUP_SCHEMA}.address_brick_venues as select * from public.phoenix_crm_shared_places where id in (
  ${idList(plannedVenues) || "null"}
);
revoke all on all tables in schema ${BACKUP_SCHEMA} from public, anon, authenticated;
commit;
`,
  );
  const guard = (entry: Entry) => `brick_id = ${sqlText(entry.fromBrickId)} and status = 'active'`;
  fs.writeFileSync(
    path.join(outDir, "apply.sql"),
    `-- scripts/phoenix-crm-refile-address-bricks.ts (${DATE}): ${plannedPlaces.length} places and ${plannedVenues.length} venues take the brick
-- their own address names. A row whose brick changed since the plan was written is skipped.
begin;
${plannedVenues.map((entry) => `update public.phoenix_crm_shared_places set ${setClause(entry.filing as Filing)} where id = '${entry.id}' and ${guard(entry)};`).join("\n")}
${plannedPlaces.map((entry) => `update public.phoenix_crm_places set ${setClause(entry.filing as Filing)} where id = '${entry.id}' and ${guard(entry)};`).join("\n")}
commit;
`,
  );

  console.log(`Active places read: ${places.length} · venues read: ${venues.length}`);
  console.log(`Planned: ${plannedPlaces.length} places (${seated.filter((entry) => entry.filing).length} of them seated) and ${plannedVenues.length} venues · drifted, left alone: ${drifted.length}`);
  const moves = new Map<string, number>();
  for (const entry of [...plannedVenues, ...ownDoor.filter((one) => one.filing)]) {
    const key = `${entry.seatId}: ${entry.fromBrickName ?? entry.fromBrickId ?? "no brick"} → ${entry.filing?.brickName ?? entry.filing?.brickId}`;
    moves.set(key, (moves.get(key) ?? 0) + 1);
  }
  for (const [key, count] of [...moves.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${count} × ${key}`);
  console.log(`Wrote ${outDir}`);
}

await main();
