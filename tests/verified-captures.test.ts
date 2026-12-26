import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ALL,
  EMPTY_CAPTURE_FILTER,
  applyCaptureFilter,
  cairoMonthKey,
  distinctMonths,
  distinctPeople,
  distinctValues,
  matchesCaptureFilter,
  type FilterableCapture,
} from "../src/lib/verified-captures/filters.ts";
import {
  buildCaptureLocation,
  extractGovernorate,
  parseCapturedAddress,
} from "../src/lib/verified-captures/location.ts";
import { canOpenVerifiedCaptures } from "../src/lib/verified-captures/access.ts";
import { listVerifiedDirectOrderCaptures } from "../src/lib/verified-captures/direct-orders.ts";
import type { AccessContext, PhoenixRole } from "../src/lib/auth/permissions.ts";
import { listDirectOrderPharmacyValidations } from "../src/lib/direct-orders/pharmacy-validation.ts";
import { VENUE_VALIDATED_ON_CODE_NOTE } from "../src/lib/direct-orders/venue-record-validation.ts";
import { withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

// The Verified Captures gallery is the Super Admin AND the SFE Manager (owner, 2026-09-24, then
// widened 2026-09-29 when the photo-vs-location readout landed on it), and the rep/DM/search
// filter is the interaction the owner asked for by name ("filter by rep or by district manager").
// These are the two pieces worth pinning: the gate must not widen, and the filter must select the
// right rows. Both are pure, so they test without a database or a DOM.

const ROWS: FilterableCapture[] = [
  {
    repHrId: "B-20",
    repName: "Mona Adel",
    managerHrId: "B-05",
    managerName: "Karim Fouad",
    searchText: "El Nasr Pharmacy · Cairo · 12 Tahrir St",
  },
  {
    repHrId: "B-21",
    repName: "Ahmed Sami",
    managerHrId: "B-05",
    managerName: "Karim Fouad",
    searchText: "Shifa Pharmacy · Giza",
  },
  {
    repHrId: "B-20",
    repName: "Mona Adel",
    managerHrId: "B-06",
    managerName: "Hala Nabil",
    searchText: "Rowad Pharmacy · Alexandria",
  },
  // A capture whose rep the employees table has not named: still filterable, labelled by id.
  {
    repHrId: "B-99",
    repName: null,
    managerHrId: null,
    managerName: null,
    searchText: "Orphan Pharmacy",
  },
];

const ADMIN = { hrId: "B-10", loginId: "verified-captures-test", role: "Super Admin", scope: "all" } as unknown as AccessContext;

/** Two areas far apart, five decided claims between them, and a sixth in an area Phoenix has no brick for. */
const capturesWorld = (): StandIn => {
  const claim = (index: number, area: string, latitude: number, over: Row = {}): Row => ({
    captured_at: "2026-12-01T10:00:00+00:00", captured_latitude: latitude, captured_longitude: 30,
    decided_at: "2026-12-02T10:00:00+00:00", decided_by_hr_id: "B-10", id: `claim-${index}`, pharmacy_id: `venue-${index}`,
    requested_at: `2026-12-01T10:0${index}:00+00:00`, requested_by_hr_id: "REP-1", requester_area_code: area, status: "matched_existing",
    storage_bucket: "direct-order-evidence", storage_path: `venue-${index}/photo.jpg`, validation_route: "field", ...over,
  });
  const customers = (area: string, firstId: number): Row[] =>
    Array.from({ length: 4 }, (_, index) => ({ active: true, area_code: area, brick_id: `BR-${area}`, id: firstId + index }));
  const centroid = (area: string, latitude: number): Row => ({
    geocode_status: "success", id: `geo-${area}`, latitude, longitude: 30, source_key: `BR-${area}`, source_type: "brick_centroid",
  });
  return {
    storage: (seen: Seen) => (seen.target.includes("/object/sign/") ? { body: { signedURL: "/object/sign/photo?token=t" }, status: 200 } : null),
    tables: {
      areas: [],
      direct_order_pharmacies: [1, 2, 3, 4, 5, 6].map((index) => ({ id: `venue-${index}`, pharmacy_name: `Pharmacy ${index}`, venue_type: "pharmacy" })),
      direct_order_pharmacy_distributor_codes: [],
      direct_order_pharmacy_validations: [
        claim(1, "NORTH", 31.1), claim(2, "SOUTH", 24.1), claim(3, "NORTH", 31.2), claim(4, "SOUTH", 24.2, { status: "rejected" }),
        claim(5, "NORTH", 31), claim(6, "NOWHERE", 27),
      ],
      employees: [],
      geo_locations: [centroid("NORTH", 31), centroid("SOUTH", 24)],
      source_of_sales_bricks: [],
      source_of_sales_channel_customer_rollup: [],
      source_of_sales_customer_map: [...customers("NORTH", 1), ...customers("SOUTH", 5)],
      source_of_sales_distributors: [],
    },
  };
};

/**
 * The Direct Orders tab took minutes to answer (owner, 26 Dec 2026, "Fix the photos page"): every claim read its
 * rep's whole area again, page by page, 536,341 customer rows for 190 claims, to work out a distance the
 * gallery does not show.
 */
async function eachAreaIsReadOnce(): Promise<void> {
  const areaReads = (seen: Seen[]) => seen.filter((entry) => entry.table === "source_of_sales_customer_map").length;

  await withPostgrestStandIn(capturesWorld(), async (seen) => {
    const rows = await listDirectOrderPharmacyValidations(ADMIN);
    assert.deepEqual(rows.map((row) => row.id), [1, 2, 3, 4, 5, 6].map((index) => `claim-${index}`), "the desk keeps the order they were filed in");
    assert.deepEqual(rows.map((row) => row.areaDistanceKm), [11.1, 11.1, 22.2, 22.2, 0, null], "each claim is measured from its OWN area, and an area with no brick is unknown");
    assert.equal(areaReads(seen), 3, "three areas are three reads, however many claims they hold");
  });

  await withPostgrestStandIn(capturesWorld(), async (seen) => {
    const rows = await listVerifiedDirectOrderCaptures(ADMIN);
    assert.deepEqual(rows.map((row) => row.id), ["claim-1", "claim-2", "claim-3", "claim-5", "claim-6"], "the gallery shows what was decided real");
    assert.ok(rows.every((row) => row.photoUrl), "every capture carries its photo");
    assert.equal(areaReads(seen), 0, "the gallery shows no distance, so it reads no area's customers");
  });
}

/**
 * The SFE Manager may open this gallery and was shown 1 of its 189 pharmacies, because the list it reuses
 * is the validation desk's, and that desk holds only what that seat may decide (owner, 26 Dec 2026, "Show all 189").
 */
async function theSfeManagerSeesEveryCapture(): Promise<void> {
  const sfeManager = { hrId: "SFE-1", loginId: "verified-captures-test", role: "SFE Manager", scope: "all" } as unknown as AccessContext;
  const world = capturesWorld();
  const byInvoice = world.tables.direct_order_pharmacy_validations.find((row) => row.id === "claim-5");
  assert.ok(byInvoice);
  byInvoice.validation_route = "invoice";

  await withPostgrestStandIn(world, async () => {
    const all = (await listVerifiedDirectOrderCaptures(ADMIN)).map((row) => row.id);
    assert.equal(all.length, 5);
    assert.deepEqual((await listVerifiedDirectOrderCaptures(sfeManager)).map((row) => row.id), all, "both readers see the same captures");
    assert.deepEqual((await listDirectOrderPharmacyValidations(sfeManager)).map((row) => row.id), ["claim-5"], "the desk still holds invoice claims only");
    const rep = { ...sfeManager, role: "Medical Rep" } as AccessContext;
    await assert.rejects(listVerifiedDirectOrderCaptures(rep), /cannot open the verified captures gallery/, "and nobody new comes in");
  });
}

/**
 * 170 of 189 captures read "—, Title not on file" as their verifier, as if a name were missing, when Phoenix
 * itself had settled them from a validation it already held (owner, 26 Dec 2026, "Say Automatic").
 */
async function aCaptureNobodyDecidedSaysAutomatic(): Promise<void> {
  const world = capturesWorld();
  const claims = world.tables.direct_order_pharmacy_validations;
  const settled = (id: string, over: Row) => Object.assign(claims.find((row) => row.id === id) ?? {}, over);
  settled("claim-1", { decided_by_hr_id: null, decision_notes: "Validated automatically from the Marketing customer validation" });
  settled("claim-2", { decided_by_hr_id: null, decision_notes: VENUE_VALIDATED_ON_CODE_NOTE });
  settled("claim-3", { decided_by_hr_id: null, validation_route: "invoice" });
  world.tables.employees = [{ full_name: "Test Decider", hr_id: "B-10", job_title: "Test Title", nickname: null }];

  await withPostgrestStandIn(world, async () => {
    const said = new Map((await listVerifiedDirectOrderCaptures(ADMIN)).map((row) => [row.id, [row.verifiedByName, row.verifiedByTitle]]));
    assert.deepEqual(said.get("claim-1"), ["Automatic", "Validated in Marketing"]);
    assert.deepEqual(said.get("claim-2"), ["Automatic", "Its code and location are on file"]);
    assert.deepEqual(said.get("claim-3"), [null, null], "an invoice is read by a person, so it never claims to be automatic");
    assert.deepEqual(said.get("claim-5"), ["Test Decider", "Test Title"], "a person who decided is still named");
  });
}

/**
 * A merge leaves the photo on the switched-off copy and the codes on the kept record, so 14 merged pharmacies'
 * photos read "no code" although each kept record had one (owner, 26 Dec 2026, "Show their codes").
 */
async function aMergedPharmacysPhotoShowsTheKeptRecord(): Promise<void> {
  const world = capturesWorld();
  const venue = (id: string, over: Row) => Object.assign(world.tables.direct_order_pharmacies.find((row) => row.id === id) ?? {}, over);
  venue("venue-1", { active: false, merged_into_pharmacy_id: "venue-2", phoenix_pharmacy_code: "COPY-1" });
  // Merged into a record that was itself merged later: the last one standing is the pharmacy.
  venue("venue-3", { active: false, merged_into_pharmacy_id: "venue-4", phoenix_pharmacy_code: "COPY-3" });
  venue("venue-4", { active: false, merged_into_pharmacy_id: "venue-2", phoenix_pharmacy_code: "COPY-4" });
  venue("venue-2", { active: true, merged_into_pharmacy_id: null, phoenix_pharmacy_code: "KEPT-2" });
  venue("venue-5", { active: true, merged_into_pharmacy_id: null, phoenix_pharmacy_code: "OWN-5" });
  world.tables.direct_order_pharmacy_distributor_codes = [
    { customer_code: "0001000002", distributor_code: "PS", pharmacy_id: "venue-2" },
    { customer_code: "500005", distributor_code: "IS", pharmacy_id: "venue-5" },
  ];

  await withPostgrestStandIn(world, async () => {
    const rows = await listVerifiedDirectOrderCaptures(ADMIN);
    const shown = new Map(rows.map((row) => [row.id, [row.pharmacyName, row.pharmacyCode, row.distributorCodes.map((code) => code.customerCode).join()]]));
    assert.deepEqual(shown.get("claim-1"), ["Pharmacy 2", "KEPT-2", "0001000002"], "a merged copy's photo stands under the kept record, with its codes");
    assert.deepEqual(shown.get("claim-3"), ["Pharmacy 2", "KEPT-2", "0001000002"], "and follows a kept record that was merged later");
    assert.deepEqual(shown.get("claim-2"), ["Pharmacy 2", "KEPT-2", "0001000002"], "the kept record's own photo is unchanged");
    assert.deepEqual(shown.get("claim-5"), ["Pharmacy 5", "OWN-5", "500005"], "a pharmacy never merged keeps its own");
    assert.equal(rows.length, 5, "no photo is dropped or added");
    assert.equal(rows.find((row) => row.id === "claim-1")?.location.latitude, 31.1, "the photo keeps the place it was taken");
  });

  // Two records pointing at each other must not hang the page.
  venue("venue-2", { merged_into_pharmacy_id: "venue-1" });
  await withPostgrestStandIn(world, async () => {
    assert.equal((await listVerifiedDirectOrderCaptures(ADMIN)).length, 5);
  });
}

/** Two tiles to a phone's row left a label 70px, and "PHARMACIES" needs 94: it read "PHARMA / CIES". */
function noTileCutsItsWord(): void {
  const source = readFileSync(new URL("../src/components/admin/verified-captures-workspace.tsx", import.meta.url), "utf8");
  const rows = [...source.matchAll(/<div className="([^"]*)">\s*(?:<PortalMetricCard|\{\[0, 1, 2, 3\]\.map)/g)].map((match) => match[1]);
  assert.equal(rows.length, 3, "both tabs' tiles, and the row that stands in while they load");
  for (const row of rows) {
    const least = Number(/\[--tile-min:([\d.]+)rem\]/.exec(row)?.[1] ?? 0) * 16;
    assert.match(row, /(^|\s)phx-tiles-4(\s|$)/, "a row of tiles chooses from its own width");
    assert.ok(least >= 94 + 68, "a tile holds its icon, its padding and the longest word in one piece");
  }
}

export async function runVerifiedCapturesTests() {
  await eachAreaIsReadOnce();
  await theSfeManagerSeesEveryCapture();
  await aCaptureNobodyDecidedSaysAutomatic();
  await aMergedPharmacysPhotoShowsTheKeptRecord();
  noTileCutsItsWord();

  // ── The gate is the narrowest one there is ─────────────────────────────────
  assert.equal(
    canOpenVerifiedCaptures({ role: "Super Admin", scope: "self" }),
    true,
    "Super Admin opens the gallery",
  );
  assert.equal(
    canOpenVerifiedCaptures({ role: "Employee", scope: "system" }),
    true,
    "the system scope (Super Admin's own) opens it",
  );
  // WIDENED 2026-09-29, in the owner’s own words (“add the SFE Manager to verified captures”).
  // Golden rule #1 names the Super Admin and the SFE Manager as the two who may read an integrity
  // signal, and the photo-vs-location readout now lives on this page - so the gallery had been
  // sitting one notch tighter than its own content.
  assert.equal(
    canOpenVerifiedCaptures({ role: "SFE Manager", scope: "self" }),
    true,
    "the SFE Manager opens the gallery",
  );
  // The CEO stays OUT deliberately: he is not a reader of integrity signals under golden rule #1,
  // and nobody has asked for him. Each seat here is the owner’s own decision, one at a time.
  const deniedRoles: PhoenixRole[] = ["CEO", "District Manager", "Medical Rep", "Employee"];
  for (const role of deniedRoles) {
    assert.equal(
      canOpenVerifiedCaptures({ role, scope: "self" }),
      false,
      `${role} cannot open the gallery`,
    );
  }

  // ── distinctPeople: one option per person, sorted, id-labelled when unnamed ──
  const reps = distinctPeople(ROWS, "rep");
  assert.deepEqual(
    reps.map((option) => option.hrId),
    ["B-21", "B-20", "B-99"],
    "reps are distinct and sorted by name (Ahmed, Mona, then the id-only B-99)",
  );
  assert.equal(reps.find((option) => option.hrId === "B-99")?.name, "B-99", "an unnamed rep is labelled by id");

  const managers = distinctPeople(ROWS, "manager");
  assert.deepEqual(
    managers.map((option) => option.hrId),
    ["B-06", "B-05"],
    "managers are distinct and sorted by name (Hala, then Karim)",
  );

  // ── The empty filter matches everything ────────────────────────────────────
  assert.equal(applyCaptureFilter(ROWS, EMPTY_CAPTURE_FILTER).length, ROWS.length, "no filter shows every row");

  // ── Rep filter ─────────────────────────────────────────────────────────────
  const monaOnly = applyCaptureFilter(ROWS, { ...EMPTY_CAPTURE_FILTER, rep: "B-20" });
  assert.equal(monaOnly.length, 2, "Mona owns two captures");
  assert.ok(monaOnly.every((row) => row.repHrId === "B-20"));

  // ── District-manager filter ────────────────────────────────────────────────
  const karimOnly = applyCaptureFilter(ROWS, { ...EMPTY_CAPTURE_FILTER, manager: "B-05" });
  assert.equal(karimOnly.length, 2, "Karim manages two captures");
  assert.ok(karimOnly.every((row) => row.managerHrId === "B-05"));

  // ── Rep AND manager together ───────────────────────────────────────────────
  const monaUnderKarim = applyCaptureFilter(ROWS, { ...EMPTY_CAPTURE_FILTER, rep: "B-20", manager: "B-05" });
  assert.equal(monaUnderKarim.length, 1, "Mona's captures under Karim is exactly one");
  assert.equal(monaUnderKarim[0]?.searchText, "El Nasr Pharmacy · Cairo · 12 Tahrir St");

  // ── Search matches text, rep name and manager name, case-insensitively ──────
  assert.equal(applyCaptureFilter(ROWS, { ...EMPTY_CAPTURE_FILTER, search: "alexandria" }).length, 1);
  assert.equal(applyCaptureFilter(ROWS, { ...EMPTY_CAPTURE_FILTER, search: "PHARMACY" }).length, 4);
  assert.equal(
    applyCaptureFilter(ROWS, { ...EMPTY_CAPTURE_FILTER, search: "ahmed" }).length,
    1,
    "search matches the rep's name, not only the row text",
  );
  assert.equal(
    applyCaptureFilter(ROWS, { ...EMPTY_CAPTURE_FILTER, search: "hala" }).length,
    1,
    "search matches the manager's name too",
  );

  // ── ALL is the no-filter sentinel, never a real id ─────────────────────────
  assert.equal(matchesCaptureFilter(ROWS[3], { rep: ALL, manager: ALL, search: "" }), true);
  assert.equal(
    matchesCaptureFilter(ROWS[3], { ...EMPTY_CAPTURE_FILTER, search: "no-such-text" }),
    false,
    "a non-matching search excludes the row",
  );

  runLocationParseTests();
  runGeographyAndDateFilterTests();
}

// ── Parsing one captured string into its parts (owner ask, 2026-09-25) ────────
function runLocationParseTests() {
  // A direct-order capture: Google address, then "· Brick/Area/Region <name>" tags.
  const direct = parseCapturedAddress(
    "H2G7+966, Qism Shebeen El-Kom, Shibin el Kom, Menofia Governorate 6132720, Egypt · Brick شبين الكوم · Area Menoufia 1 · Region Delta (1)",
  );
  assert.equal(direct.brick, "شبين الكوم", "brick is read from the tag");
  assert.equal(direct.area, "Menoufia 1", "area is read from the tag");
  assert.equal(direct.region, "Delta (1)", "region is read from the tag");
  assert.equal(direct.governorate, "Menofia Governorate", "governorate is read from the Google address");
  assert.ok(direct.cleanAddress?.endsWith("Egypt"), "the clean address has the tags stripped off");
  assert.ok(!direct.cleanAddress?.includes("Brick"), "no tag leaks into the clean address");

  // A marketing capture: plain reverse-geocode, no tags. Clean address = the whole string.
  const marketing = parseCapturedAddress(
    "XW45+PRF, 74 Al Jabal 17, 6th of October City (2), Giza Governorate 3231423, Egypt",
  );
  assert.equal(marketing.brick, null, "a plain capture has no brick");
  assert.equal(marketing.area, null, "a plain capture has no area tag");
  assert.equal(marketing.governorate, "Giza Governorate", "governorate still reads out of the address");
  assert.equal(
    marketing.cleanAddress,
    "XW45+PRF, 74 Al Jabal 17, 6th of October City (2), Giza Governorate 3231423, Egypt",
  );

  assert.deepEqual(parseCapturedAddress(null), {
    cleanAddress: null,
    brick: null,
    area: null,
    region: null,
    governorate: null,
  });
  assert.equal(extractGovernorate("12 Tahrir St, Cairo, Egypt"), null, "no governorate token → null");
  assert.equal(extractGovernorate("…, Cairo Governorate 4064104, Egypt"), "Cairo Governorate");

  // buildCaptureLocation keeps the raw verbatim and prefers parsed parts over the fallbacks.
  const built = buildCaptureLocation({
    latitude: 30.5,
    longitude: 31.0,
    capturedAddress: "Somewhere, Menofia Governorate 1, Egypt · Brick B · Area A · Region R",
    rawFallback: "rep typed this",
    area: "Fallback Area",
    governorate: "Fallback Gov",
  });
  assert.equal(built.rawLocation, "Somewhere, Menofia Governorate 1, Egypt · Brick B · Area A · Region R");
  assert.equal(built.brick, "B");
  assert.equal(built.area, "A", "the parsed area wins over the fallback");
  assert.equal(built.region, "R");
  assert.equal(built.governorate, "Fallback Gov", "a clean pre-resolved governorate wins over the scrape");
  assert.ok(!built.address?.includes("Brick"), "clean address drops the tags");

  // With no captured string, the raw falls back to the rep's own text and the code-resolved names.
  const fallback = buildCaptureLocation({
    latitude: null,
    longitude: null,
    capturedAddress: null,
    rawFallback: "طهطا عنيبس",
    brick: "Tahta brick",
    area: "Sohag1",
  });
  assert.equal(fallback.rawLocation, "طهطا عنيبس");
  assert.equal(fallback.address, "طهطا عنيبس");
  assert.equal(fallback.brick, "Tahta brick");
  assert.equal(fallback.area, "Sohag1");
}

// ── Geography, month and date-sort filters (owner ask, 2026-09-25) ────────────
function runGeographyAndDateFilterTests() {
  const GEO: FilterableCapture[] = [
    {
      repHrId: "B-1",
      repName: "Rep One",
      managerHrId: "M-1",
      managerName: "Mgr One",
      line: "Pedia",
      area: "Menoufia 1",
      brick: "شبين الكوم",
      region: "Delta (1)",
      sortDate: "2026-09-10T09:00:00Z",
    },
    {
      repHrId: "B-2",
      repName: "Rep Two",
      managerHrId: "M-1",
      managerName: "Mgr One",
      line: "CNS",
      area: "Cairo West",
      brick: "ش الكورنيش",
      region: "Cairo",
      sortDate: "2026-08-20T09:00:00Z",
    },
    {
      repHrId: "B-3",
      repName: "Rep Three",
      managerHrId: "M-2",
      managerName: "Mgr Two",
      line: "Pedia",
      area: "Menoufia 1",
      brick: null,
      region: "Delta (1)",
      sortDate: "2026-09-25T09:00:00Z",
    },
  ];

  assert.deepEqual(distinctValues(GEO, "line"), ["CNS", "Pedia"], "lines are distinct and sorted");
  assert.deepEqual(distinctValues(GEO, "area"), ["Cairo West", "Menoufia 1"], "areas are distinct and sorted");
  assert.deepEqual(distinctValues(GEO, "brick"), ["ش الكورنيش", "شبين الكوم"], "empty bricks are dropped");
  assert.deepEqual(distinctValues(GEO, "region"), ["Cairo", "Delta (1)"], "regions are distinct and sorted");

  assert.equal(cairoMonthKey("2026-09-10T09:00:00Z"), "2026-09", "Cairo month key of a September instant");
  assert.deepEqual(
    distinctMonths(GEO).map((month) => month.key),
    ["2026-09", "2026-08"],
    "months are distinct and newest-first",
  );

  assert.equal(applyCaptureFilter(GEO, { ...EMPTY_CAPTURE_FILTER, line: "Pedia" }).length, 2, "line filter");
  assert.equal(applyCaptureFilter(GEO, { ...EMPTY_CAPTURE_FILTER, area: "Cairo West" }).length, 1, "area filter");
  assert.equal(
    applyCaptureFilter(GEO, { ...EMPTY_CAPTURE_FILTER, brick: "شبين الكوم" }).length,
    1,
    "brick filter",
  );
  assert.equal(
    applyCaptureFilter(GEO, { ...EMPTY_CAPTURE_FILTER, region: "Delta (1)", line: "Pedia" }).length,
    2,
    "region and line together",
  );
  assert.equal(applyCaptureFilter(GEO, { ...EMPTY_CAPTURE_FILTER, month: "2026-08" }).length, 1, "month filter");

  // Sort by date, both directions; the default is newest first.
  const desc = applyCaptureFilter(GEO, { ...EMPTY_CAPTURE_FILTER, sort: "date-desc" });
  assert.deepEqual(desc.map((row) => row.repHrId), ["B-3", "B-1", "B-2"], "newest first");
  const asc = applyCaptureFilter(GEO, { ...EMPTY_CAPTURE_FILTER, sort: "date-asc" });
  assert.deepEqual(asc.map((row) => row.repHrId), ["B-2", "B-1", "B-3"], "oldest first");
}
