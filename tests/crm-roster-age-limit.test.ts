import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/**
 * The Phoenix CRM manager lists stop at their fifteen-minute limit (owner, 15 Dec 2026: "fix the CRM manager
 * lists outliving their limit in an outage"). Next's `unstable_cache` does not throw when its refresh fails:
 * it hands back the old copy and logs. The loaders stamped that copy as read "now" each time, so in an
 * outage a product manager who had left could go on planning for as long as it lasted.
 *
 * Run in its own process, on Next's real cache function: tests/support/crm-roster-limit-in-next.mjs.
 */
export async function runCrmRosterAgeLimitTests() {
  const run = spawnSync(
    process.execPath,
    [
      "--experimental-strip-types",
      "--experimental-specifier-resolution=node",
      "--import",
      "./tests/register-alias-loader.mjs",
      "tests/support/crm-roster-limit-in-next.mjs",
    ],
    { cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8", timeout: 120_000 },
  );
  const line = run.stdout.split(/\r?\n/).find((entry) => entry.startsWith("ROSTER_LIMIT "));
  assert.ok(line, `the probe printed no answer (exit ${run.status}): ${run.stderr.slice(-2000)}`);
  const answers = JSON.parse(line.slice("ROSTER_LIMIT ".length)) as Record<string, Record<string, string | number>>;

  for (const [list, both, stayed] of [["product", "PM-1,PM-2", "PM-2"], ["training", "TM-1,TM-2", "TM-2"]] as const) {
    const answer = answers[list]!;
    assert.equal(answer.first, both, `${list}: the list is read`);
    assert.equal(answer.sixMinutesDown, both, `${list}: a short outage does not take the Plan tab away`);
    assert.equal(answer.fourteenMinutesDown, both, `${list}: still within the fifteen minutes`);
    assert.equal(answer.sixteenMinutesDown, "nobody", `${list}: past fifteen minutes the old list is not used, however often it was asked for`);
    assert.equal(answer.overAnHourDown, "nobody", `${list}: nor later in the same outage`);
    assert.equal(answer.databaseBack, both, `${list}: the first page after the database is back has the list`);
    assert.equal(answer.afterAQuietHour, both, `${list}: an old copy with the database well is read again, never answered as nobody`);
    assert.equal(answer.leftDuringAQuietHour, stayed, `${list}: and it is the new list, without the person who left`);
    assert.equal(answer.readsForTwentyTogether, 1, `${list}: twenty pages that find it too old share one read`);
  }
}
