import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";

import {
  TYPED_CRM_DOCTOR_PREFIX,
  typedCrmDoctorOffer,
} from "../src/lib/marketing-requests/crm-doctor-pick.ts";
import { optionWords } from "../src/components/ui/option-words.ts";
import { filterOptionsByTypedText, isSameTypedText, searchKey } from "../src/lib/text/option-search.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * TYPING A NAME INTO A DROPDOWN FINDS THE PERSON, HOWEVER HE WAS SPELLED WHEN HE WAS STORED.
 *
 * Measured on production on 15 Dec 2026, on Customer Validation: the doctor أشرف إدهام is stored with
 * three spaces between his names. Typed with one, the box found nobody and offered to add him as "not on
 * the list" — a second record of a doctor already there. 1,195 of 15,381 active and pending clinic
 * doctors carry a run of spaces, and اشرف never found أشرف.
 */
const row = (label: string, value = "id") => ({ label, lowerLabel: label.toLowerCase(), lowerValue: value.toLowerCase() });
const find = (labels: string[], typed: string) => {
  const options = labels.map((label) => row(label));
  return filterOptionsByTypedText(options, typed, options.map((option) => searchKey(option.label))).map((option) => option.label);
};

export function runOptionSearchTests() {
  // What a list shows is what was written: a value inside the words is not a word of its own (24 Dec 2026).
  assert.equal(optionWords(["All ", "Department", "s"]), "All Departments", "🔴 every filter on the Vacancies Report read \"All Department s\"");
  assert.equal(optionWords(["Cairo", " (", 12, ")"]), "Cairo (12)", "a count sits inside its brackets");
  assert.equal(optionWords([createElement("span", null, "Aya"), createElement("span", null, "Pedia")]), "Aya Pedia", "two elements are still held apart");
  assert.equal(optionWords([null, false, "Open"]), "Open", "nothing drawn adds nothing");

  const ashraf = "أشرف   إدهام · Validated · Chest · PM · Aya Mohamed (Anti Infective)";
  const other = "سمير حسن · Not validated · ENT · PM · Aya Mohamed (Anti Infective)";

  // The reported case: one space typed, three stored — then no hamza, then both at once.
  assert.deepEqual(find([other, ashraf], "أشرف إدهام"), [ashraf], "one typed space finds a name stored with three");
  assert.deepEqual(find([other, ashraf], "اشرف"), [ashraf], "a bare alef finds a hamza alef");
  assert.deepEqual(find([other, ashraf], "اشرف ادهام"), [ashraf], "no hamza and one space together");
  assert.deepEqual(find(["اشرف ادهام"], "أشرف    إدهام"), ["اشرف ادهام"], "and the other way round: a careful typist finds a plain row");

  // Every other way the live names differ, each on its own.
  for (const [stored, typed, why] of [
    ["فؤاد عمر", "فواد", "hamza on a waw"],
    ["وائل سعد", "وايل", "hamza on a yaa"],
    ["علا الدين", "علاء الدين", "hamza standing alone"],
    ["آية نبيل", "ايه", "alef madda and taa marbuta"],
    ["مصطفى كامل", "مصطفي", "alef maksura"],
    ["محـــمد علي", "محمد", "tatweel"],
    ["Ahmed  Samy", "ahmed samy", "capitals and spaces in an English name"],
  ] as const) {
    assert.deepEqual(find([stored], typed), [stored], `${why}: ${typed} must find ${stored}`);
  }

  // It never finds less than the raw comparison it replaced, and never everything by accident.
  assert.deepEqual(find(["a  b"], "a  b"), ["a  b"]);
  assert.deepEqual(find(["سماء", "سمير"], "ء"), ["سماء"], "a search that folds to nothing still works as typed, and does not list everybody");
  assert.deepEqual(find(["محـمد", "سمير"], "ـ"), ["محـمد"], "the same for a lone tatweel");
  assert.deepEqual(filterOptionsByTypedText([row("Cairo", "AREA-7")], "area-7", ["cairo"]).length, 1, "a search on the row's value still works");
  assert.deepEqual(find([other, ashraf], "   "), [other, ashraf], "blanks are not a search");
  assert.deepEqual(find([other, ashraf], "خالد"), [], "a name nobody has finds nobody");
  assert.deepEqual(find(["أحمد ب", "احمد ا", "أحمد ج"], "احمد"), ["أحمد ب", "احمد ا", "أحمد ج"], "rows keep the list's own order: validated doctors stay first");

  assert.equal(isSameTypedText("أشرف   إدهام", " اشرف ادهام "), true);
  assert.equal(isSameTypedText("أشرف إدهام", "أشرف"), false, "part of a name is not the name");
  assert.equal(isSameTypedText("", "  "), false, "two blanks are not a name");

  // The doctor box never says "not on the list" about a doctor who is on it.
  const listed = [{ name: "أشرف   إدهام" }, { name: "سمير حسن" }];
  assert.equal(typedCrmDoctorOffer("اشرف ادهام", listed), "", "a listed doctor, spelled another way, is not offered as a new one");
  assert.equal(typedCrmDoctorOffer("اشرف", listed), `${TYPED_CRM_DOCTOR_PREFIX}اشرف`, "part of a name may still be somebody new");
  assert.equal(typedCrmDoctorOffer("  خالد   علي ", listed), `${TYPED_CRM_DOCTOR_PREFIX}خالد علي`, "a name nobody on the list has is offered, as before");
  assert.equal(typedCrmDoctorOffer("اشرف ادهام", []), `${TYPED_CRM_DOCTOR_PREFIX}اشرف ادهام`, "with no list loaded a typed name is still taken");

  // The wiring: the shared dropdown searches through this rule, and the doctor box asks its own list.
  const select = stripComments(readFileSync("src/components/ui/searchable-select.tsx", "utf8"));
  assert.match(select, /filterOptionsByTypedText\(options, query, labelKeys\)\.slice\(0, maxResults\)/, "the dropdown's rows come from the shared rule");
  assert.match(select, /isSearching \? options\.map\(\(option\) => searchKey\(option\.label\)\) : \[\]/, "labels are spelled one way only while somebody types");
  const form = stripComments(readFileSync("src/components/employee-portal/marketing-validation-workspace.tsx", "utf8"));
  assert.match(form, /const list = crmDoctors\[customer\.crmAreaSeatId\];\s*return typedCrmDoctorOffer\(typed, Array\.isArray\(list\) \? list : \[\]\);/, "the doctor box checks the chosen area's own list");
}
