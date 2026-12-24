import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { workspaceExportFilterLine } from "../src/lib/recruitment/workspace/export-workbook.ts";
import {
  activeFilterCount,
  emptyWorkspaceFilters,
  parseWorkspaceFilters,
  serializeWorkspaceFilters,
  workspaceDbParams,
} from "../src/lib/recruitment/workspace/filters.ts";
import { mapWorkspaceCounts } from "../src/lib/recruitment/workspace/funnel.ts";
import { workspaceViewer } from "../src/lib/recruitment/workspace/role-tabs.ts";
import { NO_UNIVERSITY, OTHER_UNIVERSITY, universities, universityChoices, universityLabel } from "../src/lib/recruitment/workspace/universities.ts";
import { foldArabic } from "../src/lib/text/arabic-fold.ts";
import { stripSqlComments } from "./support/comment-strip.ts";

// The recruitment workspace's university filter (owner, 24 Dec 2026, "Build item 114").
//
// The matching is the database's (public.ats_university_keys), so its lists and its patterns are read out of the
// newest migration that defines it and run here on what real CVs wrote. A copy of the lists would prove nothing.

function newestDefinition(name: string): string {
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const file of readdirSync(dir).filter((entry) => entry.endsWith(".sql")).sort().reverse()) {
    const sql = readFileSync(new URL(file, dir), "utf8").replace(/\r/g, "");
    const at = sql.toLowerCase().indexOf(`create or replace function public.${name}(`);
    if (at >= 0) return stripSqlComments(sql.slice(at).split("$function$")[1]);
  }
  throw new Error(`no migration defines public.${name}`);
}

const matcher = newestDefinition("ats_university_keys");
const list = (name: string): [string, string][] => {
  const from = matcher.indexOf(`${name} constant text[] := array[`);
  assert.ok(from > 0, `${name} is in the matcher`);
  return [...matcher.slice(from, matcher.indexOf("\n  ];", from)).matchAll(/\['([^']+)','([^']*)'\]/g)].map((match) => [match[1], match[2]]);
};
const anywhere = list("c_anywhere");
const initials = list("c_initials");
const alone = list("c_alone");

/** The matcher's own patterns, in the order it applies them: separators, spaced dash, letters, doubled bars, faculty, Egypt, words. */
const patterns = [...matcher.matchAll(/, '((?:\[| \[|\^)[^']*)', '([| ]?)'(?:, 'g')?\)/g)].map((match) => ({ pattern: match[1], to: match[2] }));

function keysOf(text: string): string[] {
  const [separators, dash, letters, bars, faculty, egypt, words] = patterns;
  const all = (value: string, rule: { pattern: string; to: string }) => value.replace(new RegExp(rule.pattern, "g"), rule.to);
  const parts = all(all(foldArabic(text), separators), dash);
  let tight = all(all(parts, letters), bars).replace(/^\|+|\|+$/g, "");
  if (!tight) return [NO_UNIVERSITY];
  const whole = tight.replace(new RegExp(faculty.pattern), faculty.to).replace(new RegExp(egypt.pattern), egypt.to);
  const keys = new Set<string>();
  for (const [spelling, key] of anywhere) {
    if (!tight.includes(spelling)) continue;
    if (key) keys.add(key);
    tight = tight.replaceAll(spelling, "|");
  }
  const spaced = ` ${all(parts, words).trim()} `;
  if (keys.size === 0) for (const [letter, key] of initials) if (spaced.includes(` ${letter} `)) keys.add(key);
  if (keys.size === 0) for (const [city, key] of alone) if (whole === city) keys.add(key);
  return keys.size ? [...keys] : [OTHER_UNIVERSITY];
}

