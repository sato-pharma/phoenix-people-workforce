import { strict as assert } from "node:assert";

import { readFileSync } from "node:fs";

import { CEO_PLATFORM_SECTIONS } from "../src/lib/ceo/command-center.ts";
import { publishedManagerLinkageRecords } from "../src/lib/ceo/published-closing-sales.ts";
import type { AchievementRow } from "../src/lib/sales/monthly-targets.ts";
import { resolveDestinationCoords } from "../src/lib/outstation/destination-geocode.ts";
import { isNonTravelDestinationLabel, nonTravelDestinationLabel } from "../src/lib/outstation/non-travel-expense.ts";
import { emptyPlatformMetrics, getPlatformMetrics } from "../src/lib/platform/metrics.ts";

/**
 * /admin READS ONLY WHAT IT SHOWS (18 Dec 2026, "Find the /admin delay").
 *
 * Measured against production that day, /admin's top band took 9–14 s, and two of its costs drew
 * nothing on the screen:
 *
 * 1. The CEO overview it is built on asked `getPlatformMetrics` for all nine sections and showed
 *    four. Leave alone rebuilt the whole leave report (4.3 s); expenses, recruitment, lifecycle risk
 *    and communication were read and dropped. With `sections` the top band fell to 5.7 s.
 * 2. The expense map sent a Meeting or Other expense's "destination" — "Meeting expense (no
 *    travel)", "Other expense (no travel)" — to Google and then to the free OpenStreetMap geocoder
 *    on EVERY load: four lookups a load, each answered with "Egypt", discarded and never cached.
 *
 * 3. The overview's one sales figure, the "Sales linkage" bar, came from the sales section, which
 *    builds the whole sales dashboard: 3.2 to 4.1 s of the CEO top band. It now comes from the
 *    published closing the page already reads (same figure on production: 18 of 23 managers).
 *
 * The first two are pinned by BEHAVIOUR, with `fetch` replaced by a counter that refuses every call: a read
 * that should not happen shows up as a fetch or as a section named unavailable.
 */

const SUPER_ADMIN = { hrId: "B-10", role: "Super Admin", scope: "system", source: "session" } as const;

async function withFetchCounted<T>(body: (calls: string[]) => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = (async (input: unknown) => {
    calls.push(String((input as { url?: string })?.url ?? input));
    throw new TypeError("fetch refused by admin-landing-slim-reads.test.ts");
  }) as typeof fetch;
  try {
    return await body(calls);
  } finally {
    globalThis.fetch = original;
  }
}

async function testUnaskedPlatformSectionsAreNeverRead() {
  await withFetchCounted(async (calls) => {
    const metrics = await getPlatformMetrics(SUPER_ADMIN, { sections: [] });
    assert.deepEqual(calls, [], "no section was asked, so nothing may be fetched");
    assert.deepEqual(
      metrics.dataUnavailable,
      [],
      "a section that was not asked is not unavailable — naming it would put a false notice on the page",
    );
    const empty = emptyPlatformMetrics();
    assert.deepEqual(metrics.leave, empty.leave, "an unasked section comes back as its empty default");
    assert.deepEqual(metrics.expenses, empty.expenses);
  });

  // The other half: an asked section IS still read. With every fetch refused (or no database on
  // CI) a read either reaches fetch or is named unavailable — never neither.
  await withFetchCounted(async (calls) => {
    const metrics = await getPlatformMetrics(SUPER_ADMIN, { sections: ["leave"] });
    assert.ok(
      calls.length > 0 || metrics.dataUnavailable.includes("Leave metrics unavailable."),
      "an asked section must be read",
    );
    assert.ok(
      metrics.dataUnavailable.every((line) => line === "Leave metrics unavailable."),
      `only the asked section may be named unavailable, got ${JSON.stringify(metrics.dataUnavailable)}`,
    );
  });
}

