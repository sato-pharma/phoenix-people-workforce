import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  buildDeviceSilentMessage,
  DEVICE_CONTACT_SLUG,
  DEVICE_SILENT_TITLE,
  isDeviceSilent,
  isDeviceWatchHour,
} from "../src/lib/attendance/device-contact.ts";
import { operatorWatchBlocksTelegramFallback } from "../src/lib/notifications/operator-watch-channel-guard.ts";
import { assessJobHeartbeats } from "../src/lib/observability/job-heartbeat-assess.ts";
import { CONTACT_SLUGS, declaredJobSlugs } from "../src/lib/observability/job-schedule.ts";
import { stripComments } from "./support/comment-strip.ts";

// THE SAME-DAY FINGERPRINT ALARM (owner, 2 Jan 2027: "alert me on Telegram when the fingerprint stops").
// Runs the judgement and the wording, and reads the sender as text. It never reaches
// createSystemNotification, so this suite sends nothing.

const read = (path: string) => stripComments(readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n"));

/** What is wrong with the sender, or nothing. A function so the pin can be handed a broken copy. */
function senderProblems(sender: string): string[] {
  const problems: string[] = [];
  const send = sender.indexOf("await createSystemNotification({");
  const before = (needle: string, problem: string) => {
    const at = sender.indexOf(needle);
    if (at < 0 || at > send) problems.push(problem);
  };
  if (send < 0) problems.push("never sends");
  before("if (!isDeviceWatchHour(now)) return", "hours not checked");
  before("!isDeviceSilent(lastContactAt, now)) return", "silence not judged");
  before(".isExpectedWorkingDay) return", "day off not checked");
  before("if (!(await resolveNotificationRoleEnabled(AUDIENCE_KEY))) return", "admin switch not read");
  if (!sender.includes('channels: ["telegram"]') || sender.includes('"email"')) problems.push("not Telegram alone");
  if (!sender.includes('module: "system"')) problems.push("wrong module");
  if (!sender.includes("`attendance-device-silent:${todayIso}:${recipient.hrId}`")) problems.push("not once per person per day");
  return problems;
}

export function runDeviceContactAlertTests() {
  // The real outage: last delivery Wed 30 Dec 23:51 Cairo (21:51 UTC), first watched hour Thu 11:00.
  const lastContact = "2026-12-30T21:51:10.000Z";
  assert.equal(isDeviceWatchHour(new Date("2026-12-31T08:59:00Z")), false, "10:59 Cairo is too early");
  const eleven = new Date("2026-12-31T09:00:00Z");
  assert.equal(isDeviceWatchHour(eleven), true, "11:00 Cairo is watched");
  assert.equal(isDeviceSilent(lastContact, eleven), true, "and that outage is caught then");
  assert.equal(isDeviceWatchHour(new Date("2026-12-31T15:59:00Z")), true, "17:59 Cairo is watched");
  assert.equal(isDeviceWatchHour(new Date("2026-12-31T16:00:00Z")), false, "18:00 Cairo is not");
  assert.equal(isDeviceWatchHour(new Date("2026-07-01T08:00:00Z")), true, "summer time moves with Cairo: 08:00 UTC is 11:00");

  const at = (minutes: number) => new Date(Date.parse(lastContact) + minutes * 60_000);
  assert.equal(isDeviceSilent(lastContact, at(46)), false, "the longest healthy gap measured is not an outage");
  assert.equal(isDeviceSilent(lastContact, at(74)), false);
  assert.equal(isDeviceSilent(lastContact, at(75)), true);
  for (const unknown of [null, "", "not a date"]) {
    assert.equal(isDeviceSilent(unknown, eleven), false, "with nothing recorded yet it stays quiet");
  }

  const message = buildDeviceSilentMessage(lastContact);
  assert.match(message, /on 30 Dec 2026 23:51:10 Cairo\./, "the time he reads is Cairo's");
  assert.match(message, /network cable/, "it says what to check first");
  assert.doesNotMatch(`${DEVICE_SILENT_TITLE} ${message}`, /attendance_|heartbeat|ingest|\b192\.168\./i, "no internal word or address");

  assert.equal(operatorWatchBlocksTelegramFallback("attendance_device_silent"), true, "a failed Telegram send never becomes an email");

  // The row is a contact, not a job: never declared, never judged, never called a retired job.
  assert.ok(CONTACT_SLUGS.has(DEVICE_CONTACT_SLUG), "the two files name the same row");
  assert.ok(!declaredJobSlugs().includes(DEVICE_CONTACT_SLUG), "declared, it would be called stranded every night");
  const row = { firstSeenAt: lastContact, lastDetail: null, lastFailAt: null, lastOutcome: "success" as const, lastSuccessAt: lastContact };
  const verdict = assessJobHeartbeats({
    declarations: [],
    now: eleven,
    rows: [{ ...row, slug: DEVICE_CONTACT_SLUG }, { ...row, slug: "phoenix-really-retired" }],
  });
  assert.deepEqual(verdict.undeclared, ["phoenix-really-retired"]);

  // The wiring.
  const sender = read("../src/lib/attendance/device-contact-alert.ts");
  assert.deepEqual(senderProblems(sender), []);
  assert.ok(sender.includes('EVENT_TYPE = "attendance_device_silent"'), "the guard lists the event the sender uses");
  const route = read("../app/api/attendance/raw-punches/route.ts");
  const stored = route.indexOf("await insertPunches(validated)");
  const stamped = route.indexOf("await recordDeviceContact()");
  assert.ok(stored > 0 && stamped > stored, "a delivery is stamped only after its punches are stored");
  assert.ok(read("../src/lib/notifications/scheduled-processing.ts").includes("runDeviceContactAlert()"), "the five-minute pass runs it");

  // The pin must fire on a broken copy, or it proves nothing.
  const breaks: Array<[string, string, string]> = [
    ["if (!isDeviceWatchHour(now)) return", "if (false) return", "hours not checked"],
    [".isExpectedWorkingDay) return", ".isFuture) return", "day off not checked"],
    ["resolveNotificationRoleEnabled(AUDIENCE_KEY)", "alwaysOn()", "admin switch not read"],
    ['channels: ["telegram"]', 'channels: ["telegram", "email"]', "not Telegram alone"],
    ["${todayIso}:", "", "not once per person per day"],
  ];
  for (const [from, to, problem] of breaks) {
    assert.ok(sender.includes(from), `the break needs its target: ${from}`);
    assert.ok(senderProblems(sender.replace(from, to)).includes(problem), `a sender with "${problem}" is caught`);
  }
}
