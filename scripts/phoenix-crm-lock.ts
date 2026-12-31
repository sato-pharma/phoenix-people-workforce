/**
 * Switches Phoenix CRM's fingerprint lock on or off (owner, 26 Dec 2026: "I ask you before each goes live").
 *
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts                              what it is now, who it asks
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode everyone --apply      everybody who holds a territory
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode named --people AI-0025,PD-0010 --apply
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --mode off --apply           opens the CRM to everybody again
 *   node scripts/run-ts.mjs --env scripts/phoenix-crm-lock.ts --two-phones PD-0010 --apply   the whole list of who may hold a
 *                                                                                          fingerprint on two phones; `nobody` empties it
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
const WITH_A_VALUE = ["--mode", "--people", "--two-phones"];
const known = args.filter((entry, at) => entry === "--apply" || WITH_A_VALUE.includes(entry) || WITH_A_VALUE.includes(args[at - 1] ?? ""));
if (known.length !== args.length) {
  console.error(`REFUSED: unknown argument ${args.filter((entry) => !known.includes(entry)).join(" ")}. Known: ${WITH_A_VALUE.join(", ")}, --apply`);
  process.exit(2);
}

const wanted = valueOf("--mode");
const mode = CRM_LOCK_MODES.find((entry) => entry === wanted) as CrmLockMode | undefined;
if (wanted !== undefined && !mode) {
  console.error(`--mode is one of ${CRM_LOCK_MODES.join(", ")}.`);
  process.exit(2);
}
const listed = (value: string | undefined) => (value ?? "").split(",").map((entry) => entry.trim().toUpperCase()).filter(Boolean);
const people = listed(valueOf("--people"));
const asked = listed(valueOf("--two-phones"));
if (args.includes("--two-phones") && asked.length === 0) {
  console.error("--two-phones needs the people, or the word nobody.");
  process.exit(2);
}
const twoPhones = args.includes("--two-phones") ? asked.filter((entry) => entry !== "NOBODY") : undefined;
const org = await loadPhoenixCrmOrg();
const strangers = [...people, ...(twoPhones ?? [])].filter((hrId) => ownTerritories(org, hrId).length === 0);
if (strangers.length > 0 || (mode === "named" && people.length === 0)) {
  console.error(strangers.length > 0 ? `Holds no territory, so is never asked: ${strangers.join(", ")}.` : "--mode named needs --people.");
  process.exit(2);
}

const say = (lock: Awaited<ReturnType<typeof readCrmLockSettingsNow>>) => `mode ${lock.mode}; named ${lock.named.join(", ") || "nobody"}; without a fingerprint ${lock.exempt.join(", ") || "nobody"}; on two phones ${lock.twoPhones?.join(", ") || "nobody"}`;
console.log(`NOW: ${say(await readCrmLockSettingsNow())}`);
if (mode || twoPhones) {
  if (args.includes("--apply")) {
    await saveCrmLockSettings(PHOENIX_CRM_ADMINISTRATOR_HR_ID, { ...(mode ? { mode } : {}), ...(mode && people.length > 0 ? { named: people } : {}), ...(twoPhones ? { twoPhones } : {}) });
    console.log(`WRITTEN: ${say(await readCrmLockSettingsNow())}`);
  } else console.log(`DRY RUN, nothing written: it would be ${[...(mode ? [`${mode}${people.length > 0 ? ` for ${people.join(", ")}` : ""}`] : []), ...(twoPhones ? [`two phones for ${twoPhones.join(", ") || "nobody"}`] : [])].join("; ")}.`);
}
