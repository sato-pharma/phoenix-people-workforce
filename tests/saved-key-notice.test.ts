import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { clearTelegramGovernanceCache } from "../src/lib/notifications/telegram-governance.ts";
import { lookAtSavedKeys, recordSavedKeys } from "../src/lib/observability/saved-key-notice.ts";
import {
  LAGGING_SERVICE_MINUTES,
  decideSavedKeyNotice,
  fingerprintSavedKeys,
  isSavedKeyName,
  isThisProcessAnswering,
  savedKeyNoticeRefusal,
  type ServiceKeys,
} from "../src/lib/observability/saved-key-notice-rules.ts";
import { processStartedAt } from "../src/lib/platform/process-start.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

/**
 * "TELL ME WHEN A SAVED KEY IS IN USE" (owner, 25 Dec 2026). Held here:
 *   1. NO VALUE LEAVES: what is recorded is short, differs from the key, and holds none of it.
 *   2. HE IS TOLD ONLY WHEN IT IS TRUE: a service records its keys only while its public address answers from it, so
 *      a copy that started and never took traffic says nothing and hides nothing.
 *   3. ONE SIDE LEFT BEHIND IS SAID, after a fair wait, instead of silence or a false "both".
 *   4. NOTHING IS SAID on an ordinary deploy, on the first record, or when a key is taken away.
 *   5. PRODUCTION'S TWO SERVICES ONLY, and Telegram only.
 */

const SIGNING = "a-signing-secret-made-up-for-this-test";
const OLD = "sk-made-up-old-value-000000000000";
const NEW = "sk-made-up-new-value-111111111111";
const PRODUCTION = { APP_ENV: "production", NODE_ENV: "production", PHOENIX_AUTH_SECRET: SIGNING, RAILWAY_ENVIRONMENT_NAME: "production" };
const keys = (extra: Record<string, string>) => fingerprintSavedKeys({ PHOENIX_AUTH_SECRET: SIGNING, ...extra });

const at = (time: string) => `2026-12-25T${time}Z`;
const NOW = Date.parse(at("10:56:00"));
const BEFORE = keys({ ANTHROPIC_API_KEY: OLD });
const AFTER = keys({ ANTHROPIC_API_KEY: NEW });
const row = (service: ServiceKeys["service"], startedAt: string, fingerprints: ServiceKeys["fingerprints"], announced: ServiceKeys["announced"] = BEFORE): ServiceKeys => ({
  announced,
  fingerprints,
  service,
  startedAt: at(startedAt),
});

