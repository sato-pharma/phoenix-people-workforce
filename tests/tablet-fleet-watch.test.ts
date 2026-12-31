import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  assessTabletFleet,
  buildFleetWatchMessage,
  findFleetFaults,
  parseAppBehindCheckIns,
  parseFleetLastGoodRead,
  parseLauncherWantedSince,
  TABLET_APP_BEHIND_CHECK_INS,
  type FleetWatchRead,
  type FleetWatchRow,
} from "../src/lib/devices/headwind/fleet-watch.ts";
import { appsBehindRules, isOlderVersion } from "../src/lib/devices/headwind/fleet-app-updates.ts";
import { fleetWatchIdempotencyKey } from "../src/lib/devices/headwind/fleet-watch-alert.ts";
import { operatorWatchBlocksTelegramFallback } from "../src/lib/notifications/operator-watch-channel-guard.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";

const NOW = Date.parse("2026-11-03T12:00:00Z");
const HOUR = 60 * 60 * 1000;
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString();

function tablet(overrides: Partial<FleetWatchRow> & { deviceNumber: string }): FleetWatchRow {
  return {
    assetTag: `PHX-${overrides.deviceNumber}`,
    holderName: "A Rep",
    lastContactAt: ago(1),
    latitude: 30.05,
    locatedAt: ago(1),
    longitude: 31.24,
    name: overrides.deviceNumber,
    registerStatus: "assigned",
    ...overrides,
  };
}

function answered(rows: FleetWatchRow[], pendingRegistration = 0): FleetWatchRead {
  return { kind: "answered", pendingRegistration, registerError: false, rows };
}

function assess(read: FleetWatchRead, previousDetail: string | null = null) {
  return assessTabletFleet({ firstSeenAt: "2026-11-01T00:00:00Z", nowMs: NOW, previousDetail, read });
}

/**
 * AN APP THE TABLET STOPPED UPDATING (owner, 31 Dec 2026: "Build the alert"). PHX-TAB-0007 skipped every Telegram
 * update for a month after one failed install, checking in every hour the whole time, and nothing said so.
 */
