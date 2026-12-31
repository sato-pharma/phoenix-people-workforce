import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { canOpenPvTrainingEvidence, PV_TRAINING_EVIDENCE_HR_IDS } from "../src/lib/pv-training/access.ts";
import {
  buildPvTrainingSheets,
  findPvTrainingPerson,
  listPvTrainingPeople,
  PV_TRAINING_SESSIONS,
  pvTrainingSheetFileName,
  type PvTrainingAttendee,
} from "../src/lib/pv-training/training-sheets.ts";

/**
 * PV Training Evidence — the signed PV training sheets, for the QPPV's own account alone (owner, 2026-11-09).
 * What this file pins:
 *
 *  · the door is ONE HR id, A-3, matched in any case — her `Manager` role is shared with AB, who must be
 *    refused, and so must the Super Admin and a plain employee;
 *  · the sessions cover pages 1 to 32, each once, and a page whose names cannot be read is an error, never
 *    an empty sheet;
 *  · a name on two sheets is one person with two sheets, matched by HR id when there is one;
 *  · 🔴 no name and no scan is a file in this repository, which is public (owner, 2026-12-31): the names
 *    below are made up, and the real ones are read from a private bucket by server.ts;
 *  · no employment status is shown for anyone — "don't put status beside anyone";
 *  · the portal sidebar imports the gate from the data-free access file.
 */
const person = (name: string, hrId: string | null, title = "Medical Representative"): PvTrainingAttendee => ({ hrId, name, title });

export function runPvTrainingEvidenceTests() {
  // ── The door ─────────────────────────────────────────────────────────────────────────
  assert.deepEqual([...PV_TRAINING_EVIDENCE_HR_IDS], ["A-3"], "only the QPPV (A-3) is named");
  assert.equal(canOpenPvTrainingEvidence("A-3"), true);
  assert.equal(canOpenPvTrainingEvidence("a-3"), true, "production stores HR ids in mixed case");
  for (const refused of ["AB", "B-10", "AA", "A-14", "B-130", "", null, undefined]) {
    assert.equal(canOpenPvTrainingEvidence(refused), false, `${String(refused)} must not open the QPPV's sheets`);
  }

  // ── Every page belongs to one session ────────────────────────────────────────────────────────
  const pages = PV_TRAINING_SESSIONS.flatMap((session) => [...session.pages]).sort((a, b) => a - b);
  assert.deepEqual(pages, pages.map((_, index) => index + 1), "every page once, from 1, with no gap");
  assert.ok(pages.length >= 32, "the 32 pages of his two scans are all here");
  assert.equal(new Set(PV_TRAINING_SESSIONS.map((session) => session.serial)).size, PV_TRAINING_SESSIONS.length, "a serial names one session");
  assert.equal(pvTrainingSheetFileName(7), "sheet-07.jpg", "the scan's name in the bucket");

  // ── Made-up names on every page, then the rules ──────────────────────────────────────────────
  const names: Record<string, PvTrainingAttendee[]> = Object.fromEntries(pages.map((page) => [String(page), [person(`Test Person ${"abcdefgh"[page % 8]}${"klmnopqr"[page % 7]}`, `ZZ-${page}`)]]));
  names["1"] = [person("Test Manager", "ZZ-9001", "Manager"), person("No Record Person", null)];
  names["25"] = [person("Test Manager Second Spelling", "zz-9001", "Manager"), person("No-Record  Person", null)];
  const sheets = buildPvTrainingSheets(names);
  assert.deepEqual(sheets.map((sheet) => sheet.page), pages, "one sheet per page, in page order");
  assert.equal(sheets[0].serial, "01/2026");

  const manager = findPvTrainingPerson("ZZ-9001", sheets);
  assert.equal(manager?.name, "Test Manager", "the name as the first sheet prints it");
  assert.deepEqual(manager?.appearances.map(({ sheet }) => sheet.serial), ["01/2026", "03/2026"], "two spellings, one person, two sheets");
  assert.equal(findPvTrainingPerson("zz-9001", sheets)?.key, "ZZ-9001", "the key matches in any case");
  assert.equal(findPvTrainingPerson("no-record-person", sheets)?.appearances.length, 2, "with no HR id the folded name ties the sheets");
  assert.equal(findPvTrainingPerson("nobody", sheets), null);
  assert.equal(findPvTrainingPerson("", sheets), null);
  const people = listPvTrainingPeople(sheets);
  assert.equal(new Set(people.map((entry) => entry.key)).size, people.length, "one entry per person");

  assert.throws(() => buildPvTrainingSheets({ ...names, "12": [] }), /training sheet 12/, "a page with no names is an error, never an empty sheet");
  assert.throws(() => buildPvTrainingSheets({}), /training sheet 1 /, "a list that did not load is an error, never nobody");

  // ── Nothing personal is a file here ──────────────────────────────────────────────────────────
  assert.equal(existsSync("assets/pv-training-sheets"), false, "a signed scan is never a file in this repository");
  assert.equal(existsSync("public/pv-training-sheets"), false, "and never served from public/");
  const sessionsFile = readFileSync("src/lib/pv-training/training-sheets.ts", "utf8");
  assert.ok(!/hrId: "/.test(sessionsFile), "the sessions file names nobody");
  const server = readFileSync("src/lib/pv-training/server.ts", "utf8");
  assert.match(server, /PV_TRAINING_BUCKET = "pv-training-evidence"/, "the names and the scans come from the private bucket");
  assert.ok(!/getPublicUrl|createSignedUrl/.test(server), "a scan never gets an address of its own");
  assert.match(readFileSync("supabase/migrations/20261231023610_pv_training_evidence_bucket.sql", "utf8"), /'pv-training-evidence', 'pv-training-evidence', false,/, "the bucket is private");

  // ── No employment status anywhere (owner, 2026-11-09: "don't put status beside anyone") ──────
  const page = readFileSync("app/employee-portals/pv-training-evidence/page.tsx", "utf8");
  for (const word of ["employment_status", "Resigned", "resignation"]) {
    assert.ok(!page.includes(word), `the page shows no status, so it must not carry "${word}"`);
  }
  assert.ok(page.indexOf("canOpenPvTrainingEvidence(") < page.indexOf("loadPvTrainingSheets()"), "the door is checked before a name is read");

  // ── The sidebar never bundles the sheet list ─────────────────────────────────────────────────
  const navigation = readFileSync("src/lib/employee-portal/navigation.ts", "utf8");
  assert.ok(navigation.includes('from "@/lib/pv-training/access"'), "the sidebar reads the data-free gate");
  assert.ok(!navigation.includes('from "@/lib/pv-training/training-sheets"'), "the sidebar must not import the sheet list");
  const access = readFileSync("src/lib/pv-training/access.ts", "utf8");
  assert.ok(!access.includes("training-sheets"), "the gate file carries no data");
}
