import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { cellText, keepEntries, MOST_DIRECTORY_ROWS, openDirectories, readDirectory, type DirectorySource } from "../src/lib/pharmacy-register/directories.ts";
import { googleSays, googleWords } from "../src/lib/pharmacy-register/google-places.ts";
import { isLocationCodeHeading, locationCodesOf, readLocationCode } from "../src/lib/pharmacy-register/location-code.ts";
import model from "../src/lib/pharmacy-register/pair-checker-model.json";
import { CHECKER_SAYS_NOT_PROVEN_TO, CHECKER_SAYS_ONE_FROM, checkerSays, checkPair, pairFeatures, readTrees, type CheckerPair, type CheckerSide } from "../src/lib/pharmacy-register/pair-checker.ts";
import { pairsToCheck, witnessesOf, wordsToAsk } from "../src/lib/pharmacy-register/pair-witnesses.ts";
import { groupPharmacies, NOTHING_RECORDED, type RecordedTies } from "../src/lib/pharmacy-register/pharmacy-groups.ts";
import { planRegister } from "../src/lib/pharmacy-register/register-plan.ts";
import { keepLocationCodes } from "../src/lib/pharmacy-register/server/location-code-store.ts";
import { askGoogleForAddresses, refreshDirectories, saveDirectory } from "../src/lib/pharmacy-register/server/witness-sources.ts";
import { buildSheetWorld, named, shopKey, type SheetRow } from "../src/lib/pharmacy-register/sheet-shops.ts";
import { sheetWords } from "../src/lib/pharmacy-register/sheet-text.ts";
import { stripComments, stripSqlComments } from "./support/comment-strip.ts";
import { outboundCalls, rpcCalls, withPostgrestStandIn, writesTo, writtenRow } from "./support/postgrest-stand-in.ts";

// What speaks about the pairs that wait in Pharmacy Master (owner, 26 Dec 2026: "BUILD ALL 9"). Every name and address here
// is made up.

// ── The checker ──────────────────────────────────────────────────────────────────────────────

const side = (name: string, address: string, at: Partial<CheckerSide> = {}): CheckerSide => ({ name, address, otherAddresses: [], brickId: "T1", tied: 0, ...at });
const pair = (left: CheckerSide, right: CheckerSide, at: Partial<CheckerPair> = {}): CheckerPair => ({ likelihood: 0.9, reason: "same name, address partly agrees", bricksElsewhere: 0, left, right, rivals: [], google: null, ...at });

function theCheckerSortsPairs() {
  const alike = pair(side("كامل الشماع", "17 ش البستان بجوار مسجد النور"), side("ص/ كامل الشماع", "17 شارع البستان امام مسجد النور"), { likelihood: 0.98, google: "same" });
  const unlike = pair(side("الريان", "3 ش المحطة"), side("الريان - القرية", "كفر الورشة خلف المعهد"), {
    likelihood: 0.62, reason: "one-word and full name, addresses differ", bricksElsewhere: 40, google: "apart", rivals: [{ name: "الريان", address: "كفر الورشة خلف المعهد" }],
  });
  assert.ok(checkPair(alike) > 0.8, `one shop written twice: ${checkPair(alike)}`);
  assert.ok(checkPair(unlike) < 0.2, `a common name at two addresses: ${checkPair(unlike)}`);

  const [first, second] = [{ otherAddresses: ["ب", "ا", "ج"] }, { otherAddresses: ["ج", "ب", "ا"] }].map((others) => pairFeatures(pair(side("كامل", "", others), side("كامل", "17 ش البستان"))));
  assert.deepEqual(first, second, "the order a pharmacy's codes are read in changes nothing");

  // The trees were taught on these features in this order: one more, or one less, needs them taught again.
  const asked = pairFeatures(alike).length;
  assert.equal(model.features, asked, "teach the trees again: scripts/pharmacy-register/train-pair-checker.py");
  for (const tree of model.trees as number[][][]) for (const node of tree) assert.ok(node[0] === -1 ? node.length === 2 : node[0] < asked && node[2] < tree.length && node[3] < tree.length);
  assert.equal(readTrees({ start: 0, trees: [[[0, 5, 1, 2], [-1, 2], [-1, -2]]] }, [5]).toFixed(3), "0.881", "at its limit a tree goes the way of under it");

  assert.deepEqual([CHECKER_SAYS_ONE_FROM, 0.5, CHECKER_SAYS_NOT_PROVEN_TO].map(checkerSays), ["one", "unclear", "not_proven"]);
}

