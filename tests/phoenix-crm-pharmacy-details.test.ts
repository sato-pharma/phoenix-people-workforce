import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parsePharmacyPin, ROUGH_PIN_AT_THE_PHARMACY, ROUGH_PIN_AT_THE_PHARMACY_REQUIRED } from "../src/lib/phoenix-crm/entry-rules.ts";
import {
  ONE_PHARMACY_PER_BOX,
  PHARMACY_CODE_FIELDS,
  PHARMACY_CODE_HINT,
  PHARMACY_CODE_LINK_FAMILY,
  PHARMACY_CODE_NEEDED,
  PHARMACY_CODE_SAVED,
  PHARMACY_CODE_SHAPE,
  PHARMACY_LOCATION_NEEDED,
  PHARMACY_NAME_NEEDED,
  PHARMACY_UNCLEAR,
  addedPharmacyDetailsProblem,
  cleanPharmacyCode,
  parsePharmacyCodes,
  pharmacyCodeAsk,
  pharmacyCodeKey,
  pharmacyCodesOnScreen,
  pharmacyDataEntered,
  pharmacyDetailsHolder,
  pharmacyDetailsNeeded,
  pharmacyDetailsProblem,
  pharmacyDetailsReadBack,
  type PharmacyOnFile,
} from "../src/lib/phoenix-crm/pharmacy-details-rules.ts";
import {
  filePharmacyDetails,
  loadPharmaciesOnFile,
  pharmacyDetailsSent,
  pharmacyHoldingDetails,
} from "../src/lib/phoenix-crm/server/pharmacy-details.ts";
import { stripComments } from "./support/comment-strip.ts";
import { rpcCalls, withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * Phoenix CRM — a pharmacy's details are ALL OR NOTHING (owner, 6 Dec 2026, about step 5 of Add visit:
 * "to submit the pharmacy details while logging a visit must add pharmacy name, pharmacy code in POS or
 * Ibn Sina, add a button to capture the pharmacy location" — and, asked whether the step becomes
 * required: "the pharmacy is optional, but if will enter its data must enter all what I said").
 *
 * What this pins:
 *
 *   1. THE PHARMACY STAYS OPTIONAL. A visit that says nothing about a pharmacy is asked nothing.
 *   2. ANYTHING ENTERED NEEDS ALL THREE: its name, ONE code (Pharma Overseas — "POS" — or Ibn Sina) and
 *      its captured location. The first missing thing is named, in the order the boxes stand.
 *   3. NOTHING IS ASKED TWICE. A pharmacy already holding a code — one a rep gave, or an active saved
 *      link to Pharma Overseas or Ibn Sina — is not asked for one; one already pinned is not asked to be
 *      pinned again. Read from the database through the shared in-memory stand-in.
 *   4. THE CODE IS TAKEN AS TYPED. Only its shape is read; nothing looks it up in front of the rep.
 *   5. A SCREEN WITHOUT THE BOXES IS ASKED NOTHING. The rule is enforced for a save that carries the
 *      `pharmacyDetails` key; a save without it is saved as it was before the rule.
 *   6. THE REFUSAL COMES BEFORE THE WRITE AND THE FILING AFTER IT, by the details' own database
 *      function, which keeps a code already there and fills a location only where there is none.
 */

const source = (path: string) => stripComments(readFileSync(path, "utf8").replace(/\r\n/g, "\n"));
const raw = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

const MIGRATION = "supabase/migrations/20261206172432_phoenix_crm_pharmacy_codes_and_details.sql";

/** The words Golden rule #1 keeps off a rep's own screen — the list the pharmacy-pin test uses. */
const JUDGING_WORDS = [/distance/i, /accuracy/i, /\bfar\b/i, /spread/i, /integrity/i, /\bflagg?ed\b/i, /suspic/i, /\bwrong\b/i, /not found/i];

const SEAT = "seat-cairo-1";

function onFile(extra: Partial<PharmacyOnFile> & { customerId: string; name: string }): PharmacyOnFile {
  return { status: "active", hasCode: false, hasPin: false, ...extra };
}

/** What a screen holds about the pharmacy, with nothing entered. */
function entry(extra: Partial<Parameters<typeof pharmacyDetailsProblem>[0]> = {}): Parameters<typeof pharmacyDetailsProblem>[0] {
  return { name: "", stockAnswers: 0, codes: {}, pinCaptured: false, ...extra };
}

