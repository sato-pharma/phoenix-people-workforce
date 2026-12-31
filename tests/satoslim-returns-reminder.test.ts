import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { outboundCalls, withPostgrestStandIn, type Row, type Seen } from "./support/postgrest-stand-in.ts";

import { JOB_SCHEDULES } from "../src/lib/observability/job-schedule.ts";
import { sendSatoslimReturnsReminder, SATOSLIM_RETURNS_UPLOAD_PATH, type SatoslimReturnsReminderResult } from "../src/lib/satoslim-orders/returns-reminder.ts";

/**
 * EVERY DAY AT 11:00 CAIRO AN EMAIL REMINDS OF-0001, COPIED TO THE FINANCE AND ADMIN MANAGER, TO UPLOAD THE
 * SATOSLIM RETURNS TO PHOENIX (owner, 22 Dec 2026).
 *
 * The real sender runs against the in-memory PostgREST and the mail provider's call is read as it would have left:
 * who it is addressed to, what it says, and its once-a-day key. Nothing leaves the machine.
 */

const PROVIDER_HOST = "api.resend.com";
const MAIL_ON: Record<string, string> = {
  EMAIL_NOTIFICATIONS_ENABLED: "true",
  NOTIFICATION_EMAIL_FROM: "Phoenix Workforce <hr@stand-in.invalid>",
  PHOENIX_EMAIL_DELIVERY_MODE: "production",
  PHOENIX_EMAIL_FORCE_TESTING: "false",
  RESEND_API_KEY: "re_stand_in_never_sent",
};

const person = (hrId: string, email: string, status = "active"): Row => ({
  employment_status: status,
  full_name: `Stand-in ${hrId}`,
  hr_id: hrId,
  manager_hr_id: hrId === "OF-0001" ? "B-185" : null,
  work_email: email,
});

const TO = "stand-in.aqladios@satopharma.com";
const CC = "stand-in.finance@satopharma.com";
const others = [person("AA", "stand-in.ceo@satopharma.com"), person("B-10", "stand-in.hr@satopharma.com"), person("A-9", "stand-in.marketing@satopharma.com")];

type Mail = { to: string[]; cc: string[]; bcc: string[]; subject: string; html: string; text: string; key: string };

async function run(employees: Row[], now: Date, templates: Row[] = []): Promise<{ result: SatoslimReturnsReminderResult; mails: Mail[] }> {
  let result: SatoslimReturnsReminderResult | null = null;
  const saved = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = () => undefined;
  let seen: Seen[];
  try {
    seen = await withPostgrestStandIn(
      { tables: { employees, email_templates: templates }, outbound: (call) => (call.target === PROVIDER_HOST ? { status: 200, body: { id: "stand-in-message" } } : null) },
      async () => {
        result = await sendSatoslimReturnsReminder(now);
      },
      { env: MAIL_ON },
    );
  } finally {
    Object.assign(console, saved);
  }
  const list = (value: unknown) => (Array.isArray(value) ? value : value ? [value] : []).map(String);
  const mails = outboundCalls(seen)
    .filter((call) => call.target === PROVIDER_HOST)
    .map((call) => {
      const body = (typeof call.body === "string" ? JSON.parse(call.body) : call.body) as Record<string, unknown>;
      return { to: list(body.to), cc: list(body.cc), bcc: list(body.bcc), subject: String(body.subject), html: String(body.html), text: String(body.text), key: call.headers.get("idempotency-key") ?? "" };
    });
  assert.ok(result, "the sender answered");
  return { result, mails };
}