function whatGoogleSays() {
  assert.equal(googleWords(side("كامل", " 17  ش البستان "), "المثال"), "17 ش البستان المثال");
  assert.equal(googleWords(side("كامل", "", { otherAddresses: ["", "5 ش المحطة"] }), "المثال"), "5 ش المحطة المثال", "the address of a code already tied to it, when its own list writes none");
  assert.equal(googleWords(side("كامل", ""), "المثال"), "", "a side without an address is not asked by its name");
  assert.deepEqual([googleSays(["a", "b"], ["a", "c"]), googleSays(["a", "b"], ["b"]), googleSays(["a"], ["b"]), googleSays([], ["a"]), googleSays(undefined, ["a"])], ["same", "near", "apart", null, null]);
}

// ── The public lists ─────────────────────────────────────────────────────────────────────────

const table = (...rows: string[][]) => `<table>${rows.map((cells) => `<tr>${cells.map((cell) => `<td class="x">${cell}</td>`).join("")}</tr>`).join("")}</table>`;

function thePublicListsAreRead() {
  assert.equal(cellText("<b>&#1589;</b>&nbsp;&amp; <i>x</i>"), "ص & x");
  assert.deepEqual(readDirectory("help_at_care", [table(["Validation Pharmacy", "Helpat"], ["كامل الشماع", "17 ش البستان - المثال"])]), [{ name: "كامل الشماع", place: "", address: "17 ش البستان - المثال" }]);

  // HEADLINE: a list that writes phones among its places gives none of them away.
  const banque = `<h3>المثال</h3>${table(["مسلسل", "أسم الصيدلية", "المنطقة", "التليفون"], ["1", "صيدلية كامل الشماع", "القرية", "01000000000 ت.د 0400000000"])}<h3>البعيدة</h3>${table(["أسم الصيدلية", "المحافظة", "المنطقة"], ["صيدلية البقلى", "الشرق", "الورشة"])}`;
  assert.deepEqual(readDirectory("banque_misr", [banque]), [
    { name: "صيدلية كامل الشماع", place: "القرية - المثال", address: "" },
    { name: "صيدلية البقلى", place: "الورشة - الشرق - البعيدة", address: "" },
  ]);
  assert.deepEqual(readDirectory("medmisr", [table(["", "0100000000", "17 ش البستان", "الحي", "القرية", "المثال", "صيدليات", "صيدليات", "صيدلية الشماع"])]), [{ name: "صيدلية الشماع", place: "الحي - القرية - المثال", address: "17 ش البستان" }]);
  assert.deepEqual(readDirectory("inaya", [table(["مستشفى المثال", "5 ش المحطة", "1"], ["صيدلية الشماع", "17 ش البستان - المثال", "1"])]).map(({ name }) => name), ["صيدلية الشماع"]);
  assert.deepEqual(keepEntries([{ name: "ص", place: "المثال", address: "" }, { name: "الشماع", place: "", address: "" }, { name: "الشماع", place: "المثال", address: "ش 5 01000000000" }]), [{ name: "الشماع", place: "المثال", address: "ش 5" }], "a row that names no shop or no place says nothing");
}

function aRowIsLaidBesideAPair() {
  const shop = (name: string, address: string) => ({ shop: named(sheetWords(name)), address });
  const town = sheetWords("المثال");
  const list = (rows: Array<[string, string, string]>, source: DirectorySource = "medmisr") => openDirectories(rows.map(([name, place, address]) => ({ source, name, place, address })));
  const [left, right] = [shop("كامل الشماع", "17 شارع البستان بجوار مدرسة الترعة"), shop("كامل الشماع محمد", "")];

  const found = list([["صيدلية كامل الشماع", "", "شارع البستان مدرسة الترعة"], ["صيدلية كامل الشماع", "المثال", ""], ["صيدلية كامل الشماع", "البعيدة", "ش المعهد"], ["صيدلية نبيه البقلى", "المثال", ""]]).rowsFor(left, right, town);
  assert.deepEqual(found.map(({ place, address, like }) => [place, address, like]), [["", "شارع البستان مدرسة الترعة", ["left"]], ["المثال", "", []]], "its street or its town, never the name alone");
  assert.equal(list(Array.from({ length: 9 }, (_, at): [string, string, string] => ["كامل الشماع", `المثال ${at}`, ""])).rowsFor(left, right, town).length, MOST_DIRECTORY_ROWS);
}

