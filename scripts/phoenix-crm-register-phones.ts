/**
 * The first list of the phones each Phoenix CRM account saves its visits from.
 *
 * Owner, 26 Dec 2026: register each rep's phone, and tell him when a visit comes from another one. Run once, right before
 * the release that watches for it goes live, so nobody's colleague is written down as the first phone of an account. The
 * phone used most in the last 30 days is the account's own, and so is one that took over from it; a phone used beside it
 * in the last 14 days waits for his answer on Suspicious (`firstPhoneList`, src/lib/phoenix-crm/visit-phone-rules.ts).
 *
 * DRY RUN IS THE DEFAULT: it reads production and prints what it would write. `--apply` writes it, marked as already told,
 * so nothing is sent. An account that already has a phone on file is left alone, so a second run changes nothing.
 *
 * Usage: node scripts/run-ts.mjs --env scripts/phoenix-crm-register-phones.ts [--apply]
 */
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";
import { loadPeopleNames, nameOf } from "@/lib/phoenix-crm/server/people";
import { fileFirstPhoneList } from "@/lib/phoenix-crm/server/visit-phones";
import { otherPhoneInWords, phoneNamed } from "@/lib/phoenix-crm/visit-phone-rules";

const args = process.argv.slice(2);
const unknown = args.filter((entry) => entry !== "--apply");
if (unknown.length > 0) {
  console.error(`REFUSED: unknown argument ${unknown.join(" ")}. Known: --apply`);
  process.exit(2);
}
const apply = args.includes("--apply");
const list = await fileFirstPhoneList({ apply });
const names = await loadPeopleNames([...list.phones.map((phone) => phone.hrId), ...list.visits.map((visit) => visit.ownerHrId)]);
const waiting = list.phones.filter((phone) => phone.status === "waiting");

console.log(`${apply ? "WRITTEN" : "DRY RUN, nothing written"}: ${list.accounts} accounts, ${list.phones.length - waiting.length} phones taken for their own, ${waiting.length} waiting for his answer on ${new Set(waiting.map((phone) => phone.hrId)).size} accounts, ${list.visits.length} visits beside them. ${list.skipped} accounts left alone.`);
for (const phone of waiting) {
  const visits = list.visits.filter((visit) => visit.hrId === phone.hrId && visit.installId === phone.installId);
  const own = list.phones.filter((entry) => entry.hrId === phone.hrId && entry.status === "own");
  const latest = visits.at(-1);
  console.log(`\n${nameOf(names, phone.hrId, phone.hrId)} (${phone.hrId}): ${phoneNamed(phone)}, ${phone.visits} visits, ${cairoDateTime12h(phone.firstAt)} to ${cairoDateTime12h(phone.lastAt)}. Own: ${[...new Set(own.map(phoneNamed))].join("; ")}.`);
  if (latest) console.log(`   ${visits.length} on the list, ${[...new Set(visits.map((visit) => visit.reason))].join(", ")}. The latest: ${otherPhoneInWords(latest.reason, latest, nameOf(names, latest.ownerHrId, ""), own.some((entry) => Date.parse(entry.lastAt) > Date.parse(latest.at)))}`);
}
