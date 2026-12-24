import assert from "node:assert/strict";

import { GET } from "../app/api/cron/production-planning-reorder/route.ts";
import { checkDurableEmailFollowUp } from "../src/lib/notifications/durable-email-follow-up.ts";
import { processNotificationOutbox } from "../src/lib/notifications/email.ts";
import { checkProductionAlarmRetry, productionAlarmEmailOutcome } from "../src/lib/production-planning/alarm-email-retry.ts";
import { outboundCalls, withPostgrestStandIn, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * THE TWO PRODUCTION PLANNER ALERTS SURVIVE AN EMAIL PROVIDER THAT DOES NOT ANSWER (owner, 24 Dec 2026:
 * "Fix the alerts"). At 06:11 that morning the provider timed out: the reorder email was lost for the
 * day, and the expiry check behind it was never asked. What this holds, on the REAL route, sweeps,
 * outbox and drain against tables in memory:
 *
 *  1. a send that fails leaves the email in the outbox and says it is waiting, never that it went;
 *  2. the outbox sends it later, once, and the module's own record then says it was sent;
 *  3. the expiry check runs whatever the reorder check came to;
 *  4. nothing goes late once he has switched the alert off, or on another day.
 */

const SECRET = "test-cron-secret-for-the-production-alerts";
const ENV: Record<string, string> = {
  APP_ENV: "test",
  BREVO_API_KEY: "",
  CRON_SECRET: SECRET,
  EMAIL_NOTIFICATIONS_ENABLED: "true",
  PHOENIX_EMAIL_DELIVERY_MODE: "testing",
  PHOENIX_EMAIL_TEST_RECIPIENTS: "planner@satopharma.com",
  RESEND_API_KEY: "test-provider-key",
};

const cairoDay = (daysFromNow = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(new Date(Date.now() + daysFromNow * 86_400_000));

/** One syrup, one material: a hundredth of a run in stock, in a lot that dies in twenty days. Both alerts have news. */
function world(provider: (seen: Seen) => number, settings: Row = {}): StandIn {
  const template = (key: string): Row => ({
    body_html: "{{detailsTable}}", body_text: "{{detailsTableText}}", is_active: true, subject: "{{subject}}", template_key: key, template_name: key,
  });
  const standIn: StandIn = {
    // The outbox's own unique key, as production has it: the same email twice is one row.
    failWrites: {
      notification_outbox: (seen) =>
        seen.method === "POST" && standIn.tables.notification_outbox.some((row) => row.dedupe_key === (seen.body as Row).dedupe_key)
          ? { body: { code: "23505", message: "duplicate key value violates unique constraint" }, status: 409 }
          : null,
    },
    outbound: (seen) => {
      if (seen.target !== "api.resend.com") return null;
      if (seen.method !== "POST") return { body: { last_event: "delivered" }, status: 200 };
      const status = provider(seen);
      return { body: status === 200 ? { id: "provider-message-1" } : { message: "the provider did not answer" }, status };
    },
    tables: {
      email_template_recipient_rules: [],
      email_templates: [template("production_planning_reorder"), template("production_planning_expiry")],
      employees: [],
      notification_outbox: [],
      prodplan_alarm_events: [],
      prodplan_compositions: [{
        basis: "per_packaging_set", effective_from: "2026-01-01", effective_to: null, id: "composition-1", material_id: "material-1", overage_pct: "0",
        product_id: "product-1", qty_per_basis: "10", supplier: "sato", unit_kind: "mass",
      }],
      prodplan_expiry_events: [],
      prodplan_fx_rates: [],
      prodplan_locations: [{ code: "STORE", id: "location-1", is_active: true, is_factory: true, name_ar: "Store", name_en: "Store", sort_order: 1 }],
      prodplan_material_prices: [],
      prodplan_materials: [{
        base_per_display: "1000", base_unit: "g", code: "EXTRACT", display_unit: "kg", id: "material-1", is_active: true, is_imported: true, lead_time_days: 180,
        name_ar: "Extract", name_en: "Extract", reorder_cover_runs: null, sort_order: 1, unit_kind: "mass",
      }],
      prodplan_product_materials: [{ is_active: true, material_id: "material-1", product_id: "product-1", sort_order: 1, supplier: null }],
      prodplan_products: [{
        code: "SYRUP", default_sample_units: 0, dose_ml: 5, factory_location_id: "location-1", good_unit_ml: 100, id: "product-1", is_active: true,
        measure_unit: "ml", name_ar: "Syrup", name_en: "Syrup", run_volume_ml: 100_000, sample_unit_ml: 5, units_per_box: 1, whole_runs_only: true,
      }],
      prodplan_run_materials: [],
      prodplan_runs: [],
      prodplan_settings: [{
        alarm_dry_run: false, alarm_enabled: true, alarm_last_sent_on: null, default_overage_pct: "0", expiry_alarm_dry_run: false, expiry_alarm_enabled: true,
        expiry_last_sent_on: null, expiry_warn_days: 180, id: 1, reorder_cover_runs: "1", ...settings,
      }],
      prodplan_stock_entries: [{
        as_of_date: cairoDay(-1), created_at: new Date(Date.now() - 86_400_000).toISOString(), expiry_date: cairoDay(20), id: "stock-1", location_id: "location-1",
        material_id: "material-1", qty: "100", source: "own_count", unit_kind: "mass",
      }],
    },
  };
  return standIn;
}

type Answer = { emailQueued?: boolean; emailSent?: boolean; expiry?: { emailQueued?: boolean; emailSent?: boolean; error?: string; lots?: number }; success?: boolean };

const inMemory = (standIn: StandIn, body: (seen: Seen[]) => Promise<void>) => withPostgrestStandIn(standIn, body, { env: ENV });
const sentTo = (seen: Seen[]) => outboundCalls(seen).filter((call) => call.target === "api.resend.com" && call.method === "POST");

async function morning(): Promise<{ answer: Answer; status: number }> {
  const response = await GET(new Request("https://phoenix.test/api/cron/production-planning-reorder", { headers: { authorization: `Bearer ${SECRET}` } }));
  return { answer: (await response.json()) as Answer, status: response.status };
}

/** The outbox's own clock: every waiting email is due now. */
function makeDue(standIn: StandIn) {
  for (const row of standIn.tables.notification_outbox) if (row.next_attempt_at) row.next_attempt_at = new Date(Date.now() - 1000).toISOString();
}

const statuses = (standIn: StandIn) => standIn.tables.notification_outbox.map((row) => row.status);
const settingsOf = (standIn: StandIn) => standIn.tables.prodplan_settings[0];
const emailed = (standIn: StandIn, table: string) => standIn.tables[table].map((row) => row.email_sent ?? false);

export async function runProductionAlarmEmailRetryTests() {
  // An ordinary morning: both go at once, both are recorded, and a second run of the job sends nothing twice.
  let standIn = world(() => 200);
  await inMemory(standIn, async (seen) => {
    const { answer, status } = await morning();
    assert.equal(status, 200);
    assert.deepEqual([answer.emailSent, answer.emailQueued, answer.expiry?.emailSent, answer.expiry?.emailQueued], [true, false, true, false]);
    assert.equal(sentTo(seen).length, 2);
    await morning();
    assert.equal(sentTo(seen).length, 2, "the job run again the same morning reaches nobody twice");
  });
  assert.deepEqual([settingsOf(standIn).alarm_last_sent_on, settingsOf(standIn).expiry_last_sent_on], [cairoDay(), cairoDay()]);

  // 24 Dec 2026: the provider does not answer.
  let provider = 503;
  standIn = world(() => provider);
  await inMemory(standIn, async (seen) => {
    const { answer, status } = await morning();
    assert.equal(status, 200, "an email that is waiting is not a failed job");
    assert.deepEqual([answer.emailSent, answer.emailQueued], [false, true], "the reorder email is waiting, and nobody is told it went");
    assert.deepEqual([answer.expiry?.lots, answer.expiry?.emailSent, answer.expiry?.emailQueued], [1, false, true], "the expiry check still ran");
    assert.deepEqual(statuses(standIn), ["failed", "failed"], "both are kept in the outbox");
    assert.deepEqual([emailed(standIn, "prodplan_alarm_events"), emailed(standIn, "prodplan_expiry_events")], [[false], [false]]);
    assert.deepEqual([settingsOf(standIn).alarm_last_sent_on, settingsOf(standIn).expiry_last_sent_on], [null, null]);
    assert.deepEqual([settingsOf(standIn).alarm_last_evaluated_on, settingsOf(standIn).expiry_last_evaluated_on], [cairoDay(), cairoDay()], "it did look");

    // Minutes later the provider is back: each email goes once, as it was written, and the record catches up.
    const first = sentTo(seen).map((call) => (call.body as Row).subject);
    provider = 200;
    makeDue(standIn);
    const drained = await processNotificationOutbox();
    assert.equal(drained.sent, 2);
    assert.deepEqual(sentTo(seen).slice(-2).map((call) => (call.body as Row).subject).sort(), [...new Set(first)].sort(), "the same two emails");
    assert.deepEqual(statuses(standIn), ["sent", "sent"]);
    assert.deepEqual([emailed(standIn, "prodplan_alarm_events"), emailed(standIn, "prodplan_expiry_events")], [[true], [true]]);
    assert.deepEqual([settingsOf(standIn).alarm_last_sent_on, settingsOf(standIn).expiry_last_sent_on], [cairoDay(), cairoDay()]);
    const calls = sentTo(seen).length;
    makeDue(standIn);
    await processNotificationOutbox();
    assert.equal(sentTo(seen).length, calls, "and never a second time");
  });

  // The reorder check itself fails: the expiry one is still asked and still emails, and the job says it failed.
  standIn = world(() => 200);
  standIn.failWrites = { notification_outbox: (seen) => (JSON.stringify(seen.body).includes("production_reorder_alarm") ? { body: { code: "57014", message: "timeout" }, status: 500 } : null) };
  standIn.outbound = (seen) => {
    if (seen.target !== "api.resend.com") return null;
    if (seen.method !== "POST") return { body: { last_event: "delivered" }, status: 200 };
    return JSON.stringify(seen.body).includes("prodplan-reorder") || seen.headers.get("idempotency-key")?.startsWith("prodplan-reorder")
      ? { body: { message: "the provider did not answer" }, status: 503 }
      : { body: { id: "provider-message-2" }, status: 200 };
  };
  await inMemory(standIn, async () => {
    const { answer, status } = await morning();
    assert.equal(status, 500, "with no outbox and no provider the reorder alert is lost, and the job says so");
    assert.equal(answer.expiry?.emailSent, true, "the expiry alert went all the same");
  });
  assert.deepEqual(emailed(standIn, "prodplan_expiry_events"), [true]);

  // Switched off while it waited: it is closed unsent. Only that one.
  provider = 503;
  standIn = world(() => provider);
  await inMemory(standIn, async (seen) => {
    await morning();
    settingsOf(standIn).alarm_enabled = false;
    provider = 200;
    makeDue(standIn);
    const calls = sentTo(seen).length;
    await processNotificationOutbox();
    assert.equal(sentTo(seen).length, calls + 1);
    assert.deepEqual(statuses(standIn), ["skipped", "sent"], "the reorder alert he switched off is closed, the expiry one goes");
    assert.deepEqual(emailed(standIn, "prodplan_alarm_events"), [false]);
    assert.equal(settingsOf(standIn).alarm_last_sent_on, null);
  });

  // What one email came to: waiting, closed for good, or a failure nobody took over.
  assert.deepEqual(await productionAlarmEmailOutcome(Promise.resolve({ reason: "Queued for retry: held back", skipped: true })), { reason: "Queued for retry: held back", state: "queued" });
  assert.deepEqual(await productionAlarmEmailOutcome(Promise.resolve({ reason: "The template is inactive.", skipped: true })), { reason: "The template is inactive.", state: "skipped" });
  await assert.rejects(() => productionAlarmEmailOutcome(Promise.reject(new Error("the provider refused it"))), /the provider refused it/);

  // The questions the outbox asks first, one by one.
  const reorder = { alarm: "reorder", evaluatedOn: cairoDay(), kind: "production_alarm" } as const;
  const expiry = { ...reorder, alarm: "expiry" } as const;
  const asked = async (settings: Row, followUp: typeof reorder | typeof expiry) => {
    let decision = "";
    await inMemory(world(() => 200, settings), async () => { decision = (await checkDurableEmailFollowUp(followUp)).decision; });
    return decision;
  };
  assert.deepEqual([await asked({}, reorder), await asked({}, expiry)], ["proceed", "proceed"]);
  assert.deepEqual([await asked({ alarm_dry_run: true }, reorder), await asked({ alarm_dry_run: true }, expiry)], ["skip", "proceed"], "each alert has its own switches");
  assert.deepEqual([await asked({ expiry_alarm_enabled: false }, reorder), await asked({ expiry_alarm_enabled: false }, expiry)], ["proceed", "skip"]);
  await inMemory(world(() => 200), async () => {
    const tomorrow = new Date(Date.now() + 86_400_000);
    assert.equal((await checkProductionAlarmRetry(reorder, tomorrow)).decision, "skip", "yesterday's alert never goes today");
  });
  standIn = world(() => 200);
  standIn.failReads = { prodplan_settings: { body: { code: "57014", message: "timeout" }, status: 500 } };
  await inMemory(standIn, async () => {
    assert.equal((await checkDurableEmailFollowUp(reorder)).decision, "later", "a switch that cannot be read is never guessed");
  });

  // Tomorrow's alert replaces one still waiting, so nobody is sent two days at once.
  provider = 503;
  standIn = world(() => provider);
  await inMemory(standIn, async () => {
    await morning();
    for (const row of standIn.tables.notification_outbox) row.dedupe_key = `${String(row.dedupe_key)}:yesterday`;
    provider = 200;
    await morning();
    assert.deepEqual(statuses(standIn), ["skipped", "skipped", "sent", "sent"]);
  });
}