// ── The location code ─────────────────────────────────────────────────────────────────────────

const [CODE, OTHER_CODE] = ["4006381333931", "5901234123457"];

async function theLocationCodeIsRead() {
  assert.equal(readLocationCode(` ${CODE} `), CODE);
  assert.deepEqual(["4006381333932", "400638133393", "0000000000000", "", null].map((text) => readLocationCode(text)), [null, null, null, null, null], "thirteen digits whose last is the right one");
  for (const heading of ["GLN", "Customer GLN", "gln_no", "Global Location Number", "كود الموقع", "رقم الموقع"]) assert.ok(isLocationCodeHeading(heading), heading);
  for (const heading of ["Location", "Allocation No.", "Invoice Number", "كود العميل", "GLNX"]) assert.equal(isLocationCodeHeading(heading), false, heading);

  const line = (distributorCode: string, clientCode: string, code: string) => ({ distributorCode, clientCode, rawRow: { "Customer GLN": code, Qty: OTHER_CODE } });
  assert.deepEqual(locationCodesOf([line("IS-S", "0700", CODE), line("IS", "700", CODE), line("PS", "9", CODE)]), [{ company: "IS", codeKey: "700", locationCode: CODE }, { company: "PS", codeKey: "9", locationCode: CODE }]);
  assert.deepEqual(locationCodesOf([line("IS", "700", CODE), line("IS", "701", CODE)]), [], "a number two of its customers share is the distributor's own");

  // HEADLINE: it never costs an import. A file without the code asks the database nothing, and a refusal is only noted.
  await withPostgrestStandIn({ tables: { pharmacy_register_location_codes: [] } }, async (seen) => {
    assert.equal(await keepLocationCodes([{ distributorCode: "IS", clientCode: "700", rawRow: { Qty: CODE } }]), 0);
    assert.equal(seen.length, 0);
    assert.equal(await keepLocationCodes([line("IS", "700", CODE)]), 1);
    assert.deepEqual({ ...writtenRow(writesTo(seen, "pharmacy_register_location_codes")[0]), last_seen_at: "" }, { company: "IS", code_key: "700", location_code: CODE, last_seen_at: "" });
  });
  await withPostgrestStandIn({ tables: { pharmacy_register_location_codes: [] }, failWrites: { pharmacy_register_location_codes: { status: 500, body: { message: "no" } } } }, async () => {
    assert.equal(await keepLocationCodes([line("IS", "700", CODE)]), 0);
  });
  for (const [path, saved] of [["src/lib/sales/normalizer/service.ts", "rows"], ["src/lib/sales/monthly-distributor-import.ts", "parsedRows"]]) {
    const source = stripComments(readFileSync(path, "utf8"));
    const [landed, kept] = [source.indexOf("await releaseImportTailRepair("), source.indexOf(`await keepLocationCodes(${saved})`)];
    assert.ok(landed > 0 && landed < kept, `${path}: kept once the sales are in`);
  }
}

const BRICKS = new Map([["T1", sheetWords("المثال")]]);
const row = (distributorCode: string, customerCode: string, name: string, address: string | null): SheetRow => ({ distributorCode, customerCode, name, address, brickId: "T1", areaCode: "TA", regionCode: "TR" });

