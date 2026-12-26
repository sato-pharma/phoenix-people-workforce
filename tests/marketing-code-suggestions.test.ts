import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  agreeingShops,
  correctedSentence,
  type ListedShop,
  type ListedShopFacts,
  numberMatchOf,
  suggestShops,
  type SuggestionSubject,
} from "../src/lib/marketing-requests/code-suggestion-rules.ts";
import { createAccessContext } from "../src/lib/auth/permissions.ts";
import { confirmCodeSuggestion, leaveCodeAsTyped, listCodeSuggestions } from "../src/lib/marketing-requests/code-suggestions.ts";
import { buildUntrackedDistributorCodeNote } from "../src/lib/marketing-requests/service.ts";
import { needsYouDestinations } from "../src/lib/needs-you/types.ts";
import { stripComments } from "./support/comment-strip.ts";
import { rpcCalls, type Row, type StandIn, withPostgrestStandIn, writesTo, writtenRow } from "./support/postgrest-stand-in.ts";

// A typed pharmacy code that is in no distributor's list, and the pharmacy it was meant for (owner, 26 Dec 2026, "Build the
// suggestion"). The names are made up; each shape is one that production held that night: a digit wrong, the right number
// under the wrong distributor, "44", and two pharmacies of one one-word name of which the exact name was the wrong shop.

const HERE = { latitude: 30.8, longitude: 30.8 };
/** About 111 m north for each thousandth of a degree. */
const north = (metres: number) => ({ latitude: HERE.latitude + metres / 111_320, longitude: HERE.longitude });

function shop(overrides: Partial<ListedShop> & { code: string; name: string }): ListedShop {
  return { address: "ش الجلاء", book: "ibn_sina", brickId: "B1", brickKm: 0.7, brickName: "كفر الزيات", distributorCode: "IS", ...overrides };
}

function ask(
  subject: Partial<SuggestionSubject> & { name: string },
  shops: readonly ListedShop[],
  facts: Record<string, Partial<ListedShopFacts>> = {},
) {
  const whole: SuggestionSubject = { at: HERE, book: "ibn_sina", typedCode: "44", ...subject };
  return suggestShops(whole, agreeingShops(whole, shops), (one) => ({ point: null, registerId: null, ...facts[one.code] }), "the photo");
}