export async function runPhoenixCrmPharmacyDetailsTests() {
  // ── 1. A code, as it is stored and compared ───────────────────────────────────────────────────
  {
    assert.deepEqual(
      PHARMACY_CODE_FIELDS.map((field) => field.distributor),
      ["pharma_overseas", "ibn_sina"],
      "two boxes, the two distributors the owner named, Pharma Overseas first",
    );
    assert.deepEqual(PHARMACY_CODE_LINK_FAMILY.pharma_overseas, ["PS", "PS-T"], "a saved Pharma Overseas link is the code already on file");
    assert.deepEqual(PHARMACY_CODE_LINK_FAMILY.ibn_sina, ["IS", "IS-S", "IS-L"], "and so is a saved Ibn Sina link, any of its three books");

    assert.equal(cleanPharmacyCode(" 15 131 03 "), "1513103", "a code is one word however he spaced it");
    assert.equal(cleanPharmacyCode("١٥١٣١٠٣"), "1513103", "an Arabic keyboard's digits are digits");
    assert.equal(cleanPharmacyCode(undefined), "", "an untouched box is no code");
    assert.equal(pharmacyCodeKey("0001513103"), pharmacyCodeKey("1513103"), "the printed zeros in front are not a different code");
    assert.equal(pharmacyCodeKey("AB-77"), pharmacyCodeKey("ab-77"), "nor is its case");
    assert.equal(pharmacyCodeKey("000"), "0", "a code of zeros keeps one");

    assert.deepEqual(parsePharmacyCodes(null), { ok: true, value: [] }, "no boxes at all is no code, never an error");
    assert.deepEqual(parsePharmacyCodes({ pharmaOverseas: "", ibnSina: "  " }), { ok: true, value: [] }, "two empty boxes are no code");
    assert.deepEqual(
      parsePharmacyCodes({ pharmaOverseas: "0001513103", ibnSina: "is-204" }),
      {
        ok: true,
        value: [
          { distributor: "pharma_overseas", code: "0001513103", codeKey: "1513103" },
          { distributor: "ibn_sina", code: "is-204", codeKey: "is-204" },
        ],
      },
      "each code is kept as he typed it, with the key it is compared by",
    );
    for (const bad of ["12", "pharmacy", "1".repeat(31), "12 !! 34"]) {
      assert.deepEqual(parsePharmacyCodes({ ibnSina: bad }), { ok: false, error: PHARMACY_CODE_SHAPE }, `"${bad}" is not the shape of a code`);
    }
  }

  // ── 2. Optional, and all or nothing ───────────────────────────────────────────────────────────
  {
    assert.equal(pharmacyDataEntered(entry()), false, "nothing entered is the visit that asks nothing");
    assert.equal(pharmacyDetailsProblem(entry(), []), null, "the pharmacy is OPTIONAL: a visit with none logs as before");

    for (const [label, started] of [
      ["a name", entry({ name: "El Shifa" })],
      ["a stock answer", entry({ stockAnswers: 1 })],
      ["a Pharma Overseas code", entry({ codes: { pharmaOverseas: "1513103" } })],
      ["an Ibn Sina code", entry({ codes: { ibnSina: "204" } })],
      ["a captured location", entry({ pinCaptured: true })],
    ] as Array<[string, ReturnType<typeof entry>]>) {
      assert.equal(pharmacyDataEntered(started), true, `${label} is data about a pharmacy`);
      assert.notEqual(pharmacyDetailsProblem(started, []), null, `${label} alone is not all of it`);
    }

    // The first missing thing, in the order the boxes stand: name, code, location.
    assert.equal(pharmacyDetailsProblem(entry({ stockAnswers: 2, codes: { ibnSina: "204" }, pinCaptured: true }), []), PHARMACY_NAME_NEEDED);
    assert.equal(pharmacyDetailsProblem(entry({ name: "El Shifa", pinCaptured: true }), []), PHARMACY_CODE_NEEDED);
    assert.equal(pharmacyDetailsProblem(entry({ name: "El Shifa", codes: { ibnSina: "204" } }), []), PHARMACY_LOCATION_NEEDED);
    assert.equal(pharmacyDetailsProblem(entry({ name: "El Shifa" }), []), PHARMACY_CODE_NEEDED, "the code is asked before the location");

    // Either code alone is enough — "in POS or Ibn Sina" — and both may be given (owner, 6 Dec 2026:
    // "make me able to add either only POS or Ibn Sina, or make me able to add both").
    for (const [label, codes] of [
      ["Pharma Overseas alone", { pharmaOverseas: "1513103" }],
      ["Ibn Sina alone", { ibnSina: "204" }],
      ["both", { pharmaOverseas: "1513103", ibnSina: "204" }],
    ] as Array<[string, { pharmaOverseas?: string; ibnSina?: string }]>) {
      assert.equal(pharmacyDetailsProblem(entry({ name: "El Shifa", codes, pinCaptured: true }), []), null, `${label} is a pharmacy's code on a visit`);
      assert.equal(addedPharmacyDetailsProblem({ codes, pinCaptured: true }, null), null, `${label} is a pharmacy's code on Add a pharmacy`);
    }
    assert.equal(
      addedPharmacyDetailsProblem({ codes: { pharmaOverseas: " ", ibnSina: "" }, pinCaptured: true }, null),
      PHARMACY_CODE_NEEDED,
      "neither one is still refused",
    );
    assert.equal(PHARMACY_CODE_NEEDED, "Write the pharmacy's Pharma Overseas code, its Ibn Sina code, or both.", "the refusal says either, or both");
    assert.equal(PHARMACY_CODE_HINT, "Write its Pharma Overseas code, its Ibn Sina code, or both. One is enough.", "and so does the line over the boxes");

    assert.equal(
      pharmacyDetailsProblem(entry({ name: "El Shifa", codes: { ibnSina: "x" }, pinCaptured: true }), []),
      PHARMACY_CODE_SHAPE,
      "something typed in a code box that is not a code is said, never silently dropped",
    );
    assert.equal(
      pharmacyDetailsProblem(entry({ name: "El Shifa، El Rahma", codes: { ibnSina: "204" }, pinCaptured: true }), []),
      ONE_PHARMACY_PER_BOX,
      "one code and one location cannot belong to two pharmacies",
    );
  }

  // ── 3. Nothing is asked twice ─────────────────────────────────────────────────────────────────
  {
    const listed = [
      onFile({ customerId: "p-full", name: "El Shifa", hasCode: true, hasPin: true }),
      onFile({ customerId: "p-coded", name: "El Rahma", hasCode: true }),
      onFile({ customerId: "p-pinned", name: "El Amal", hasPin: true }),
      onFile({ customerId: "p-archived", name: "El Nasr", status: "dropped", hasCode: true, hasPin: true }),
      onFile({ customerId: "p-twin-1", name: "Noor Alpha" }),
      onFile({ customerId: "p-twin-2", name: "Noor Beta" }),
    ];

    const both = ["pharma_overseas", "ibn_sina"];
    assert.deepEqual(pharmacyDetailsNeeded("El Shifa", listed), { needsCode: false, needsPin: false, openCodes: [] });
    assert.equal(pharmacyDetailsProblem(entry({ name: "El Shifa", stockAnswers: 3 }), listed), null, "a pharmacy holding both is named and nothing more is asked");

    assert.deepEqual(
      pharmacyDetailsNeeded("El Rahma", listed),
      { needsCode: false, needsPin: true, openCodes: [] },
      "a pharmacy read without its distributors is taken to hold both: nothing more is offered",
    );
    assert.equal(pharmacyDetailsProblem(entry({ name: "El Rahma" }), listed), PHARMACY_LOCATION_NEEDED, "one with a code is asked only for its location");
    assert.equal(pharmacyDetailsProblem(entry({ name: "El Rahma", pinCaptured: true }), listed), null);

    assert.deepEqual(pharmacyDetailsNeeded("El Amal", listed), { needsCode: true, needsPin: false, openCodes: both });
    assert.equal(pharmacyDetailsProblem(entry({ name: "El Amal" }), listed), PHARMACY_CODE_NEEDED, "one already pinned is asked only for its code");
    assert.equal(pharmacyDetailsProblem(entry({ name: "El Amal", codes: { pharmaOverseas: "1513103" } }), listed), null);

    assert.deepEqual(pharmacyDetailsNeeded("Brand New", listed), { needsCode: true, needsPin: true, openCodes: both }, "a pharmacy he is adding holds nothing");
    assert.deepEqual(pharmacyDetailsNeeded("", listed), { needsCode: true, needsPin: true, openCodes: both }, "and before a name is typed both boxes show");

    // A pharmacy in his Archive is the same shop: what it holds is not asked again.
    assert.deepEqual(pharmacyDetailsHolder("El Nasr", listed), { kind: "listed", pharmacy: listed[3] });
    assert.equal(pharmacyDetailsProblem(entry({ name: "El Nasr" }), listed), null);

    // A half-match on two of his pharmacies has no ONE row to hold a code.
    assert.deepEqual(pharmacyDetailsHolder("Noor", listed), { kind: "unclear" });
    assert.equal(pharmacyDetailsProblem(entry({ name: "Noor", codes: { ibnSina: "204" }, pinCaptured: true }), listed), PHARMACY_UNCLEAR);
    assert.deepEqual(pharmacyDetailsHolder("Noor Alpha", listed), { kind: "listed", pharmacy: listed[4] }, "and its full name settles it");

    // Add a pharmacy has no list to match on the screen: a new one needs both; the server settles one
    // already on his list with what it holds.
    assert.equal(addedPharmacyDetailsProblem({ codes: {}, pinCaptured: true }, null), PHARMACY_CODE_NEEDED);
    assert.equal(addedPharmacyDetailsProblem({ codes: { ibnSina: "204" }, pinCaptured: false }, null), PHARMACY_LOCATION_NEEDED);
    assert.equal(addedPharmacyDetailsProblem({ codes: { ibnSina: "204" }, pinCaptured: true }, null), null);
    assert.equal(addedPharmacyDetailsProblem({ codes: {}, pinCaptured: false }, { hasCode: true, hasPin: true }), null, "one that holds both is handed back as before");
    assert.equal(addedPharmacyDetailsProblem({ codes: {}, pinCaptured: false }, { hasCode: true, hasPin: false }), PHARMACY_LOCATION_NEEDED);
  }

  // ── 3b. Either code, or both: the one a pharmacy does not hold yet can still be added ─────────
  {
    const listed = [
      onFile({ customerId: "p-pos", name: "El Hoda", hasCode: true, codesOnFile: ["pharma_overseas"], hasPin: true }),
      onFile({ customerId: "p-is", name: "El Salam", hasCode: true, codesOnFile: ["ibn_sina"] }),
      onFile({ customerId: "p-both", name: "El Fath", hasCode: true, codesOnFile: ["ibn_sina", "pharma_overseas"], hasPin: true }),
    ];
    assert.deepEqual(
      pharmacyDetailsNeeded("El Hoda", listed),
      { needsCode: false, needsPin: false, openCodes: ["ibn_sina"] },
      "one holding a Pharma Overseas code keeps the Ibn Sina box — hiding both would mean the second could never be added",
    );
    assert.deepEqual(pharmacyDetailsNeeded("El Salam", listed), { needsCode: false, needsPin: true, openCodes: ["pharma_overseas"] });
    assert.deepEqual(pharmacyDetailsNeeded("El Fath", listed), { needsCode: false, needsPin: false, openCodes: [] }, "one holding both has no box left");

    assert.equal(pharmacyDetailsProblem(entry({ name: "El Hoda" }), listed), null, "the second code is offered, never needed");
    assert.equal(pharmacyDetailsProblem(entry({ name: "El Hoda", codes: { ibnSina: "204" } }), listed), null, "and giving it is taken");
    assert.equal(
      pharmacyDetailsProblem(entry({ name: "El Hoda", codes: { ibnSina: "x" } }), listed),
      PHARMACY_CODE_SHAPE,
      "something in the offered box that is not a code is still said",
    );

    // The words of the three states — one place, read by Add visit and by the write-up.
    assert.deepEqual(
      pharmacyCodeAsk({ needsCode: true, openCodes: ["pharma_overseas", "ibn_sina"] }),
      { saved: null, boxes: ["pharma_overseas", "ibn_sina"], hint: PHARMACY_CODE_HINT },
      "no code on file: both boxes, and one is enough",
    );
    assert.deepEqual(pharmacyCodeAsk(pharmacyDetailsNeeded("El Hoda", listed)), {
      saved: "Its Pharma Overseas code is already saved.",
      boxes: ["ibn_sina"],
      hint: "Add its Ibn Sina code too if you have it. You can leave this empty.",
    });
    assert.deepEqual(pharmacyCodeAsk(pharmacyDetailsNeeded("El Salam", listed)), {
      saved: "Its Ibn Sina code is already saved.",
      boxes: ["pharma_overseas"],
      hint: "Add its Pharma Overseas code too if you have it. You can leave this empty.",
    });
    assert.deepEqual(pharmacyCodeAsk(pharmacyDetailsNeeded("El Fath", listed)), { saved: PHARMACY_CODE_SAVED, boxes: [], hint: null });
    for (const state of ["El Hoda", "El Salam", "El Fath", "Brand New"]) {
      const ask = pharmacyCodeAsk(pharmacyDetailsNeeded(state, listed));
      for (const sentence of [ask.saved, ask.hint]) {
        for (const word of JUDGING_WORDS) if (sentence) assert.doesNotMatch(sentence, word, `"${sentence}" must not carry ${word} to the rep (golden rule #1)`);
      }
    }

    // A box that is not on the screen sends nothing: a code typed for one pharmacy is never filed on the next.
    const typed = { pharma_overseas: "1513103", ibn_sina: "204" };
    assert.deepEqual(pharmacyCodesOnScreen(typed, ["pharma_overseas", "ibn_sina"]), typed, "both boxes on screen, both travel");
    assert.deepEqual(pharmacyCodesOnScreen(typed, ["ibn_sina"]), { pharma_overseas: "", ibn_sina: "204" });
    assert.deepEqual(pharmacyCodesOnScreen(typed, []), { pharma_overseas: "", ibn_sina: "" });
  }

  // ── 4. What he reads: his own entries, never a judgement ──────────────────────────────────────
  {
    assert.deepEqual(
      pharmacyDetailsReadBack({ codes: { pharmaOverseas: "1513103", ibnSina: "204" }, pinCaptured: true }),
      ["Pharma Overseas code 1513103", "Ibn Sina code 204", "Location captured"],
      "the read-back is what he gave and that the location was captured, nothing about the reading",
    );
    assert.deepEqual(pharmacyDetailsReadBack({ codes: {}, pinCaptured: false }), []);
    for (const sentence of [PHARMACY_NAME_NEEDED, ONE_PHARMACY_PER_BOX, PHARMACY_UNCLEAR, PHARMACY_CODE_NEEDED, PHARMACY_LOCATION_NEEDED, PHARMACY_CODE_SHAPE]) {
      for (const word of JUDGING_WORDS) assert.doesNotMatch(sentence, word, `"${sentence}" must not carry ${word} to the rep (golden rule #1)`);
    }

    // Where the location is needed, a rough reading's refusal never offers a save that would be refused next.
    const rough = parsePharmacyPin({ lat: 30.0444196, lon: 31.2357116, accuracyMeters: 900, deviceCapturedAt: "2026-12-06T10:00:00.000Z" }, { required: true });
    assert.ok(rough.ok === false && rough.error.includes("too rough"), "the reading is what is refused");
    assert.ok(rough.ok === false && !rough.error.includes("save the pharmacy without it"), "a needed location is not waved through");
    assert.ok(!ROUGH_PIN_AT_THE_PHARMACY_REQUIRED.includes("save the pharmacy without it"));
    assert.ok(ROUGH_PIN_AT_THE_PHARMACY.includes("save the pharmacy without it"), "the pharmacy's own screen, where it stays optional, still offers it");
    assert.deepEqual(parsePharmacyPin(null, { required: true }), { ok: true, value: null }, "no pin is not the parser's refusal — the rule above names it");
  }

  // ── 5. A screen without the boxes is asked nothing ────────────────────────────────────────────
  {
    assert.equal(pharmacyDetailsSent({ pharmacyName: "El Shifa" }), null, "a save with no such key comes from a screen that cannot show the boxes");
    assert.equal(pharmacyDetailsSent({ pharmacyDetails: null }), null, "and so does a pharmacy's own visit, which sends null");
    assert.equal(pharmacyDetailsSent({ pharmacyDetails: "yes" }), null);
    assert.deepEqual(
      pharmacyDetailsSent({ pharmacyDetails: { pharmaOverseasCode: "1513103", ibnSinaCode: null, pin: { lat: 30, lon: 31 } } }),
      { codes: { pharmaOverseas: "1513103", ibnSina: null }, pin: { lat: 30, lon: 31 } },
    );
    assert.deepEqual(pharmacyDetailsSent({ pharmacyDetails: {} }), { codes: { pharmaOverseas: undefined, ibnSina: undefined }, pin: undefined }, "an empty object IS the screen with the boxes");
  }

  // ── 6. What is on file, read from the database ────────────────────────────────────────────────
  {
    const pharmacy = (id: string, name: string, extra: Row = {}): Row => ({
      id,
      name,
      seat_id: SEAT,
      is_test: false,
      list_type: "Pharmacy",
      status: "active",
      pharmacy_pin_lat: null,
      imported_from_ireports360_at: null,
      ...extra,
    });
    const standIn: StandIn = {
      tables: {
        phoenix_crm_customers: [
          pharmacy("p-1", "Given a code"),
          pharmacy("p-2", "Linked to Pharma Overseas"),
          pharmacy("p-3", "Linked to Ibn Sina stores"),
          pharmacy("p-4", "Link switched off"),
          pharmacy("p-5", "Linked to another distributor"),
          pharmacy("p-6", "Pinned only", { pharmacy_pin_lat: 30.05 }),
          pharmacy("p-7", "In the Archive", { status: "dropped", pharmacy_pin_lat: 30.06 }),
          pharmacy("p-8", "Copied from the old system", { imported_from_ireports360_at: "2026-11-01T00:00:00.000Z" }),
          pharmacy("p-9", "Another territory's", { seat_id: "seat-giza-2" }),
          pharmacy("p-10", "A test pharmacy", { is_test: true }),
          pharmacy("d-1", "A doctor", { list_type: "AM" }),
        ],
        phoenix_crm_pharmacy_codes: [
          { id: 1, crm_customer_id: "p-1", distributor: "ibn_sina", code: "204", code_key: "204" },
          { id: 2, crm_customer_id: "p-9", distributor: "ibn_sina", code: "999", code_key: "999" },
          // The pharmacy linked to Pharma Overseas was also given its Ibn Sina code: it holds both.
          { id: 3, crm_customer_id: "p-2", distributor: "ibn_sina", code: "77", code_key: "77" },
        ],
        phoenix_crm_pharmacy_distributor_links: [
          { id: 1, crm_customer_id: "p-2", distributor_code: "PS", active: true },
          { id: 2, crm_customer_id: "p-3", distributor_code: "IS-S", active: true },
          { id: 3, crm_customer_id: "p-4", distributor_code: "IS", active: false },
          { id: 4, crm_customer_id: "p-5", distributor_code: "UCP", active: true },
        ],
      },
    };
    await withPostgrestStandIn(standIn, async () => {
      const read = await loadPharmaciesOnFile(SEAT, false);
      assert.deepEqual(
        read.map((row) => [row.customerId, row.hasCode, row.hasPin, row.codesOnFile]),
        [
          ["p-1", true, false, ["ibn_sina"]],
          ["p-2", true, false, ["pharma_overseas", "ibn_sina"]],
          ["p-3", true, false, ["ibn_sina"]],
          ["p-4", false, false, []],
          ["p-5", false, false, []],
          ["p-6", false, true, []],
          ["p-7", false, true, []],
        ],
        "a code he gave or an ACTIVE Pharma Overseas / Ibn Sina link is a code on file; another distributor's link and a switched-off one are not",
      );
      assert.equal(read.find((row) => row.customerId === "p-7")?.status, "dropped", "the Archive is read too, as the same shop");
      assert.deepEqual(await loadPharmaciesOnFile("seat-with-none", false), [], "a territory with no pharmacies reads nothing, and asks the two code tables nothing");
    });
  }

  // ── 7. Filing: after the save, by its own function ────────────────────────────────────────────
  {
    const filed: Array<Record<string, unknown>> = [];
    const standIn: StandIn = {
      tables: {
        phoenix_crm_customers: [
          { id: "p-new", name: "Brand New", seat_id: SEAT, is_test: false, list_type: "Pharmacy", status: "pending", pharmacy_pin_lat: null, imported_from_ireports360_at: null },
        ],
      },
      rpc: {
        phoenix_crm_file_pharmacy_details: (args) => {
          filed.push(args.p as Record<string, unknown>);
          return { customer_id: (args.p as Row).customer_id, codes_added: 1, pinned: true };
        },
      },
    };
    const seen = await withPostgrestStandIn(standIn, async () => {
      const codes = parsePharmacyCodes({ pharmaOverseas: "0001513103" });
      assert.ok(codes.ok);
      const base = { seatId: SEAT, actorHrId: "CN-0001", isTest: false, customerId: "p-new", source: "visit" as const, visitId: "v-1" };

      assert.deepEqual(await filePharmacyDetails({ ...base, codes: [], pin: null }), { codesAdded: 0, pinned: false }, "nothing to file is no call at all");
      assert.equal(filed.length, 0);

      assert.deepEqual(await filePharmacyDetails({ ...base, codes: codes.ok ? codes.value : [], pin: { lat: 30.05, lon: 31.2 } }), { codesAdded: 1, pinned: true });
      assert.deepEqual(filed[0], {
        seat_id: SEAT,
        actor_hr_id: "CN-0001",
        is_test: false,
        customer_id: "p-new",
        source: "visit",
        visit_id: "v-1",
        codes: [{ distributor: "pharma_overseas", code: "0001513103", code_key: "1513103" }],
        pin: { lat: 30.05, lon: 31.2 },
      });

      await filePharmacyDetails({ ...base, source: "add_pharmacy", visitId: undefined, codes: codes.ok ? codes.value : [], pin: null });
      assert.equal("pin" in filed[1], false, "no captured location sends no pin key, so the function touches no location");
      assert.equal(filed[1].visit_id, null);

      // Which row holds them: the one on his list, else the one the save just added, else — a save sent
      // twice answers with none — the list read again.
      const listed = [onFile({ customerId: "p-old", name: "El Shifa" })];
      assert.equal(await pharmacyHoldingDetails({ seatId: SEAT, isTest: false, name: "El Shifa", listed, linkedPharmacies: [] }), "p-old");
      assert.equal(
        await pharmacyHoldingDetails({ seatId: SEAT, isTest: false, name: "Brand New", listed, linkedPharmacies: [{ name: "Brand New", customer_id: "p-added" }] }),
        "p-added",
        "a pharmacy the save added is the one it answered with",
      );
      assert.equal(
        await pharmacyHoldingDetails({ seatId: SEAT, isTest: false, name: "Brand New", listed, linkedPharmacies: [] }),
        "p-new",
        "a save sent twice answers with no pharmacy, so the list is read again and the name now matches",
      );
      assert.equal(await pharmacyHoldingDetails({ seatId: SEAT, isTest: false, name: "Nowhere Yet", listed, linkedPharmacies: null }), null, "and nothing is filed on a guess");
    });
    assert.equal(rpcCalls(seen, "phoenix_crm_file_pharmacy_details").length, 2, "two filings, and the empty one never reached the database");
    assert.equal(seen.filter((seenEntry) => seenEntry.kind === "write").length, 0, "the app writes these only through the function");
  }

  // ── 8. The database's own rule ────────────────────────────────────────────────────────────────
  {
    const sql = raw(MIGRATION);
    const body = sql.slice(sql.indexOf("begin;"));
    assert.ok(body.includes("create table if not exists public.phoenix_crm_pharmacy_codes ("), "the code has a home of its own");
    assert.ok(body.includes("check (distributor in ('pharma_overseas', 'ibn_sina'))"), "two distributors, as he named them");
    assert.ok(body.includes("unique (crm_customer_id, distributor, code_key)"), "one row per pharmacy, distributor and code");
    assert.ok(body.includes("alter table public.phoenix_crm_pharmacy_codes enable row level security;"));
    assert.ok(body.includes("revoke all on table public.phoenix_crm_pharmacy_codes from public, anon, authenticated;"), "never readable with the browser's key");
    assert.ok(body.includes("revoke execute on function public.phoenix_crm_file_pharmacy_details(jsonb) from public, anon, authenticated;"));
    assert.ok(body.includes("grant execute on function public.phoenix_crm_file_pharmacy_details(jsonb) to service_role;"));
    assert.ok(body.includes("on conflict (crm_customer_id, distributor, code_key) do nothing"), "a code already on the pharmacy is left as it stands");
    assert.ok(
      body.includes("if v_pin is not null and v_pharmacy.pharmacy_pin_lat is null then") && body.includes("and c.pharmacy_pin_lat is null;"),
      "a location already saved is never moved by a reading taken while a doctor's visit was being logged",
    );
    assert.ok(body.includes("and c.seat_id = v_seat") && body.includes("and c.list_type = 'Pharmacy'"), "only a pharmacy of THIS territory");
    assert.doesNotMatch(body, /create or replace function public\.phoenix_crm_(save_visit|add_pharmacy|edit_visit_detail)\(/, "the visit's own functions are not touched for this");
  }

  // ── 9. The wiring: refused before the write, filed after it, one rule on the screen and the server ──
  {
    const visits = source("src/lib/phoenix-crm/server/visits.ts");
    const save = visits.slice(visits.indexOf("export async function saveVisit("));
    const refusal = save.search(/pharmacyDetailsProblem\(pharmacyEntry, pharmaciesOnFile\);\s*if \(pharmacyProblem\) throw validationError\(pharmacyProblem\);/);
    const write = save.indexOf('callPhoenixCrm<Row>("phoenix_crm_save_visit"');
    const filing = save.indexOf('source: "visit",');
    assert.ok(refusal > 0 && write > refusal, "saveVisit refuses a half-entered pharmacy before the visit is written");
    assert.ok(filing > write, "and files the code and the location after it, so a visit is never lost to a code");
    assert.ok(save.includes("const pharmacyDetails = pharmacyDetailsSent(body);"), "asked only of a screen that has the boxes");

    const detail = source("src/lib/phoenix-crm/server/visit-detail-edit.ts");
    const saveDetail = detail.slice(detail.indexOf("export async function saveVisitDetail("));
    assert.ok(
      saveDetail.indexOf("if (pharmacyProblem) throw validationError(pharmacyProblem);") > 0 &&
        saveDetail.indexOf("if (pharmacyProblem) throw validationError(pharmacyProblem);") < saveDetail.indexOf('"phoenix_crm_edit_visit_detail"'),
      "the write-up refuses before it writes too",
    );
    // 🔴 Asked when a name is ADDED — and when a stock answer is added to a visit that names NO pharmacy,
    // because that answer is the pharmacy's data and would otherwise belong to nobody. A visit that already
    // names one is never held up: `stockAdded` is 0 there, whatever he changes.
    assert.ok(
      saveDetail.includes("const pharmacyDetails = entry.pharmacyName || stockAdded > 0 ? pharmacyDetailsSent(body) : null;"),
      "only when a name or an unnamed visit's stock answer is ADDED there",
    );
    assert.ok(
      saveDetail.includes("const stockAdded = pharmacy.addable ? addedStockAnswers(storedAvailability, editedAvailability) : 0;"),
      "a visit that already names a pharmacy (or is the pharmacy's own) counts none",
    );
    assert.ok(saveDetail.includes("stockAnswers: stockAdded,"), "and the rule is handed the real count, never a fixed 0");

    const list = source("src/lib/phoenix-crm/server/list.ts");
    const add = list.slice(list.indexOf("export async function addPharmacy("), list.indexOf("export async function setPharmacyDetails("));
    assert.ok(
      add.search(/addedPharmacyDetailsProblem\([^;]*;\s*if \(problem\) throw validationError\(problem\);/) > 0 &&
        add.search(/addedPharmacyDetailsProblem\([^;]*;\s*if \(problem\) throw validationError\(problem\);/) < add.indexOf('"phoenix_crm_add_pharmacy"'),
      "Add a pharmacy refuses before it adds",
    );
    assert.ok(add.includes("parsePharmacyPin(body.pin, { required: details !== null })"), "its location is needed exactly when the screen has the boxes");
    const setDetails = list.slice(list.indexOf("export async function setPharmacyDetails("));
    assert.equal(setDetails.slice(0, setDetails.indexOf("\n}\n")).includes("pharmacyDetailsSent("), false, "the pharmacy's own details screen is unchanged: both stay optional there");

    // The form: the bar and the save are the ONE function, and every key travels.
    const form = source("src/components/phoenix-crm/visit-log-form.tsx");
    assert.ok(form.includes("const pharmacyProblem = atPharmacy ? null : pharmacyDetailsProblem(pharmacyEntry, pharmaciesOnFile);"), "the form's check is the save's own");
    assert.ok(form.includes("if (pharmacyProblem) return { ok: false, problem: pharmacyProblem };"), "and Log visit is refused with the same sentence");
    assert.match(form, /pharmacyDetails: atPharmacy\s*\? null/, "a pharmacy's own visit sends null — there is no other pharmacy to name");
    assert.ok(form.includes('title="5 · Pharmacy you took feedback from"'), "the step keeps its number and its title");
    assert.ok(form.includes('stepMark(!pharmacyAsked ? "optional" : pharmacyDone ? "done" : "required")'), "Optional until he enters something about one");
    // The two code boxes and the button are ONE component on all three screens.
    const fields = source("src/components/phoenix-crm/pharmacy-code-location.tsx");
    assert.ok(form.includes("<PharmacyCodeAndLocation"), "step 5 asks through the shared boxes");
    assert.ok(fields.includes('where="pharmacy"'), "the button is the pharmacy's Capture location");
    assert.ok(
      fields.includes("const ask = pharmacyCodeAsk({ needsCode, openCodes });") && fields.includes("show={ask.boxes}") && fields.includes("{needsPin ? ("),
      "each is drawn only while it can still be given",
    );
    assert.ok(fields.includes("{ask.saved}") && fields.includes("Its location is already saved."), "and what is on file reads one quiet line instead");
    assert.ok(fields.includes("hint = PHARMACY_CODE_HINT,"), "the two boxes say either, or both, wherever they stand");
    assert.ok(
      form.includes("const pharmacyCodesShown = pharmacyCodesOnScreen(pharmacyCodes, pharmacyNeeds.openCodes);") &&
        form.includes("pharmacyCodesPayload(pharmacyCodesShown)") &&
        form.includes("openCodes={pharmacyNeeds.openCodes}"),
      "step 5 reads and sends exactly the boxes on the screen",
    );
    assert.ok(form.includes("Remove the pharmacy from this visit"), "and one press is the way back out of an optional step");
    const jump = /const openStep = ([\s\S]*?);\n/.exec(form)?.[1]?.replace(/\s+/g, " ") ?? "";
    assert.ok(jump.includes("!commentDone ? STEP_COMMENT : !pharmacyDone ? STEP_PHARMACY :"), "the bar reaches the pharmacy after the comment");
    assert.ok(form.includes('if (step === STEP_PHARMACY) openExtra("pharmacy");'), "and opens the folded step before scrolling to it");

    const panel = source("src/components/phoenix-crm/visit-detail-panel.tsx");
    assert.ok(panel.includes("pharmacyDetailsProblem(pharmacyEntry, form.pharmaciesOnFile ?? [])"), "the write-up runs the same check");
    assert.ok(
      panel.includes("stockAnswers: form.pharmacyAddable ? addedStockAnswers(form.availability, availability) : 0,"),
      "with the save's own count of the stock answers he added",
    );
    assert.ok(panel.includes("if (next[product] === answer) delete next[product];"), "and a second tap takes a stock answer back, as on Add visit");
    assert.ok(panel.includes("pharmacyDetails: {"), "and sends the key");
    assert.ok(panel.includes("<PharmacyCodeAndLocation"), "through the same boxes");
    assert.ok(
      panel.includes("pharmacyCodesOnScreen(pharmacyCodes, namingPharmacy ? pharmacyNeeds.openCodes : [])") &&
        panel.includes("...pharmacyCodesPayload(pharmacyCodesShown),") &&
        panel.includes("openCodes={pharmacyNeeds.openCodes}"),
      "and it too reads and sends exactly the boxes on the screen",
    );
    assert.equal(panel.includes("can name several"), false, "one pharmacy per box once its details are asked");

    const addScreen = source("src/components/phoenix-crm/add-pharmacy.tsx");
    assert.ok(addScreen.includes("addedPharmacyNameProblem(name) ??"), "Add a pharmacy checks the name first");
    assert.ok(addScreen.includes("addedPharmacyDetailsProblem("), "then its code and its location");
    assert.ok(addScreen.includes("pharmacyDetails: pharmacyCodesPayload(codes),"), "and sends the key");
    assert.ok(addScreen.includes("<PharmacyCodeBoxes"), "through the same two boxes");

    // 🔴 Golden rule #1 on the three rep screens: nothing answers "that code is wrong".
    for (const [path, code] of [
      ["visit-detail-panel.tsx", panel],
      ["add-pharmacy.tsx", addScreen],
      ["pharmacy-code-location.tsx", fields],
    ] as Array<[string, string]>) {
      for (const word of JUDGING_WORDS) assert.doesNotMatch(code, word, `${path} must not carry ${word} to the rep (golden rule #1)`);
    }
    const step5 = form.slice(form.indexOf('title="5 · Pharmacy you took feedback from"'), form.indexOf('title="6 · What you left"'));
    for (const word of JUDGING_WORDS) assert.doesNotMatch(step5, word, `step 5 must not carry ${word} to the rep (golden rule #1)`);
  }
}
