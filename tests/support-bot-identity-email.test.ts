import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";
import { outboundCalls, withPostgrestStandIn, writesTo, type Row, type Seen, type StandIn } from "./support/postgrest-stand-in.ts";

import { emailTemplateKeys } from "@/lib/email-templates/key-resolution.ts";
import { contextVariables, htmlBlockTokens, interpolate } from "@/lib/email-templates/render-core.ts";
import { requiredRecordPayloadTokens } from "@/lib/email-templates/service.ts";
import { CREDENTIAL_REMOVED, redactCredentialEmailBody } from "@/lib/email/credential-redaction.ts";
import { CREDENTIAL_EMAIL_KINDS, shouldMirrorEmailToAdminTelegram } from "@/lib/email/transactional-types.ts";
import { sealCredentialFields } from "@/lib/notifications/credential-seal.ts";
import { migratedTemplateKeyForNotification } from "@/lib/notifications/email.ts";
import { NOTIFICATION_TYPES, listNotificationTypes } from "@/lib/notifications/notification-types.ts";
import { operatorWatchBlocksTelegramFallback } from "@/lib/notifications/operator-watch-channel-guard.ts";
import { resolveNotificationPolicy } from "@/lib/notifications/policy.ts";
import { createSystemNotification } from "@/lib/notifications/system.ts";
import {
  SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT,
  SUPPORT_IDENTITY_CODE_METRIC_LABEL,
  cleanSupportIdentityCodeInput,
  sendSupportIdentityCodeEmail,
  supportIdentityCodeEmailSummary,
} from "@/lib/support-bot/identity-email.ts";

/**
 * PHOENIX SUPPORT'S ONE EMAIL: THE SIX-DIGIT IDENTITY CODE (Phase 2, 6 Dec 2026).
 *
 * The support bot proves who is writing by emailing six digits to that person's OWN WORK ADDRESS. This
 * file pins the email, not the code: the bot makes, keeps and checks the code elsewhere.
 *
 * What can go wrong here is what already went wrong with the password-reset code, twice (2026-10-07):
 * the digits travel as a notification metric, a metric reaches an email through {{detailsTable}} and
 * nothing else, and an account-access template key pinned by the sender is vetoed by the resolver. Both
 * times every layer reported "delivered" for an email with no code in it, and every assertion was green
 * because each one read SOURCE TEXT. So the headline sections here EXECUTE: the resolver (section 3) and
 * the whole send on the in-memory PostgREST, reading the body the mail provider was handed (section 5).
 *
 * The other half is that the code is a credential. Whoever reads it can stand in for that person with
 * the bot. So it goes to one address, is copied to nobody (a named subject employee would copy the direct
 * manager), is never mirrored to anybody's Telegram, and after the send no stored row holds a digit of it.
 */

const CODE = "481516";
const TEMPLATE_KEY = "support_identity_code";
const SENDER_FILE = "src/lib/support-bot/identity-email.ts";
const REP = { email: "rep.seventy.seven@stand-in.invalid", hrId: "MR-77", login: "mr.seventy.seven", name: "Stand-in Rep" };
const MANAGER = { email: "dm.seven@stand-in.invalid", hrId: "DM-7", login: "dm.seven", name: "Stand-in Manager" };
const MANAGER_MARKERS = [MANAGER.email, MANAGER.hrId, MANAGER.login];
const PROVIDER_HOST = "api.resend.com";

/** Mail is switched on and addressed for real (no test redirect); the provider is the interceptor below. */
const MAIL_ON: Record<string, string> = {
  EMAIL_NOTIFICATIONS_ENABLED: "true",
  NOTIFICATION_EMAIL_FROM: "Phoenix Workforce <hr@stand-in.invalid>",
  PHOENIX_AUTH_SECRET: "stand-in-auth-secret-0123456789abcdef0123456789",
  PHOENIX_EMAIL_DELIVERY_MODE: "production",
  PHOENIX_EMAIL_FORCE_TESTING: "false",
  RESEND_API_KEY: "re_stand_in_never_sent",
};

