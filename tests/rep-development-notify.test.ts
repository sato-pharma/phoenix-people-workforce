import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { stripComments } from "./support/comment-strip.ts";

import { phoenixRoles } from "../src/lib/auth/permissions.ts";
import { appraisalSignerRoles, canGiveHrSignOff } from "../src/lib/coaching/rep-development/access.ts";
import {
  REP_DEVELOPMENT_EMAIL_TEMPLATE_KEY,
  REP_DEVELOPMENT_NOTIFICATION_MODULE,
  REP_DEVELOPMENT_WEEKLY_EVENT_TYPE,
  REP_DEVELOPMENT_WEEKLY_JOB_SLUG,
  notifyRepDevelopmentEvent,
  repDevelopmentEventNotices,
  repDevelopmentEventRecipients,
  repDevelopmentEventTypes,
  repDevelopmentIsoWeek,
  repDevelopmentReminderChannels,
  repDevelopmentWeeklyNotices,
  repMayBeToldOf,
  sendRepDevelopmentWeeklyList,
  type RepDevelopmentNotice,
  type RepDevelopmentNoticeChannel,
  type RepDevelopmentNotifyDeps,
} from "../src/lib/coaching/rep-development/notify.ts";
import { REP_DEVELOPMENT_APPRAISAL_OPEN_TO_TRAINING_MANAGER, REP_DEVELOPMENT_OPEN_TO_REPS } from "../src/lib/coaching/rep-development/rollout.ts";
import { repDevelopmentSettingsDefaults, type RepDevelopmentSettings } from "../src/lib/coaching/rep-development/settings.ts";
import {
  repDevelopmentSaveEventKinds,
  type RepDevelopmentSaveEvent,
  type RepDevelopmentWaitingItem,
  type RepDevelopmentWaitingList,
} from "../src/lib/coaching/rep-development/waiting.ts";
import { emailTemplateKeys } from "../src/lib/email-templates/key-resolution.ts";
import { NOTIFICATION_TYPES } from "../src/lib/notifications/notification-types.ts";
import { JOB_SCHEDULES } from "../src/lib/observability/job-schedule.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";

// REP DEVELOPMENT — WHO A REMINDER REACHES (owner, 9 Dec 2026: reminders on "all three", the bell,
// Telegram and email). The channels are the Settings tab's three switches; the people are the
// District Manager, the Training Manager, and the Medical Rep only once Rep Development is opened to
// reps. While it is closed a Medical Rep is told nothing, on any path; the person who pressed the
// button is never told; and a notice never carries a score.

const REP = "CN-0900";
const MANAGER = "DM-0100";
const TRAINING = "TM-0001";
/** Who signs an appraisal for HR / L&D. */
const SIGNER = "HR-0001";

function source(path: string): string {
  return stripComments(readFileSync(path, "utf8")).replace(/\r\n/g, "\n");
}

function event(kind: RepDevelopmentSaveEvent["kind"], overrides: Partial<RepDevelopmentSaveEvent> = {}): RepDevelopmentSaveEvent {
  return {
    actorHrId: kind === "surveySelfHandedIn" ? REP : kind === "appraisalSigned" ? SIGNER : MANAGER,
    actorName: "The Actor",
    kind,
    lineName: "CNS",
    managerHrId: MANAGER,
    managerName: "Mona Manager",
    repHrId: REP,
    repName: "Rami Rep",
    // The District Manager's own manager: the Field Coaching Report's second line.
    secondLineHrId: "RM-0300",
    tab: kind.startsWith("coaching") ? "coaching" : kind.startsWith("survey") ? "competency" : "appraisal",
    year: 2026,
    ...overrides,
  };
}

function item(repHrId: string, repName: string, step: string, detail: string | null = null): RepDevelopmentWaitingItem {
  return { detail, lineName: "Pedia", repHrId, repName, step, tab: "coaching" };
}

function settings(reminders: Partial<RepDevelopmentSettings["reminders"]> = {}): RepDevelopmentSettings {
  return { ...repDevelopmentSettingsDefaults, reminders: { bell: true, email: true, telegram: true, weeklyDigest: true, ...reminders } };
}

type Sent = { notice: RepDevelopmentNotice; channels: RepDevelopmentNoticeChannel[] };

function fakeDeps(overrides: Partial<RepDevelopmentNotifyDeps> = {}): { deps: RepDevelopmentNotifyDeps; sent: Sent[]; reads: string[] } {
  const sent: Sent[] = [];
  const reads: string[] = [];
  const deps: RepDevelopmentNotifyDeps = {
    appraisalSignerHrIds: async () => {
      reads.push("signers");
      return [SIGNER];
    },
    coachingOpenToReps: false,
    medicalRepHrIds: async () => {
      reads.push("roles");
      return [];
    },
    openToReps: false,
    readSettings: async () => settings(),
    // Never the real error log: a suite run can hold production credentials.
    reportFailure: () => {
      reads.push("failure-reported");
    },
    send: async (notice, channels) => {
      sent.push({ channels, notice });
    },
    today: () => "2026-12-12",
    trainingManagerHrIds: async () => {
      reads.push("training-managers");
      return [TRAINING];
    },
    ...overrides,
  };
  return { deps, reads, sent };
}

