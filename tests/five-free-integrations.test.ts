import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { jobSchedulesFor } from "../src/lib/observability/job-schedule.ts";
import { decideStandbyAction, STANDBY_SWEEP_STALE_MINUTES, STANDBY_TICK_SLUG } from "../src/lib/observability/standby-scheduler.ts";
import { buildContactVCard, vCardFileName, vCardPhone } from "../src/lib/employees/vcard.ts";
import { placeEmbedUrl } from "../src/lib/maps/place-embed.ts";
import { PLACE_EMBED_FRAME_SRC, pageContentSecurityPolicy } from "../src/lib/security/content-security-policy.ts";
import { renderTeamLeaveFeed, teamLeaveFeedPath } from "../src/lib/vacation/team-leave-ics.ts";
import { stripComments } from "./support/comment-strip.ts";

// FIVE FREE INTEGRATIONS (owner, 15 Dec 2026): the vCard "Save contact", the team-leave calendar feed,
// the Maps Embed place view and the Cloudflare standby scheduler. (The fifth, Cloudflare DMARC
// Management, is DNS, not code.)

function vcardTests() {
  const card = buildContactVCard({
    displayName: "Rabo Abdelazim",
    email: "rabo.abdelazim@satopharma.com",
    jobTitle: "Senior Medical Representative",
    mobile: "01280955558",
    placeLabel: "Sales · CNS; Cairo",
  });
  assert.ok(card.startsWith("BEGIN:VCARD\r\nVERSION:3.0\r\n"), "vCard 3.0, the version every phone imports, with CRLF lines");
  assert.ok(card.endsWith("END:VCARD\r\n"));
  assert.match(card, /\r\nTEL;TYPE=CELL,VOICE:\+201280955558\r\n/, "an Egyptian mobile is stored in its +20 form");
  assert.match(card, /\r\nEMAIL;TYPE=INTERNET,WORK:rabo\.abdelazim@satopharma\.com\r\n/);
  assert.match(card, /\r\nN;CHARSET=UTF-8:Abdelazim;Rabo;;;\r\n/, "the family name is the last word");
  assert.match(card, /ORG;CHARSET=UTF-8:Sato Pharma;Sales · CNS\\; Cairo/, "a semicolon inside a value is escaped");
  const keys = card.split("\r\n").filter(Boolean).map((line) => line.split(/[;:]/)[0]);
  assert.deepEqual(
    [...new Set(keys)].sort(),
    ["BEGIN", "EMAIL", "END", "FN", "N", "ORG", "TEL", "TITLE", "VERSION"],
    "the card carries only what the quick card shows: no address, birthday, note or photo",
  );
  const arabic = buildContactVCard({ displayName: "رنا عادل عبد المولى علي محمد إبراهيم السيد", email: null, jobTitle: null, mobile: null, placeLabel: null });
  for (const line of arabic.split("\r\n")) {
    assert.ok(new TextEncoder().encode(line).length <= 75, "every physical line is at most 75 octets, Arabic included");
  }
  assert.ok(!/TEL|EMAIL/.test(arabic), "no phone or email line when the card has none");
  assert.equal(vCardPhone(null), null);
  assert.equal(vCardFileName('Rabo / "Abdelazim"'), "Rabo Abdelazim.vcf");
}