export async function runMarketingCodeSuggestionTests(): Promise<void> {
  // ── the typed number ──
  assert.equal(numberMatchOf("415947", "415047"), "one_digit", "one digit changed");
  assert.equal(numberMatchOf("11568735", "0001568735"), "one_digit", "one digit too many, the list's zeros ignored");
  assert.equal(numberMatchOf("1511075", "0001511075"), "same");
  assert.equal(numberMatchOf("44", "440"), null, "a two-digit number is nobody's");
  assert.equal(numberMatchOf("000000", "100000"), null, "zeros are nobody's number");
  assert.equal(numberMatchOf("862183/1576761", "862183"), null, "two numbers in one box name no one shop");

  // ── one digit wrong ──
  const slip = ask({ name: "صيدلية النخيل", typedCode: "415947" }, [
    shop({ code: "415047", name: "النخيل" }),
    shop({ code: "390001", name: "ص. وليد حسونة" }),
  ]);
  assert.deepEqual(slip.shops.map((one) => one.code), ["415047"], "the shop of that name, and never one of another name");
  assert.equal(slip.standsOut, true);
  assert.deepEqual(slip.shops[0].reasons, ["one digit from the typed number", "same name"]);

  // ── the right number under the wrong distributor: part of the name is enough beside it, and nothing without it ──
  const wrongBook = [shop({ code: "386891", name: "محمد صلاح القناوي" })];
  const found = ask({ book: "pharma_overseas", name: "القناوي", typedCode: "386891" }, wrongBook);
  assert.deepEqual(found.shops[0]?.reasons, ["the typed number, in Ibn Sina's list", "part of the name agrees"]);
  assert.equal(found.standsOut, true);
  assert.deepEqual(ask({ book: "pharma_overseas", name: "القناوي", typedCode: "999999" }, wrongBook).shops, [], "the end of a name is no evidence by itself");

  // ── 🔴 two pharmacies of a one-word name: both are shown, and neither stands out ──
  const twins = ask({ name: "د سهير" }, [
    shop({ address: "53 ش صائم الدهر", code: "424273", name: "سهير" }),
    shop({ address: "5 ش دنشواى", code: "349298", name: "سهير فاروق عبد الحميد" }),
  ]);
  assert.deepEqual(twins.shops.map((one) => one.code).sort(), ["349298", "424273"], "both are offered, with their addresses");
  assert.equal(twins.standsOut, false, "the exact one-word name does not win by itself");
  // A name of two words that one shop alone carries does.
  assert.equal(ask({ name: "سهير فاروق" }, [shop({ code: "1", name: "سهير فاروق" }), shop({ code: "2", name: "وليد حسونة" })]).standsOut, true);

  // ── "الجديدة" parts two shops ──
  const renewed = ask({ name: "ابراهيم القناوي الجديدة" }, [shop({ code: "364625", name: "ابراهيم القناوي" }), shop({ code: "415927", name: "ابراهيم القناوي جديدة" })]);
  assert.equal(renewed.shops[0].code, "415927", "the one that says it too comes first");
  assert.equal(renewed.standsOut, true);

  // ── the map ranks, and is said ──
  const near = ask({ name: "وليد حسونة" }, [shop({ code: "10001", name: "وليد حسونة" }), shop({ code: "10002", name: "وليد حسونة" })], { "10001": { point: north(3_000) }, "10002": { point: north(120) } });
  assert.equal(near.shops[0].code, "10002");
  assert.ok(near.shops[0].reasons.includes("120 m from the photo on the map"), near.shops[0].reasons.join("; "));
  assert.ok(near.shops[1].reasons.includes("3.0 km from the photo on the map"));

  // ── the register's one pharmacy is one offer, under the distributor the rep chose, else one whose code validates ──
  const oneShop = [
    shop({ book: "ramco", code: "3190202", distributorCode: "RM", name: "وليد حسونة" }),
    shop({ book: "pharma_overseas", code: "0001522888", distributorCode: "PS", name: "وليد حسونة" }),
    shop({ code: "358526", name: "وليد حسونة" }),
  ];
  const tied = Object.fromEntries(oneShop.map((one) => [one.code, { registerId: "r1" }]));
  assert.deepEqual(ask({ name: "وليد حسونة" }, oneShop, tied).shops.map((one) => one.code), ["358526"]);
  assert.deepEqual(ask({ book: "egd", name: "وليد حسونة" }, oneShop, tied).shops.map((one) => one.code), ["0001522888"]);
  assert.equal(ask({ name: "وليد حسونة" }, oneShop, tied).standsOut, true, "its other lists are not rivals");
  assert.deepEqual(
    ask({ name: "وليد حسونة" }, [shop({ code: "358526", distributorCode: "IS-L", name: "وليد حسونة" }), shop({ code: "358526", name: "وليد حسونة" })]).shops.map((one) => one.distributorCode),
    ["IS"],
    "one code in Ibn Sina's three lists is one offer, under the main list",
  );

  // ── what is never offered ──
  assert.deepEqual(ask({ name: "النخيل" }, [shop({ code: "777", name: "مخزن النخيل" })]).shops, [], "a warehouse");
  assert.deepEqual(ask({ name: "النخيل" }, [shop({ brickKm: 14, code: "778", name: "النخيل" })]).shops, [], "one word alike, 14 km away");
  assert.deepEqual(ask({ name: "صيدلية" }, [shop({ code: "779", name: "النخيل" })]).shops, [], "a pharmacy with no name of its own");
  const crowd = ["محمد سالم", "محمد رجب", "محمد فوزي", "محمد عطية", "محمود رجب", "محمود فوزي", "محمود عطية", "محمود القناوي"];
  assert.ok(
    !ask({ name: "محمد القناوي" }, crowd.map((name, at) => shop({ code: `90${at}`, name }))).shops.some((one) => one.name === "محمود القناوي"),
    "محمد and محمود are two people",
  );
  assert.equal(ask({ name: "وليد حسونة" }, Array.from({ length: 6 }, (_, at) => shop({ code: `1000${at}`, name: "وليد حسونة" }))).shops.length, 3, "three at most");

  // ── what is said after the press ──
  assert.equal(correctedSentence("النخيل", "Ibn Sina 415047 (النخيل)", "added"), "النخيل is now Ibn Sina 415047 (النخيل) in Marketing and in Direct Orders.");
  assert.match(correctedSentence("النخيل", "Ibn Sina 415047", "failed"), /Direct Orders could not be updated/, "a half done fix is never called done");
  assert.match(correctedSentence("النخيل", "Ibn Sina 415047", "held_elsewhere"), /Another Direct Orders pharmacy already has this code/);

  // ── the wiring ──
  const service = stripComments(readFileSync("src/lib/marketing-requests/code-suggestions.ts", "utf8"));
  assert.equal((service.match(/assertRealSessionForDecision\(access/g) ?? []).length, 2, "both presses need a real session");
  const route = readFileSync("app/api/marketing-requests/pharmacy-code-suggestions/route.ts", "utf8");
  assert.match(route, /assertSameOriginMutation\(request\)/, "a press is same-origin only");
  assert.match(readFileSync("app/(admin)/admin/marketing-requests/control/page.tsx", "utf8"), /<MarketingPharmacyCodeSuggestionsPanel \/>/);
  assert.equal(needsYouDestinations["typed-pharmacy-codes"].href, "/admin/marketing-requests/control");

  await thePressIsRun();
}

// ── The list and the press, run against the shared stand-in ─────────────────────────────────────────────

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CODES = "marketing_pharmacy_distributor_codes";
const VENUE_CODES = "direct_order_pharmacy_distributor_codes";
const owner = createAccessContext({ hrId: "B-10", loginId: "b-10", role: "Super Admin", source: "session" });

const code = (n: number, extra: Row = {}): Row => ({
  active: true, created_at: `2026-12-2${n}T10:00:00Z`, created_by_hr_id: "T-0002", distributor_id: 17, distributor_pharmacy_code: "415947", id: id(n),
  master_match_kind: "unresolved", master_recheck_kept_at: null, normalized_pharmacy_code: "415947", pharmacy_id: id(100 + n), reference_status: "not_found",
  validated_by_hr_id: null, validation_notes: "Reference not found.", ...extra,
});
const pharmacy = (n: number, display_name: string, extra: Row = {}): Row => ({
  active: true, captured_latitude: HERE.latitude, captured_longitude: HERE.longitude, display_name, id: id(100 + n), location_source: null, merged_into_pharmacy_id: null, ...extra,
});
const listed = (n: number, customer_code: string, customer_name: string, distributor_code = "IS"): Row => ({ active: true, address: "ش الجلاء", brick_id: "B1", customer_code, customer_name, distributor_code, id: n });

/** One code a digit wrong at النخيل, and five that must never be asked about. */
function world(extra: Record<string, Row[]> = {}): Record<string, Row[]> {
  return {
    audit_logs: [],
    [CODES]: [
      code(1),
      code(2, { distributor_pharmacy_code: "00000", normalized_pharmacy_code: "00000" }),
      code(3, { reference_status: "manual_approved" }),
      code(4, { master_recheck_kept_at: "2026-12-20T10:00:00Z" }),
      code(5, { validation_notes: "Reference not found. | Approved by hand" }),
      code(6, { distributor_pharmacy_code: "829542", normalized_pharmacy_code: "829542" }),
    ],
    direct_order_pharmacies: [{ active: true, id: id(500), merged_into_pharmacy_id: null, pharmacy_name: "النخيل" }],
    [VENUE_CODES]: [],
    distributor_shop_locations: [],
    employees: [{ full_name: "Rep Two", hr_id: "T-0002", nickname: null }, { full_name: "The Owner", hr_id: "B-10", nickname: null }],
    geo_locations: [{ geocode_provider: "x", geocode_status: "ok", latitude: 30.803, longitude: 30.8, source_key: "B1", source_type: "brick_centroid" }],
    marketing_customer_pharmacies: [{ active: true, customer_id: id(300), distributor_code_id: id(1), id: id(200), pharmacy_id: id(101), validation_notes: `Seen. ${buildUntrackedDistributorCodeNote("not_found")}` }],
    marketing_customers: [{ active: true, captured_latitude: null, captured_longitude: null, display_name: "طبيب تجريبي", id: id(300), merged_into_customer_id: null }],
    marketing_distributors: [{ display_name: "Ibn sina", id: 17 }],
    marketing_evidence_files: [],
    marketing_pharmacies: [pharmacy(1, "النخيل"), pharmacy(2, "حضانة النخيل"), pharmacy(3, "النخيل"), pharmacy(4, "النخيل"), pharmacy(5, "النخيل"), pharmacy(6, "وليد حسونة")],
    marketing_pharmacy_code_references: [{ compact_pharmacy_code: "415047", distributor_id: 17, id: 9, normalized_pharmacy_code: "415047", raw_pharmacy_address: null, raw_region: null }],
    marketing_pharmacy_direct_order_venues: [{ direct_order_pharmacy_id: id(500), marketing_pharmacy_id: id(101) }],
    pharmacy_register_codes: [],
    source_of_sales_areas: [],
    source_of_sales_bricks: [{ active: true, area_code: "A1", brick_id: "B1", brick_name: "كفر الزيات", effective_from: null, effective_to: null, region_code: "R1", superseded_by_brick_id: null }],
    source_of_sales_customer_map: [listed(1, "415047", "النخيل"), listed(2, "390001", "سهير فاروق")],
    source_of_sales_regions: [],
    ...extra,
  };
}
const stand = (tables: Record<string, Row[]>): StandIn => ({ rpc: { phx_resolve_marketing_pharmacy_codes: () => null }, tables, unknownRpc: () => ({ body: [], status: 200 }) });
const press = { book: "ibn_sina", codeId: id(1), shopCode: "415047" };

async function thePressIsRun(): Promise<void> {
  await withPostgrestStandIn(stand(world()), async (seen) => {
    const page = await listCodeSuggestions(owner);
    assert.deepEqual(page.suggestions.map((row) => row.codeId), [id(1)], "HEADLINE: a nursery, a code left as typed and a code a person approved or wrote on are never asked about");
    const [row] = page.suggestions;
    assert.deepEqual([row.enteredCode, row.vendorName, row.typedBy, row.doctors, row.standsOut], ["415947", "Ibn sina", "Rep Two", ["طبيب تجريبي"], true]);
    assert.deepEqual(row.shops.map((one) => [one.distributorName, one.code, one.brickName]), [["Ibn Sina", "415047", "كفر الزيات"]]);
    assert.deepEqual(page.unplaced.map((one) => [one.codeId, one.reason]), [[id(6), "no_shop"]], "a code no pharmacy fits is said, never dropped");
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "HEADLINE: looking writes nothing");
  });

  await withPostgrestStandIn(stand(world()), async (seen) => {
    const { done, page } = await confirmCodeSuggestion(owner, press);
    const [write, ...others] = writesTo(seen, CODES);
    assert.equal(others.length, 0, "one row, corrected once and in place");
    assert.equal(write.method, "PATCH");
    const row = writtenRow(write);
    assert.deepEqual(
      [row.distributor_id, row.distributor_pharmacy_code, row.reference_id, row.reference_status],
      [17, "415047", 9, "matched"],
      "HEADLINE: the typed code becomes the listed one",
    );
    assert.match(String(row.validation_notes), /^Corrected by The Owner on \d{4}-\d{2}-\d{2}: "415947" was in no distributor's list; this pharmacy is Ibn Sina 415047 \(النخيل\)\.$/);
    assert.equal(rpcCalls(seen, "phx_resolve_marketing_pharmacy_codes").length, 1, "and it is matched to the sales list at once");
    assert.equal(writtenRow(writesTo(seen, "marketing_customer_pharmacies")[0]).validation_notes, "Seen.", "the doctor's link no longer says its sales cannot be counted");
    const given = writesTo(seen, VENUE_CODES).filter((entry) => entry.method === "POST").map(writtenRow);
    assert.deepEqual(given.map((entry) => [entry.pharmacy_id, entry.distributor_code, entry.customer_code]), [[id(500), "IS", "415047"]], "HEADLINE: Direct Orders gets the code in the same press");
    assert.match(done, /in Marketing and in Direct Orders\.$/);
    assert.deepEqual(page.suggestions, [], "and the row leaves the list");
    assert.ok(writesTo(seen, "audit_logs").length >= 1, "the press is in the audit log");
  });

  // Direct Orders replaces a pharmacy's whole set of codes, so it is asked only where there is none to lose.
  for (const [name, codes, sentence] of [
    ["a record that has a code", [{ customer_code: "777", distributor_code: "PS", id: 1, pharmacy_id: id(500) }], /already carries a code, which stays/],
    ["a code another record holds, saved with other zeros", [{ customer_code: "0000415047", distributor_code: "IS", id: 1, pharmacy_id: id(501) }], /Another Direct Orders pharmacy already has this code/],
  ] as const) {
    await withPostgrestStandIn(stand(world({ [VENUE_CODES]: [...codes] })), async (seen) => {
      const { done } = await confirmCodeSuggestion(owner, press);
      assert.equal(writesTo(seen, VENUE_CODES).length, 0, `HEADLINE: ${name} is left alone`);
      assert.match(done, sentence);
    });
  }

  for (const [name, access, input, tables] of [
    ["a shop Phoenix does not suggest", owner, { ...press, shopCode: "390001" }, world()],
    ["a code a person decided", owner, { ...press, codeId: id(3) }, world()],
    ["anyone but the Super Admin", createAccessContext({ hrId: "T-0003", loginId: "t-0003", role: "SFE Manager", source: "session" }), press, world()],
    ["a list whose brick map cannot be read", owner, press, world({ geo_locations: [] })],
  ] as const) {
    await withPostgrestStandIn(stand(tables), async (seen) => {
      await assert.rejects(confirmCodeSuggestion(access, input), `${name} is refused`);
      assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, `HEADLINE: ${name} writes nothing`);
    });
  }

  await withPostgrestStandIn(stand(world({ geo_locations: [] })), async () => {
    await assert.rejects(listCodeSuggestions(owner), /brick map could not be read/, "HEADLINE: an unread map is an error, never 'no pharmacy fits'");
  });

  await withPostgrestStandIn(stand(world()), async (seen) => {
    const page = await leaveCodeAsTyped(owner, { codeId: id(1) });
    const row = writtenRow(writesTo(seen, CODES)[0]);
    assert.deepEqual(Object.keys(row).sort(), ["master_recheck_kept_at", "master_recheck_kept_by_hr_id"], "HEADLINE: leaving a code as typed changes nothing else about it");
    assert.equal(row.master_recheck_kept_by_hr_id, "B-10");
    assert.deepEqual(page.suggestions, [], "and it leaves the list");
  });
}
