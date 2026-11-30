import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { stripComments, stripSqlComments } from "./support/comment-strip.ts";
import { liveViewSql } from "./support/sql-definer.ts";

import {
  buildAgentCrmOrHrIdOrFilter,
  buildVisitAgentCrmOrHrIdOrFilter,
  phoenixAgentHrIdsOfCrmIds,
} from "../src/lib/crm/reads.ts";

/**
 * The visits door's "these reps, by CRM id OR hr id" read rides the rep index (speed, 30 Nov 2026).
 *
 * The owner: "the system is deadly unacceptable slow". A clean 7-minute pg_stat_statements window on
 * production (12:20–12:27 Cairo) put the KPI board's three visit reads — doctor lists, call rate, KPIs
 * — at half of all database time: 47 loads, ~300 ms each. Each asked `agent_crm_id IN (…) OR
 * agent_hr_id IN (…)`, and in the Phoenix halves of `crm_visits_unified` `agent_crm_id` is a lookup of
 * the agent in `crm_person_by_hr_key_cache`, so no index could answer the OR: one rep's November read
 * the whole company's month (15,471 visits, 54,056 pages, 168 ms) to keep his 358.
 *
 * The CRM-id arm is now split by a test Postgres settles at plan time — `raw_payload` is NOT NULL on
 * every old-CRM row and a literal NULL in both Phoenix halves — and the Phoenix half is re-asked by the
 * hr ids that carry those CRM ids in the door's own mapping. Measured on production: 4,299 pages and
 * 24 ms for the same 358 rows, and over August–November for 103 reps (51 of them by hr id) the old and
 * new expressions returned the same 48,466 rows with the same md5.
 *
 * Pinned here: the emitted expression (evaluated against an in-memory door, old vs new, on random
 * data), the mapping rule, the wiring, and the door columns the split relies on.
 */

const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");

// ── An in-memory door and an evaluator for the expressions the builders emit ─────────────────────────

type DoorRow = {
  id: number;
  half: "ireports360" | "phoenix-visit" | "phoenix-activity";
  agent_hr_id: string | null;
  agent_crm_id: number | null;
  raw_payload: object | null;
};

type CacheRow = { hr_key: string | null; hr_id: string | null; crm_id: string | null };

/** The door's Phoenix `agent_crm_id`: the cache row its upper(btrim(hr id)) finds, numeric crm ids only. */
function doorCrmIdOf(hrId: string | null, cache: readonly CacheRow[]): number | null {
  if (hrId === null) return null;
  const key = hrId.trim().toUpperCase();
  const row = cache.find((entry) => entry.hr_key === key);
  const crm = String(row?.crm_id ?? "");
  return /^[0-9]+$/.test(crm) ? Number(crm) : null;
}

