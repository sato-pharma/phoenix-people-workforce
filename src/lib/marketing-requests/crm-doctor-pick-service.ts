/**
 * The server half of Customer Validation's area → doctor pick (`crm-doctor-pick.ts` holds the rules).
 *
 * Reach is the organogram's, read exactly as Phoenix CRM reads it (`territoriesInScope`): a rep's own
 * territories; a District, Regional or National Manager's territories below his seats; the company
 * roles every territory. The doctors are the AM and PM lists of the chosen area's territories inside
 * that reach — active or not validated yet, never a pharmacy, never a dropped or outside customer.
 * The same area's Pharmacy lists come back beside them for the desk-mode venue pick, each doctor
 * and pharmacy carrying the place the desk copies (`crmCopiedPlace`, owner 2026-11-23).
 * A vacant territory still offers its list: a list belongs to the seat, not the person.
 *
 * 🔴 Nothing here writes to Phoenix CRM. The pick only READS a rep's list.
 */

import type { AccessContext } from "@/lib/auth/permissions";
import { forbiddenError, notFoundError, validationError } from "@/lib/http/api-errors";
import {
  crmCopiedPlace,
  crmCoveredAreaCodes,
  crmDoctorAreaChoices,
  crmDoctorAreaIsFixed,
  crmSeatsOfArea,
  crmSeatsSharingAreas,
  readsEveryCrmDoctorArea,
  type CrmDoctorAreaChoice,
  type CrmDoctorAreasPayload,
  type CrmDoctorListPayload,
  type CrmDoctorOnFile,
  type CrmDoctorOption,
  type CrmPharmacyOption,
  type CrmPlaceCandidate,
  type ResolvedCrmDoctorPick,
  UNPICKED_CRM_DOCTOR,
} from "@/lib/marketing-requests/crm-doctor-pick";
import { CRM_PROOF_PLACE_COLUMNS, crmDoctorProofs, crmDoctorProofSummary } from "@/lib/marketing-requests/crm-doctor-proof";
import { hasUsableLocation } from "@/lib/marketing-requests/pharmacy-on-record";
import { personKey, territoriesInScope, type OrgSeat } from "@/lib/phoenix-crm/scope";
import { chunk, dedupeIds, textOrNull } from "@/lib/phoenix-crm/server/db";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { customerKindText } from "@/lib/phoenix-crm/speciality-list";
import { fetchAllRowsKeyset } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";

type Row = Record<string, unknown>;

/** The territories this viewer chooses an area from. */
export async function crmDoctorReach(access: Pick<AccessContext, "hrId" | "role" | "scope">): Promise<OrgSeat[]> {
  const org = await loadPhoenixCrmOrg();
  const basis = readsEveryCrmDoctorArea(access.role, access.scope) ? "all" : "tree";
  return territoriesInScope(org, personKey(access.hrId), basis).filter((seat) => !seat.isOtherPseudoDm);
}

/**
 * Where a pharmacy he may use can come from: every line's territories in the areas he reaches, and the codes of
 * the areas he covers. A manager's own record holds an old region no pharmacy is filed under, so his areas are read here.
 */
export async function crmPharmacyReach(
  access: Pick<AccessContext, "hrId" | "role" | "scope">,
): Promise<{ areaCodes: string[]; seatIds: string[] }> {
  const [reach, org] = await Promise.all([crmDoctorReach(access), loadPhoenixCrmOrg()]);
  return {
    areaCodes: crmCoveredAreaCodes(reach, access),
    seatIds: crmSeatsSharingAreas(reach, territoriesInScope(org, null, "all")).map((seat) => seat.seatId),
  };
}

/** The same for one chosen area: every line's territories in it, whose pharmacy lists he may look through. */
export async function pharmacySeatIdsOfArea(seats: ReadonlyArray<OrgSeat>): Promise<string[]> {
  return crmSeatsSharingAreas(seats, territoriesInScope(await loadPhoenixCrmOrg(), null, "all")).map((seat) => seat.seatId);
}

/** GET: the areas he may choose — a rep's own, fixed. */
export async function loadCrmDoctorAreas(access: AccessContext): Promise<CrmDoctorAreasPayload> {
  const reach = await crmDoctorReach(access);
  return { areas: crmDoctorAreaChoices(reach), areaFixed: crmDoctorAreaIsFixed(access.role) };
}

