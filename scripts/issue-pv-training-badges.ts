// Issues the "Pharmacovigilance training completed" Open Badge to every employee a signed PV training
// sheet names (owner, 15 Dec 2026: the "Training passed" badge from BOTH an HR-recorded pass and the
// signed PV training sheets). Idempotent: a badge already issued for a session is never issued again,
// so it is safe to run after every new sheet is added (src/lib/pv-training/training-sheets.ts says how).
//
// It needs PRODUCTION's environment (the signing key lives only there), so it is run through Railway:
//
//   railway run --service phoenix-people-workforce --environment production -- \
//     node --experimental-strip-types --experimental-specifier-resolution=node \
//     --import ./tests/register-alias-loader.mjs scripts/issue-pv-training-badges.ts [--apply]
//
// Without --apply it only lists who would get one. It sends nothing to anyone.

import { issueBadge, type IssueBadgeOutcome } from "../src/lib/badges/issue.ts";
import { badgeSigningKey } from "../src/lib/badges/open-badges.ts";
import { pvTrainingBadgeCandidates } from "../src/lib/badges/pv-training-badges.ts";
import { loadPvTrainingSheets } from "../src/lib/pv-training/server.ts";
import { refuseUnknownFlags } from "./lib/refuse-arguments.mjs";

// A flag this script does not know is refused, never ignored (scripts/lib/refuse-arguments.mjs).
refuseUnknownFlags({
  name: "issue-pv-training-badges",
  entry: import.meta.url,
  known: ["--apply"],
});

const apply = process.argv.includes("--apply");
const candidates = pvTrainingBadgeCandidates(await loadPvTrainingSheets());
const sessions = new Set(candidates.map((candidate) => candidate.sourceId));
console.log(`${candidates.length} badge(s) across ${sessions.size} training session(s).`);

if (!apply) {
  console.log("Dry run — nothing issued. Add --apply to issue them.");
  process.exit(0);
}
if (!badgeSigningKey()) {
  console.error("OPEN_BADGES_SIGNING_KEY is not set in this environment — run it through `railway run` on production.");
  process.exit(2);
}

const tally: Record<IssueBadgeOutcome, number> = { already: 0, failed: 0, issued: 0, no_employee: 0, no_key: 0 };
for (const candidate of candidates) {
  const outcome = await issueBadge({ achievement: "pv-training-completed", hrId: candidate.hrId, sourceId: candidate.sourceId, sourceType: "pv_training_sheet", title: candidate.title });
  tally[outcome] += 1;
}
console.log(`issued ${tally.issued} · already issued ${tally.already} · not an employee ${tally.no_employee} · failed ${tally.failed} · no key ${tally.no_key}`);
process.exit(tally.failed > 0 || tally.no_key > 0 ? 1 : 0);