function teamLeaveTests() {
  assert.equal(teamLeaveFeedPath("abc"), "/api/vacation/team-leave-calendar/ics/abc");
  const ics = renderTeamLeaveFeed(
    [
      { dayPartLabel: "Full day", endDate: "2026-12-17", id: "a1", name: "Rabo Abdelazim", startDate: "2026-12-15" },
      { dayPartLabel: "First half", endDate: "2026-12-20", id: "a2", name: "Omar; Ali", startDate: "2026-12-20" },
    ],
    new Date("2026-12-15T08:00:00Z"),
  );
  assert.match(ics, /DTSTART;VALUE=DATE:20261215\r\nDTEND;VALUE=DATE:20261218\r\n/, "an all-day DTEND is the day AFTER the last day off");
  assert.match(ics, /SUMMARY:Rabo Abdelazim: on leave\r\n/);
  assert.match(ics, /SUMMARY:Omar\\; Ali: on leave \(First half\)\r\n/, "a half day says which half; text is escaped");
  assert.equal((ics.match(/TRANSP:TRANSPARENT/g) ?? []).length, 2, "a teammate's leave never blocks the manager's own diary");
  assert.ok(!/annual|sick|casual|emergency|vacation_type/i.test(ics), "the feed never names the leave type");
  const source = stripComments(readFileSync("src/lib/vacation/team-leave-ics.ts", "utf8"));
  assert.ok(!source.includes("vacation_type"), "the feed's own read never selects the leave type");
  assert.match(source, /\.eq\("status", "approved"\)/, "only APPROVED leave reaches a calendar");
  const redact = readFileSync("src/lib/error-monitor/redact-route.ts", "utf8");
  assert.ok(redact.includes('"/api/vacation/team-leave-calendar/ics"'), "the feed token is redacted from the error log");
}

function placeEmbedTests() {
  const url = placeEmbedUrl(30.0444, 31.2357, "KEY");
  assert.equal(url, "https://www.google.com/maps/embed/v1/place?key=KEY&q=30.044400%2C31.235700&zoom=16");
  assert.equal(placeEmbedUrl(null, 31, "KEY"), null);
  assert.equal(placeEmbedUrl(30, 31, ""), null, "no key, no map — never a broken frame");
  assert.equal(placeEmbedUrl(95, 31, "KEY"), null);
  const env = { allowedOrigins: "", isProduction: true };
  assert.ok(pageContentSecurityPolicy("/customer-360/abc", "n", env).endsWith(PLACE_EMBED_FRAME_SRC), "Customer 360 may frame Google's map");
  assert.ok(pageContentSecurityPolicy("/hr/customer-360/abc", "n", env).endsWith(PLACE_EMBED_FRAME_SRC));
  assert.ok(!pageContentSecurityPolicy("/admin", "n", env).includes("www.google.com"), "no other page may frame www.google.com");
  assert.ok(readFileSync("next.config.ts", "utf8").includes(`contentSecurityPolicy.concat("${PLACE_EMBED_FRAME_SRC}")`), "next.config.ts carries the same directive");
}

function standbyTests() {
  const now = Date.parse("2026-12-15T10:00:00Z");
  assert.deepEqual(decideStandbyAction("2026-12-15T09:50:00Z", now), { action: "none", sweepAgeMinutes: 10 }, "a fresh sweep: the standby does nothing");
  assert.equal(decideStandbyAction(new Date(now - STANDBY_SWEEP_STALE_MINUTES * 60_000).toISOString(), now).action, "none");
  assert.equal(decideStandbyAction(new Date(now - (STANDBY_SWEEP_STALE_MINUTES + 1) * 60_000).toISOString(), now).action, "fire_sweep", "an overdue sweep is started");
  assert.equal(decideStandbyAction(null, now).action, "fire_sweep", "no record at all fires, never stays silent");
  assert.equal(decideStandbyAction("not a date", now).action, "fire_sweep");
  for (const split of [true, false]) {
    const declared = jobSchedulesFor(split).find((job) => job.slug === STANDBY_TICK_SLUG);
    assert.equal(declared?.schedule, "*/10 * * * *", "the standby tick is declared, so the sweep notices the Worker stopping");
  }
  const wrangler = readFileSync("cloudflare/standby-scheduler/wrangler.toml", "utf8");
  assert.match(wrangler, /crons = \["\*\/10 \* \* \* \*"\]/, "the Worker's own clock matches the declaration");
  assert.match(wrangler, /PHOENIX_URL = "https:\/\/phoenix-hr\.satopharma\.com"/, "the Worker calls production, never staging");
  assert.ok(!/CRON_SECRET\s*=/.test(wrangler), "the secret is never written into the Worker's config");
}

export function runFiveFreeIntegrationsTests() {
  vcardTests();
  teamLeaveTests();
  placeEmbedTests();
  standbyTests();
}