function world(extra: Record<string, Row[]> = {}): Record<string, Row[]> {
  return {
    app_auth_users: [
      { auth_email: "phx-rep@auth.phoenix.local", hr_id: REP.hrId, is_active: true, login_id: REP.login, name: REP.name, role: "Medical Rep" },
      { auth_email: "phx-dm@auth.phoenix.local", hr_id: MANAGER.hrId, is_active: true, login_id: MANAGER.login, name: MANAGER.name, role: "District Manager" },
    ],
    employees: [
      { employment_status: "active", full_name: REP.name, hr_id: REP.hrId, manager_hr_id: MANAGER.hrId, work_email: REP.email },
      { employment_status: "active", full_name: MANAGER.name, hr_id: MANAGER.hrId, manager_hr_id: null, work_email: MANAGER.email },
    ],
    ...extra,
  };
}

type Run = { answer: boolean; seen: Seen[]; standIn: StandIn; thrown: unknown[] };

/**
 * One call of the real function against the stand-in. Nothing leaves the machine: the stand-in records
 * every outbound call and answers 503. With `provider: "accepts"` the mail provider's answer alone is
 * replaced by a 200 with a message id, after the stand-in has recorded the call.
 */
async function send(
  input: { code: string; hrId: string; minutes: number; workEmail: string },
  options: { env?: Record<string, string>; provider?: "accepts" | "down"; tables?: Record<string, Row[]>; times?: number } = {},
): Promise<Run & { answers: boolean[] }> {
  const standIn: StandIn = { tables: world(options.tables) };
  const answers: boolean[] = [];
  const thrown: unknown[] = [];
  const quietLog = console.log;
  const quietError = console.error;
  const quietWarn = console.warn;
  console.log = () => undefined;
  console.error = () => undefined;
  console.warn = () => undefined;
  let seen: Seen[] = [];
  try {
    seen = await withPostgrestStandIn(
      standIn,
      async () => {
        const standInFetch = globalThis.fetch;
        globalThis.fetch = (async (target: RequestInfo | URL, init?: RequestInit) => {
          const answer = await standInFetch(target, init);
          const host = new URL(target instanceof Request ? target.url : String(target)).host;
          if (host === PROVIDER_HOST && (options.provider ?? "accepts") === "accepts") {
            return new Response(JSON.stringify({ id: "stand-in-message" }), { headers: { "content-type": "application/json" }, status: 200 });
          }
          return answer;
        }) as typeof fetch;
        try {
          for (let index = 0; index < (options.times ?? 1); index += 1) {
            try {
              answers.push(await sendSupportIdentityCodeEmail(input));
            } catch (error) {
              thrown.push(error);
            }
          }
        } finally {
          globalThis.fetch = standInFetch;
        }
      },
      { env: { ...MAIL_ON, ...(options.env ?? {}) } },
    );
  } finally {
    console.log = quietLog;
    console.error = quietError;
    console.warn = quietWarn;
  }
  return { answer: answers[0] ?? false, answers, seen, standIn, thrown };
}

const providerCalls = (seen: Seen[]) => outboundCalls(seen).filter((call) => call.target === PROVIDER_HOST);
const providerBody = (call: Seen) => call.body as { bcc?: unknown; cc?: unknown; headers?: Record<string, string>; html?: string; subject?: string; text?: string; to?: unknown };
/** Every row every table holds once the call is over, as one text: what a reader of the database could see. */
const everythingStored = (standIn: StandIn) => JSON.stringify(standIn.tables);
const rows = (standIn: StandIn, table: string) => standIn.tables[table] ?? [];

function templateDefaultBlock(source: string, key: string) {
  const start = source.indexOf(`\n  ${key}: {\n`);
  assert.notEqual(start, -1, `templateDefaults is missing an entry for ${key}`);
  const end = source.indexOf("\n  },\n", start);
  assert.notEqual(end, -1, `templateDefaults entry for ${key} is not terminated`);
  return source.slice(start, end);
}

/** A quiet-hours window that holds the present moment in Cairo, two hours either side, so it never lapses mid-run. */
function quietHoursAroundNow(): { end: string; start: string } {
  const parts = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, minute: "2-digit", timeZone: "Africa/Cairo" }).formatToParts(new Date());
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? "0") % 24;
  const minute = Number(parts.find((part) => part.type === "minute")?.value ?? "0");
  const now = hour * 60 + minute;
  const clock = (minutes: number) => {
    const wrapped = ((minutes % 1440) + 1440) % 1440;
    return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
  };
  return { end: clock(now + 120), start: clock(now - 120) };
}