function testTheListsAndTheNames() {
  assert.equal(patterns.length, 7, `the matcher's seven patterns are read (${JSON.stringify(patterns)})`);
  assert.ok(anywhere.length > 300 && initials.length > 25 && alone.length > 25, "the lists are read");
  const names = new Set(universities.map((university) => university.key));
  assert.equal(names.size, universities.length, "one row a university");
  assert.equal(new Set(universities.map((university) => university.name)).size, universities.length);
  for (const [spelling, key] of [...anywhere, ...initials, ...alone]) {
    assert.ok(key === "" || names.has(key), `🔴 ${key} has no name, so its CVs would be in no choice on the screen`);
    assert.match(spelling, /^[a-z0-9\u0621-\u064A]+$/, `${spelling} is letters and digits, as the matcher reads the CV`);
    assert.equal(foldArabic(spelling), spelling, `${spelling} is written the way the matcher folds Arabic, or it never matches`);
  }
  for (const { key } of universities) assert.ok(anywhere.some((entry) => entry[1] === key), `${key} has a spelling, or nobody is ever in it`);
  for (const entries of [anywhere, initials, alone]) assert.equal(new Set(entries.map(([spelling]) => spelling)).size, entries.length, "one spelling is one university");
  for (let at = 1; at < anywhere.length; at += 1) {
    assert.ok(anywhere[at - 1][0].length >= anywhere[at][0].length, `🔴 ${anywhere[at][0]} comes after a shorter one: the longest is first, or New Mansoura is counted as Mansoura`);
  }
}

function testWhatCvsWrote() {
  const wrote: [string, string[]][] = [
    ["CAI RO UNI V E RSI T Y", ["cairo"]],
    ["University of Cairo", ["cairo"]],
    ["جامعة القاهرة", ["cairo"]],
    ["Ain shams university - Cairo Egypt", ["ain_shams"]],
    ["Banha University", ["benha"]],
    ["Benha University", ["benha"]],
    ["Helwan university.", ["capital"]],
    ["جامعة حلوان", ["capital"]],
    ["Capital University", ["capital"]],
    ["South Valley University, Egypt", ["qena"]],
    ["Qena University", ["qena"]],
    ["SVU", ["qena"]],
    ["جامعة قناة السويس", ["suez_canal"]],
    ["جامعة السويس", ["suez"]],
    ["Al-Azhar University (Assiut)", ["al_azhar"]],
    ["Alazhar Assuit university", ["al_azhar"]],
    ["ASSIUT UNIVERSITY", ["assiut"]],
    ["New Mansoura University", ["mansoura_new"]],
    ["Mansoura University", ["mansoura"]],
    ["Beni-Suef National University", ["beni_suef_national"]],
    ["Kafr El-Sheikh University", ["kafrelsheikh"]],
    ["Faculty of Science, Damnhour", ["damanhour"]],
    ["Zagazig, Egypt", ["zagazig"]],
    ["Tanta - Egypt", ["tanta"]],
    ["Minia", ["minia"]],
    ["MUST", ["misr_science"]],
    ["6th of October University", ["october_6"]],
    ["جامعة ٦ أكتوبر", ["october_6"]],
    ["6th of October University of Technology", ["october_technological"]],
    ["Al-Azhar University; University of the West of England", ["al_azhar"]],
    ["", [NO_UNIVERSITY]],
    ["  -  ", [NO_UNIVERSITY]],
  ];
  for (const [text, keys] of wrote) assert.deepEqual(keysOf(text), keys, JSON.stringify(text));
  assert.deepEqual(keysOf("Beni Suef University; South Valley University").sort(), ["beni_suef", "qena"], "somebody who went to two is found under both");

  for (const text of [
    "Higher Institute of Technology - Ain Shams",
    "Egyptian Institute, Alexandria",
    "Faculty of Veterinary Medicine, Ismailia",
    "Capital University of Science and Technology",
    "Blue Nile University",
    "University of Jordan, Amman",
    "جامعة حلب",
  ]) assert.deepEqual(keysOf(text), [OTHER_UNIVERSITY], `🔴 ${text} is not the university whose name it holds`);
  assert.deepEqual(keysOf("Badr University in Cairo; University of Jordan"), ["badr_cairo"], "🔴 two places side by side never make a third");
  assert.deepEqual(keysOf("American University of Cairo"), ["american_cairo"], "🔴 never Cairo University");
}