const weeklyList: RepDevelopmentWaitingList = {
  hr: [item("CN-0901", "Adel Appraised", "Sign the appraisal")],
  managers: [
    {
      items: [item("CN-0900", "Rami Rep", "Share the coaching report", "Last visit 45 days ago"), item("CN-0902", "Sara Second", "Write the first coaching report")],
      managerHrId: MANAGER,
      managerName: "Mona Manager",
    },
    { items: [], managerHrId: "DM-0200", managerName: "Nabil Nothing" },
  ],
  today: "2026-12-12",
  year: 2026,
};

export async function runRepDevelopmentNotifyTests() {
  // ── 1. The switch itself: Rep Development is still closed to reps ───────────────────────────────
  assert.equal(REP_DEVELOPMENT_OPEN_TO_REPS, false, "Rep Development is closed to Medical Reps until the owner opens it");

  // ── 2. The channels follow the Settings tab, and all three off is nothing ───────────────────────
  assert.deepEqual(repDevelopmentReminderChannels({ bell: true, email: true, telegram: true }), ["in_app", "telegram", "email"]);
  assert.deepEqual(repDevelopmentReminderChannels({ bell: false, email: true, telegram: true }), ["telegram", "email"], "the bell switch off takes the bell out");
  assert.deepEqual(repDevelopmentReminderChannels({ bell: true, email: true, telegram: false }), ["in_app", "email"], "the Telegram switch off takes Telegram out");
  assert.deepEqual(repDevelopmentReminderChannels({ bell: true, email: false, telegram: true }), ["in_app", "telegram"], "the email switch off takes email out");
  assert.deepEqual(repDevelopmentReminderChannels({ bell: false, email: false, telegram: false }), [], "all three off sends on no channel");
  assert.deepEqual(repDevelopmentReminderChannels(null), [], "no settings is no channel, never a default");

  // ── 3. While closed to reps, the Medical Rep is told nothing — for every kind of event ──────────
  for (const kind of repDevelopmentSaveEventKinds) {
    const told = repDevelopmentEventRecipients(event(kind), { openToReps: false, trainingManagerHrIds: [TRAINING] });
    assert.ok(!told.includes(REP), `${kind}: the Medical Rep is told nothing while Rep Development is closed to reps`);
    // Not even when the rep's id reaches the list by another door.
    const byAnotherDoor = repDevelopmentEventRecipients(event(kind, { actorHrId: "SOMEBODY-ELSE", managerHrId: REP.toLowerCase() }), {
      openToReps: false,
      trainingManagerHrIds: [` ${REP} `],
    });
    assert.ok(!byAnotherDoor.includes(REP), `${kind}: the rep's own id is dropped whichever line put it in the list`);
  }
  assert.deepEqual(repDevelopmentEventRecipients(event("coachingShared"), { openToReps: false, trainingManagerHrIds: [TRAINING] }), [], "a shared coaching report tells nobody while closed");
  assert.deepEqual(repDevelopmentEventRecipients(event("surveyManagerHandedIn"), { openToReps: false, trainingManagerHrIds: [TRAINING] }), []);
  assert.deepEqual(repDevelopmentEventRecipients(event("appraisalShared"), { appraisalSignerHrIds: [SIGNER, "HR-0002"], openToReps: false, trainingManagerHrIds: [TRAINING] }), [SIGNER, "HR-0002"], "a shared appraisal goes to everybody who signs it, and to no Training Manager");
  assert.deepEqual(repDevelopmentEventRecipients(event("appraisalSigned"), { openToReps: false, trainingManagerHrIds: [TRAINING] }), [MANAGER], "a signed appraisal goes to its District Manager");
  assert.deepEqual(repDevelopmentEventRecipients(event("surveySelfHandedIn"), { openToReps: false, trainingManagerHrIds: [TRAINING] }), [MANAGER], "a self-assessment handed in goes to the District Manager");

  // ── 4. Once opened to reps, the rep is told what is theirs ──────────────────────────────────────
  assert.deepEqual(repDevelopmentEventRecipients(event("coachingShared"), { openToReps: true, trainingManagerHrIds: [] }), [REP]);
  assert.deepEqual(repDevelopmentEventRecipients(event("surveyManagerHandedIn"), { openToReps: true, trainingManagerHrIds: [] }), [REP]);
  assert.deepEqual(repDevelopmentEventRecipients(event("appraisalShared"), { appraisalSignerHrIds: [SIGNER], openToReps: true, trainingManagerHrIds: [TRAINING] }), [SIGNER, REP]);

  // ── 5. The person who pressed the button is never told, and an empty id is nobody ───────────────
  for (const kind of repDevelopmentSaveEventKinds) {
    for (const actor of [REP, MANAGER, TRAINING, SIGNER]) {
      const told = repDevelopmentEventRecipients(event(kind, { actorHrId: actor.toLowerCase() }), { appraisalSignerHrIds: [SIGNER], openToReps: true, trainingManagerHrIds: [TRAINING] });
      assert.ok(!told.includes(actor), `${kind}: ${actor} pressed the button and is not told about it`);
    }
  }
  assert.deepEqual(repDevelopmentEventRecipients(event("appraisalSigned", { managerHrId: null }), { openToReps: true, trainingManagerHrIds: [] }), [], "a vacant District Manager seat is nobody");
  assert.deepEqual(repDevelopmentEventRecipients(event("appraisalShared"), { appraisalSignerHrIds: ["", null, "  ", SIGNER, SIGNER.toLowerCase()], openToReps: false, trainingManagerHrIds: [] }), [SIGNER], "empty ids are dropped and a person is told once");

  // ── 6. One notice per reader, in words for that reader, with no score and no pronoun for a person ─
  const shared = repDevelopmentEventNotices(event("appraisalShared"), { appraisalSignerHrIds: [SIGNER], openToReps: true, today: "2026-12-12", trainingManagerHrIds: [TRAINING] });
  assert.deepEqual(shared.map((notice) => [notice.recipientHrId, notice.audience]), [[SIGNER, "hr"], [REP, "rep"]]);
  assert.equal(shared[0].title, "An appraisal is waiting for your signature: Rami Rep");
  assert.equal(shared[0].message, "Mona Manager shared the 2026 MR Performance Appraisal of Rami Rep. It is waiting for your HR / L&D signature.", "the signer is told who shared it, for whom, and that it waits for them");
  assert.match(shared[1].message, /shared your 2026 MR Performance Appraisal with you/, "the rep's copy speaks to the rep");
  assert.equal(shared[0].actionUrl, "/employee-portals/rep-development/CN-0900?tab=appraisal&year=2026", "the notice opens that rep's appraisal");
  assert.notEqual(shared[0].idempotencyKey, shared[1].idempotencyKey, "each reader has a key of their own, so one never overwrites the other");
  assert.equal(shared[0].idempotencyKey, "rep-development:appraisal_shared:CN-0900:2026:2026-12-12:HR-0001");
  const firstReport = repDevelopmentEventNotices(event("coachingShared", { report: "report-1", tab: "coaching" }), { openToReps: true, today: "2026-12-12", trainingManagerHrIds: [] });
  const secondReport = repDevelopmentEventNotices(event("coachingShared", { report: "report-2", tab: "coaching" }), { openToReps: true, today: "2026-12-12", trainingManagerHrIds: [] });
  assert.ok(firstReport.length > 0 && firstReport.length === secondReport.length);
  assert.match(firstReport[0].actionUrl ?? "", /[?&]report=report-1(&|$)/, "the notice opens the report that was shared, never the newest");
  assert.match(firstReport[0].idempotencyKey, /:2026-12-12:report-1:/, "the report's id is in the key");
  assert.notEqual(firstReport[0].idempotencyKey, secondReport[0].idempotencyKey, "a second report shared the same day is a notice of its own");
  for (const kind of repDevelopmentSaveEventKinds) {
    const notices = repDevelopmentEventNotices(event(kind), { openToReps: true, today: "2026-12-12", trainingManagerHrIds: [TRAINING] });
    assert.ok(notices.length > 0, `${kind}: somebody is told once reps are open`);
    for (const notice of notices) {
      assert.equal(notice.eventType, repDevelopmentEventTypes[kind]);
      assert.ok(
        NOTIFICATION_TYPES.some((type) => type.module === REP_DEVELOPMENT_NOTIFICATION_MODULE && type.eventType === notice.eventType),
        `${notice.eventType} is a registered notification type`,
      );
      assert.ok(notice.columns.length <= 4, "the email table never has more than four columns");
      assert.ok(notice.rows.every((row) => row.length === notice.columns.length), "every row fills the table's columns");
      const words = `${notice.title} ${notice.message} ${notice.rows.flat().join(" ")}`;
      assert.doesNotMatch(words, /\b(he|his|him|she|her)\b/i, `${kind}: no pronoun for a person`);
      assert.doesNotMatch(words, /\b\d(\.\d)?\s*\/\s*5\b|\bscore\b|\brating\b|%/i, `${kind}: a notice never carries a score`);
      assert.doesNotMatch(words, /\.\.\.|…/, "nothing is cut short with an ellipsis");
      assert.doesNotMatch(words, new RegExp(`${REP}|${MANAGER}|${TRAINING}|${SIGNER}`), "names, never HR ids");
    }
  }

  // ── 7. The weekly list: only somebody with something waiting, four columns, one key a week ──────
  assert.equal(repDevelopmentIsoWeek("2026-12-12"), "2026-W50");
  assert.equal(repDevelopmentIsoWeek("2026-01-01"), "2026-W01");
  assert.equal(repDevelopmentIsoWeek("2027-01-02"), "2026-W53", "the first days of January belong to the old year's last week");
  const weekly = repDevelopmentWeeklyNotices(weeklyList, { appraisalSignerHrIds: [SIGNER] });
  assert.deepEqual(weekly.map((notice) => [notice.recipientHrId, notice.audience, notice.rows.length]), [[MANAGER, "manager", 2], [SIGNER, "hr", 1]], "the manager with nothing waiting gets no list");
  assert.ok(!weekly.some((notice) => notice.recipientHrId === "DM-0200"), "a District Manager with nothing waiting is not written to");
  assert.match(weekly[0].title, /2 steps are waiting on you/);
  assert.match(weekly[0].message, /for 2 Medical Representatives/);
  assert.match(weekly[1].title, /1 appraisal is waiting for your signature/);
  assert.deepEqual(weekly[0].columns.map((column) => column.label), ["Medical Rep", "Line", "What is waiting", "Detail"], "the weekly table is these four columns and no more");
  assert.deepEqual(weekly[0].rows[0], ["Rami Rep", "Pedia", "Share the coaching report", "Last visit 45 days ago"]);
  for (const notice of weekly) {
    assert.equal(notice.eventType, REP_DEVELOPMENT_WEEKLY_EVENT_TYPE);
    assert.ok(notice.columns.length <= 4, "the weekly table never has more than four columns");
    assert.ok(notice.rows.every((row) => row.length === notice.columns.length));
    assert.match(notice.idempotencyKey, /^rep-development-weekly:2026-W50:(manager|hr):/);
    assert.equal(notice.actionUrl, "/employee-portals/rep-development?year=2026");
  }
  assert.deepEqual(repDevelopmentWeeklyNotices({ ...weeklyList, hr: [] }, { appraisalSignerHrIds: [SIGNER] }).map((notice) => notice.recipientHrId), [MANAGER], "no appraisal waiting: the signer gets no list");
  assert.deepEqual(repDevelopmentWeeklyNotices({ ...weeklyList, hr: [], managers: [] }, { appraisalSignerHrIds: [SIGNER] }), [], "nothing waiting: nobody gets a list");
  assert.ok(NOTIFICATION_TYPES.some((type) => type.module === REP_DEVELOPMENT_NOTIFICATION_MODULE && type.eventType === REP_DEVELOPMENT_WEEKLY_EVENT_TYPE));

  // ── 8. Sending a save event: the Settings decide, and nothing is guessed ────────────────────────
  {
    const { deps, sent, reads } = fakeDeps();
    const result = await notifyRepDevelopmentEvent(event("appraisalShared"), deps);
    assert.deepEqual(sent.map((entry) => entry.notice.recipientHrId), [SIGNER], "closed to reps: whoever signs it, alone");
    assert.ok(!reads.includes("training-managers"), "the Training Managers are not even read for an appraisal");
    assert.deepEqual(sent[0].channels, ["in_app", "telegram", "email"], "all three channels, as the Settings tab has them");
    assert.deepEqual(result, { skipped: 0, told: 1 });
    assert.ok(reads.includes("roles"), "the roles are read before anybody is told");
  }
  {
    const { deps, sent } = fakeDeps({ readSettings: async () => settings({ email: false, telegram: false }) });
    await notifyRepDevelopmentEvent(event("appraisalSigned"), deps);
    assert.deepEqual(sent.map((entry) => entry.channels), [["in_app"]], "only the channel left switched on");
  }
  {
    const { deps, sent, reads } = fakeDeps({ readSettings: async () => settings({ bell: false, email: false, telegram: false }) });
    const result = await notifyRepDevelopmentEvent(event("appraisalShared"), deps);
    assert.deepEqual(sent, [], "all three off: nothing is sent");
    assert.deepEqual(reads, [], "and nobody is even looked up");
    assert.equal(result.reason, "all_channels_off");
  }
  {
    const { deps, sent } = fakeDeps({
      readSettings: async () => {
        throw new Error("settings unreadable");
      },
    });
    await assert.rejects(() => notifyRepDevelopmentEvent(event("appraisalSigned"), deps), /settings unreadable/, "unreadable settings are not a default");
    assert.deepEqual(sent, [], "and nothing is sent on a guess");
  }
  {
    // Somebody on the list turns out to hold the Medical Rep role: dropped while closed to reps.
    const { deps, sent } = fakeDeps({ medicalRepHrIds: async () => [MANAGER.toLowerCase()] });
    const result = await notifyRepDevelopmentEvent(event("appraisalSigned"), deps);
    assert.deepEqual(sent, [], "a holder of the Medical Rep role is told nothing while closed to reps");
    assert.deepEqual(result, { skipped: 1, told: 0 });
  }
  {
    const { deps, sent } = fakeDeps({
      medicalRepHrIds: async () => {
        throw new Error("roles unreadable");
      },
    });
    await assert.rejects(() => notifyRepDevelopmentEvent(event("appraisalSigned"), deps), /roles unreadable/);
    assert.deepEqual(sent, [], "roles that cannot be read: nobody is told");
  }
  {
    const { deps, sent, reads } = fakeDeps();
    const result = await notifyRepDevelopmentEvent(event("coachingShared"), deps);
    assert.deepEqual(sent, [], "a shared coaching report reaches nobody while closed to reps");
    assert.equal(result.reason, "nobody_to_tell");
    assert.ok(!reads.includes("training-managers"), "the Training Managers are read only for the event that is theirs");
  }
  {
    const { deps, sent, reads } = fakeDeps({ openToReps: true });
    await notifyRepDevelopmentEvent(event("coachingShared"), deps);
    assert.deepEqual(sent.map((entry) => entry.notice.recipientHrId), [REP], "opened to reps: the rep is told");
    assert.ok(!reads.includes("roles"), "and no role is held against them");
  }

  // ── 8b. The coaching door and the Field Coaching Report's chain (owner, 13 Dec 2026) ─────────────
  // The coaching door opens the rep to his Field Coaching Reports alone: never the survey or the appraisal.
  const coachingDoor = { appraisalSignerHrIds: [SIGNER], coachingOpenToReps: true, openToReps: false, trainingManagerHrIds: [TRAINING] };
  assert.deepEqual(repDevelopmentEventRecipients(event("coachingShared"), coachingDoor), [REP], "the coaching door: a shared report reaches the rep");
  assert.deepEqual(repDevelopmentEventRecipients(event("surveyManagerHandedIn"), coachingDoor), [], "the coaching door does not open the survey");
  assert.deepEqual(repDevelopmentEventRecipients(event("appraisalShared"), coachingDoor), [SIGNER], "nor the appraisal");
  for (const kind of repDevelopmentSaveEventKinds) {
    assert.equal(repMayBeToldOf(kind, { coachingOpenToReps: true, openToReps: false }), kind.startsWith("coaching"), `${kind}: the coaching door is for coaching events only`);
    assert.equal(repMayBeToldOf(kind, { coachingOpenToReps: false, openToReps: false }), false, `${kind}: both doors closed tells the rep nothing`);
    assert.equal(repMayBeToldOf(kind, { openToReps: true }), true, `${kind}: Rep Development opened tells the rep`);
  }
  // The chain: the rep acknowledges → every Training Manager; the Training Manager acknowledges → the second line.
  assert.deepEqual(
    repDevelopmentEventRecipients(event("coachingRepAcknowledged", { actorHrId: REP }), { openToReps: false, trainingManagerHrIds: [TRAINING, "TM-0002"] }),
    [TRAINING, "TM-0002"],
    "the rep's acknowledgement goes to every Training Manager",
  );
  assert.deepEqual(
    repDevelopmentEventRecipients(event("coachingTrainingManagerAcknowledged", { actorHrId: TRAINING, secondLineHrId: "rm-0300" }), {
      openToReps: false,
      trainingManagerHrIds: [TRAINING],
    }),
    ["RM-0300"],
    "the Training Manager's acknowledgement goes to the second line alone",
  );
  assert.deepEqual(
    repDevelopmentEventRecipients(event("coachingTrainingManagerAcknowledged", { actorHrId: TRAINING, secondLineHrId: null }), {
      openToReps: false,
      trainingManagerHrIds: [TRAINING],
    }),
    [],
    "a vacant second-line seat is nobody",
  );
  {
    const notices = repDevelopmentEventNotices(event("coachingRepAcknowledged", { actorHrId: REP, report: "report-9" }), {
      openToReps: false,
      today: "2026-12-12",
      trainingManagerHrIds: [TRAINING],
    });
    assert.equal(notices.length, 1);
    assert.equal(notices[0].eventType, "coaching_rep_acknowledged");
    assert.equal(notices[0].audience, "hr");
    assert.match(notices[0].actionUrl, /report=report-9/, "the notice opens that very report");
  }
  // The Training Manager's actions for the next visit (OF-0006, 15 Dec 2026) reach the two who work on them.
  {
    const sentByHer = event("coachingActionsSent", { actorHrId: TRAINING, actorName: "Salma Trainer", report: "report-9" });
    assert.deepEqual(repDevelopmentEventRecipients(sentByHer, coachingDoor), [MANAGER, REP], "the actions reach the District Manager and the rep");
    assert.deepEqual(
      repDevelopmentEventRecipients(sentByHer, { openToReps: false, trainingManagerHrIds: [TRAINING] }),
      [MANAGER],
      "the coaching door closed: the District Manager alone",
    );
    const notices = repDevelopmentEventNotices(sentByHer, { ...coachingDoor, today: "2026-12-12" });
    const [toManager, toRep] = notices;
    assert.deepEqual(notices.map((notice) => [notice.eventType, notice.audience]), [
      ["coaching_actions_sent", "manager"],
      ["coaching_actions_sent", "rep"],
    ]);
    assert.equal(toManager.title, "What to work on with Rami Rep at the next coaching visit");
    assert.match(toManager.message, /^Salma Trainer wrote what to work on with Rami Rep at the next coaching visit/);
    assert.match(toRep.message, /^Salma Trainer wrote what to work on at your next coaching visit/, "the rep is spoken to himself");
    for (const notice of notices) assert.match(notice.actionUrl, /report=report-9/, "the notice opens that very report");
  }
  {
    const { deps, sent, reads } = fakeDeps({ coachingOpenToReps: true });
    await notifyRepDevelopmentEvent(event("coachingShared"), deps);
    assert.deepEqual(sent.map((entry) => entry.notice.recipientHrId), [REP], "the coaching door: the rep is told of a shared report");
    assert.ok(!reads.includes("roles"), "and the Medical Rep role is not held against him for a coaching event");
  }
  {
    const { deps, sent, reads } = fakeDeps({ coachingOpenToReps: true, medicalRepHrIds: async () => [REP] });
    await notifyRepDevelopmentEvent(event("appraisalShared", { actorHrId: MANAGER }), { ...deps, appraisalSignerHrIds: async () => [SIGNER, REP] });
    assert.deepEqual(sent.map((entry) => entry.notice.recipientHrId), [SIGNER], "the coaching door never lets a rep be told of an appraisal");
    assert.ok(!reads.includes("failure-reported"));
  }
  {
    const { deps, sent, reads } = fakeDeps();
    await notifyRepDevelopmentEvent(event("coachingRepAcknowledged", { actorHrId: REP }), deps);
    assert.ok(reads.includes("training-managers"), "the Training Managers are read for the rep's acknowledgement");
    assert.deepEqual(sent.map((entry) => entry.notice.recipientHrId), [TRAINING]);
  }
  // A report the Training Manager wrote herself (owner, 20 Dec 2026): the rep's acknowledgement signs
  // her step, so it goes to the second line — the rep's own District Manager — and to no Training Manager.
  {
    const ofHers = event("coachingRepAcknowledged", {
      actorHrId: REP,
      managerHrId: TRAINING,
      managerName: "Salma Trainer",
      report: "report-7",
      secondLineHrId: MANAGER,
      writtenByTrainingManager: true,
    });
    assert.deepEqual(
      repDevelopmentEventRecipients(ofHers, { openToReps: false, trainingManagerHrIds: [TRAINING, "TM-0002"] }),
      [MANAGER],
      "her report's acknowledgement goes to the rep's District Manager alone",
    );
    const notices = repDevelopmentEventNotices(ofHers, { openToReps: false, today: "2026-12-20", trainingManagerHrIds: [] });
    assert.equal(notices.length, 1);
    assert.equal(notices[0].audience, "manager");
    assert.equal(notices[0].eventType, "coaching_rep_acknowledged");
    assert.match(notices[0].message, /^Rami Rep acknowledged a Field Coaching Report from Salma Trainer, the Training Manager\. It is waiting for your acknowledgement as the second line\./);
    assert.match(notices[0].actionUrl, /report=report-7/, "the notice opens that very report");

    const { deps, sent, reads } = fakeDeps();
    await notifyRepDevelopmentEvent(ofHers, deps);
    assert.ok(!reads.includes("training-managers"), "the Training Managers are not read for her own report");
    assert.deepEqual(sent.map((entry) => entry.notice.recipientHrId), [MANAGER]);
  }

  // ── 9. Sending the weekly list ──────────────────────────────────────────────────────────────────
  {
    const { deps, sent } = fakeDeps();
    const result = await sendRepDevelopmentWeeklyList(weeklyList, deps);
    assert.deepEqual(sent.map((entry) => entry.notice.recipientHrId), [MANAGER, SIGNER]);
    assert.deepEqual(result, { skipped: 0, told: 2 });
  }
  {
    const { deps, sent, reads } = fakeDeps({ readSettings: async () => settings({ weeklyDigest: false }) });
    const result = await sendRepDevelopmentWeeklyList(weeklyList, deps);
    assert.deepEqual(sent, [], "the weekly-list switch off sends no list");
    assert.deepEqual(reads, []);
    assert.equal(result.reason, "weekly_list_off");
  }
  {
    const { deps, sent } = fakeDeps({ readSettings: async () => settings({ bell: false, email: false, telegram: false }) });
    const result = await sendRepDevelopmentWeeklyList(weeklyList, deps);
    assert.deepEqual(sent, [], "all three channels off sends no list");
    assert.equal(result.reason, "all_channels_off");
  }
  {
    const { deps, sent, reads } = fakeDeps();
    const result = await sendRepDevelopmentWeeklyList({ ...weeklyList, hr: [], managers: [{ items: [], managerHrId: MANAGER, managerName: "Mona Manager" }] }, deps);
    assert.deepEqual(sent, [], "a week with nothing waiting sends nothing");
    assert.deepEqual(reads, []);
    assert.equal(result.reason, "nothing_waiting");
  }
  {
    const { deps, sent } = fakeDeps({ medicalRepHrIds: async () => [MANAGER] });
    const result = await sendRepDevelopmentWeeklyList(weeklyList, deps);
    assert.deepEqual(sent.map((entry) => entry.notice.recipientHrId), [SIGNER], "a holder of the Medical Rep role gets no list while closed to reps");
    assert.deepEqual(result, { skipped: 1, told: 1 });
  }
  {
    // One failed delivery never costs the next person their list.
    const delivered: string[] = [];
    const { deps, reads } = fakeDeps({
      send: async (notice) => {
        if (notice.recipientHrId === MANAGER) throw new Error("telegram down");
        delivered.push(notice.recipientHrId);
      },
    });
    const result = await sendRepDevelopmentWeeklyList(weeklyList, deps);
    assert.deepEqual(delivered, [SIGNER]);
    assert.equal(reads.filter((read) => read === "failure-reported").length, 1, "the failed delivery is recorded, once");
    assert.deepEqual(result, { skipped: 1, told: 1 });
  }
  {
    const { deps } = fakeDeps({
      readSettings: async () => {
        throw new Error("settings unreadable");
      },
    });
    await assert.rejects(() => sendRepDevelopmentWeeklyList(weeklyList, deps), /settings unreadable/, "the job fails loudly rather than reporting a quiet week");
  }

  // ── 9b. The appraisal closed to the Training Manager (owner, 31 Dec 2026) ─────────────────────────
  assert.equal(REP_DEVELOPMENT_APPRAISAL_OPEN_TO_TRAINING_MANAGER, false, "closed until the owner opens it");
  // Whoever signs is who is told (owner, 31 Dec 2026: "notify me when an appraisal is waiting for my signature"),
  // so the notice and the signature read one list of seats and can never name two different people.
  assert.deepEqual(appraisalSignerRoles(), ["Super Admin"], "the Super Admin alone is told of a shared appraisal");
  assert.deepEqual([...appraisalSignerRoles(true)].sort(), ["Super Admin", "Training Manager"], "opened again, the Training Manager is told too");
  for (const role of phoenixRoles) {
    assert.equal(appraisalSignerRoles().includes(role), canGiveHrSignOff({ hrId: "X-1", role }), `${role}: told exactly when that seat may sign`);
  }
  assert.deepEqual(
    repDevelopmentEventRecipients(event("coachingRepAcknowledged", { actorHrId: REP }), { appraisalSignerHrIds: [SIGNER], openToReps: false, trainingManagerHrIds: [TRAINING] }),
    [TRAINING],
    "a coaching report still reaches the Training Manager, and not the appraisal's signer",
  );
  {
    const { deps, sent, reads } = fakeDeps();
    await notifyRepDevelopmentEvent(event("coachingRepAcknowledged", { actorHrId: REP }), deps);
    assert.ok(!reads.includes("signers"), "the signers are read only for an appraisal");
    assert.deepEqual(sent.map((entry) => entry.notice.recipientHrId), [TRAINING]);
  }
  {
    const { deps, sent } = fakeDeps();
    assert.deepEqual(await sendRepDevelopmentWeeklyList({ ...weeklyList, managers: [] }, deps), { skipped: 0, told: 1 }, "an unsigned appraisal alone is a list");
    assert.deepEqual(sent.map((entry) => entry.notice.recipientHrId), [SIGNER]);
  }

  // ── 10. The real sender: the live switch, one person a call, the zebra table, the email template ─
  const notify = source("src/lib/coaching/rep-development/notify.ts");
  assert.match(notify, /openToReps: REP_DEVELOPMENT_OPEN_TO_REPS,/, "the live sender reads the one rollout switch");
  assert.match(notify, /coachingOpenToReps: REP_DEVELOPMENT_COACHING_OPEN_TO_REPS,/, "and the coaching door's own switch");
  assert.match(notify, /appraisalSignerHrIds: liveAppraisalSignerHrIds,/, "and the appraisal's signers");
  assert.match(notify, /appraisalSignerRoles\(\)\.map\(\(role\) => resolveHrIdsForRole\(role, /, "who are read from the signature's own rule, never a role typed here");
  assert.match(notify, /readSettings: readRepDevelopmentSettings,/, "and the Settings tab's own row");
  assert.match(notify, /await createSystemNotificationForRecipients\(\s*\{[\s\S]*?\},\s*\[notice\.recipientHrId\],\s*\);/, "one call per person");
  assert.match(notify, /channels,\n\s+email: \{/, "the channels handed in are the channels sent on");
  assert.match(notify, /detailsTable: renderPhoenixDataGrid\(notice\.columns, notice\.rows\)/, "the email table is the house zebra grid");
  assert.match(notify, /templateKey: REP_DEVELOPMENT_EMAIL_TEMPLATE_KEY/);
  assert.match(notify, /includeHrInbox: false/, "never a copy to the shared HR inbox");
  assert.match(notify, /metadata: \{ idempotencyKey: notice\.idempotencyKey \}/);
  assert.match(notify, /\.eq\("role", "Medical Rep"\)/, "the role guard asks for the Medical Rep role by name");
  assert.ok((emailTemplateKeys as readonly string[]).includes(REP_DEVELOPMENT_EMAIL_TEMPLATE_KEY), "the template key is registered");
  const templates = readFileSync("src/lib/email-templates/service.ts", "utf8").replace(/\r\n/g, "\n");
  const templateStart = templates.indexOf("\n  rep_development_reminder: {\n    bodyHtml");
  assert.notEqual(templateStart, -1, "the template has its own default body");
  assert.match(templates.slice(templateStart, templateStart + 400), /bodyHtml: "<p>\{\{summary\}\}<\/p>\{\{detailsTable\}\}"/, "and that body carries the table");
  assert.match(templates, /\n  rep_development_reminder: emptyRules\(\[\], \[\]\),/, "the template adds no recipient of its own");
  const policy = source("src/lib/notifications/policy.ts");
  assert.match(policy, /"rep_development\.\*": \{[^}]*channels: \["in_app", "telegram", "email"\][^}]*recipientStrategy: \["cc"\][^}]*telegramAllowed: true/, "the policy row allows the three channels the owner named, to named people only");
  assert.match(source("src/lib/notifications/telegram-governance.ts"), /\{ enabled: true, genericOnly: false, module: "rep_development",/, "Telegram is switched on for the module, or every Telegram reminder is dropped in silence");

  // ── 11. The route tells people AFTER the reply, and still answers with the record ───────────────
  const route = source("app/api/coaching/rep-development/route.ts");
  assert.match(route, /const \{ record, event \} = await saveRepDevelopment\(access, \{/);
  assert.match(route, /if \(event\) \{\s*await afterResponse\("rep-development-notice", \(\) => notifyRepDevelopmentEvent\(event\)\);\s*\}/, "the notice runs inside afterResponse");
  assert.equal(route.split("notifyRepDevelopmentEvent(").length - 1, 1, "and nowhere else in the route");
  assert.match(route, /return NextResponse\.json\(\{ data: record, message: "Saved\." \}\);/, "the reply is still the record");
  assert.ok(route.indexOf('assertPermission(access, "rep_development", "update")') < route.indexOf("saveRepDevelopment(access"), "the permission is asked before the save");

  // ── 12. The weekly job: behind the cron secret, under the dead-man's switch, declared everywhere ─
  assert.equal(REP_DEVELOPMENT_WEEKLY_JOB_SLUG, "rep-development-weekly-list");
  const cron = source("app/api/cron/rep-development-weekly-list/route.ts");
  assert.ok(cron.includes('assertCronAuthorized(request, "cron/rep-development-weekly-list")'), "behind CRON_SECRET");
  assert.match(cron, /await withDeadMansSwitch\(REP_DEVELOPMENT_WEEKLY_JOB_SLUG, async \(\) =>\s*sendRepDevelopmentWeeklyList\(await getRepDevelopmentWaitingList\(\)\),?\s*\)/, "the run reports to the dead-man's switch");
  assert.ok(cron.indexOf("assertCronAuthorized(") < cron.indexOf("withDeadMansSwitch("), "the secret is checked before anything runs");
  assert.match(cron, /status: 500/, "a failed run answers 500");
  const declared = JOB_SCHEDULES.find((job) => job.slug === REP_DEVELOPMENT_WEEKLY_JOB_SLUG);
  assert.equal(declared?.schedule, "37 9 * * 6", "Saturday 09:37 Cairo in the job register");
  assert.match(
    readFileSync("scripts/cronjob-sync.mjs", "utf8"),
    /"rep-development-weekly-list": \{[\s\S]*?path: "\/api\/cron\/rep-development-weekly-list"[\s\S]*?hours: \[9\], minutes: \[37\], mdays: \[-1\], months: \[-1\], wdays: \[6\]/,
    "and the same Saturday 09:37 at the scheduler",
  );
  const entry = findAccessRegistryEntry("/api/cron/rep-development-weekly-list", "GET");
  assert.equal(entry?.pattern, "/api/cron/rep-development-weekly-list", "its own registry entry, never a blanket");
  assert.ok(readFileSync("docs/observability.md", "utf8").includes("| `rep-development-weekly-list` | `37 9 * * 6` | 2h |"), "and its row in the job table");
}