function testTheCeoOverviewAsksForTheThreeSectionsItShows() {
  // workforce (headcount), payroll, attendance (the readiness bar). Sales is gone: its one figure on
  // the overview, the linkage bar, is read from the published closing.
  assert.deepEqual([...CEO_PLATFORM_SECTIONS].sort(), ["attendance", "payroll", "workforce"]);
  for (const unshown of ["sales", "leave", "expenses", "recruitment", "lifecycleRisk", "communication"]) {
    assert.ok(
      !(CEO_PLATFORM_SECTIONS as readonly string[]).includes(unshown),
      `${unshown} is not on the CEO overview, so /admin must not pay for it`,
    );
  }
}

function achievementRow(partial: Partial<AchievementRow> & Pick<AchievementRow, "period" | "lineCode">): AchievementRow {
  return {
    regionCode: "CA", areaCode: "CA1", areaState: null, isOther: false, repSeatId: null, repHrId: null,
    dmSeatId: null, dmHrId: null, productCode: "P001", actualUnits: 10, actualValue: 100, targetUnits: null,
    targetValue: null, achievementValue: null, achievementUnits: null, hasTarget: false, hasActual: true,
    ...partial,
  };
}

function testTheLinkageBarReadsThePublishedClosing() {
  const keys = new Set(["cns", "pedia", "anti_infective"].flatMap((line) => [`${line}|2026-09`, `${line}|2026-10`]));
  const records = publishedManagerLinkageRecords({
    rows: [
      achievementRow({ period: "2026-10", lineCode: "cns", repHrId: "cn-0013", dmHrId: " b-23 " }),
      achievementRow({ period: "2026-09", lineCode: "pedia", dmHrId: "PD-0012" }),
      // Dropped: Head Office is no tracked line; November is published nowhere; 2025 is another year.
      achievementRow({ period: "2026-10", lineCode: "head_office", dmHrId: "B-1" }),
      achievementRow({ period: "2026-11", lineCode: "cns", dmHrId: "B-2" }),
      achievementRow({ period: "2025-12", lineCode: "cns", dmHrId: "B-3" }),
    ],
    publishedKeys: keys,
    now: new Date("2026-11-27T10:00:00Z"),
  });
  assert.deepEqual(
    records.map((record) => [record.managerHrId, record.employeeHrId, record.period]),
    [["B-23", "CN-0013", "2026-10"], ["PD-0012", null, "2026-09"]],
    "only the published months of the tracked lines, HR ids upper-cased as the dashboard carries them",
  );
  assert.ok(records.every((record) => record.validationState === "valid" && record.line), "every record names its line");
  assert.deepEqual(publishedManagerLinkageRecords({ rows: [], publishedKeys: new Set(), now: new Date() }), []);

  // The overview never goes back to the sales section for the bar.
  const source = readFileSync(new URL("../src/lib/ceo/command-center.ts", import.meta.url), "utf8");
  assert.ok(!/\.sales\.dataQualityRate/.test(source), "command-center.ts must not read sales.dataQualityRate");
  assert.equal((source.match(/managerLinkageRate/g) ?? []).length >= 2, true, "both health builds read managerLinkageRate");
}

async function testNonTravelLabelsAreNeverGeocoded() {
  assert.equal(isNonTravelDestinationLabel(nonTravelDestinationLabel("meeting")), true);
  assert.equal(isNonTravelDestinationLabel(nonTravelDestinationLabel("other")), true);
  assert.equal(isNonTravelDestinationLabel("  OTHER   expense (no travel) "), true, "case and spacing do not matter");
  assert.equal(isNonTravelDestinationLabel("Beni Suef"), false, "a real town is still looked up");
  assert.equal(isNonTravelDestinationLabel(""), false);
  assert.equal(isNonTravelDestinationLabel(null), false);

  await withFetchCounted(async (calls) => {
    const coords = await resolveDestinationCoords([
      "Meeting expense (no travel)",
      "Other expense (no travel)",
      "meeting expense (no travel)",
    ]);
    assert.equal(coords.size, 0, "a label that names no place has no coordinates");
    assert.deepEqual(calls, [], "no cache read, no Google, no OpenStreetMap for a label that names no place");
  });
}

export async function runAdminLandingSlimReadsTests() {
  await testUnaskedPlatformSectionsAreNeverRead();
  testTheCeoOverviewAsksForTheThreeSectionsItShows();
  testTheLinkageBarReadsThePublishedClosing();
  await testNonTravelLabelsAreNeverGeocoded();
}