function testTheFilterReachesTheDatabase() {
  const filters = { ...emptyWorkspaceFilters(), tab: "medical_rep" as const, universities: ["cairo", "capital", NO_UNIVERSITY] };
  const query = serializeWorkspaceFilters(filters);
  assert.equal(query.get("uni"), "cairo,capital,__missing__");
  assert.deepEqual(parseWorkspaceFilters(new URLSearchParams(query.toString())), filters, "the choice survives the link");
  assert.deepEqual(parseWorkspaceFilters(new URLSearchParams("uni=cairo,cairo,oxford,other")).universities, ["cairo", OTHER_UNIVERSITY], "a name nobody knows is dropped, and one is asked once");
  assert.equal(activeFilterCount(filters), 1, "it is one filter in Clear all");

  const hr = workspaceViewer({ role: "HR Manager", scope: "system" } as unknown as Parameters<typeof workspaceViewer>[0]);
  assert.deepEqual(workspaceDbParams(filters, hr).universities, filters.universities, "🔴 a choice that never reaches the database filters nothing");
  assert.equal("universities" in workspaceDbParams(emptyWorkspaceFilters(), hr), false);
  assert.equal(workspaceExportFilterLine(filters, "medical_rep"), "Medical Rep · university Cairo University or Capital University (formerly Helwan) or Not on the CV", "the Excel file says what it holds");

  const filter = newestDefinition("ats_workspace_filter");
  assert.ok(filter.includes("(pr.universities is null or c.university_keys && pr.universities)"), "the one filter reads it, for the rows and every count");
  const counts = newestDefinition("ats_workspace_counts");
  assert.ok(counts.includes("public.ats_workspace_filter(p - 'universities')"), "🔴 the numbers hold still while one is ticked, or no second can be chosen");
  assert.ok(counts.includes("cross join lateral unnest(c.university_keys) as u(k)"), "and are the same keys the filter reads");
  const schema = readFileSync(new URL("../supabase/schema/production.sql", import.meta.url), "utf8");
  assert.match(schema, /university_keys text\[\] GENERATED ALWAYS AS \(public\.ats_candidate_university_keys\(university, position_specific_fields\)\) STORED/, "every write of a CV computes it, so no code has to remember to");
}

function testTheChoices() {
  assert.deepEqual(mapWorkspaceCounts({ by_university: { cairo: 66, other: "24", tanta: null } }).byUniversity, { cairo: 66, other: 24, tanta: 0 });
  const counts = { [NO_UNIVERSITY]: 149, aswan: 1, cairo: 55, [OTHER_UNIVERSITY]: 30, capital: 44, retired_key: 3, sohag: 1 };
  assert.deepEqual(
    universityChoices(counts, ["luxor"]).map((choice) => `${choice.key} ${choice.n}`),
    ["cairo 55", "capital 44", "aswan 1", "sohag 1", "luxor 0", "other 30", "__missing__ 149"],
    "the most CVs first, a ticked one never disappears, and the two that name no university are last",
  );
  assert.equal(universityLabel("capital"), "Capital University (formerly Helwan)", "the old name is what most CVs say");
  const screen = readFileSync(new URL("../src/components/recruitment/workspace/role-workspace.tsx", import.meta.url), "utf8");
  assert.ok(screen.includes("byUniversity={counts.counts?.byUniversity}"), "the bar gets the numbers of the list on screen");
}

export function runRecruitmentUniversityFilterTests() {
  testTheListsAndTheNames();
  testWhatCvsWrote();
  testTheFilterReachesTheDatabase();
  testTheChoices();
}