async function loadListRows(
  seatIds: ReadonlyArray<string>,
  extra?: { ids?: ReadonlyArray<string>; listTypes?: ReadonlyArray<string> },
): Promise<Row[]> {
  const rows: Row[] = [];
  const listTypes = extra?.listTypes ?? ["AM", "PM"];
  for (const part of chunk(dedupeIds(seatIds), 50)) {
    rows.push(
      ...(await fetchAllRowsKeyset<Row>(
        () => {
          let query = getSupabaseAdmin()
            .from("phoenix_crm_customers")
            .select("id, seat_id, name, speciality, customer_type, list_type, status, pharmacy_pin_lat, pharmacy_pin_lon, pharmacy_pin_address")
            .in("seat_id", part)
            .eq("is_test", false)
            .in("status", ["active", "pending"])
            .in("list_type", [...listTypes]);
          if (extra?.ids) query = query.in("id", [...extra.ids]);
          return query;
        },
        { cursorColumn: "id", cursorOf: (row) => String(row.id) },
      )),
    );
  }
  return rows;
}

type LivePlace = CrmPlaceCandidate & { row: Row };

/**
 * Each customer's live places, for the desk-mode copy (`crmCopiedPlace`) and the proof the form shows
 * (`crmDoctorProofs`). Only an active, non-retired place ever counts. Read in chunks of ids, every page of each.
 */
async function loadLivePlaces(customerIds: ReadonlyArray<string>): Promise<Map<string, LivePlace[]>> {
  const byCustomer = new Map<string, LivePlace[]>();
  for (const part of chunk(dedupeIds(customerIds), 150)) {
    const rows = await fetchAllRowsKeyset<Row>(
      () =>
        getSupabaseAdmin()
          .from("phoenix_crm_places")
          .select(CRM_PROOF_PLACE_COLUMNS)
          .in("customer_id", part)
          .eq("is_test", false)
          .eq("status", "active")
          .is("retired_at", null),
      { cursorColumn: "id", cursorOf: (row) => String(row.id) },
    );
    for (const row of rows) {
      const customerId = textOrNull(row.customer_id);
      if (!customerId) continue;
      const list = byCustomer.get(customerId) ?? [];
      list.push({ lat: row.lat, lon: row.lon, address: row.address, capturedAt: row.captured_at, row });
      byCustomer.set(customerId, list);
    }
  }
  return byCustomer;
}

/**
 * The validated customers on file that already carry each CRM doctor (live, not merged away), with
 * the employee who holds each — what the picker marks a doctor with. Read in chunks of ids.
 */
async function loadDoctorsOnFile(crmCustomerIds: ReadonlyArray<string>): Promise<Map<string, CrmDoctorOnFile[]>> {
  const rows: Row[] = [];
  for (const part of chunk(dedupeIds(crmCustomerIds), 150)) {
    rows.push(
      ...(await fetchAllRowsKeyset<Row>(
        () =>
          getSupabaseAdmin()
            .from("marketing_customers")
            .select("id, customer_code, owner_hr_id, phoenix_crm_customer_id")
            .in("phoenix_crm_customer_id", part)
            .eq("active", true)
            .is("merged_into_customer_id", null),
        { cursorColumn: "id", cursorOf: (row) => String(row.id) },
      )),
    );
  }
  const names = await loadPeopleNames(rows.map((row) => textOrNull(row.owner_hr_id)));
  const byDoctor = new Map<string, CrmDoctorOnFile[]>();
  for (const row of rows) {
    const crmCustomerId = textOrNull(row.phoenix_crm_customer_id);
    const customerId = textOrNull(row.id);
    const ownerHrId = textOrNull(row.owner_hr_id);
    if (!crmCustomerId || !customerId || !ownerHrId) continue;
    const list = byDoctor.get(crmCustomerId) ?? [];
    list.push({ customerId, customerCode: textOrNull(row.customer_code), ownerHrId, ownerName: nameOf(names, ownerHrId, "") || null });
    byDoctor.set(crmCustomerId, list);
  }
  return byDoctor;
}

function areaOf(seats: ReadonlyArray<OrgSeat>): CrmDoctorAreaChoice {
  const first = seats[0];
  return { seatId: first.seatId, areaName: first.areaName ?? first.seatLabel ?? first.seatId };
}