export async function runSupportBotIdentityEmailTests(): Promise<void> {
  const service = readFileSync("src/lib/email-templates/service.ts", "utf8");
  const sender = stripComments(readFileSync(SENDER_FILE, "utf8"));
  const input = { code: CODE, hrId: REP.hrId, minutes: 10, workEmail: REP.email };

  // Every check runs, and the failure names each one that broke. One break in the code under test then
  // shows every assertion it trips, the static one and the executed one, instead of only the first.
  const failures: string[] = [];
  async function check(name: string, body: () => void | Promise<void>): Promise<void> {
    try {
      await body();
    } catch (error) {
      failures.push(`[${name}] ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // ── 1. The words: English, the lifetime the bot gave, and never an ellipsis ────────────────────────
  const summary = supportIdentityCodeEmailSummary(10);
  const eventMessage = /message: "([^"]+)"/.exec(sender)?.[1] ?? "";
  await check("words: the paragraph", () => {
    assert.equal(
      summary,
      "You asked Phoenix Support on Telegram to confirm who you are. Send this code to the Phoenix Support bot. It works for 10 minutes and only once.",
      "the email's one paragraph says what the code is for, where to send it, how long it lives and that it works once",
    );
  });
  await check("words: one minute", () => {
    assert.match(supportIdentityCodeEmailSummary(1), /It works for 1 minute and only once\./, "one minute is written as one minute");
  });
  await check("words: the subject", () => {
    assert.equal(SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT, "Your Phoenix Support code", "the subject names the code and nothing else");
  });
  await check("words: the label", () => {
    assert.equal(SUPPORT_IDENTITY_CODE_METRIC_LABEL, "Your code", "the digits sit under the label Your code");
  });
  await check("words: the closing line", () => {
    assert.match(
      templateDefaultBlock(service, TEMPLATE_KEY),
      /closingText: "If you did not ask for this code, ignore this email\. Nobody can use it without your Telegram\."/,
      "the closing line tells a person who did not ask that the code is useless without their Telegram",
    );
  });
  await check("words: no ellipsis", () => {
    assert.ok(eventMessage.length > 0, "the notification's own message is a plain string the test can read");
    for (const [name, text] of [["the summary", summary], ["the subject", SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT], ["the template default", templateDefaultBlock(service, TEMPLATE_KEY)], ["the notification message", eventMessage]] as const) {
      assert.doesNotMatch(text, /\.\.\.|…/, `${name} never trails off in an ellipsis`);
    }
  });
  await check("words: no digit on the notification row", () => {
    assert.doesNotMatch(`${eventMessage} ${SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT}`, /\d/, "the title and the message kept on the notification row hold no digit at all");
  });

  // ── 2. What may be sent at all ─────────────────────────────────────────────────────────────────────
  await check("input: tidied", () => {
    assert.deepEqual(
      cleanSupportIdentityCodeInput({ code: ` ${CODE} `, hrId: " mr-77 ", minutes: 10.9, workEmail: ` ${REP.email.toUpperCase()} ` }),
      { ok: true, value: { code: CODE, hrId: REP.hrId, minutes: 10, workEmail: REP.email } },
      "a sendable input is tidied: the HR id in capitals, the address in lower case, whole minutes",
    );
  });
  await check("input: the code", () => {
    for (const code of ["48151", "4815162", "48151a", "", "48 15 16"]) {
      assert.deepEqual(cleanSupportIdentityCodeInput({ ...input, code }), { ok: false, reason: "code_not_six_digits" }, `"${code}" is not a six-digit code`);
    }
  });
  await check("input: the HR id", () => {
    assert.deepEqual(cleanSupportIdentityCodeInput({ ...input, hrId: "  " }), { ok: false, reason: "hr_id_missing" }, "no HR id, no email");
  });
  await check("input: the minutes", () => {
    for (const minutes of [0, -5, Number.NaN, 0.4]) {
      assert.deepEqual(cleanSupportIdentityCodeInput({ ...input, minutes }), { ok: false, reason: "minutes_not_positive" }, `${minutes} minutes is not a lifetime`);
    }
  });
  await check("input: the address", () => {
    for (const workEmail of ["", "rep.seventy.seven", "phx-6d72@auth.phoenix.local", "rep@host", `${REP.email},${MANAGER.email}`, `${REP.email} ${MANAGER.email}`]) {
      assert.deepEqual(
        cleanSupportIdentityCodeInput({ ...input, workEmail }),
        { ok: false, reason: "work_email_not_deliverable" },
        `"${workEmail}" is not one deliverable address`,
      );
    }
  });

  // ── 3. THE RESOLVER, EXECUTED: the send lands on its own template ──────────────────────────────────
  const notification = {
    credentialEmail: "support_identity_code" as const,
    metrics: [{ label: SUPPORT_IDENTITY_CODE_METRIC_LABEL, value: CODE }],
    notificationType: "password_reset" as const,
    recipients: [REP.email],
    subject: SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT,
    summary,
    templateKey: TEMPLATE_KEY,
    title: SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT,
  };
  await check("resolver: its own template", () => {
    assert.equal(
      migratedTemplateKeyForNotification(notification as never),
      TEMPLATE_KEY,
      "HEADLINE: the resolver routes the identity code to support_identity_code. It carries its digits under the same Your code label as the password-reset code, so without its own shape test it lands on the reset body, whose closing line is about a password",
    );
  });
  await check("resolver: the stamp alone", () => {
    assert.equal(
      migratedTemplateKeyForNotification({ ...notification, templateKey: undefined } as never),
      TEMPLATE_KEY,
      "the credential stamp alone routes it: the pinned key is vetoed with every other account-access key, and the stamp is what a retried outbox row still carries in the clear",
    );
  });
  await check("resolver: the pin alone", () => {
    assert.equal(migratedTemplateKeyForNotification({ ...notification, credentialEmail: null } as never), TEMPLATE_KEY, "the pinned key alone routes it too");
  });
  await check("resolver: the reset code is untouched", () => {
    assert.equal(
      migratedTemplateKeyForNotification({ ...notification, credentialEmail: "password_reset_code", templateKey: "password_reset_code" } as never),
      "password_reset_code",
      "the password-reset code keeps its own template: the new shape test claims only the identity code",
    );
  });
  await check("resolver: the reset link is untouched", () => {
    assert.equal(
      migratedTemplateKeyForNotification({ ...notification, credentialEmail: null, metrics: [], templateKey: undefined } as never),
      "password_reset",
      "an admin-minted reset link keeps the link template",
    );
  });

  // ── 4. The registrations a new credential email needs ──────────────────────────────────────────────
  await check("template: the key is registered", () => {
    assert.ok((emailTemplateKeys as readonly string[]).includes(TEMPLATE_KEY), `${TEMPLATE_KEY} must be in emailTemplateKeys or the resolver's answer names a template nothing can load`);
  });
  await check("template: the category", () => {
    assert.match(service, new RegExp(`^  ${TEMPLATE_KEY}: "Account Access",$`, "m"), "the template is filed under Account Access");
  });
  await check("template: the recipient rule", () => {
    assert.match(service, new RegExp(`^  ${TEMPLATE_KEY}: emptyRules\\(\\["candidate"\\]\\),$`, "m"), "its recipient rule is the one address the sender names, like the reset code");
  });
  await check("template: an account-access key for the resolver", () => {
    const resolver = stripComments(readFileSync("src/lib/notifications/email.ts", "utf8"));
    const start = resolver.indexOf("function isAuthTemplateKey(");
    assert.notEqual(start, -1, "the resolver still has its list of account-access keys");
    assert.ok(
      resolver.slice(start, resolver.indexOf("\n}\n", start)).includes("templateKey === EMAIL_TEMPLATE_KEYS.SUPPORT_IDENTITY_CODE"),
      "the resolver counts support_identity_code among the account-access keys: a pinned key can never move it, and an account with no name is greeted as Phoenix User",
    );
  });
  await check("template: the editor keeps the token", () => {
    assert.deepEqual(requiredRecordPayloadTokens(TEMPLATE_KEY), ["detailsTable"], "the template editor refuses a body that drops {{detailsTable}}: that token is the code");
  });
  const defaultVariables = contextVariables(
    {
      detailsTable: `<table><tr><td>${SUPPORT_IDENTITY_CODE_METRIC_LABEL}</td><td>${CODE}</td></tr></table>`,
      detailsTableText: `${SUPPORT_IDENTITY_CODE_METRIC_LABEL}: ${CODE}`,
      summary,
    },
    REP.name,
  );
  await check("template: the default HTML body renders the code", () => {
    const bodyHtml = /bodyHtml:\s*"((?:[^"\\]|\\.)*)"/.exec(templateDefaultBlock(service, TEMPLATE_KEY))?.[1];
    assert.ok(bodyHtml, `${TEMPLATE_KEY} defines an HTML body`);
    assert.ok(htmlBlockTokens.has("detailsTable"), "detailsTable stays an HTML-block token, or the code arrives inside visible table markup");
    assert.ok(
      interpolate(bodyHtml!.replace(/\\n/g, "\n"), defaultVariables, true, htmlBlockTokens).includes(`<td>${CODE}</td>`),
      "the default HTML body, rendered by the real engine, carries the six digits",
    );
  });
  await check("template: the default text body renders the code", () => {
    const bodyText = /bodyText:\s*"((?:[^"\\]|\\.)*)"/.exec(templateDefaultBlock(service, TEMPLATE_KEY))?.[1];
    assert.ok(bodyText, `${TEMPLATE_KEY} defines a text body`);
    // The text part reads the table's text twin, exactly as renderEmailTemplate hands it over.
    assert.ok(
      interpolate(bodyText!.replace(/\\n/g, "\n"), { ...defaultVariables, detailsTable: defaultVariables.detailsTableText }, false).includes(`${SUPPORT_IDENTITY_CODE_METRIC_LABEL}: ${CODE}`),
      "the default text body, rendered by the real engine, carries the six digits",
    );
  });

  await check("credential: the kind", () => {
    assert.ok((CREDENTIAL_EMAIL_KINDS as readonly string[]).includes("support_identity_code"), "support_identity_code is a credential kind");
  });
  await check("credential: never mirrored", () => {
    assert.equal(
      shouldMirrorEmailToAdminTelegram({ credentialEmail: "support_identity_code", testingRedirectActive: false }),
      false,
      "an identity code is never mirrored to the admin's Telegram",
    );
  });
  await check("credential: sealed while it waits", () => {
    const waiting = sealCredentialFields({ credentialEmail: "support_identity_code", metrics: [{ label: SUPPORT_IDENTITY_CODE_METRIC_LABEL, value: CODE }], subject: SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT });
    assert.ok(!JSON.stringify(waiting).includes(CODE), "a waiting outbox payload holds no readable code");
  });
  await check("credential: removed from the stored copy", () => {
    const storedCopy = redactCredentialEmailBody(`<td>${SUPPORT_IDENTITY_CODE_METRIC_LABEL}</td><td>${CODE}</td>`, "support_identity_code");
    assert.equal(storedCopy, `<td>${SUPPORT_IDENTITY_CODE_METRIC_LABEL}</td><td>${CREDENTIAL_REMOVED}</td>`, "the stored copy of the rendered email keeps no code");
  });

  await check("registry: the type and where it is sent from", () => {
    assert.deepEqual(
      NOTIFICATION_TYPES.filter((entry) => entry.sentFrom.includes(SENDER_FILE)).map((entry) => ({ eventType: entry.eventType, module: entry.module, sentFrom: [...entry.sentFrom] })),
      [{ eventType: "support_identity_code_created", module: "support_identity", sentFrom: [SENDER_FILE] }],
      "the registry lists exactly one notice sent from the identity-email file, under a module of its own",
    );
  });
  await check("registry: the label", () => {
    const listed = listNotificationTypes().find((entry) => entry.module === "support_identity" && entry.eventType === "support_identity_code_created");
    assert.equal(listed?.label, "Your Phoenix Support code", "the Notification Center names it in plain words");
    assert.equal(listed?.moduleLabel, "Phoenix Support identity check", "and its module has a readable name");
  });
  const policy = resolveNotificationPolicy({ eventType: "support_identity_code_created", module: "support_identity" });
  await check("policy: email only", () => {
    assert.deepEqual(policy.channels, ["email"], "the policy is email and nothing else");
    assert.equal(policy.telegramAllowed, false, "the policy never allows Telegram");
  });
  await check("policy: quiet hours", () => {
    assert.equal(policy.bypassQuietHours, true, "the policy bypasses quiet hours: a held email is kept whole in notification_deliveries, code included, and arrives after the code has died");
  });
  await check("sender: the module is a literal", () => {
    assert.match(sender, /module: "support_identity",/, "the sender names the module as a literal, so the registry scan can read it");
  });
  await check("sender: the event type is a literal", () => {
    assert.match(sender, /eventType: "support_identity_code_created",/, "the sender names the event type as a literal");
  });
  await check("sender: email alone", () => {
    assert.match(sender, /channels: \["email"\],/, "the sender asks for email alone");
  });
  await check("sender: no door of its own", () => {
    assert.doesNotMatch(sender, /sendPhoenixEmail|sendTemplatedEmail|sendTelegramNotification/, "the sender goes through the notification system, never a mail or Telegram door of its own");
  });
  await check("neighbours: the bot's operator notices are still never-email", () => {
    for (const eventType of ["support_bot_handover", "support_bot_follow_up"]) {
      assert.equal(operatorWatchBlocksTelegramFallback(eventType), true, `${eventType} is still a never-email operator notice`);
    }
  });

  // ── 5. THE SEND, EXECUTED: what the provider was handed, and what the database keeps ───────────────
  let happy: Run | null = null;
  await check("send: the call itself", async () => {
    happy = await send({ code: CODE, hrId: "mr-77", minutes: 10, workEmail: REP.email.toUpperCase() });
  });
  if (happy) {
    const { answer, seen, standIn } = happy as Run;
    const calls = providerCalls(seen);
    const body = providerBody(calls[0] ?? ({ body: {} } as Seen));
    await check("send: answers true", () => {
      assert.equal(answer, true, "the function answers true when the mail provider took the email");
    });
    await check("send: one provider call and nothing else", () => {
      assert.deepEqual(outboundCalls(seen).map((call) => call.target), [PROVIDER_HOST], "the mail provider was called once and nothing else left the machine");
    });
    await check("send: to the work address alone", () => {
      assert.deepEqual(body.to, [REP.email], "HEADLINE: the email goes to the person's own work address and nobody else");
    });
    await check("send: nobody is copied", () => {
      assert.deepEqual([body.cc ?? [], body.bcc ?? []], [[], []], "nobody is copied or blind-copied on a credential email");
    });
    await check("send: the manager is not addressed", () => {
      const notificationRows = JSON.stringify(Object.entries(standIn.tables).filter(([table]) => table.startsWith("notification_")).map(([, tableRows]) => tableRows));
      assert.ok(
        !MANAGER_MARKERS.some((marker) => `${JSON.stringify(calls[0]?.body ?? null)} ${notificationRows}`.toLowerCase().includes(marker.toLowerCase())),
        "HEADLINE: the direct manager is addressed nowhere: not in the provider call, not in any notification row",
      );
    });
    await check("send: the HTML carries the code", () => {
      assert.ok(String(body.html).includes(CODE), "HEADLINE: the rendered HTML the provider was handed carries the six digits");
    });
    await check("send: the text carries the code", () => {
      assert.ok(String(body.text).includes(`${SUPPORT_IDENTITY_CODE_METRIC_LABEL}: ${CODE}`), "HEADLINE: the plain-text part the provider was handed carries the six digits");
    });
    await check("send: the subject and the paragraph", () => {
      assert.equal(body.subject, SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT, "the subject is the identity one");
      assert.ok(String(body.text).includes(summary), "the paragraph is the identity one");
    });
    await check("send: rendered from its own template", () => {
      assert.deepEqual(rows(standIn, "email_template_send_stats").map((row) => row.template_key), [TEMPLATE_KEY], "the email that left was rendered from support_identity_code and counted there");
    });
    await check("send: no List-Unsubscribe", () => {
      assert.deepEqual(Object.keys(body.headers ?? {}).filter((name) => name.toLowerCase().startsWith("list-unsubscribe")), [], "an identity code carries no List-Unsubscribe header");
    });
    await check("send: one delivery, by email", () => {
      assert.deepEqual(
        rows(standIn, "notification_deliveries").map((row) => [row.channel, row.status, row.recipient_hr_id, row.recipient_address]),
        [["email", "sent", REP.hrId, REP.email]],
        "one delivery and one only: email, sent, to that person. No bell, no Telegram, no push is even attempted",
      );
    });
    await check("send: one notification, with no link", () => {
      assert.deepEqual(
        rows(standIn, "notification_events").map((row) => [row.module, row.event_type, row.action_url]),
        [["support_identity", "support_identity_code_created", null]],
        "one notification under its own module, and it carries no link: the code is typed to the bot",
      );
    });
    await check("send: no stored row holds the code", () => {
      assert.ok(everythingStored(standIn).includes(SUPPORT_IDENTITY_CODE_EMAIL_SUBJECT), "control: the stored rows are readable here, the subject is in them");
      assert.ok(
        !everythingStored(standIn).includes(CODE),
        "HEADLINE: after the send no stored row holds the six digits: not the notification, its event key, the delivery, the outbox row, the gate's copy of the email or the audit log",
      );
    });
    await check("send: the outbox row is stamped and emptied", () => {
      const outbox = rows(standIn, "notification_outbox");
      assert.equal(outbox.length, 1, "the email went through the durable outbox");
      assert.equal((outbox[0].payload as { credentialEmail?: string }).credentialEmail, "support_identity_code", "the outbox row carries the credential stamp");
      assert.equal((outbox[0].payload as { credentialRedacted?: boolean }).credentialRedacted, true, "the outbox row's code was deleted once it was sent");
    });
    await check("send: the stamp reached the send", () => {
      const review = rows(standIn, "notification_send_reviews")[0] as { checks?: Array<{ name?: string }>; rendered_html?: string } | undefined;
      assert.ok(review, "the Confidence Gate kept its copy of the email");
      assert.ok(review!.checks?.some((entry) => entry.name === "credential_removed"), "the credential stamp reached the send itself: the same stamp that withholds the Telegram mirror");
      assert.ok(String(review!.rendered_html).includes(CREDENTIAL_REMOVED), "the gate's copy shows the code as removed");
    });
  }

  // ── 6. The address must be that person's own work address ──────────────────────────────────────────
  for (const [name, bad, why] of [
    ["address: unknown to the directory", { ...input, workEmail: "someone.else@stand-in.invalid" }, "an address the employee directory does not hold"],
    ["address: another employee's", { ...input, workEmail: MANAGER.email }, "another employee's address (the guard would ADD the person's own beside it, and two people would hold the code)"],
    ["address: a personal one", { ...input, workEmail: "rep.seventy.seven@gmail.com" }, "a personal address"],
    ["address: an HR id nobody holds", { ...input, hrId: "NOBODY-1" }, "an HR id the directory does not know"],
  ] as const) {
    await check(name, async () => {
      const { answer, seen, standIn } = await send(bad);
      assert.deepEqual(
        { answer, codeStored: everythingStored(standIn).includes(CODE), notificationsWritten: writesTo(seen, "notification_events").length, sent: outboundCalls(seen).length },
        { answer: false, codeStored: false, notificationsWritten: 0, sent: 0 },
        `for ${why} the function answers false, sends nothing, writes no notification and stores the code nowhere`,
      );
    });
  }

  // ── 7. An input that cannot be sent writes nothing, and nothing is thrown ──────────────────────────
  await check("input: an unsendable one writes nothing", async () => {
    for (const bad of [{ ...input, code: "12345" }, { ...input, minutes: 0 }, { ...input, workEmail: "not-an-address" }, { ...input, hrId: "" }]) {
      const { answer, seen } = await send(bad);
      assert.deepEqual(
        { answer, writtenOrSent: seen.filter((entry) => entry.kind === "write" || entry.kind === "outbound").length },
        { answer: false, writtenOrSent: 0 },
        `an unsendable input answers false, writes nothing and sends nothing (${JSON.stringify({ ...bad, code: `${bad.code.length} characters` })})`,
      );
    }
  });
  await check("secret: none, so no email", async () => {
    // No secret to key the event with: the function says no, it does not throw into the chat.
    const { answer, seen, thrown } = await send(input, { env: { PHOENIX_AUTH_SECRET: "" } });
    assert.deepEqual(thrown, [], "with no PHOENIX_AUTH_SECRET the function does not throw into the chat");
    assert.deepEqual(
      { answer, notificationsWritten: writesTo(seen, "notification_events").length, sent: outboundCalls(seen).length },
      { answer: false, notificationsWritten: 0, sent: 0 },
      "with no PHOENIX_AUTH_SECRET the function answers false, writes no notification under a key six digits could re-derive, and sends nothing",
    );
  });

  // ── 8. Queued is not sent: the provider is down ────────────────────────────────────────────────────
  await check("queued: the provider is down", async () => {
    const { answer, seen, standIn } = await send(input, { provider: "down" });
    assert.ok(providerCalls(seen).length >= 1, "control: the provider was tried");
    const outbox = rows(standIn, "notification_outbox");
    assert.deepEqual(outbox.map((row) => row.status === "sent"), [false], "control: the email waits in the outbox, unsent");
    assert.equal(answer, false, "an email that was only queued for a later retry answers false: a code that lives for minutes is no use in a queue");
    assert.deepEqual(
      { codeReadable: everythingStored(standIn).includes(CODE), sealed: typeof (outbox[0].payload as { sealedCredential?: unknown }).sealedCredential },
      { codeReadable: false, sealed: "string" },
      "HEADLINE: a waiting identity email's code is sealed in the outbox, and no row holds it readable",
    );
  });

  // ── 9. It is transactional: an unsubscribe does not withhold it, a hard bounce still does ──────────
  await check("transactional: an unsubscribe does not withhold it", async () => {
    const bounced = await send(input, { tables: { email_suppressions: [{ address: REP.email, expires_at: null, reason: "hard_bounce" }] } });
    assert.deepEqual([bounced.answer, providerCalls(bounced.seen).length], [false, 0], "control: the suppression list is read here, and a hard bounce still withholds the email");
    const unsubscribed = await send(input, { tables: { email_suppressions: [{ address: REP.email, expires_at: null, reason: "unsubscribe" }] } });
    assert.deepEqual(
      [unsubscribed.answer, providerCalls(unsubscribed.seen).length],
      [true, 1],
      "HEADLINE: a person who unsubscribed from some other email still gets their identity code",
    );
  });

  // ── 10. Quiet hours do not hold it ──────────────────────────────────────────────────────────────────
  await check("quiet hours: the code is sent now", async () => {
    const quiet = quietHoursAroundNow();
    const preferences = {
      notification_preferences: [
        { email_enabled: true, hr_id: REP.hrId, in_app_enabled: true, module_preferences: {}, preferred_channel: "email", push_enabled: true, quiet_hours_end: quiet.end, quiet_hours_start: quiet.start, telegram_enabled: false, user_id: REP.login },
      ],
    };
    // Control: an email with no bypass IS held for this person right now, so the window is live.
    const control: StandIn = { tables: world(preferences) };
    let held: Awaited<ReturnType<typeof createSystemNotification>> | null = null;
    const quietLog = console.log;
    console.log = () => undefined;
    try {
      await withPostgrestStandIn(
        control,
        async () => {
          held = await createSystemNotification({
            actorId: "system",
            channels: ["email"],
            email: { notificationType: "password_reset", recipientMode: "candidate", recipients: [REP.email], subject: "Stand-in control", summary: "Stand-in control.", title: "Stand-in control" },
            eventType: "password_reset_link_created",
            message: "Stand-in control.",
            metadata: { idempotencyKey: `stand-in-quiet-hours-control:${quiet.start}` },
            module: "password_reset",
            recipientHrId: REP.hrId,
            title: "Stand-in control",
          });
        },
        { env: MAIL_ON },
      );
    } finally {
      console.log = quietLog;
    }
    assert.deepEqual(held!.deliveries.map((delivery) => [delivery.channel, delivery.status]), [["email", "pending"]], "control: inside this person's quiet hours an ordinary account email is held");

    const { answer, seen, standIn } = await send(input, { tables: preferences });
    assert.deepEqual(
      { answer, codeHeld: everythingStored(standIn).includes(CODE), sent: providerCalls(seen).length },
      { answer: true, codeHeld: false, sent: 1 },
      "HEADLINE: the identity code is sent now, inside the person's quiet hours, and no held copy of it sits in notification_deliveries",
    );
  });

  // ── 11. One code, one email ─────────────────────────────────────────────────────────────────────────
  await check("one code, one email", async () => {
    const { answers, seen, standIn } = await send(input, { times: 2 });
    assert.deepEqual(
      [answers, providerCalls(seen).length, rows(standIn, "notification_events").length],
      [[true, false], 1, 1],
      "the same code for the same person is emailed once: the second call answers false, the provider is called once and one notification exists",
    );
  });

  assert.equal(failures.length, 0, `${failures.length} check(s) failed:\n- ${failures.join("\n- ")}`);
}
