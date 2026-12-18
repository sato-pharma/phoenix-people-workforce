import assert from "node:assert/strict";

import { forgetPhoenixCrmConfig, loadPhoenixCrmConfig } from "../src/lib/phoenix-crm/server/settings.ts";
import { withPostgrestStandIn, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * THE CRM SETTINGS SURVIVE A READ THAT FAILS (owner, 18 Dec 2026: "Keep the CRM settings"). Every Phoenix CRM request
 * waits on one shared settings read; on 16 Dec at 16:30 Cairo it stalled and a plan save, a potential save and a
 * pharmacy link all failed in the same second, before writing anything.
 *
 * Run against the PostgREST stand-in, on a clock the test moves:
 *   - a failed read answers with the last settings that were read;
 *   - and asks the database again a few seconds later, never on every request;
 *   - with no earlier read, or one older than six hours, the failure stands;
 *   - after a settings SAVE (forgetPhoenixCrmConfig) the old copy never answers: a changed cap holds at once.
 */
const SETTINGS_ROW = {
  id: 1,
  pm_daily_cap: 7,
  am_daily_cap: 9,
  shared_place_daily_cap: 3,
  offplan_daily_cap: 2,
  offplan_weekly_cap: 5,
  far_apart_km: 40,
  visit_far_meters: 300,
  weak_gps_meters: 150,
  grade_targets: {},
  visit_resend_enabled: true,
};

const reads = (seen: Seen[]) => seen.filter((entry) => entry.kind === "read" && entry.table === "phoenix_crm_settings").length;

export async function runPhoenixCrmSettingsLastGoodTests(): Promise<void> {
  const realNow = Date.now;
  let clock = Date.UTC(2026, 11, 16, 14, 30, 0);
  Date.now = () => clock;
  let failing = false;
  const standIn: StandIn = {
    tables: {
      phoenix_crm_settings: [SETTINGS_ROW],
      phoenix_crm_line_rollout: [{ line_code: "PEDIA", opens_on: "2026-09-01" }],
      phoenix_crm_ramadan_overrides: [],
    },
    failReads: {
      phoenix_crm_settings: () => (failing ? { status: 500, body: { message: "upstream connect error", code: "XX000" } } : null),
    },
  };
  try {
    await withPostgrestStandIn(
      standIn,
      async (seen) => {
        // 1. A good read, then the same read failing once the held copy has aged out.
        assert.equal((await loadPhoenixCrmConfig()).settings.pmDailyCap, 7, "the settings are read");
        clock += 31_000;
        failing = true;
        const kept = await loadPhoenixCrmConfig();
        assert.equal(kept.settings.pmDailyCap, 7, "HEADLINE: a failed read answers with the last settings that were read");
        assert.deepEqual(kept.lineRollout, [{ lineCode: "PEDIA", opensOn: "2026-09-01" }], "the line opening dates with them");
        const afterFailure = reads(seen);

        // 2. Not asked again on every request while the database is struggling; asked again a few seconds later.
        clock += 1_000;
        await loadPhoenixCrmConfig();
        assert.equal(reads(seen), afterFailure, "HEADLINE: the database is not asked on every request while it fails");
        clock += 5_000;
        failing = false;
        standIn.tables.phoenix_crm_settings = [{ ...SETTINGS_ROW, pm_daily_cap: 8 }];
        assert.equal((await loadPhoenixCrmConfig()).settings.pmDailyCap, 8, "a few seconds later it is asked again, and a new value is read");
        assert.equal(reads(seen), afterFailure + 1, "with exactly one more read");

        // 3. A settings save: the old copy never answers for the new value.
        forgetPhoenixCrmConfig();
        failing = true;
        await assert.rejects(loadPhoenixCrmConfig(), "HEADLINE: after a settings save, a failed read fails — never the old cap");

        // 4. A copy older than six hours never answers.
        failing = false;
        await loadPhoenixCrmConfig();
        clock += 6 * 60 * 60 * 1000 + 1_000;
        failing = true;
        await assert.rejects(loadPhoenixCrmConfig(), "a last good copy older than six hours never answers");
      },
      { resets: [forgetPhoenixCrmConfig] },
    );

    // 5. With no earlier read at all, the failure stands, as before.
    forgetPhoenixCrmConfig();
    failing = true;
    await withPostgrestStandIn(
      standIn,
      async () => {
        await assert.rejects(loadPhoenixCrmConfig(), "with nothing read before, a failed read still fails");
      },
      { resets: [forgetPhoenixCrmConfig] },
    );
  } finally {
    Date.now = realNow;
    forgetPhoenixCrmConfig();
  }
}