/** GET: the doctors of one area he may choose — every rep list of that area inside his reach, by name. */
export async function loadCrmDoctorsForArea(access: AccessContext, areaSeatId: unknown): Promise<CrmDoctorListPayload> {
  const reach = await crmDoctorReach(access);
  const seats = crmSeatsOfArea(reach, typeof areaSeatId === "string" ? areaSeatId : null);
  if (!seats || seats.length === 0) throw forbiddenError("Choose one of your own areas.");
  const seatIds = seats.map((seat) => seat.seatId);
  const [rows, pharmacyRows, names] = await Promise.all([
    loadListRows(seatIds),
    loadListRows(seatIds, { listTypes: ["Pharmacy"] }),
    loadPeopleNames(seats.map((seat) => seat.occupantHrId)),
  ]);
  // Only a validated doctor copies a place, so only theirs are read; every listed pharmacy may.
  const [places, onFile] = await Promise.all([
    loadLivePlaces([
      ...rows.filter((row) => row.status === "active").map((row) => String(row.id)),
      ...pharmacyRows.map((row) => String(row.id)),
    ]),
    loadDoctorsOnFile(rows.map((row) => String(row.id))),
  ]);
  const seatById = new Map(seats.map((seat) => [seat.seatId, seat]));
  const proofsByDoctor = new Map(rows.map((row) => [
    String(row.id),
    crmDoctorProofs({ places: (places.get(String(row.id)) ?? []).map((place) => place.row), status: row.status }),
  ]));
  const proofNames = await loadPeopleNames([...proofsByDoctor.values()].flat().map((proof) => proof.capturedByHrId));
  const doctors = rows
    .flatMap((row): CrmDoctorOption[] => {
      const crmCustomerId = textOrNull(row.id);
      const seat = seatById.get(textOrNull(row.seat_id) ?? "");
      const listType = row.list_type === "AM" || row.list_type === "PM" ? row.list_type : null;
      const name = textOrNull(row.name);
      if (!crmCustomerId || !seat || !listType || !name) return [];
      return [
        {
          crmCustomerId,
          name,
          speciality: customerKindText(textOrNull(row.customer_type), textOrNull(row.speciality)),
          listType,
          validated: row.status === "active",
          repName: seat.occupantHrId ? nameOf(names, seat.occupantHrId) : null,
          lineName: seat.lineName,
          place: crmCopiedPlace({ kind: "doctor", status: row.status, places: places.get(crmCustomerId) ?? [] }),
          proof: crmDoctorProofSummary(proofsByDoctor.get(crmCustomerId) ?? [], (hrId) => nameOf(proofNames, hrId, "") || null),
          onFile: onFile.get(crmCustomerId) ?? [],
        },
      ];
    })
    .sort((left, right) => left.name.localeCompare(right.name) || (left.repName ?? "").localeCompare(right.repName ?? ""));
  const pharmacies = pharmacyRows
    .flatMap((row): CrmPharmacyOption[] => {
      const crmCustomerId = textOrNull(row.id);
      const seat = seatById.get(textOrNull(row.seat_id) ?? "");
      const name = textOrNull(row.name);
      if (!crmCustomerId || !seat || !name) return [];
      return [
        {
          crmCustomerId,
          name,
          repName: seat.occupantHrId ? nameOf(names, seat.occupantHrId) : null,
          lineName: seat.lineName,
          place: crmCopiedPlace({
            kind: "pharmacy",
            status: row.status,
            places: places.get(crmCustomerId) ?? [],
            pin: { lat: row.pharmacy_pin_lat, lon: row.pharmacy_pin_lon, address: row.pharmacy_pin_address },
          }),
        },
      ];
    })
    .sort((left, right) => left.name.localeCompare(right.name) || (left.repName ?? "").localeCompare(right.repName ?? ""));
  return { area: areaOf(seats), doctors, pharmacies };
}

/**
 * Where a picked doctor stands, for the pharmacies around him (`nearby-pharmacies-service.ts`). The same
 * boundary as the pick itself: he must be on a list of the chosen area inside the viewer's reach. Only a
 * validated doctor has places, and a doctor with several clinics answers with all of them.
 */