function runAppBehindCases() {
  assert.equal(isOlderVersion("6.9", "6.39"), true, "number by number: build 9 is older than build 39");
  assert.equal(isOlderVersion("583.0.0.39.55", "583.0.0.39.56"), true, "to the last number, however many there are");
  assert.equal(isOlderVersion("13.5", "13.5.0"), false, "a missing number is a zero");
  assert.equal(isOlderVersion("2.26.47.70", "2.26.44.71"), false);
  assert.equal(isOlderVersion("unknown", "1.0"), false, "an unreadable version is never called old");

  const rule = (pkg: string, version: string, action = 1) => ({ action, name: pkg.toUpperCase(), pkg, version });
  const rules = [rule("telegram", "13.3.1"), rule("whatsapp", "2.26.44.71"), rule("position", "1.0.0"), rule("com.hmdm.launcher", "6.51"), rule("netflix", "9.0", 2), rule("nameless", "0x")];
  const reported = [{ pkg: "telegram", version: "13.2.1" }, { pkg: "whatsapp", version: "2.26.47.70" }, { pkg: "com.hmdm.launcher", version: "6.39" }, { pkg: "netflix", version: "1.0" }, { pkg: "nameless", version: null }];
  assert.deepEqual(
    appsBehindRules(reported, rules),
    [
      { name: "POSITION", pkg: "position", running: null, wanted: "1.0.0" },
      { name: "TELEGRAM", pkg: "telegram", running: "13.2.1", wanted: "13.3.1" },
    ],
    "older or missing is behind; newer than the rules, the launcher (its own check), an app the rules remove and one with no version are not",
  );
  assert.deepEqual([appsBehindRules([], rules), appsBehindRules(undefined, rules)], [[], []], "a tablet that sent no app list says nothing either way");

  // Hour by hour, as the watch runs. `contact` says whether the tablet checked in since the run before.
  const telegram = { name: "Telegram", pkg: "org.telegram", running: "13.2.1", wanted: "13.3.1" };
  const run = (hour: number, detail: string | null, contactHour: number, apps = [telegram]) =>
    assessTabletFleet({
      firstSeenAt: new Date(NOW - HOUR).toISOString(),
      nowMs: NOW + hour * HOUR,
      previousDetail: detail,
      read: answered([
        tablet({
          agentVersion: "6.51",
          appsBehind: apps,
          deviceNumber: "0007",
          lastContactAt: new Date(NOW + contactHour * HOUR - 60_000).toISOString(),
          launcherVersion: "6.51",
          locatedAt: new Date(NOW + contactHour * HOUR - 60_000).toISOString(),
        }),
      ]),
    });
  let detail: string | null = null;
  for (let hour = 0; hour < TABLET_APP_BEHIND_CHECK_INS - 1; hour += 1) {
    const early = run(hour, detail, hour);
    assert.deepEqual(early.faults, [], `check-in ${hour + 1}: an update is still allowed to land`);
    detail = early.detail;
  }
  // 🔴 Off for the night: fourteen hours of runs with no new check-in must not become fourteen strikes.
  const lastSeen = TABLET_APP_BEHIND_CHECK_INS - 2;
  for (let hour = lastSeen + 1; hour < lastSeen + 15; hour += 1) {
    const off = run(hour, detail, lastSeen);
    assert.equal(off.faults.some((fault) => fault.kind === "app_behind"), false, `🔴 off for ${hour - lastSeen} h: a tablet that is not on has had no chance to update`);
    detail = off.detail;
  }
  // A slow server in between loses nothing.
  const blip = assessTabletFleet({ firstSeenAt: null, nowMs: NOW + (lastSeen + 15) * HOUR, previousDetail: detail, read: { kind: "transient", message: "timeout" } });
  assert.deepEqual(parseAppBehindCheckIns(blip.detail), parseAppBehindCheckIns(detail), "🔴 a blind run carries the counts forward");
  const back = lastSeen + 16;
  const named = run(back, blip.detail, back);
  assert.deepEqual(
    named.faults.map((fault) => `${fault.deviceNumber}:${fault.kind}:${fault.app?.name}:${fault.running}>${fault.wanted}`),
    ["0007:app_behind:Telegram:13.2.1>13.3.1"],
    `🔴 the check-in after that is number ${TABLET_APP_BEHIND_CHECK_INS}, and the tablet is named`,
  );
  assert.match(named.detail, /1 app update not taken/);
  assert.ok(parseLauncherWantedSince(named.detail).has("6.51") && parseFleetLastGoodRead(named.detail), "the other clocks are still in the same detail");

  const words = buildFleetWatchMessage(named);
  assert.match(words, /• PHX-0007, held by A Rep: Telegram still on 13\.2\.1, its rules want 13\.3\.1\./);
  assert.doesNotMatch(words, /switched off|disabled|tamper|refus/i, "what the tablet did, never what the rep did");
  const missing = { ...named, faults: named.faults.map((fault) => ({ ...fault, running: undefined })) };
  assert.match(buildFleetWatchMessage(missing), /Telegram not installed, its rules want 13\.3\.1/);

  // Said once a day; a second app stuck the same day still gets through.
  const key = (faults: typeof named.faults, day = "2026-11-04") => fleetWatchIdempotencyKey({ faults, unregistered: 0 }, day);
  assert.equal(key(named.faults), key(named.faults));
  assert.notEqual(key(named.faults), key(named.faults, "2026-11-05"), "again the next day while it stands");
  assert.notEqual(key(named.faults), key([...named.faults, { ...named.faults[0], app: { name: "Waze", pkg: "com.waze" } }]), "🔴 a second app on the same tablet");

  // Fixed, or asked for something newer: the count starts again.
  assert.equal(parseAppBehindCheckIns(run(back + 1, named.detail, back + 1, []).detail).size, 0, "caught up: nothing is counted");
  const newer = run(back + 1, named.detail, back + 1, [{ ...telegram, wanted: "13.5.0" }]);
  assert.deepEqual([newer.faults, [...parseAppBehindCheckIns(newer.detail).values()]], [[], [1]], "a new version gets its own chances");

  // A tablet in a cupboard is not judged, and a fleet of stuck tablets never pushes the other clocks out of the detail.
  const cupboard = findFleetFaults([tablet({ appsBehind: [telegram], deviceNumber: "c", holderName: null, registerStatus: "in_stock" })], NOW, new Map(), new Map([["c/org.telegram/13.3.1", 50]]));
  assert.deepEqual(cupboard, []);
  const many = assess(answered(Array.from({ length: 200 }, (_, index) => tablet({ agentVersion: "6.51", appsBehind: [telegram], deviceNumber: `PHX-TAB-${index}` }))), `lastGoodRead=${ago(2)}`);
  assert.ok(many.detail.length < 2_000, `🔴 the heartbeat detail is cut at 2,000 characters; this one is ${many.detail.length}`);
  assert.ok(parseAppBehindCheckIns(many.detail).size > 10);
}