async function theLocationCodeTiesAndParts() {
  const world = await buildSheetWorld([row("IS", "700", "كامل الشماع", "17 ش البستان"), row("PS", "9", "كامل الشماع", "خلف المعهد"), row("RM", "4", "كامل الشماع", "17 ش البستان")], BRICKS);
  const run = async (known: Partial<RecordedTies>) => {
    const { groups } = await groupPharmacies(world, BRICKS, { ...NOTHING_RECORDED, ...known });
    return groups.map(({ shops }) => shops.map((shop) => shopKey(shop.company, shop.codeKey)).sort().join()).sort();
  };
  const codes = (held: Record<string, string>): Partial<RecordedTies> => {
    const of = (shop: { company: string; codeKey: string }) => held[`${shop.company}|${shop.codeKey}`] ?? null;
    return { locationCodeOf: of, recorded: (left, right) => (of(left) && of(left) === of(right) ? "authority" : null) };
  };
  assert.deepEqual(await run({}), ["IS|700,RM|4", "PS|9"], "by their names and addresses alone");
  assert.deepEqual(await run(codes({ "IS|700": CODE, "PS|9": CODE })), ["IS|700,PS|9,RM|4"], "one location code is one place");
  assert.deepEqual(await run(codes({ "IS|700": CODE, "RM|4": OTHER_CODE })), ["IS|700", "PS|9", "RM|4"], "two location codes are two, whatever the names and addresses say");
}

// ── A run ──────────────────────────────────────────────────────────────────────────────────

async function theSidesKeepOneOrder() {
  // HEADLINE: "its address is like the one of Ibn Sina" is said of a side, so the evidence and the saved card hold the two in one order.
  for (const rows of [[row("PS", "9", "كامل الشماع محمد", "امام المدرسة"), row("IS", "700", "كامل الشماع", "17 ش البستان")], [row("IS", "700", "كامل الشماع", "17 ش البستان"), row("PS", "9", "كامل الشماع محمد", "امام المدرسة")]]) {
    const world = await buildSheetWorld(rows, BRICKS);
    const grouped = await groupPharmacies(world, BRICKS, NOTHING_RECORDED);
    assert.deepEqual(grouped.questions.map(({ left, right }) => [left.company, right.company]), [["IS", "PS"]]);
    const [asked] = planRegister(grouped, BRICKS).questions;
    assert.deepEqual([asked.pairKey, asked.left.company, asked.right.company], ["IS|700~PS|9", "IS", "PS"]);
  }
}

async function eachPairCarriesItsEvidence() {
  const world = await buildSheetWorld([row("IS", "700", "كامل الشماع", "17 ش البستان"), row("PS", "9", "كامل الشماع محمد", "امام المدرسة"), row("PS", "10", "كامل الشماع", "كفر الورشة")], BRICKS);
  const [left, right, rival] = ["IS|700", "PS|9", "PS|10"].map((key) => world.byKey.get(key)!);
  const question = { left, right, likelihood: 0.912345, reason: "full and short name, addresses differ" };
  const pairs = await pairsToCheck([question], [{ shops: [left], ties: [] }, { shops: [right], ties: [] }, { shops: [rival], ties: [] }], world);
  assert.deepEqual(pairs[0].rivals, [{ name: "كامل الشماع", address: "كفر الورشة" }], "another shop of the name at either distributor");
  assert.deepEqual([pairs[0].likelihood, pairs[0].left.tied, pairs[0].left.address], [0.9123, 0, "17 ش البستان"]);

  const brickNames = new Map([["T1", "المثال"]]);
  const [leftWords, rightWords] = wordsToAsk(pairs[0], brickNames);
  const held = { places: new Map([[leftWords, ["a"]], [rightWords, ["a"]]]), entries: [{ source: "eds" as const, name: "صيدلية كامل الشماع", place: "المثال", address: "" }], brickNames, brickWords: BRICKS };
  const [said] = await witnessesOf([question], pairs, held);
  assert.deepEqual([said.google, said.directories.map(({ source }) => source), said.says], ["same", ["eds"], checkerSays(said.mark)]);
  const [alone] = await witnessesOf([question], pairs, { ...held, places: new Map(), entries: [] });
  assert.deepEqual([alone.google, alone.directories], [null, []]);
  assert.notEqual(alone.mark, said.mark, "the mark weighs what Google says");
}