export async function loadPickedDoctorPlaces(
  access: AccessContext,
  input: { areaSeatId: unknown; crmCustomerId: unknown },
): Promise<{ places: Array<{ latitude: number; longitude: number }>; validated: boolean }> {
  const reach = await crmDoctorReach(access);
  const seats = crmSeatsOfArea(reach, textOrNull(input.areaSeatId));
  if (!seats || seats.length === 0) throw forbiddenError("Choose one of your own areas.");
  const crmCustomerId = textOrNull(input.crmCustomerId);
  const rows = crmCustomerId ? await loadListRows(seats.map((seat) => seat.seatId), { ids: [crmCustomerId] }) : [];
  if (!crmCustomerId || rows.length === 0) {
    throw notFoundError("That doctor is no longer on a rep's list in this area. Choose the doctor again.", "crm_doctor_not_in_area");
  }
  const validated = rows[0].status === "active";
  const live = validated ? (await loadLivePlaces([crmCustomerId])).get(crmCustomerId) ?? [] : [];
  return {
    places: usablePoints(live),
    validated,
  };
}

/**
 * The area he chose, for a pharmacy looked for by name or code when no doctor of a list is picked: the seats are
 * inside his own reach, or it is refused.
 */
export async function loadChosenAreaSeats(access: AccessContext, areaSeatId: unknown): Promise<OrgSeat[]> {
  const seats = crmSeatsOfArea(await crmDoctorReach(access), textOrNull(areaSeatId));
  if (!seats || seats.length === 0) throw forbiddenError("Choose one of your own areas.");
  return seats;
}

/** The same places for every validated doctor of an area at once, for the count beside each name in the list. */
export async function loadAreaDoctorPlaces(
  access: AccessContext,
  areaSeatId: unknown,
): Promise<Map<string, Array<{ latitude: number; longitude: number }>>> {
  const seats = await loadChosenAreaSeats(access, areaSeatId);
  const rows = await loadListRows(seats.map((seat) => seat.seatId));
  const live = await loadLivePlaces(rows.filter((row) => row.status === "active").map((row) => String(row.id)));
  return new Map([...live].map(([id, places]) => [id, usablePoints(places)] as const).filter(([, points]) => points.length > 0));
}

function usablePoints(places: ReadonlyArray<LivePlace>): Array<{ latitude: number; longitude: number }> {
  return places
    .filter((place) => hasUsableLocation(place.lat, place.lon))
    .map((place) => ({ latitude: Number(place.lat), longitude: Number(place.lon) }));
}

/**
 * Re-checks a submitted pick on the server — the drop-list is a convenience, the reach is the boundary.
 * A picked doctor must be on a list of the chosen area inside the viewer's reach; his stored name wins.
 * No pick at all (an offline capture queued before 2026-10-23, or "Not on the list") saves as typed and
 * is flagged `not_on_list`, never refused — refusing would lose a capture made in the field.
 */
export async function resolveCrmDoctorPick(
  access: Pick<AccessContext, "hrId" | "role" | "scope">,
  input: { areaSeatId: string | null; crmCustomerId: string | null },
  reachCache?: { reach?: OrgSeat[] },
): Promise<ResolvedCrmDoctorPick> {
  if (!input.areaSeatId && !input.crmCustomerId) return UNPICKED_CRM_DOCTOR;
  const reach = reachCache?.reach ?? (await crmDoctorReach(access));
  if (reachCache) reachCache.reach = reach;
  const seats = crmSeatsOfArea(reach, input.areaSeatId);
  if (!seats || seats.length === 0) throw forbiddenError("Forbidden: that area is not one you can choose.");
  const area = areaOf(seats);
  if (!input.crmCustomerId) {
    return { chosenAreaName: area.areaName, chosenAreaSeatId: area.seatId, crmListStatus: "not_on_list", displayName: null, phoenixCrmCustomerId: null };
  }
  const rows = await loadListRows(seats.map((seat) => seat.seatId), { ids: [input.crmCustomerId] });
  const name = textOrNull(rows[0]?.name);
  if (!name) {
    throw notFoundError("That doctor is no longer on a rep's list in this area. Choose the doctor again.", "crm_doctor_not_in_area");
  }
  if (name.length > 300) throw validationError("That doctor's name could not be read.");
  return {
    chosenAreaName: area.areaName,
    chosenAreaSeatId: area.seatId,
    crmListStatus: "on_list",
    displayName: name,
    phoenixCrmCustomerId: textOrNull(rows[0]?.id),
  };
}