function ruleTests() {
  // 1. Names and fingerprints.
  for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_API_KEY_SATOSLIM", "TELEGRAM_BOT_TOKEN", "JOB_OFFER_SMTP_APP_PASSWORD", "RECRUITMENT_EMAIL_INBOXES_JSON"]) {
    assert.ok(isSavedKeyName(name), `${name} is a key he saves`);
  }
  for (const name of ["PORT", "NODE_VERSION", "PHOENIX_PROCESS_ROLE", "APP_URL", "RAILWAY_GIT_COMMIT_SHA", "RAILWAY_API_TOKEN"]) {
    assert.ok(!isSavedKeyName(name), `${name} is not a key he saves, or Railway sets it, and a deploy must not read as one`);
  }
  assert.match(AFTER.ANTHROPIC_API_KEY, /^[0-9a-f]{8}$/, "a fingerprint is eight characters");
  assert.notEqual(AFTER.ANTHROPIC_API_KEY, BEFORE.ANTHROPIC_API_KEY, "a new value reads as a change");
  assert.notEqual(keys({ OPENAI_API_KEY: NEW }).OPENAI_API_KEY, AFTER.ANTHROPIC_API_KEY, "one value under two names cannot be matched up");
  assert.notEqual(
    fingerprintSavedKeys({ ANTHROPIC_API_KEY: NEW, PHOENIX_AUTH_SECRET: "another-signing-secret" }).ANTHROPIC_API_KEY,
    AFTER.ANTHROPIC_API_KEY,
    "without the signing secret the same key gives another fingerprint, so the table alone leads nowhere",
  );
  assert.throws(() => fingerprintSavedKeys({ ANTHROPIC_API_KEY: NEW }), /PHOENIX_AUTH_SECRET/, "never an unsigned fingerprint");
  assert.deepEqual(Object.keys(keys({ GROQ_API_KEY: "" })), ["PHOENIX_AUTH_SECRET"], "an empty variable is not a key");

  // 2. Both restarted with it and both are answering.
  const changed = [row("website", "10:54:21", AFTER), row("worker", "10:54:33", AFTER)];
  const told = decideSavedKeyNotice(changed, NOW);
  assert.deepEqual(told, {
    kind: "tell",
    lines: ["Anthropic (ANTHROPIC_API_KEY): the website and the background worker have both been using it since 12:54."],
    names: ["ANTHROPIC_API_KEY"],
    title: "Your saved key is in use",
  });
  const mine = at("10:54:21");
  assert.ok(isThisProcessAnswering(mine, at("10:54:22")), "a second either way is the same process");
  assert.ok(!isThisProcessAnswering(mine, at("10:48:00")), "the older copy still answers");
  assert.ok(!isThisProcessAnswering(mine, null), "an address that did not answer proves nothing");

  // 3. The worker's restart failed, so it still runs the older copy.
  const behind = [row("website", "10:54:21", AFTER), row("worker", "10:48:05", BEFORE)];
  assert.equal(decideSavedKeyNotice(behind, NOW).kind, "wait", "the second service is given time to follow");
  const late = decideSavedKeyNotice(behind, Date.parse(at("10:54:21")) + LAGGING_SERVICE_MINUTES * 60_000);
  assert.ok(late.kind === "tell");
  assert.equal(late.title, "A saved key is not on both services");
  assert.match(late.lines[0], /the website has been using it since 12:54\. The background worker still has the value it had before\.$/);

  // A key only one service ever had is told at once; a brand-new one waits for the other first.
  const shop = keys({ EASY_ORDERS_API_KEY: OLD });
  const oneSided = [row("website", "10:54:21", keys({ EASY_ORDERS_API_KEY: NEW }), shop), row("worker", "10:20:00", keys({}), keys({}))];
  const one = decideSavedKeyNotice(oneSided, NOW);
  assert.ok(one.kind === "tell");
  assert.match(one.lines[0], /^Easy Orders \(EASY_ORDERS_API_KEY\): the website has been using it since 12:54\. The background worker does not have this key\.$/);
  assert.equal(
    decideSavedKeyNotice([{ ...oneSided[0], announced: keys({}) }, oneSided[1]], NOW).kind,
    "wait",
    "a new key on the website alone may still be on its way to the worker",
  );

  // 4. Nothing to say.
  const deploy = [row("website", "11:20:00", BEFORE), row("worker", "11:20:10", BEFORE)];
  assert.equal(decideSavedKeyNotice(deploy, NOW).kind, "nothing", "an ordinary deploy changes no key");
  assert.deepEqual(decideSavedKeyNotice([row("website", "10:54:21", AFTER, null), changed[1]], NOW), { kind: "learn", services: ["website"] }, "the first record is learnt in silence");
  assert.equal(decideSavedKeyNotice([changed[0]], NOW).kind, "wait", "one row is not two services");
  assert.equal(
    decideSavedKeyNotice([row("website", "10:54:21", keys({})), row("worker", "10:54:33", keys({}))], NOW).kind,
    "learn",
    "a key taken away is not a key in use",
  );
  // The signing secret changed: every fingerprint did, and only that is known.
  const resigned = fingerprintSavedKeys({ ANTHROPIC_API_KEY: OLD, PHOENIX_AUTH_SECRET: "the-next-signing-secret" });
  const rotation = decideSavedKeyNotice([row("website", "10:54:21", resigned), row("worker", "10:54:33", resigned)], NOW);
  assert.ok(rotation.kind === "tell");
  assert.deepEqual(rotation.names, ["PHOENIX_AUTH_SECRET"], "he saved one key, so one is named");
  // Two services signing with different secrets cannot be compared, so "both" is never claimed: the secret is named.
  const otherSecret = (value: string) => fingerprintSavedKeys({ ANTHROPIC_API_KEY: value, PHOENIX_AUTH_SECRET: "the-worker-signs-with-another" });
  const mixed = [row("website", "10:54:21", AFTER), row("worker", "10:54:33", otherSecret("a third value"), otherSecret(OLD))];
  assert.equal(decideSavedKeyNotice(mixed, NOW).kind, "wait");
  const cannotCompare = decideSavedKeyNotice(mixed, NOW + LAGGING_SERVICE_MINUTES * 60_000);
  assert.ok(cannotCompare.kind === "tell");
  assert.deepEqual(cannotCompare.lines, ["PHOENIX_AUTH_SECRET: the website and the background worker are using two different values."]);

  // 5. Who takes part.
  assert.equal(savedKeyNoticeRefusal({ ...PRODUCTION, PHOENIX_PROCESS_ROLE: "web" }), null);
  assert.equal(savedKeyNoticeRefusal({ ...PRODUCTION, PHOENIX_PROCESS_ROLE: "worker" }), null);
  for (const [why, env] of Object.entries({
    "a laptop, whose .env.local is production's": { ...PRODUCTION, NODE_ENV: "development", PHOENIX_PROCESS_ROLE: "worker" },
    "outside Railway": { ...PRODUCTION, PHOENIX_PROCESS_ROLE: "worker", RAILWAY_ENVIRONMENT_NAME: undefined },
    staging: { ...PRODUCTION, APP_ENV: "staging", PHOENIX_PROCESS_ROLE: "worker" },
    "the robot": { ...PRODUCTION, PHOENIX_PROCESS_ROLE: "robot" },
    "no signing secret": { ...PRODUCTION, PHOENIX_AUTH_SECRET: "", PHOENIX_PROCESS_ROLE: "worker" },
  })) {
    assert.ok(savedKeyNoticeRefusal(env), `${why} takes no part`);
  }
}

