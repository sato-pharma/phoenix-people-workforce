import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";
import { createLastGoodMemory } from "../src/lib/phoenix-crm/last-good-memory.ts";

/**
 * THE PHOENIX CRM SIDEBAR ROWS SURVIVE A CHECK THAT CANNOT BE ANSWERED (owner, 18 Dec 2026: "Fix the CRM entry"). On
 * 15 Dec at 16:52 Cairo the check timed out twice and then met Supabase's "521: Web server is down", and every portal
 * page drawn in that minute dropped the rows without a word.
 *
 * Pinned here:
 *   - a check that could not be answered gives back the rows this viewer was last given, never none;
 *   - a real answer is remembered (an empty one too), and a refusal forgets at once;
 *   - an answer older than its limit is never given back, and one viewer's rows never reach another;
 *   - the check is NOT tried twice: it runs on every portal page, and in an outage a repeat only doubles the wait.
 */
const source = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));

export async function runPhoenixCrmEntryLastGoodTests(): Promise<void> {
  // 1. The memory's own rules, on its own clock.
  let clock = 1_000;
  const memory = createLastGoodMemory<{ crm: boolean }>({ maxAgeMs: 100, maxEntries: 2, now: () => clock });
  assert.equal(memory.recall("A"), null, "nothing is given back before an answer was seen");
  memory.remember("A", { crm: true });
  assert.deepEqual(memory.recall("A"), { crm: true }, "HEADLINE: the last real answer is given back");
  assert.equal(memory.recall("B"), null, "HEADLINE: one viewer's rows never reach another");
  memory.remember("A", { crm: false });
  assert.deepEqual(memory.recall("A"), { crm: false }, "a newer answer replaces the older, an empty one included");
  clock += 101;
  assert.equal(memory.recall("A"), null, "HEADLINE: an answer older than its limit is never given back");
  memory.remember("A", { crm: true });
  memory.forget("A");
  assert.equal(memory.recall("A"), null, "a refusal forgets at once");
  memory.remember("A", { crm: true });
  memory.remember("B", { crm: true });
  memory.remember("C", { crm: true });
  assert.equal(memory.size(), 2, "it holds at most its limit");
  assert.equal(memory.recall("A"), null, "and the viewer answered longest ago goes first");
  assert.deepEqual(memory.recall("C"), { crm: true }, "the newest stays");

  // 2. The sidebar check uses it, in the right three places, and is never tried twice.
  const gate = source("src/lib/phoenix-crm/server/sidebar-entries.ts");
  const fn = gate.slice(gate.indexOf("export async function phoenixCrmSidebarEntries("), gate.indexOf("export async function phoenixCrmEntryAvailable("));
  assert.ok(gate.includes('import { createLastGoodMemory } from "@/lib/phoenix-crm/last-good-memory";'), "the gate uses the shared memory");
  assert.match(fn, /if \(key\) lastGoodEntries\.remember\(key, entries\);\s*return entries;/, "HEADLINE: every real answer is remembered");
  assert.match(
    fn,
    /if \(!\(await canAccess\(access, "phoenix_crm", "read"\)\)\) \{\s*if \(key\) lastGoodEntries\.forget\(key\);\s*return NO_PHOENIX_CRM_ENTRIES;/,
    "no permission is a real answer: forgotten, and no rows",
  );
  assert.match(
    fn,
    /isForbiddenError\(error\)\) \{\s*if \(key\) lastGoodEntries\.forget\(key\);\s*return NO_PHOENIX_CRM_ENTRIES;/,
    "a refusal is a real answer: forgotten, and no rows",
  );
  assert.match(
    fn,
    /const remembered = key \? lastGoodEntries\.recall\(key\) : null;[\s\S]*served_last_good: remembered !== null,[\s\S]*return remembered \?\? NO_PHOENIX_CRM_ENTRIES;/,
    "HEADLINE: a check that could not be answered gives back the last rows, still logged",
  );
  assert.ok(!gate.includes("retryReadOnceOnTimeout"), "HEADLINE: the check on every portal page is never tried twice");
  assert.equal((fn.match(/\bresolvePhoenixCrmViewer\(/g) ?? []).length, 1, "the viewer is read once");

  // 3. The key tells viewers apart: the identity, the role, the login, a test account and a View as Seat.
  const key = gate.slice(gate.indexOf("export function phoenixCrmEntriesViewerKey("), gate.indexOf("export async function phoenixCrmSidebarEntries("));
  for (const part of ["hrId,", "access.role,", "access.loginId", "access.testPersona", "access.seatView"]) {
    assert.ok(key.includes(part), `the viewer key carries ${part}`);
  }
  assert.match(key, /if \(!hrId\) return null;/, "a context with no person behind it is never remembered");
}