async function theOutsideSourcesNeverSpoilWhatIsHeld() {
  // HEADLINE: a page that was cut, or changed its shape, keeps the rows read before.
  const directories = () => ["help_at_care", "banque_misr", "medmisr", "inaya", "eds", "commerce_syndicate"].map((source) => ({ source, entry_count: 100, read_at: null, tried_at: null, problem: null }));
  await withPostgrestStandIn({ tables: { pharmacy_register_directories: directories() }, rpc: { phx_pharmacy_register_directory_save: () => 60 } }, async (seen) => {
    await assert.rejects(() => saveDirectory("medmisr", [{ name: "الشماع", place: "المثال", address: "" }], 100), /1 pharmacies were read where 100 are held/);
    await assert.rejects(() => saveDirectory("medmisr", [], 0), /0 pharmacies/);
    assert.equal(rpcCalls(seen, "phx_pharmacy_register_directory_save").length, 0);

    assert.equal(await refreshDirectories(), 0, "no page answered");
    assert.equal(rpcCalls(seen, "phx_pharmacy_register_directory_save").length, 0);
    assert.equal(writesTo(seen, "pharmacy_register_directories").length, 4, "each of the four says why, and the two PDF guides are not asked for");
  });
  const now = Date.parse("2026-12-26T01:17:00Z");
  await withPostgrestStandIn({ tables: { pharmacy_register_directories: directories().map((held) => ({ ...held, read_at: "2026-12-01T01:17:00Z" })) } }, async (seen) => {
    assert.equal(await refreshDirectories(now), 0);
    assert.equal(outboundCalls(seen).length, 0, "a list is read once a month");
  });

  await withPostgrestStandIn({ tables: { pharmacy_register_address_places: [] } }, async (seen) => {
    const places = new Map([["held", ["a"]]]);
    assert.deepEqual(await askGoogleForAddresses(["held", "", "new", "new", "later"], places, 1), { asked: 0, waiting: 2 }, "a refusal is no answer, and is asked again another night");
    assert.deepEqual([[...places.keys()], writesTo(seen, "pharmacy_register_address_places").length], [["held"], 0]);
  });
}

function theLocks() {
  const read = (path: string) => stripComments(readFileSync(path, "utf8"));
  // 🔴 None of it ties two codes: the run hands the evidence to the question's own writer, and that writer touches no code.
  const sql = stripSqlComments(readFileSync("supabase/migrations/20261226155551_pharmacy_register_witnesses.sql", "utf8"));
  assert.equal(/\bdelete from\b|\btruncate\b|\bdrop table\b/i.test(sql), false);
  assert.equal(/pharmacy_register_codes|update public\.pharmacy_register\b|into public\.pharmacy_register\b/.test(sql), false, "no pharmacy and no code is written");
  for (const name of ["ask(uuid, jsonb, boolean)", "directory_save(text, jsonb)"]) assert.ok(sql.includes(`revoke execute on function public.phx_pharmacy_register_${name} from public, anon, authenticated;`), name);
  for (const path of ["src/lib/pharmacy-register/server/witness-sources.ts", "src/lib/pharmacy-register/pair-witnesses.ts"]) assert.equal(/register_answer|register_save"|register_separate/.test(read(path)), false, path);

  // The free search is the one that asks for ids and nothing else.
  const google = read("src/lib/google-maps/server.ts");
  const asked = google.slice(google.indexOf("function googleAddressIds("), google.indexOf("function googlePharmacySuggestions("));
  assert.match(asked, /"X-Goog-FieldMask": "places\.id" \}/);
  // The screen sends the browser no trees and no reader of public pages.
  for (const path of ["questions", "evidence", "filters"]) assert.equal(/import \{[^}]*\} from "@\/lib\/pharmacy-register\/(pair-checker|directories|pair-witnesses)"/.test(read(`src/components/pharmacy-master/pharmacy-register-${path}.tsx`)), false, path);
}

export async function runPharmacyRegisterWitnessTests() {
  theCheckerSortsPairs();
  whatGoogleSays();
  thePublicListsAreRead();
  aRowIsLaidBesideAPair();
  await theLocationCodeIsRead();
  await theLocationCodeTiesAndParts();
  await theSidesKeepOneOrder();
  await eachPairCarriesItsEvidence();
  await theOutsideSourcesNeverSpoilWhatIsHeld();
  theLocks();
}