/** The same story against the shared in-memory database: record, look, remember. */
async function databaseTests() {
  const table = (rows: Row[]): StandIn => ({ tables: { service_key_fingerprints: rows } });
  const stored = (service: string, startedAt: string, fingerprints: unknown, announced: unknown): Row => ({ announced, fingerprints, service, started_at: at(startedAt) });

  // A start records its own row, holds no key, and never touches what he was told.
  const env = { RAILWAY_PUBLIC_DOMAIN: "worker.example.test" };
  const booting = { ...env, ANTHROPIC_API_KEY: NEW, PHOENIX_AUTH_SECRET: SIGNING, PHOENIX_PROCESS_ROLE: "worker" };
  const recording = table([stored("worker", "10:48:05", BEFORE, BEFORE)]);
  // Another copy still answers on this address: nothing is written, so the row of the copy that serves is safe.
  recording.outbound = () => ({ body: { startedAt: at("10:48:05") }, status: 200 });
  const refused = await withPostgrestStandIn(recording, async () => assert.equal(await recordSavedKeys(booting), false));
  assert.ok(!refused.some((entry) => entry.kind === "write"), "a copy that is not serving must not write over the one that is");
  recording.outbound = () => ({ body: { startedAt: processStartedAt() }, status: 200 });
  await withPostgrestStandIn(recording, async (seen) => {
    assert.equal(await recordSavedKeys(booting), true);
    const sent = JSON.stringify(seen.map((entry) => [entry.body, [...entry.params]]));
    assert.ok(seen.some((entry) => entry.kind === "write"), "the row is written");
    assert.ok(!sent.includes(NEW) && !sent.includes(SIGNING), "no value reaches the database");
  });
  assert.equal(recording.tables.service_key_fingerprints.length, 1, "a restart replaces its row");
  assert.deepEqual(recording.tables.service_key_fingerprints[0].fingerprints, AFTER);
  assert.deepEqual(recording.tables.service_key_fingerprints[0].announced, BEFORE, "a restart must not mark the new key as told");

  // An ordinary minute reads one table and calls nobody.
  const quiet = await withPostgrestStandIn(table([stored("website", "10:48:00", BEFORE, BEFORE), stored("worker", "10:48:05", BEFORE, BEFORE)]), async () => lookAtSavedKeys(NOW));
  assert.deepEqual(quiet.map((entry) => entry.kind), ["read"], "nothing changed, so there is one read and nothing else");

  // The first record is learnt, and he is told nothing.
  const first = table([stored("website", "10:48:00", BEFORE, null), stored("worker", "10:48:05", BEFORE, null)]);
  const learning = await withPostgrestStandIn(first, async () => lookAtSavedKeys(NOW));
  assert.ok(!learning.some((entry) => entry.table === "notification_events" || entry.kind === "outbound"), "learning sends nothing");
  assert.ok(first.tables.service_key_fingerprints.every((entry) => JSON.stringify(entry.announced) === JSON.stringify(BEFORE)));

  // A saved key on both: one Telegram to the linked Super Admin, and it is remembered.
  const options = { env: { ...env, PHOENIX_APP_URL: "https://phoenix-hr.satopharma.com", TELEGRAM_BOT_TOKEN: "stand-in-never-sent" }, resets: [clearTelegramGovernanceCache] };
  const saved = (): StandIn => ({
    outbound: (entry) => (entry.target.includes("telegram") ? { body: { ok: true, result: { message_id: 1 } }, status: 200 } : null),
    tables: {
      app_auth_users: [{ hr_id: "ZZ-1", is_active: true, login_id: "zz1", role: "Super Admin" }],
      employees: [{ employment_status: "active", hr_id: "ZZ-1" }],
      notification_channel_settings: [{ channel: "telegram", enabled_globally: true }],
      notification_preferences: [{ hr_id: "ZZ-1", telegram_enabled: true, user_id: "zz1" }],
      service_key_fingerprints: [stored("website", "10:54:21", AFTER, BEFORE), stored("worker", "10:54:33", AFTER, BEFORE)],
      telegram_connections: [{ created_at: at("00:00:00"), hr_id: "ZZ-1", status: "connected", telegram_chat_id: "1", user_id: "zz1" }],
    },
  });
  const announced = (standIn: StandIn, what: unknown) => standIn.tables.service_key_fingerprints.every((entry) => JSON.stringify(entry.announced) === JSON.stringify(what));
  /** One minute of the worker: how many Telegrams left, and whether the look failed. */
  const minute = async (standIn: StandIn) => {
    let failed = false;
    const seen = await withPostgrestStandIn(standIn, async () => lookAtSavedKeys(NOW).catch(() => void (failed = true)), options);
    return { failed, seen, telegrams: seen.filter((entry) => entry.kind === "outbound" && entry.target.includes("telegram")) };
  };

  const working = saved();
  const sent = await minute(working);
  assert.equal(sent.telegrams.length, 1, "one Telegram for the one person");
  assert.match(JSON.stringify(sent.telegrams[0].body), /have both been using it since 12:54/, "in the words the rule wrote");
  assert.ok(!sent.seen.some((entry) => /email|outbox/.test(entry.table ?? "") && entry.kind === "write"), "and no email");
  assert.ok(announced(working, AFTER), "then it is remembered");
  assert.equal((await minute(working)).telegrams.length, 0, "so the next minute says nothing");

  // The audience could not be read: nothing is marked as told, so the next minute tries again.
  const unreadable = saved();
  unreadable.failReads = { app_auth_users: { body: { message: "down" }, status: 500 } };
  assert.ok((await minute(unreadable)).failed);
  assert.ok(announced(unreadable, BEFORE), "a message that could not be addressed is never remembered as sent");

  // The database failed half-way through the send, which leaves its claim behind for good: the next minute still sends.
  const interrupted = saved();
  interrupted.failReads = { notification_channel_settings: { body: { code: "57014", message: "statement timeout" }, status: 500 } };
  const died = await minute(interrupted);
  assert.ok(died.failed && died.telegrams.length === 0 && announced(interrupted, BEFORE), "a send that died is not remembered as sent");
  interrupted.failReads = undefined;
  assert.equal((await minute(interrupted)).telegrams.length, 1, "and he gets it a minute later");
  assert.ok(announced(interrupted, AFTER));

  // It never recovers: three tries and it stops, so a broken record can never become a Telegram a minute.
  const broken = saved();
  broken.tables.service_key_fingerprints = [stored("website", "11:54:21", AFTER, BEFORE), stored("worker", "11:54:33", AFTER, BEFORE)];
  broken.failReads = { notification_channel_settings: { body: { code: "57014", message: "statement timeout" }, status: 500 } };
  assert.deepEqual([(await minute(broken)).failed, (await minute(broken)).failed, (await minute(broken)).failed], [true, true, false]);
  assert.ok(announced(broken, AFTER), "given up, and said in the error log");
}

function wiringTests() {
  const read = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n"));
  const sender = read("src/lib/observability/saved-key-notice.ts");
  assert.match(sender, /channels: \["telegram"\]/, "Telegram only, never email");
  const boot = read("instrumentation.ts");
  assert.ok(boot.indexOf("startSavedKeyNotice()") > boot.indexOf('if (process.env.NODE_ENV === "production") {'), "compiled only into a production build");
}

export async function runSavedKeyNoticeTests() {
  ruleTests();
  await databaseTests();
  wiringTests();
}
