import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { bricksFromSamePharmacy, distributorsToRead, isPharmacyName, type KnownPharmacy, type SamePharmacyQuestion } from "@/lib/sales/normalizer/same-pharmacy-brick";

/**
 * Sales Upload on a blocked file suggests the brick the same pharmacy already has at another distributor
 * (owner, 2026-12-24: "Build that"). Measured on his own rulings, a name alone at another company was in
 * the wrong area one time in four, so these cases hold the line on what may speak. Names are made up.
 */
export function runSamePharmacyBrickTests() {
  const known = (rows: [distributor: string, code: string, name: string, address: string, brick: string][]): KnownPharmacy[] =>
    rows.map(([distributorCode, customerCode, customerName, address, brickId]) => ({ address, brickId, customerCode, customerName, distributorCode }));
  const bricks = new Map([["B1", { areaName: "Minia 2", brickName: "المنيا" }], ["B2", { areaName: "Alex West", brickName: "العجمى" }]]);
  const distributorNames = new Map([["EG", "EGD"], ["EG-HOS", "EGD Hospital"], ["IS-S", "Ibn Sina-Sato"], ["PS", "Overseas"]]);
  const ask = (distributorCode: string, question: SamePharmacyQuestion, rows: KnownPharmacy[]) =>
    bricksFromSamePharmacy([question], { bricks, distributorCode, distributorNames, known: rows })[0] ?? null;

  // A pharmacy the sheet names in its territory column (EGD Branch): the company's own other lists only.
  const named: SamePharmacyQuestion = { raw: "صيدلية تجربة النور", type: "territory" };
  const atEgd = ask("EG-BR", named, known([["EG", "7", "صيدليه تجربه النور", "", "B1"], ["EG-HOS", "9", "تجربة النور", "", "B1"]]));
  assert.equal(atEgd?.code, "B1");
  assert.equal(atEgd?.reason, "In المنيا (Minia 2) at EGD and EGD Hospital: same name.", "it says where the brick came from, by name");
  assert.equal(ask("EG-BR", named, known([["PS", "7", "صيدلية تجربة النور", "", "B1"]])), null, "🔴 a name alone at another company is never shown");
  assert.equal(ask("EG-BR", named, known([["EG", "7", named.raw, "", "B1"], ["EG", "8", named.raw, "", "B2"]])), null, "🔴 one name on two bricks settles nothing");
  assert.equal(ask("EG-BR", named, known([["EG-BR", "7", named.raw, "", "B1"]])), null, "its own list is not another distributor");
  assert.equal(ask("EG-BR", named, known([["EG", "7", named.raw, "", "B-MOVED"]])), null, "🔴 a brick that is not live is never an answer");
  assert.equal(ask("EG-BR", { raw: "صيدلية النور", type: "territory" }, known([["EG", "7", "صيدلية النور", "", "B1"]])), null, "one word is as often a place");
  assert.equal(ask("EG-BR", { raw: "مركز تجربة النور", type: "territory" }, known([["EG", "7", "مركز تجربة النور", "", "B1"]])), null, "a district is not a pharmacy");
  assert.ok(isPharmacyName("صيدلية جامعة") && !isPharmacyName("فرع رمسيس"));

  const all = ["EG", "EG-BR", "EG-HOS", "IS", "PS"];
  assert.deepEqual(distributorsToRead([named], "EG-BR", all), ["EG", "EG-HOS"], "a named pharmacy reads the company's other lists, not every customer");
  assert.deepEqual(distributorsToRead([{ raw: "طلخا", type: "territory" }], "EG-BR", all), [], "a district asks nothing");
  assert.equal(distributorsToRead([named, { raw: "1", type: "customer" }], "EG-BR", all), null, "a customer may be at any company");

  // A customer: the same code and name in the company's sister list, or the same name and address anywhere.
  const customer: SamePharmacyQuestion = { raw: "0001500", rawAddress: "12 شارع التجربة برج السلام", rawName: "صيدلية د تجربة أمل", type: "customer" };
  const sister = ask("IS", customer, known([["IS-S", "0001500", "تجربه امل", "", "B2"], ["IS-S", "77", "تجربة امل", "", "B1"]]));
  assert.equal(sister?.code, "B2", "the code picks between two pharmacies of one name");
  assert.match(sister?.reason ?? "", /at Ibn Sina-Sato: same customer code and name\.$/);
  assert.equal(ask("IS", customer, known([["IS-S", "0001500", "صيدلية اخرى تماما", "", "B2"]])), null, "🔴 one code under two names is two pharmacies");
  assert.equal(ask("IS", customer, known([["IS-S", "1500", "تجربة امل", "", "B2"]])), null, "🔴 a leading zero is part of the code");
  assert.equal(ask("IS", customer, known([["IS-S", "77", "تجربة امل", "", "B2"]])), null, "🔴 a name alone inside Ibn Sina was right one time in seven");
  assert.equal(ask("IS", customer, known([["PS", "3", "تجربة امل", "12 شارع التجربة برج السلام", "B2"]]))?.reason, "In العجمى (Alex West) at Overseas: same name and address.");
  assert.equal(ask("IS", customer, known([["PS", "3", "تجربة امل", "9 شارع اخر الدقى", "B2"]])), null, "🔴 the same name at another address is another pharmacy");
  assert.equal(ask("IS", { ...customer, rawAddress: "" }, known([["PS", "3", "تجربة امل", "", "B2"]])), null, "two blank addresses do not agree");
  assert.equal(ask("IS", customer, known([["QM", "3", "تجربة امل", "12 شارع التجربة برج السلام", "B2"]])), null, "🔴 El Qema is never named, so it never explains a suggestion");

  // The screen: it fills an empty box and never ticks it, and the AI is not asked over it.
  const screen = readFileSync("src/components/sales/sales-upload-workspace.tsx", "utf8").replace(/\r\n/g, "\n");
  const wiring = screen.slice(screen.indexOf("const elsewhere = useSamePharmacyBricks("), screen.indexOf("const elsewhereByKey"));
  assert.match(wiring, /if \(!next\[mapKey\(a\.type, a\.raw\)\]\) next\[mapKey\(a\.type, a\.raw\)\] = a\.code;/, "a brick already chosen stays");
  assert.doesNotMatch(wiring, /setConfirmed|setCode/, "🔴 the suggestion is never ticked for him");
  assert.match(screen, /\(group\?\.items \?\? \[\]\)\.filter\(\(u\) => !elsewhereByKey\.has\(mapKey\(type, u\.raw\)\)\)/, "the AI does not guess over it");

  const route = readFileSync("app/api/sales/monthly-import/ai-suggest/route.ts", "utf8");
  const branch = route.slice(route.indexOf('if (body.kind === "pharmacy")'), route.indexOf("const kind = body.kind"));
  assert.ok(branch.length > 0, "the route answers the pharmacy question before the AI ones");
  assert.ok(route.indexOf('assertPermission(access, "sales", "import")') < route.indexOf('if (body.kind === "pharmacy")'), "🔴 only someone who may import sales can ask");
  assert.match(branch, /!movedBricks\.has\(b\.brickId\)/);
  assert.match(branch, /teachesFreeSteps\(row\)/, "a weak guess saved unreviewed is not evidence");
  assert.doesNotMatch(branch, /aiSuggest|hasAiKey/, "it needs no AI");
}
