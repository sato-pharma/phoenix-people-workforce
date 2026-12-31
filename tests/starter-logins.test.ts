import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { temporaryPasswordExpiryMs } from "../src/lib/auth/temporary-password.ts";
import { NEW_HIRE_ACCOUNTS_EXPLAINER } from "../src/lib/new-hire-accounts/rules.ts";
import {
  isDueForStarterLogin,
  STARTER_LOGIN_DAYS_BEFORE,
  STARTER_LOGIN_MAX_PER_RUN,
  starterLoginMessage,
  starterLoginTitle,
  type StarterLoginNews,
  type StarterLoginPerson,
} from "../src/lib/new-hire-accounts/starter-login-rules.ts";
import { runStarterLoginsWith, type StarterDue, type StarterLoginDeps } from "../src/lib/new-hire-accounts/starter-logins.ts";
import { stripComments } from "./support/comment-strip.ts";

/** Owner, 31 Dec 2026, asked "Should Phoenix send each new starter's login by itself?": "Send logins itself". */
export async function runStarterLoginsTests(): Promise<void> {
  runWhoCases();
  runWordCases();
  await runOnceCases();
  await runTroubleCases();
  runWiringCases();
}

const TODAY = "2026-12-31";

function runWhoCases(): void {
  const person = (change: Partial<StarterLoginPerson> = {}): StarterLoginPerson => ({
    alreadySent: false, employmentStatus: "active", forcePasswordReset: true, hireDate: "2027-01-02", isActive: true,
    isTestPersona: false, role: "Medical Rep", ...change,
  });
  assert.equal(isDueForStarterLogin(person(), TODAY), true, "two days before the start date");
  assert.equal(isDueForStarterLogin(person({ hireDate: "2027-01-03" }), TODAY), true, "three days before is the first morning");
  assert.equal(isDueForStarterLogin(person({ hireDate: "2027-01-04" }), TODAY), false, "🔴 four days before is too early: the password would run out sooner");
  assert.equal(isDueForStarterLogin(person({ hireDate: "2026-12-24" }), TODAY), true, "a record made late still gets it, up to a week in");
  assert.equal(isDueForStarterLogin(person({ hireDate: "2026-12-23" }), TODAY), false, "🔴 after that it is a person's decision");
  for (const role of ["District Manager", "Product Manager", "Employee"]) assert.equal(isDueForStarterLogin(person({ role }), TODAY), true, `${role} is a new starter too`);
  for (const role of ["Super Admin", "CEO", null]) assert.equal(isDueForStarterLogin(person({ role }), TODAY), false, `🔴 ${String(role)} never goes to a personal address by itself`);

  assert.equal(isDueForStarterLogin(person({ alreadySent: true }), TODAY), false, "🔴 somebody already sent a login is left alone: a second send replaces the first password");
  assert.equal(isDueForStarterLogin(person({ forcePasswordReset: false }), TODAY), false, "🔴 somebody with a password of their own is never touched");
  assert.equal(isDueForStarterLogin(person({ isActive: false }), TODAY), false);
  assert.equal(isDueForStarterLogin(person({ isTestPersona: true }), TODAY), false, "a test account");
  assert.equal(isDueForStarterLogin(person({ employmentStatus: "resigned" }), TODAY), false, "somebody who declined or left");
  assert.equal(isDueForStarterLogin(person({ hireDate: null }), TODAY), false);

  const daysItWorks = temporaryPasswordExpiryMs / 86_400_000;
  assert.ok(daysItWorks > STARTER_LOGIN_DAYS_BEFORE + 2, "🔴 the password still works on the first days at work");
}

const news = (outcome: StarterLoginNews["outcome"]): StarterLoginNews => ({
  email: "starter.one@example.com", key: "k", loginId: "X-1", name: "Starter One", outcome, role: "Medical Rep", startsOn: "2 January 2027",
});

function runWordCases(): void {
  assert.equal(starterLoginTitle(news("sent")), "Login sent to Starter One");
  for (const outcome of ["queued", "no_email", "not_delivered", "failed", "bounced"] as const) {
    assert.ok(!/^Login sent/.test(starterLoginTitle(news(outcome))), `🔴 ${outcome} never reads as sent`);
  }
  for (const outcome of ["sent", "queued", "no_email", "not_delivered", "failed", "bounced"] as const) {
    const message = starterLoginMessage(news(outcome));
    assert.ok(message.includes("They start on 2 January 2027."), `${outcome} says when they start`);
    assert.ok(!/X-1|null|undefined/.test(starterLoginTitle(news(outcome)) + message), `${outcome} names the person, never a code or a blank`);
  }
  assert.ok(starterLoginMessage(news("sent")).includes(`works for ${temporaryPasswordExpiryMs / 86_400_000} days`));
}

type Run = { sends: string[]; told: Array<{ loginId: string; outcome: string; key: string }>; deps: StarterLoginDeps };

function fake(people: StarterDue[], change: Partial<StarterLoginDeps> = {}): Run {
  const sends: string[] = [];
  const told: Run["told"] = [];
  const deps: StarterLoginDeps = {
    describe: async (loginIds) => people.filter((person) => loginIds.includes(person.loginId)),
    loadBounced: async () => [],
    loadDue: async (loginId) => people.filter((person) => (loginId ? person.loginId === loginId : true) && !sends.includes(person.loginId)),
    loadNames: async () => () => "Starter One",
    send: async (loginId) => { sends.push(loginId); return "sent"; },
    tell: async ({ key, loginId, outcome }) => { told.push({ key, loginId, outcome }); },
    ...change,
  };
  return { deps, sends, told };
}

const starter = (index: number, change: Partial<StarterDue> = {}): StarterDue => ({
  email: `starter.${index}@example.com`, hireDate: "2027-01-02", hrId: `X-${index}`, loginId: `X-${index}`, role: "Medical Rep", ...change,
});