export async function runSatoslimReturnsReminderTests() {
  // ── To OF-0001, CC the Finance and Admin Manager, nobody else ───────────────────────────────────
  // 09:00 UTC on 23 Dec is 11:00 in Cairo (winter time).
  const at11 = new Date("2026-12-23T09:00:00Z");
  const staff = [person("OF-0001", TO), person("B-185", CC), ...others];
  const { result, mails } = await run(staff, at11);
  assert.deepEqual(result, { sent: true, day: "2026-12-23" });
  assert.equal(mails.length, 1, "one email");
  const [mail] = mails;
  assert.deepEqual([mail.to, mail.cc, mail.bcc], [[TO], [CC], []], "to Abdelnaser Aqladios, copied to the Finance and Admin Manager, and to nobody else");

  // ── What it says ───────────────────────────────────────────────────────────────────────────────────
  assert.equal(mail.subject, "تذكير: رفع مرتجعات Satoslim على فينيكس · الأربعاء، 23 ديسمبر 2026");
  for (const part of [mail.html, mail.text]) {
    assert.ok(part.includes("إذا كانت هناك أي مرتجعات لـ Satoslim، يرجى عدم نسيان رفعها على فينيكس اليوم."));
    assert.ok(!part.includes("{{"), "no token is left unfilled");
  }
  // The test loader stubs the shared plain-text layout, so the rest is read on the HTML.
  assert.ok(mail.html.includes(">الأستاذ أحمد، تحية طيبة،</p>"), "it greets Mr Abdelnaser");
  assert.ok(mail.html.includes("إذا لم توجد مرتجعات، فلا يلزم أي إجراء."));
  assert.ok(mail.html.includes(`href="https://phoenix-hr.satopharma.com${SATOSLIM_RETURNS_UPLOAD_PATH}"`), "the button opens the upload box");
  assert.ok(mail.html.includes(">Satoslim</p>") && mail.html.includes(">التذكير اليومي بالمرتجعات</p>"), "Satoslim's own dress, under its own name");

  // Owner, 22 Dec 2026: "make it arabic": the whole sheet, right to left, with no English sentence left from the report's dress.
  assert.match(mail.html, /<html lang="ar" dir="rtl">/);
  assert.match(mail.html, /<table class="ss-shell" role="presentation" dir="rtl"/, "the direction is on the table too: Gmail drops it from <html>");
  for (const english of ["THE ORDERS OF", "Best regards", "Confidential", "Easy Orders", "Dear "]) {
    assert.ok(!mail.html.includes(english), `no "${english}" in the Arabic email`);
  }
  // Arabic letters are joined: a spaced-out Arabic label falls apart.
  for (const [, style, words] of mail.html.matchAll(/style="([^"]*)"[^>]*>([^<]+)</g)) {
    if (/[\u0600-\u06FF]/.test(words)) assert.ok(!/letter-spacing:[1-9]/.test(style), `no letter-spacing on "${words.trim()}"`);
  }

  // ── Once a day: the key is the Cairo day, not the UTC one ──────────────────────────────────────────
  const again = await run(staff, new Date("2026-12-23T09:40:00Z"));
  assert.ok(mail.key && again.mails[0].key === mail.key, "a retry the same day carries the same key");
  const lateNight = await run(staff, new Date("2026-12-23T22:30:00Z"));
  assert.equal(lateNight.result.day, "2026-12-24", "00:30 in Cairo is already the next day");
  assert.notEqual(lateNight.mails[0].key, mail.key);
  assert.equal((await run(staff, new Date("2026-12-25T09:00:00Z"))).mails.length, 1, "Friday too: every day");

  // ── Nobody to remind is said, never sent to somebody else ──────────────────────────────────────────
  const left = await run([person("OF-0001", TO, "resigned"), person("B-185", CC), ...others], at11);
  assert.equal(left.result.sent, false);
  assert.equal(left.mails.length, 0, "a leaver is not mailed, and the copy does not go alone");

  // ── The schedule: 11:00 Cairo, every day, in both places that hold it ───────────────────────────────
  const job = JOB_SCHEDULES.find((entry) => entry.slug === "phoenix-satoslim-returns-reminder");
  assert.equal(job && "schedule" in job ? job.schedule : null, "0 11 * * *");
  const sync = readFileSync("scripts/cronjob-sync.mjs", "utf8");
  const row = sync.slice(sync.indexOf('"satoslim-returns-reminder": {'));
  assert.ok(row.slice(0, row.indexOf("requestTimeout")).includes("schedule: { hours: [11], minutes: [0], mdays: [-1], months: [-1], wdays: [-1] }"), "cron-job.org fires it at 11:00 every day");

  // ── The button's target is on the page ─────────────────────────────────────────────────────────────
  assert.ok(readFileSync("src/components/admin/satoslim/satoslim-dashboard.tsx", "utf8").includes(`id="${SATOSLIM_RETURNS_UPLOAD_PATH.split("#")[1]}"`));
}