/** Split on commas that are not inside parentheses or double quotes. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = "";
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    if (!quoted && char === "(") depth += 1;
    if (!quoted && char === ")") depth -= 1;
    if (!quoted && depth === 0 && char === ",") {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

function parseList(body: string): string[] {
  return splitTopLevel(body).map((value) => (value.startsWith('"') ? value.slice(1, -1).replace(/\\"/g, '"') : value));
}

/** A SELECT's items (lower-cased, whitespace-squashed SQL), split on top-level commas, up to its FROM. */
function selectItems(half: string): string[] {
  const text = half.trim().replace(/^\(?\s*select\s+/, "");
  const items: string[] = [];
  let depth = 0;
  let quoted = false;
  let current = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === "'") quoted = !quoted;
    if (!quoted && char === "(") depth += 1;
    if (!quoted && char === ")") depth -= 1;
    if (!quoted && depth === 0 && text.startsWith(" from ", index)) break;
    if (!quoted && depth === 0 && char === ",") {
      items.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  items.push(current.trim());
  return items;
}

/** Evaluates one PostgREST condition of the shapes the builders emit against a row. */
function evaluate(condition: string, row: DoorRow): boolean {
  if (condition.startsWith("and(")) {
    return splitTopLevel(condition.slice(4, -1)).every((part) => evaluate(part, row));
  }
  const notNull = /^(\w+)\.not\.is\.null$/.exec(condition);
  if (notNull) return (row as unknown as Record<string, unknown>)[notNull[1]] !== null;
  const isNull = /^(\w+)\.is\.null$/.exec(condition);
  if (isNull) return (row as unknown as Record<string, unknown>)[isNull[1]] === null;
  const inList = /^(\w+)\.in\.\((.*)\)$/.exec(condition);
  if (inList) {
    const value = (row as unknown as Record<string, unknown>)[inList[1]];
    return value !== null && parseList(inList[2]).includes(String(value));
  }
  throw new Error(`the evaluator does not know this condition: ${condition}`);
}

function matches(expression: string, row: DoorRow): boolean {
  return splitTopLevel(expression).some((arm) => evaluate(arm, row));
}

function prng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

// ── 1. The expression ────────────────────────────────────────────────────────────────────────────────

function runExpressionTests() {
  // Without the resolved list (or without CRM ids) it is the plain expression — slower, identical.
  const plain = { crmIds: [1550], hrIds: ["B-158"] };
  assert.equal(buildVisitAgentCrmOrHrIdOrFilter(plain), buildAgentCrmOrHrIdOrFilter(plain));
  assert.equal(
    buildVisitAgentCrmOrHrIdOrFilter({ hrIds: ["B-158"], phoenixAgentHrIdsOfCrmIds: ["AI-0012"] }),
    buildAgentCrmOrHrIdOrFilter({ hrIds: ["B-158"] }),
    "no CRM id: the hr arm alone, already on the index",
  );
  assert.equal(buildVisitAgentCrmOrHrIdOrFilter({ crmIds: [], hrIds: [], phoenixAgentHrIdsOfCrmIds: [] }), null, "nothing usable → no rows");

  const split = buildVisitAgentCrmOrHrIdOrFilter({
    crmIds: [1550, 1550, Number.NaN],
    hrIds: ["B-158"],
    phoenixAgentHrIdsOfCrmIds: ["AI-0012", "ai-0012", "B-158"],
  });
  assert.ok(split);
  const arms = splitTopLevel(split);
  assert.equal(arms.length, 3, split);
  assert.equal(arms[0], 'agent_hr_id.in.("B-158","b-158")', "the hr list stays the first arm, every casing");
  assert.equal(arms[1], "and(raw_payload.not.is.null,agent_crm_id.in.(1550))", "the CRM-id arm is held to the old-CRM half");
  assert.equal(arms[2], 'and(raw_payload.is.null,agent_hr_id.in.("AI-0012","ai-0012"))', "the Phoenix half is asked by hr id");
  assert.ok(!arms[2].includes('"B-158"'), "an hr id already listed is not repeated");

  // 🔴 The regression this exists for: a CRM-id arm the Phoenix half can see sends every read back to
  // the whole company's month. Every `agent_crm_id` condition must sit behind the plan-time guard.
  for (const arm of arms) {
    if (arm.includes("agent_crm_id")) assert.match(arm, /^and\(raw_payload\.not\.is\.null,agent_crm_id\.in\./, `unguarded CRM-id arm: ${arm}`);
  }
  // …and the split never leans on a bound value, which a generic plan cannot fold.
  assert.ok(!/source\./.test(split), "the split is raw_payload's IS NULL, never a source value");

  // Every Phoenix hr id already listed → no third arm at all.
  assert.equal(
    splitTopLevel(buildVisitAgentCrmOrHrIdOrFilter({ crmIds: [7], hrIds: ["B-7"], phoenixAgentHrIdsOfCrmIds: ["B-7"] }) ?? "").length,
    2,
  );
}

// ── 2. The mapping rule ──────────────────────────────────────────────────────────────────────────────

function runMappingTests() {
  const cache: CacheRow[] = [
    { hr_key: "AI-0012", hr_id: "AI-0012", crm_id: "1550" },
    { hr_key: "B-10", hr_id: "b-10 ", crm_id: "01290" },
    { hr_key: "B-77", hr_id: "B-77", crm_id: "E-12" },
    { hr_key: "B-78", hr_id: "B-78", crm_id: "1551 " },
    { hr_key: "B-79", hr_id: "B-79", crm_id: null },
    { hr_key: "B-80", hr_id: null, crm_id: "1600" },
    { hr_key: "B-81", hr_id: "B-81", crm_id: "9999" },
  ];
  assert.deepEqual(
    phoenixAgentHrIdsOfCrmIds(cache, [1550, 1290, 1551, 1600, 12]).sort(),
    ["AI-0012", "ai-0012", "B-10", "b-10", "b-10 ", "B-80", "b-80"].sort(),
    "numeric crm ids only, compared as numbers (the door's ::bigint), key + lower-case key + stored hr id",
  );
  assert.deepEqual(phoenixAgentHrIdsOfCrmIds(cache, []), []);
}

// ── 3. Old and new expressions select the same rows of a door ────────────────────────────────────────

function runEquivalenceTests() {
  const random = prng(20261130);
  const people = Array.from({ length: 40 }, (_, index) => `B-${index + 1}`);
  const cache: CacheRow[] = people.map((hrId, index) => ({
    hr_key: hrId,
    hr_id: hrId,
    // a few with no CRM account, a few with a non-numeric one
    crm_id: index % 9 === 0 ? null : index % 11 === 0 ? `X-${index}` : String(1000 + index),
  }));
  const pick = <T,>(values: readonly T[]) => values[Math.floor(random() * values.length)];
  const rows: DoorRow[] = [];
  for (let id = 1; id <= 3000; id += 1) {
    const half = pick(["ireports360", "phoenix-visit", "phoenix-activity"] as const);
    if (half === "ireports360") {
      // old-CRM rows carry their own crm id; the hr id may be blank, another person's, or any casing
      const hr = random() < 0.25 ? null : pick(people);
      rows.push({
        id,
        half,
        agent_hr_id: hr && random() < 0.2 ? hr.toLowerCase() : hr,
        agent_crm_id: random() < 0.1 ? null : 1000 + Math.floor(random() * 45),
        raw_payload: {},
      });
    } else {
      const hr = pick(people);
      rows.push({ id, half, agent_hr_id: hr, agent_crm_id: doorCrmIdOf(hr, cache), raw_payload: null });
    }
  }

  for (let trial = 0; trial < 60; trial += 1) {
    const crmIds = Array.from({ length: 1 + Math.floor(random() * 8) }, () => 1000 + Math.floor(random() * 45));
    const hrIds = Array.from({ length: Math.floor(random() * 6) }, () => pick(people));
    const old = buildAgentCrmOrHrIdOrFilter({ crmIds, hrIds });
    const split = buildVisitAgentCrmOrHrIdOrFilter({
      crmIds,
      hrIds,
      phoenixAgentHrIdsOfCrmIds: phoenixAgentHrIdsOfCrmIds(cache, crmIds),
    });
    assert.ok(old && split);
    const before = rows.filter((row) => matches(old, row)).map((row) => row.id);
    const after = rows.filter((row) => matches(split, row)).map((row) => row.id);
    assert.deepEqual(after, before, `trial ${trial}: crm ${crmIds.join(",")} hr ${hrIds.join(",")}`);
    assert.ok(before.length > 0, `trial ${trial} selects something`);
  }
}

// ── 4. Wiring, and the door columns the split relies on ──────────────────────────────────────────────

function runWiringTests() {
  const reads = stripComments(read("src/lib/crm/reads.ts"));
  const applyVisit = reads.slice(reads.indexOf("export function applyVisitFilter("), reads.indexOf("export function buildVisitAgentCrmOrHrIdOrFilter("));
  assert.match(applyVisit, /buildVisitAgentCrmOrHrIdOrFilter\(filter\.agentCrmOrHrIds\)/, "the visits filter emits the split expression");

  const queryVisits = reads.slice(reads.indexOf("export async function queryVisits<"), reads.indexOf("export async function readUnifiedVisitAgentsByIds("));
  assert.match(queryVisits, /resolvePhoenixAgentHrIds\(options\.agentCrmOrHrIds\)/, "queryVisits resolves the Phoenix hr ids");
  assert.match(queryVisits, /phoenixAgentHrIdsOfCrmIds: resolvedPhoenixAgentHrIds/, "…and hands them to the filter");
  assert.match(queryVisits, /applyVisitFilter\(query as unknown as VisitFilterableQuery, filterOptions, excludedInList\)/);

  // The check-in door was not measured or proven: it keeps its plain expression.
  const applyCheckin = reads.slice(reads.indexOf("export function applyCheckinFilter("));
  assert.match(applyCheckin.slice(0, 2000), /buildAgentCrmOrHrIdOrFilter\(filter\.agentCrmOrHrIds\)/);

  // The newest definition of the door: raw_payload is the old-CRM row's own column and a literal NULL
  // in both Phoenix halves. If a later door fills it on a Phoenix row, the split is wrong — re-prove it.
  const flat = liveViewSql("crm_visits_unified").replace(/\s+/g, " ").toLowerCase();
  const door = flat.slice(flat.lastIndexOf("create or replace view public.crm_visits_unified "));
  const end = door.indexOf(";");
  const body = end === -1 ? door : door.slice(0, end);
  const newestFile = "the newest crm_visits_unified";
  const halves = body.split(/\bunion all\b/);
  assert.equal(halves.length, 3, `${newestFile}: the door is three halves`);
  // The first half names its columns; the other two are positional. Find raw_payload's place.
  const items = halves.map(selectItems);
  const place = items[0].findIndex((item) => /^v\.raw_payload$/.test(item));
  assert.ok(place >= 0, `${newestFile}: the old-CRM half passes its own raw_payload`);
  assert.equal(items[1].length, items[0].length, "the Phoenix visit half has as many columns");
  assert.equal(items[2].length, items[0].length, "the day-activity half has as many columns");
  assert.match(items[1][place], /^null::jsonb( as raw_payload)?$/, `${newestFile}: the Phoenix visit half's raw_payload is a literal NULL`);
  assert.match(items[2][place], /^null::jsonb( as raw_payload)?$/, `${newestFile}: the day-activity half's raw_payload is a literal NULL`);
  // …and agent_crm_id in both Phoenix halves is the cache lookup phoenixAgentHrIdsOfCrmIds mirrors.
  const agentPlace = items[0].findIndex((item) => item === "v.agent_crm_id");
  assert.ok(agentPlace >= 0);
  for (const half of [1, 2]) {
    assert.equal(items[half][agentPlace], "case when agent.crm_id ~ '^[0-9]+$' then agent.crm_id::bigint end", `half ${half}: agent_crm_id`);
  }
  assert.match(halves[1], /crm_person_by_hr_key_cache agent on agent\.hr_key = upper\(btrim\(coalesce\(p\.rep_hr_id, p\.manager_hr_id\)\)\)/);
  assert.match(halves[2], /crm_person_by_hr_key_cache agent on agent\.hr_key = upper\(btrim\(a\.rep_hr_id\)\)/);

  // The old-CRM table's raw_payload is NOT NULL, so `raw_payload is not null` keeps every old row.
  const migrations = readdirSync(new URL("supabase/migrations/", ROOT)).filter((file) => file.endsWith(".sql")).sort();
  const vendorTable = migrations
    .map((file) => stripSqlComments(read(`supabase/migrations/${file}`)).replace(/\s+/g, " ").toLowerCase())
    .find((sql) => /create table (if not exists )?(public\.)?ireports360_visits \(/.test(sql));
  assert.ok(vendorTable, "the migration that creates ireports360_visits");
  const table = vendorTable.slice(vendorTable.search(/create table (if not exists )?(public\.)?ireports360_visits \(/));
  assert.match(table.slice(0, 4000), /raw_payload jsonb( default [^,]+)? not null/, "ireports360_visits.raw_payload is NOT NULL");
  for (const file of migrations) {
    const sql = stripSqlComments(read(`supabase/migrations/${file}`)).replace(/\s+/g, " ").toLowerCase();
    assert.ok(
      !/ireports360_visits[^;]*alter column raw_payload drop not null/.test(sql),
      `${file} lets an old-CRM row carry a NULL raw_payload — the visits split would lose it; re-prove the split first`,
    );
  }
}

export async function runCrmVisitsAgentFilterIndexTests() {
  runExpressionTests();
  runMappingTests();
  runEquivalenceTests();
  runWiringTests();
}