async function runOnceCases(): Promise<void> {
  const two = fake([starter(1), starter(2)]);
  assert.deepEqual(await runStarterLoginsWith(two.deps), { bounced: 0, left: 0, notSent: 0, sent: 2 });
  assert.deepEqual(two.sends, ["X-1", "X-2"]);
  assert.deepEqual(two.told.map((row) => row.outcome), ["sent", "sent"], "the Super Admin is told about each one");
  await runStarterLoginsWith(two.deps);
  assert.deepEqual(two.sends, ["X-1", "X-2"], "🔴 the next run sends nothing twice");

  // Somebody presses the button for the first starter while the run is going.
  let asked = 0;
  const pressed = fake([starter(1), starter(2)], {
    loadDue: async (loginId) => {
      asked += 1;
      if (!loginId) return [starter(1), starter(2)];
      return loginId === "X-1" ? [] : [starter(2)];
    },
  });
  assert.equal((await runStarterLoginsWith(pressed.deps)).sent, 1);
  assert.deepEqual(pressed.sends, ["X-2"], "🔴 each person is asked for again just before the send, so a login sent by hand is never replaced");
  assert.equal(asked, 3);

  const crowd = fake(Array.from({ length: STARTER_LOGIN_MAX_PER_RUN + 3 }, (_, index) => starter(index)));
  assert.deepEqual(await runStarterLoginsWith(crowd.deps), { bounced: 0, left: 3, notSent: 0, sent: STARTER_LOGIN_MAX_PER_RUN }, "🔴 the brake holds, and says who is left");
  assert.equal((await runStarterLoginsWith(crowd.deps)).sent, 3, "and the next morning reaches them");
}

async function runTroubleCases(): Promise<void> {
  const noEmail = fake([starter(1, { email: null }), starter(2)]);
  assert.deepEqual(await runStarterLoginsWith(noEmail.deps), { bounced: 0, left: 0, notSent: 1, sent: 1 });
  assert.deepEqual(noEmail.sends, ["X-2"], "🔴 no personal email is never a send to another address");
  assert.equal(noEmail.told[0].outcome, "no_email");
  const again = fake([starter(1, { email: null })]);
  await runStarterLoginsWith(again.deps);
  assert.equal(again.told[0].key, noEmail.told[0].key, "🔴 the same key the next morning, so he is told once and not every day");

  const realError = console.error;
  console.error = () => {};
  try {
    const broken = fake([starter(1), starter(2)], { send: async (loginId) => { if (loginId === "X-1") throw new Error("the email service did not answer"); return "sent"; } });
    assert.deepEqual(await runStarterLoginsWith(broken.deps), { bounced: 0, left: 0, notSent: 1, sent: 1 }, "🔴 one that fails never stops the next person's");
    assert.deepEqual(broken.told.map((row) => row.outcome), ["failed", "sent"]);
  } finally {
    console.error = realError;
  }
  const queued = fake([starter(1)], { send: async () => "queued" });
  assert.deepEqual(await runStarterLoginsWith(queued.deps), { bounced: 0, left: 0, notSent: 1, sent: 0 }, "🔴 an email still in the queue is not counted as sent");

  // An address that refused the email: he is told once, and nothing is sent again by itself.
  const sentAt = "2026-12-31T04:38:00Z";
  const bounced = fake([], {
    describe: async () => [starter(1, { email: "corrected@example.com" })],
    loadBounced: async () => [{ email: "wrong@example.com", loginId: "X-1", sentAt }, { email: "other@example.com", loginId: "X-9", sentAt }],
  });
  assert.deepEqual(await runStarterLoginsWith(bounced.deps), { bounced: 1, left: 0, notSent: 0, sent: 0 }, "🔴 a login that came back is reported, and somebody who has since set a password is not");
  assert.deepEqual(bounced.told, [{ key: `starter-login:X-1:bounced:${sentAt}`, loginId: "X-1", outcome: "bounced" }]);
  assert.deepEqual(bounced.sends, []);
}

function runWiringCases(): void {
  const read = (path: string) => stripComments(readFileSync(path, "utf8").replace(/\r\n/g, "\n"));
  const job = read("src/lib/new-hire-accounts/starter-logins.ts");
  const run = job.slice(job.indexOf("export async function runStarterLogins()"));
  assert.ok(run.indexOf("if (!isProductionRuntime()) return") > 0 && run.indexOf("if (!isProductionRuntime()) return") < run.indexOf("claimJobLease("), "🔴 a developer's copy reads production and sends no email, so it stops before anything");
  assert.ok(run.indexOf("if (!lease.held) return") < run.indexOf("runStarterLoginsWith("), "🔴 two runs at once would each set a password");
  assert.ok(/emailTo: "private"/.test(job) && !/emailTo: "work"/.test(job), "the personal email and no other");
  assert.ok(/if \(sendError\) throw sendError;/.test(job), "🔴 a record of sends that cannot be read never means nobody was sent one");
  assert.ok(/\.in\("new_values->>action", \[\.\.\.NEW_HIRE_SEND_ACTIONS\]\)/.test(job), "every kind of send counts, by whoever pressed");
  assert.ok(!/\.(update|insert|upsert|delete)\(/.test(job), "it writes nothing itself: the one write is the send");
  assert.ok(read("src/lib/new-hire-accounts/service.ts").includes('row.actor_login_id === STARTER_LOGIN_ACTOR ? "Phoenix"'), "the page says Phoenix sent it, never an unknown person");
  assert.ok(NEW_HIRE_ACCOUNTS_EXPLAINER.includes(`from ${STARTER_LOGIN_DAYS_BEFORE} days before the hire date`), "and says when it does");
}
