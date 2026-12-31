import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";

import { stripComments } from "./support/comment-strip.ts";

// New Hire Mailboxes (src/lib/new-hire-mailbox/). Owner instruction 2026-09-18: when an employee is
// added, their Turbify mailbox is taken care of. Since 31 Dec 2026 the robot makes it and the invitation
// goes to the person's own personal email (tests/new-hire-mailbox-invitation.test.ts); this file holds
// the address, the notice, the page's route and the table.
//
// PURE: the suite runs with production credentials, so this file calls only the two modules that do
// no I/O (address.ts, messages.ts) and reads everything else as source. Each section names the
// failure it stops.

const root = process.cwd();

function read(relative: string): string {
  return readFileSync(path.join(root, relative), "utf8");
}

function code(relative: string): string {
  return stripComments(read(relative));
}

export async function runNewHireMailboxTests() {
  const address = await import("../src/lib/new-hire-mailbox/address.ts");
  const messages = await import("../src/lib/new-hire-mailbox/messages.ts");

  // 1. 🔴 NOTHING DERIVES AN ADDRESS FROM A NAME ANY MORE (owner, 2026-10-03). The robot creates
  //    what it is given on a LIVE mail domain, and the generator that used to fill this in turned
  //    "PD-0023" into `el.sayed@satopharma.com` — his first name is "Elsayed", one word — so a
  //    real mailbox existed at the wrong address before anyone read the register.
  assert.equal(
    "mailboxAddressCandidates" in address, false,
    "the name-to-address generator must not come back, not even as a suggestion",
  );
  assert.equal("proposeMailboxAddress" in address, false, "nor the function that picked one of its guesses");

  //    What survives is the VALIDATOR, which answers "is this on the company domain?" and nothing
  //    about what the address should be.
  assert.equal(address.isCompanyAddress("a.b@satopharma.com"), true);
  assert.equal(address.isCompanyAddress("a.b@satopharma.com.eg"), false);
  assert.equal(address.isCompanyAddress("a b@satopharma.com"), false);
  assert.equal(address.isCompanyAddress("mona.ali@gmail.com"), false, "a personal address is not a company mailbox");
  assert.equal(address.isCompanyAddress(null), false);
  assert.equal(address.COMPANY_MAIL_DOMAIN, "satopharma.com");

  //    🔴 THE ONE DOOR THAT GENERATES — the candidate's joining form (owner, 2026-10-08: "generate it
  //    automatically but if it couldn't, it tell it couldn't … and HR can address manual"). It builds
  //    only the unambiguous case and REFUSES everything else, so the El Sayed defect cannot return.
  const none = new Set<string>();
  assert.deepEqual(
    address.joiningFormMailboxAddress("Mona Adel Hassan", none),
    { address: "mona.adel@satopharma.com", reason: null },
    "the house shape first: first.second",
  );
  assert.deepEqual(
    address.joiningFormMailboxAddress("Mona Adel Hassan", new Set(["mona.adel@satopharma.com"])),
    { address: "mona.hassan@satopharma.com", reason: null },
    "first.last when first.second is taken",
  );
  assert.equal(
    address.joiningFormMailboxAddress("Mona Adel", new Set(["mona.adel@satopharma.com"])).address, null,
    "a two-word name whose only shape is taken goes to HR — never a numbered guess",
  );
  for (const compound of ["El Sayed Fouad", "Ahmed Abdel Rahman", "Abu Bakr Ali", "Mohamed El Shafei"]) {
    const result = address.joiningFormMailboxAddress(compound, none);
    assert.equal(result.address, null, `${compound} is a compound name — the generator must refuse it`);
    assert.ok(result.reason, "and say why, so the page can tell him HR will send it");
  }
  assert.equal(address.joiningFormMailboxAddress("محمد أحمد", none).address, null, "an Arabic name is never transliterated");
  assert.equal(address.joiningFormMailboxAddress("Mona", none).address, null, "one word is not enough");
  assert.equal(address.joiningFormMailboxAddress("", none).address, null);

  // 2. 🔴 AND THE TWO PLACES THAT USED IT NOW TAKE THE TYPED VALUE OR WAIT. Source-pinned, because
  //    the whole defect was an address appearing that no human typed.
  const openSource = readFileSync(
    new URL("src/lib/new-hire-mailbox/service.ts", new URL("../", import.meta.url)),
    "utf8",
  ).replace(/\s+/g, " ");
  assert.match(
    openSource, /const proposed = typedTaskAddress\(\{ hireKey: key, holders, typed: hire\.workEmail \}\);/,
    "the register must store the typed company address or nothing",
  );
  assert.match(
    openSource, /for \(const row of input\.everyone\) hold\(row\.workEmail, row\.hrId\);/,
    "every directory address is held BY ITS OWNER'S KEY, so the hire's own address is not somebody else's",
  );
  assert.match(
    openSource, /const emailAddress = taskMailboxAddress\(row\.email_address, employee\?\.workEmail\);/,
    "the queue works a task at its stored address, else at the one typed on the hire's record",
  );

  //    🔴 THE HIRE'S OWN TYPED ADDRESS IS NOT "TAKEN" (deep audit, 4 Dec 2026). The task opens after the
  //    employee is saved, from a directory read that already holds the hire's typed work email. The
  //    old check counted it as taken, so every task opened from 5 Oct stored no address — 43 of 43 on
  //    production, 16 of 16 before — and the robot, which skips a task with no address, never made a
  //    mailbox for 36 active hires. Break-the-fix: drop the own-key exclusion in `typedTaskAddress`
  //    and the first assertion fires.
  const holdersOf = (entries: Array<[string, string[]]>) => new Map(entries.map(([a, keys]) => [a, new Set(keys)]));
  assert.equal(
    address.typedTaskAddress({ hireKey: "PD-0041", holders: holdersOf([["nour.adel@satopharma.com", ["PD-0041"]]]), typed: "Nour.Adel@satopharma.com" }),
    "nour.adel@satopharma.com",
    "the hire's own typed address, already on their saved record, is THEIRS — the task must open with it",
  );
  assert.equal(
    address.typedTaskAddress({ hireKey: "PD-0041", holders: holdersOf([["nour.adel@satopharma.com", ["PD-0007"]]]), typed: "nour.adel@satopharma.com" }),
    null,
    "an address another employee holds is never given to the hire",
  );
  assert.equal(
    address.typedTaskAddress({ hireKey: "PD-0041", holders: holdersOf([["nour.adel@satopharma.com", ["PD-0041", "PD-0007"]]]), typed: "nour.adel@satopharma.com" }),
    null,
    "held by the hire AND somebody else is still taken",
  );
  assert.equal(
    address.typedTaskAddress({ hireKey: "PD-0041", holders: holdersOf([["nour.adel@satopharma.com", [""]]]), typed: "nour.adel@satopharma.com" }),
    null,
    "a holder whose HR id cannot be read counts as somebody else — fail closed",
  );
  assert.equal(address.typedTaskAddress({ hireKey: "PD-0041", holders: holdersOf([]), typed: "nour.adel@gmail.com" }), null, "a personal address is never a task address");
  assert.equal(address.typedTaskAddress({ hireKey: "PD-0041", holders: holdersOf([]), typed: "" }), null, "nothing typed, no address — the robot waits");

  //    And a task that opened with none is worked at the address typed on the record LATER.
  assert.equal(address.taskMailboxAddress(null, "Nour.Adel@satopharma.com"), "nour.adel@satopharma.com");
  assert.equal(address.taskMailboxAddress("first.pick@satopharma.com", "nour.adel@satopharma.com"), "first.pick@satopharma.com", "a stored address wins");
  assert.equal(address.taskMailboxAddress(null, "nour.adel@gmail.com"), null, "a personal work email is never worked as a mailbox");
  assert.equal(address.taskMailboxAddress(null, null), null, "nothing typed anywhere: still no address, never a derived one");
  const sweepSource = readFileSync(
    new URL("src/lib/new-hire-mailbox/robot/sweep-deps.ts", new URL("../", import.meta.url)),
    "utf8",
  );
  // 🔴 SCOPED TO THE CANDIDATE LOOP. An unrelated `if (!address) continue;` already guards the holder
  // map higher up the same file, so an unscoped match passes with THIS guard deleted — proven by
  // break-and-watch, which is the only reason this is written the long way.
  const loopStart = sweepSource.indexOf("const candidates: JoinerCandidate[] = []");
  const loopEnd = sweepSource.indexOf("return candidates", loopStart);
  assert.ok(loopStart > 0 && loopEnd > loopStart, "could not locate the candidate loop");
  const candidateLoop = sweepSource.slice(loopStart, loopEnd).replace(/\s+/g, " ");
  assert.match(
    candidateLoop, /if \(!address\) continue;/,
    "a task with no typed address must be skipped in the candidate loop, never invented",
  );

  // 3. WHAT THE NOTICE SAYS. Names, not codes: no HR id and no mobile number in the detail rows; a
  //    hiring date stays on its own calendar day.
  const subject = {
    displayName: "Mona Ali",
    emailAddress: "mona.ali@satopharma.com",
    hireDate: "2026-09-20",
    hrId: "S-2044",
    jobTitle: "Medical Representative",
    lineName: "Pedia",
    personalEmail: "mona@example.com",
  };
  assert.equal(
    messages.newHireMailboxTitle({ ...subject, emailAddress: null }), "New employee — company email needed: Mona Ali",
    "the title asks for something only when something is missing",
  );
  const body = messages.newHireMailboxMessage(subject);
  assert.ok(body.includes("mona.ali@satopharma.com"), "the body names the address to create");
  assert.ok(body.includes("mona@example.com"), "and where the invitation goes");
  assert.ok(messages.NEW_HIRE_MAILBOX_STEPS.at(-1)?.includes('"Phoenix email"'), "the page names the app password the way Turbify will list it");
  const details = messages.newHireMailboxDetails(subject);
  assert.deepEqual(
    details.map((detail) => detail.label),
    ["Employee", "Job title", "Line", "Hiring date", "Email to create", "Invitation goes to"],
  );
  assert.equal(details.find((detail) => detail.label === "Hiring date")?.value, "20 September 2026");
  for (const detail of details) {
    assert.ok(!detail.value.includes("S-2044"), `the "${detail.label}" row leaks the HR id — names, never codes`);
  }
  assert.ok(!details.some((detail) => /mobile|phone/i.test(detail.label)), "the notice carries no mobile number");
  assert.equal(
    messages.newHireMailboxDetails({ ...subject, emailAddress: null }).find((detail) => detail.label === "Email to create")?.value,
    messages.NO_ADDRESS_YET,
  );
  assert.equal(messages.newHireMailboxHref("S-2044"), "/new-hire-mailboxes?hrId=S-2044");

  // 4. NEVER EMAIL. The owner's standing rule, and the notice is about a mailbox that does not exist
  //    yet. The channels constant, the call site and the policy row must all agree.
  assert.deepEqual(
    [...messages.NEW_HIRE_MAILBOX_CHANNELS],
    ["in_app", "telegram"],
    "the new hire mailbox notice goes in-app and on Telegram, and never by email",
  );
  const notify = code("src/lib/new-hire-mailbox/notify.ts");
  assert.ok(notify.includes("channels: [...NEW_HIRE_MAILBOX_CHANNELS]"), "the send must pass the channel constant");
  assert.ok(!/"email"/.test(notify), "the new hire mailbox notice must never name the email channel");
  assert.ok(
    /idempotencyKey: `new-hire-mailbox:\$\{canonicalHrIdKey\(subject\.hrId\)\}`/.test(notify),
    "one notice per hire: the key is the folded HR id and carries no date",
  );
  const policy = code("src/lib/notifications/policy.ts");
  const policyEntry = /"new_hire_mailbox\.\*":\s*\{([^}]*)\}/.exec(policy)?.[1] ?? "";
  assert.ok(policyEntry.includes('channels: ["in_app", "telegram"]'), "the policy row must allow in-app and Telegram only");
  assert.ok(policyEntry.includes("telegramAllowed: true"));

  // 5. THE TURBIFY LINK is one URL across Phoenix: this page and Mailbox Revocation send the same
  //    person to the same control panel.
  const offboarding = read("src/lib/mailbox-offboarding/service.ts");
  assert.equal(
    /export const TURBIFY_CONTROL_PANEL_URL = "([^"]+)"/.exec(offboarding)?.[1],
    messages.TURBIFY_CONTROL_PANEL_URL,
  );

  // 6. BOTH employee-create paths open the task. A hire added by import and never announced would
  //    arrive on day one with no mailbox and nobody told.
  assert.ok(
    code("app/api/employees/route.ts").includes('source: "manual_add"'),
    "the manual employee add must open the new hire mailbox task",
  );
  assert.ok(
    /await openAndAnnounceNewHireMailboxes\(\{/.test(code("app/api/employees/route.ts")),
    "the manual employee add must call openAndAnnounceNewHireMailboxes",
  );
  const importRoute = code("app/api/imports/employees/confirm/route.ts");
  assert.ok(
    /await openAndAnnounceNewHireMailboxes\(\{/.test(importRoute),
    "the confirmed employee import must call openAndAnnounceNewHireMailboxes",
  );
  assert.ok(importRoute.includes('source: "employee_import"'), "the confirmed import must open the task too");

  // 7. THE ROUTE. Server-side permission before any work, same-origin only, rate-limited per hire
  //    (each try is two real logins, and Yahoo locks a mailbox after enough failures), and the app
  //    password goes to the service and NOWHERE else — never logged, audited or sent back.
  const route = code("app/api/new-hire-mailboxes/route.ts");
  const csrfAt = route.indexOf("assertSameOriginMutation(request)");
  const permissionAt = route.indexOf('await assertPermission(access, "mailbox_offboarding", "update")');
  const bodyAt = route.indexOf("request.json()");
  assert.ok(csrfAt > 0 && permissionAt > csrfAt && bodyAt > permissionAt, "CSRF, then permission, then the body");
  assert.ok(/scope: "new-hire-mailbox:connect"/.test(route), "the connect action must be rate-limited");
  assert.deepEqual(
    route
      .split("\n")
      .filter((line) => line.includes("appPassword"))
      .map((line) => line.trim()),
    ["appPassword?: unknown;", 'appPassword: typeof body.appPassword === "string" ? body.appPassword : "",'],
    "the app password may appear in the body type and in the one call that hands it to the service — nowhere else",
  );
  assert.ok(
    /appPassword: typeof body\.appPassword === "string" \? body\.appPassword : ""/.test(route),
    "the app password must go straight to connectNewHireMailboxTask",
  );
  assert.ok(!/console\.|logError\(/.test(route), "the route logs nothing — a log line is how a password leaks");
  for (const block of route.match(/writeAuditLog\(\{[\s\S]*?\}\);/g) ?? []) {
    assert.ok(!/password/i.test(block), "an audit row must never carry the app password");
  }
  const { findAccessRegistryEntry } = await import("../src/lib/security/access-registry.ts");
  const entry = findAccessRegistryEntry("/api/new-hire-mailboxes", "POST");
  assert.equal(entry?.pattern, "/api/new-hire-mailboxes");
  assert.deepEqual(entry?.permission, { action: "update", resource: "mailbox_offboarding" });
  assert.equal(entry?.csrf.required, true);

  // 8. THE ONE PATH THAT WRITES A MY-EMAIL ROW FOR SOMEBODY ELSE, AND ONLY WRITES. It seals under the
  //    hire's own single active login, it INSERTS (a connection the hire made themselves wins, never
  //    overwritten), and it checks the password with Turbify only after every cheap refusal.
  const personal = code("src/lib/personal-mailbox/service.ts");
  const start = personal.indexOf("export async function connectNewHireMailbox(");
  const connect = personal.slice(start, personal.indexOf("\n}\n", start));
  assert.ok(start > 0 && connect.length > 0, "connectNewHireMailbox must live in the personal-mailbox service");
  assert.ok(/\.insert\(\{/.test(connect), "a new hire's connection is INSERTED");
  assert.ok(!/\.upsert\(/.test(connect), "upsert would overwrite a connection the hire made themselves");
  assert.ok(!/openSecret\(/.test(connect), "the admin path writes a sealed password and never opens one");
  assert.ok(/\.eq\("is_active", true\)/.test(connect), "only an ACTIVE login may own the mailbox");
  assert.ok(/logins\.length > 1/.test(connect), "two active logins on one HR id must be refused, not guessed between");
  assert.ok(
    connect.indexOf("verifyAppPassword(") > connect.indexOf('.neq("owner_key", key)'),
    "no Turbify login is spent before the address-already-taken refusal",
  );
  assert.ok(/code === "23505"/.test(connect), "a connection that appeared mid-flight is a refusal, not a crash");
  // The personal-mailbox privacy pin (tests/personal-mailbox.test.ts §9) still holds: the new module
  // reaches the table only through that service.
  for (const file of [
    "src/lib/new-hire-mailbox/service.ts",
    "src/lib/new-hire-mailbox/notify.ts",
    "app/api/new-hire-mailboxes/route.ts",
    "src/components/new-hire-mailbox/new-hire-mailbox-panel.tsx",
  ]) {
    assert.ok(!/sealSecret|openSecret|mailbox_monitors/.test(read(file)), `${file} must not handle sealed secrets itself`);
  }

  // 8b. THE LOWER-CASE KEY BUG. A session's hrId is the lower-case comparison key while employees
  //     store "B-10", so a plain .eq on it matched nobody and My email silently fell back to the
  //     login's address — wrong for a new hire whose company address was filled in later.
  const ownerStart = personal.indexOf("export async function resolveMailboxOwner(");
  const owner = personal.slice(ownerStart, personal.indexOf("\n}\n", ownerStart));
  assert.ok(/\.in\("hr_id", hrIdLookupKeys\(hrId\)\)/.test(owner), "the employee lookup must try every stored case");
  assert.ok(!/\.eq\("hr_id", hrId\)/.test(owner));

  // 9. THE TASK SERVICE refuses what the database would otherwise have to: an address another
  //    employee already holds, and a work email that differs only by case (the column's UNIQUE is
  //    case-sensitive).
  const tasks = code("src/lib/new-hire-mailbox/service.ts");
  assert.ok(/isCompanyAddress\(/.test(tasks), "only a company address can be connected for a new hire");
  assert.ok(/connectNewHireMailbox\(\{/.test(tasks));
  const directory = code("src/lib/employees/employee-directory.ts");
  const setStart = directory.indexOf("export async function setEmployeeWorkEmail(");
  const setWorkEmail = directory.slice(setStart, directory.indexOf("\n}\n", setStart));
  assert.ok(/work_email=ilike\./.test(setWorkEmail), "the duplicate check must be case-insensitive");
  assert.ok(
    /\.trim\(\)\.toLowerCase\(\) === workEmail/.test(setWorkEmail),
    "ilike over-matches on _, so an exact comparison must narrow it",
  );
  assert.ok(/invalidateEmployeeDirectoryCache\(\)/.test(setWorkEmail));

  // 10. THE TABLE is closed to browsers and holds no credential.
  const migration = read("supabase/migrations/20260918112210_new_hire_mailbox_tasks.sql");
  assert.ok(migration.includes("alter table public.new_hire_mailbox_tasks enable row level security;"));
  assert.ok(migration.includes("revoke all on public.new_hire_mailbox_tasks from public, anon, authenticated;"));
  assert.ok(migration.includes("grant select, insert, update on public.new_hire_mailbox_tasks to service_role;"));
  const tableBody = /create table if not exists public\.new_hire_mailbox_tasks \(([\s\S]*?)\n\);/.exec(migration)?.[1] ?? "";
  const columns = [...tableBody.matchAll(/^\s+([a-z_]+)\s+(?:uuid|text|timestamptz)\b/gm)].map((match) => match[1]);
  assert.ok(columns.includes("email_address") && columns.length >= 10, `the column scan read only ${columns.join(", ")}`);
  assert.deepEqual(
    columns.filter((column) => /password|secret|sealed|credential/.test(column)),
    [],
    "the task table must hold no credential column — the app password is sealed into My email, nowhere else",
  );
  assert.ok(
    /on public\.new_hire_mailbox_tasks \(email_address\)\s+where email_address is not null and status <> 'not_needed'/.test(migration),
    "two open tasks must never hold the same address",
  );

  // 11. THE AUDIENCE ROW is seeded byte-matched to the code default, so the recipients console and
  //     the send path cannot disagree — and re-running it never clobbers an admin's later edit.
  const keyMigration = read("supabase/migrations/20260918120027_notification_role_policies_new_hire_mailbox_key.sql");
  const { DEFAULT_NOTIFICATION_ROLE_POLICIES } = await import("../src/lib/notifications/role-recipients.ts");
  const audience = DEFAULT_NOTIFICATION_ROLE_POLICIES.new_hire_mailbox_alert;
  assert.deepEqual(audience.roles, ["Super Admin"], "the owner named himself as the one who creates mailboxes");
  assert.equal(
    keyMigration.match(/'((?:[^']|'')*)',\s*\n\s*array\['Super Admin'\], true\)/)?.[1].replace(/''/g, "'"),
    audience.description,
    "the seeded description must be byte-matched to the TypeScript default",
  );
  assert.ok(keyMigration.includes("on conflict (notification_key) do nothing"));
}