export function runTabletFleetWatchTests() {
  runAppBehindCases();

  // Who it flags.
  const faults = findFleetFaults(
    [
      tablet({ deviceNumber: "fine" }),
      tablet({ deviceNumber: "silent", lastContactAt: ago(73), locatedAt: ago(73) }),
      tablet({ deviceNumber: "never", lastContactAt: null, latitude: null, locatedAt: null, longitude: null }),
      tablet({ deviceNumber: "nofix", locatedAt: ago(73) }),
      tablet({ deviceNumber: "nofix-ever", latitude: null, locatedAt: null, longitude: null }),
      // 🔴 A position with no time of its own HAS been reported — it is an old fix, never "never fixed".
      tablet({ deviceNumber: "undated", locatedAt: null }),
      tablet({ deviceNumber: "edge", lastContactAt: ago(71), locatedAt: ago(71) }),
      tablet({ deviceNumber: "cupboard", holderName: null, lastContactAt: ago(500), latitude: null, locatedAt: null, longitude: null, registerStatus: "in_stock" }),
      tablet({ deviceNumber: "reserved", lastContactAt: ago(500), registerStatus: "reserved" }),
    ],
    NOW,
  );
  // 🔴 `edge` sits one hour inside the 72-hour silence and is still named, for the working-day quiet:
  // NOW here is Tuesday 14:00 Cairo, so 71 hours without a word has swallowed the whole working morning.
  assert.deepEqual(
    faults.map((fault) => `${fault.deviceNumber}:${fault.kind}`),
    ["edge:network_quiet", "never:silent", "nofix:no_fix", "nofix-ever:never_fixed", "silent:silent", "undated:no_fix"],
    "a tablet held by a person, quiet inside the working day or silent or fixless past 72 hours; a tablet in a cupboard is meant to be quiet",
  );

  // Blind means fail.
  assert.equal(assess({ kind: "not_configured" }).outcome, "fail", "no settings means nobody is watching");
  assert.equal(assess({ kind: "refused", message: "status 401" }).outcome, "fail", "a refusal fails at once");
  assert.equal(
    assess({ kind: "answered", pendingRegistration: 0, registerError: true, rows: [tablet({ deviceNumber: "a" })] }).outcome,
    "fail",
    "without the register nothing can be matched to a person",
  );
  assert.equal(assess(answered([])).outcome, "fail", "every tablet vanishing is a blind read, never a clean hour");

  // A timeout logs until the last good read is three hours old, and the clock survives the bad run.
  const good = assess(answered([tablet({ deviceNumber: "a" })]));
  assert.equal(good.outcome, "success");
  assert.equal(parseFleetLastGoodRead(good.detail), new Date(NOW).toISOString(), "a complete read records itself");
  const recent = `lastGoodRead=${ago(2)}`;
  const shortBlip = assess({ kind: "transient", message: "timeout" }, recent);
  assert.equal(shortBlip.outcome, "success", "one slow answer pages nobody");
  assert.equal(parseFleetLastGoodRead(shortBlip.detail), ago(2), "and it does not move the clock");
  assert.equal(assess({ kind: "transient", message: "timeout" }, `lastGoodRead=${ago(4)}`).outcome, "fail", "over three hours fails");

  // A tablet to look at is a finding, not a failed run of this job.
  const finding = assess(answered([tablet({ deviceNumber: "s", lastContactAt: ago(100), locatedAt: ago(100) })], 2));
  assert.equal(finding.outcome, "success");
  assert.equal(finding.faults.length, 1);
  assert.equal(finding.unregistered, 2, "the unregistered count rides along");

  // The words: the tablet's behaviour, never an accusation, and never a claim of what the rep did.
  const message = buildFleetWatchMessage(finding);
  assert.match(message, /PHX-s, held by A Rep/);
  assert.match(message, /2 tablet\(s\) are not in the custody register/);
  assert.doesNotMatch(message, /switched off|disabled|tamper|refus/i);

  // A tablet that never reported a location says so, once a month rather than every day.
  const neverFixed = assess(answered([tablet({ deviceNumber: "n", latitude: null, locatedAt: null, longitude: null })]));
  assert.match(neverFixed.detail, /0 lost their location fix, 1 never reported one/);
  assert.match(buildFleetWatchMessage(neverFixed), /has never reported a location:\n• PHX-n, held by A Rep\./);
  assert.doesNotMatch(buildFleetWatchMessage(neverFixed), /switched off|disabled|tamper|refus/i);
  assert.equal(
    fleetWatchIdempotencyKey(neverFixed, "2026-11-03"),
    fleetWatchIdempotencyKey(neverFixed, "2026-11-30"),
    "a standing no-fix-on-record does not repeat daily",
  );
  assert.notEqual(fleetWatchIdempotencyKey(neverFixed, "2026-11-03"), fleetWatchIdempotencyKey(neverFixed, "2026-12-01"), "but it comes back next month");
  assert.notEqual(
    fleetWatchIdempotencyKey(neverFixed, "2026-11-03"),
    fleetWatchIdempotencyKey({ faults: [...neverFixed.faults, { ...neverFixed.faults[0], deviceNumber: "m" }], unregistered: 0 }, "2026-11-03"),
    "a new tablet with none still gets through",
  );
  assert.notEqual(
    fleetWatchIdempotencyKey({ faults: [...neverFixed.faults, ...finding.faults], unregistered: 0 }, "2026-11-03"),
    fleetWatchIdempotencyKey({ faults: [...neverFixed.faults, ...finding.faults], unregistered: 0 }, "2026-11-04"),
    "a silent tablet beside it keeps the daily line",
  );

  // The key: a standing fault says it once a Cairo day, a new tablet gets through, an unregistered count alone speaks when it changes.
  const one = { faults: finding.faults, unregistered: 0 };
  assert.notEqual(fleetWatchIdempotencyKey(one, "2026-11-03"), fleetWatchIdempotencyKey(one, "2026-11-04"), "once per day");
  assert.equal(
    fleetWatchIdempotencyKey({ faults: [], unregistered: 2 }, "2026-11-03"),
    fleetWatchIdempotencyKey({ faults: [], unregistered: 2 }, "2026-11-04"),
    "an unchanged unregistered count does not repeat daily",
  );
  assert.notEqual(
    fleetWatchIdempotencyKey({ faults: [], unregistered: 2 }, "2026-11-03"),
    fleetWatchIdempotencyKey({ faults: [], unregistered: 2 }, "2026-12-01"),
    "a count that returns to an earlier number is not silent for good",
  );
  assert.equal(operatorWatchBlocksTelegramFallback("tablet_fleet_watch"), true, "a failed Telegram send never becomes an email");

  // It tells the Super Admin alone, never by email, and it touches no tablet.
  const alert = readFileSync("src/lib/devices/headwind/fleet-watch-alert.ts", "utf8");
  assert.match(alert, /hrIdsForRoles\(\["Super Admin"\]\)/, "the Super Admin alone: reps never see any sign of it");
  assert.match(alert, /channels: \["in_app", "telegram", "push"\]/, "never email");
  const route = readFileSync("app/api/cron/tablet-fleet-watch/route.ts", "utf8");
  assert.match(route, /Promise\.all\(\[getHeadwindFleet\(\), readTabletAppsBehind\(\)\]\)/, "it reads the fleet and its apps in one try, so an unread app list is a blind run");
  const apps = readFileSync("src/lib/devices/headwind/fleet-app-updates.ts", "utf8");
  for (const source of [route, apps.replace(/\/\*\*[\s\S]*?\*\//g, ""), readFileSync("src/lib/devices/headwind/fleet-watch.ts", "utf8").replace(/\/\*\*[\s\S]*?\*\//g, ""), alert.replace(/\/\*\*[\s\S]*?\*\//g, "")]) {
    assert.doesNotMatch(source, /callHeadwind|sync\/configuration|rest\/[a-z/]*notifications|registerTablet|recordHeadwind/, "the watch never writes to a tablet or the register");
  }

  // The paperwork a new cron needs.
  assert.equal(findAccessRegistryEntry("/api/cron/tablet-fleet-watch", "GET")?.authMode, "cron-secret");
}
