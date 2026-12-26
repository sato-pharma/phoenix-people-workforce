/**
 * Switches Phoenix CRM's fingerprint lock on or off (owner, 26 Dec 2026: "I ask you before each goes live").
 *
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts                              what it is now, who it asks
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode everyone --apply      everybody who holds a territory
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode named --people AI-0025,PD-0010 --apply
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode off --apply           opens the CRM to everybody again
 *
 * 🔴 ONLY ON HIS OWN WORD, AND `.env.local` IS PRODUCTION. Dry by default. The running server follows within 30 seconds, no
 * release needed. It sends nothing to anybody.
 */

import { CRM_LOCK_MODES, type CrmLockMode } from "@/lib/phoenix-crm/lock-rules";
import { PHOENIX_CRM_ADMINISTRATOR_HR_ID } from "@/lib/phoenix-crm/plan-edit-rules";
import { ownTerritories } from "@/lib/phoenix-crm/scope";
import { loadPhoenixCrmOrg } from "@/lib/phoenix-crm/server/org";
import { readCrmLockSettingsNow, saveCrmLockSettings } from "@/lib/phoenix-crm/server/settings";

const args = process.argv.slice(2);
const valueOf = (flag: string) => (args.includes(flag) ? (args[args.indexOf(flag) + 1] ?? "") : undefined);
const known = args.filter((entry, at) => entry === "--apply" || entry === "--mode" || entry === "--people" || args[at - 1] === "--mode" || args[at - 1] === "--people");
if (known.length !== args.length) {
  console.error(`REFUSED: unknown argument ${args.filter((entry) => !known.includes(entry)).join(" ")}. Known: --mode, --people, --apply`);
  process.exit(2);
}

const wanted = valueOf("--mode");
const mode = CRM_LOCK_MODES.find((entry) => entry === wanted) as CrmLockMode | undefined;
if (wanted !== undefined && !mode) {
  console.error(`--mode is one of ${CRM_LOCK_MODES.join(", ")}.`);
  process.exit(2);
}
const people = (valueOf("--people") ?? "").split(",").map((entry) => entry.trim().toUpperCase()).filter(Boolean);
const org = await loadPhoenixCrmOrg();
const strangers = people.filter((hrId) => ownTerritories(org, hrId).length === 0);
if (strangers.length > 0 || (mode === "named" && people.length === 0)) {
  console.error(strangers.length > 0 ? `Holds no territory, so is never asked: ${strangers.join(", ")}.` : "--mode named needs --people.");
  process.exit(2);
}

const say = (lock: Awaited<ReturnType<typeof readCrmLockSettingsNow>>) => `mode ${lock.mode}; named ${lock.named.join(", ") || "nobody"}; without a fingerprint ${lock.exempt.join(", ") || "nobody"}`;
console.log(`NOW: ${say(await readCrmLockSettingsNow())}`);
if (mode) {
  if (args.includes("--apply")) {
    await saveCrmLockSettings(PHOENIX_CRM_ADMINISTRATOR_HR_ID, { mode, ...(people.length > 0 ? { named: people } : {}) });
    console.log(`WRITTEN: ${say(await readCrmLockSettingsNow())}`);
  } else console.log(`DRY RUN, nothing written: it would be ${mode}${people.length > 0 ? ` for ${people.join(", ")}` : ""}.`);
}
