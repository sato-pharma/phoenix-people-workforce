import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { MISSED_VISITS_MAX_PER_RUN, parseHiringFactsBody, parseMissedVisitsBody, parseOwnerOpsArgs, writesOverAnotherFigure } from "../scripts/lib/owner-ops-args.ts";
import { installOwnerOpsDryRunFence, type FencedWrite } from "../scripts/lib/owner-ops-fence.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, writesTo } from "./support/postgrest-stand-in.ts";
import { assertManagerAssignable, bulkUpdateEmployees, setEmployeeWorkHalf } from "../src/lib/employees/employee-directory.ts";

// scripts/owner-ops.ts — the owner's desk jobs (link a doctor's pharmacies, merge pharmacy copies,
// pin a pharmacy) run from the app's own code against the database in .env.local (owner, 25 Nov 2026:
// "do X" is done by Claude from the code, never through his screens or the spare's dev server).
//
// Because it writes the PRODUCTION database, the one promise this suite pins is:
//   1. A RUN IS A DRY RUN unless the literal token --apply is on the command line;
//   2. the dry run's fence never hands a write to the network — a table write is answered in the
//      process, a message to the outside world is answered "sent" and never sent — while a read passes;
//   3. the runner installs that fence BEFORE it imports any app module, and only skips it under --apply.

const SUPABASE = "https://ozucdzovmcqvepbozvqf.supabase.co";
const RUNNER = "scripts/owner-ops.ts";
const PHARMACY = "18390e99-c269-456b-92fe-70994258a714";
const OTHER = "eea2f512-0000-4000-8000-000000000001";

function plan(argv: string[]) {
  const parsed = parseOwnerOpsArgs(argv);
  assert.equal(parsed.ok, true, `${argv.join(" ")} parses (${parsed.ok ? "" : parsed.error})`);
  return (parsed as Extract<typeof parsed, { ok: true }>).plan;
}

function refused(argv: string[], why: string) {
  const parsed = parseOwnerOpsArgs(argv);
  assert.equal(parsed.ok, false, `${argv.join(" ")} is refused: ${why}`);
}

function dryRunIsTheDefault() {
  const link = ["link-doctor", "--body", "body.json"];
  const merge = ["merge-venues", "--survivor", PHARMACY, "--loser", OTHER, "--reason", "same shop, same codes"];
  const pin = ["pin-pharmacy", "--pharmacy", PHARMACY, "--lat", "29.95", "--lng", "31.25"];
  const crm = ["load-crm-list", "--seat", "SEAT-PED-REP-D12", "--body", "body.json"];
  const customers = ["merge-customers", "--survivor", PHARMACY, "--retired", OTHER, "--reason", "same doctor saved twice"];
  const unlink = ["remove-customer-pharmacy", "--customer", OTHER, "--pharmacy", PHARMACY, "--reason", "second copy of the same pharmacy"];
  const rename = ["rename-marketing-customer", "--customer", OTHER, "--name", "الهيئة العامة"];
  const seat = ["seat-in-building", "--seat", "SEAT-PED-REP-D12", "--building", PHARMACY, "--customers", `${OTHER},${PHARMACY}`, "--reason", "his timetable names them"];
  const bind = ["bind-tablet-agent", "--install", OTHER, "--tablet", "PHX-TAB-0008"];
  const revoke = ["revoke-tablet-agent", "--install", OTHER, "--reason", "the tablet was factory reset"];

  for (const argv of [link, merge, pin, crm, seat, customers, unlink, rename, bind, revoke]) {
    assert.equal(plan(argv).apply, false, `${argv[0]} with no --apply is a DRY RUN`);
    assert.equal(plan([...argv, "--apply"]).apply, true, `${argv[0]} --apply writes`);
    assert.equal(plan([argv[0]!, "--apply", ...argv.slice(1)]).apply, true, "--apply counts wherever it stands");
    refused([...argv, "--apply=yes"], "--apply takes no value, so --apply=yes is never a quiet write");
    refused([...argv, "--apply=false"], "and --apply=false is never a quiet write either");
    refused([...argv, "apply"], "a bare word is not the flag");
  }

  refused(["merge-venues", "--survivor", PHARMACY, "--loser", OTHER, "--reason", "x", "--lat", "31"], "a flag of another job");
  refused(["pin-pharmacy", "--pharmacy", PHARMACY, "--pharmacy", OTHER, "--lat", "29.9", "--lng", "31.2"], "a flag given twice");
  refused(["merge-venues", "--survivor", PHARMACY, "--loser", PHARMACY, "--reason", "x"], "a pharmacy merged into itself");
  refused(["merge-venues", "--survivor", "not-a-uuid", "--loser", OTHER, "--reason", "x"], "an id that is not a uuid");
  refused(["merge-venues", "--survivor", PHARMACY, "--loser", OTHER], "a merge with no reason");
  refused(["pin-pharmacy", "--pharmacy", PHARMACY, "--lat", "32.90", "--lng", "24.09"], "an Aswan pin with latitude and longitude swapped lands outside Egypt");
  refused(["pin-pharmacy", "--pharmacy", PHARMACY, "--lat", "abc", "--lng", "31.25"], "a latitude that is not a number");
  refused(["--apply", "pin-pharmacy"], "a run that does not name its job first");
  refused(["fix-everything"], "a job the runner does not know");
  const crmPlan = plan(["load-crm-list", "--seat", "seat-ped-rep-d12", "--body", "body.json"]);
  assert.equal(crmPlan.job === "load-crm-list" && crmPlan.seatId, "SEAT-PED-REP-D12", "a territory seat id is read in capitals");
  refused(["load-crm-list", "--seat", "PD-0030", "--body", "body.json"], "an HR id is not a territory seat id");
  refused(["load-crm-list", "--body", "body.json"], "a list load names its territory");
  refused(["load-crm-list", "--seat", "SEAT-PED-REP-D12"], "and its body");
  refused(["load-crm-list", "--seat", "SEAT-PED-REP-D12", "--body", "b.json", "--lat", "31"], "a flag of another job");
  const customersPlan = plan(customers);
  assert.deepEqual(
    customersPlan.job === "merge-customers" && [customersPlan.survivorId, customersPlan.retiredId],
    [PHARMACY, OTHER],
    "--survivor is the customer that stays, --retired the copy",
  );
  refused(["merge-customers", "--survivor", PHARMACY, "--retired", PHARMACY, "--reason", "same doctor saved twice"], "a customer merged into itself");
  refused(["merge-customers", "--survivor", PHARMACY, "--retired", OTHER, "--reason", "short"], "a reason under 10 characters, which the merge refuses");
  refused(["merge-customers", "--survivor", PHARMACY, "--retired", OTHER], "a customer merge with no reason");
  refused(["merge-customers", "--survivor", PHARMACY, "--loser", OTHER, "--reason", "same doctor saved twice"], "--loser belongs to the pharmacy merge, never to the customer merge");
  refused(["merge-venues", "--survivor", PHARMACY, "--retired", OTHER, "--reason", "same shop, same codes"], "and --retired never to the pharmacy merge");
  const unlinkPlan = plan(unlink);
  assert.deepEqual(
    unlinkPlan.job === "remove-customer-pharmacy" && [unlinkPlan.customerId, unlinkPlan.pharmacyId],
    [OTHER, PHARMACY],
    "--customer is the customer, --pharmacy the pharmacy coming off it",
  );
  refused(["remove-customer-pharmacy", "--customer", OTHER, "--pharmacy", PHARMACY, "--reason", "dup"], "a reason under 10 characters");
  refused(["remove-customer-pharmacy", "--customer", OTHER, "--pharmacy", PHARMACY], "a removal with no reason");
  refused(["remove-customer-pharmacy", "--pharmacy", PHARMACY, "--reason", "second copy of the same pharmacy"], "a removal that names no customer");
  refused(["remove-customer-pharmacy", "--customer", "not-a-uuid", "--pharmacy", PHARMACY, "--reason", "second copy of the same pharmacy"], "a customer id that is not a uuid");
  refused(["remove-customer-pharmacy", "--customers", OTHER, "--pharmacy", PHARMACY, "--reason", "second copy of the same pharmacy"], "--customers belongs to the seating, never to a removal");
  const renamePlan = plan(rename);
  assert.deepEqual(renamePlan.job === "rename-marketing-customer" && [renamePlan.customerId, renamePlan.name], [OTHER, "الهيئة العامة"], "one customer and its whole new name");
  refused(["rename-marketing-customer", "--customer", OTHER], "a rename with no name");
  refused(["rename-marketing-customer", "--customer", OTHER, "--name", "ab"], "a name under 3 characters");
  refused(["rename-marketing-customer", "--customer", "not-a-uuid", "--name", "الهيئة العامة"], "a customer id that is not a uuid");
  const seatPlan = plan(seat);
  assert.deepEqual(seatPlan.job === "seat-in-building" && seatPlan.customerIds, [OTHER, PHARMACY], "the customers are read from one comma-separated list, in order");
  refused(["seat-in-building", "--seat", "SEAT-PED-REP-D12", "--building", PHARMACY, "--customers", `${OTHER},${OTHER}`, "--reason", "his timetable names them"], "a customer named twice");
  refused(["seat-in-building", "--seat", "SEAT-PED-REP-D12", "--building", PHARMACY, "--customers", "not-a-uuid", "--reason", "his timetable names them"], "a customer id that is not a uuid");
  refused(["seat-in-building", "--seat", "SEAT-PED-REP-D12", "--building", PHARMACY, "--customers", OTHER, "--reason", "short"], "a reason under 10 characters, which the database refuses");
  refused(["seat-in-building", "--seat", "SEAT-PED-REP-D12", "--customers", OTHER, "--reason", "his timetable names them"], "a seating with no building");
  refused(["seat-in-building", "--seat", "PD-0030", "--building", PHARMACY, "--customers", OTHER, "--reason", "his timetable names them"], "an HR id is not a territory seat id");

  // The rep tablets' own position agent (26 Nov 2026). The tablet number is read in capitals, because
  // Headwind holds it that way and a lower-case one would bind nothing.
  const bindPlan = plan(["bind-tablet-agent", "--install", OTHER.toUpperCase(), "--tablet", "phx-tab-0008"]);
  assert.deepEqual(
    bindPlan.job === "bind-tablet-agent" && [bindPlan.installId, bindPlan.deviceNumber],
    [OTHER, "PHX-TAB-0008"],
    "the install id is read in lower case and the tablet number in capitals",
  );
  assert.equal(plan(["tablet-agents"]).job, "tablet-agents", "the listing takes no flags at all");

  // 🔴 STARTING THE AGENT TAKES A TABLET AND NOTHING ELSE. It is the one job addressed to a tablet
  // that has said nothing to Phoenix yet, so there is no install id to give it — asking for one would
  // be asking for the thing the start exists to produce.
  const startPlan = plan(["start-tablet-agent", "--tablet", "phx-tab-0007"]);
  assert.equal(
    startPlan.job === "start-tablet-agent" && startPlan.deviceNumber,
    "PHX-TAB-0007",
    "the tablet number is read in capitals, the way Headwind holds it",
  );
  refused(["start-tablet-agent"], "a start that does not say which tablet");
  refused(["start-tablet-agent", "--install", OTHER], "--install belongs to the bind and the revoke, never to the start");
  refused(["start-tablet-agent", "--tablet", "PHX TAB 0007"], "a tablet number with spaces in it");
  refused(["tablet-agents", "--install", OTHER], "the listing takes no flags, so one is a mistyped job");
  refused(["bind-tablet-agent", "--install", "not-a-uuid", "--tablet", "PHX-TAB-0008"], "an install id that is not a uuid");
  refused(["bind-tablet-agent", "--install", OTHER], "a bind that does not say which tablet");
  refused(["bind-tablet-agent", "--tablet", "PHX-TAB-0008"], "and one that does not say which install");
  refused(["bind-tablet-agent", "--install", OTHER, "--tablet", "PHX TAB 0008"], "a tablet number with spaces in it");
  refused(["bind-tablet-agent", "--install", OTHER, "--tablet", "PHX-TAB-0008", "--reason", "x"], "--reason belongs to the revoke, never to the bind");
  refused(["revoke-tablet-agent", "--install", OTHER], "a revoke with no reason");
  refused(["revoke-tablet-agent", "--install", OTHER, "--reason", "reset"], "a reason under 10 characters");
  refused(["revoke-tablet-agent", "--install", OTHER, "--tablet", "PHX-TAB-0008", "--reason", "the tablet was factory reset"], "--tablet belongs to the bind, never to the revoke");

  // 🔴 AN APP IS NAMED BY ITS NUMBER, AND A VERSION ROW IS NOT ONE. Headwind's app 84 holds version
  // row 10079; giving the row's number here would read a different app's rows and move them.
  const matchPlan = plan(["match-app-version", "--app", "84"]);
  assert.equal(matchPlan.job === "match-app-version" && matchPlan.applicationId, 84, "the app number is read as a number");
  refused(["match-app-version"], "a match that does not say which app");
  refused(["match-app-version", "--app", "org.telegram.messenger.web"], "a package name where the app's number belongs");
  refused(["match-app-version", "--app", "-1"], "a negative app number");
  refused(["match-app-version", "--app", "84", "--tablet", "PHX-TAB-0008"], "--tablet belongs to the tablet jobs, never to the app");

  // 🔴 THE LOCK JOB TAKES NOTHING. It puts one named set on all three rep sets of rules, so there is no
  // flag to choose a lock with — a chosen lock is how two lines silently miss one.
  assert.equal(plan(["lock-rep-tablets"]).job, "lock-rep-tablets", "the lock job takes no flags at all");
  refused(["lock-rep-tablets", "--app", "84"], "a flag of another job is a mistyped job, never ignored");
  refused(["lock-rep-tablets", "--tablet", "PHX-TAB-0007"], "and it is never aimed at one tablet");
  assert.equal(plan(["sync-insurance-master"]).job, "sync-insurance-master", "the Employee Master sync takes no flags: it reads the whole register");
  refused(["sync-insurance-master", "--employee", "B-10"], "and it is never aimed at one person");
  assert.deepEqual(plan(["end-insurance-cover", "--employee", "PD-0042, OF-0005,PD-0042"]), { apply: false, hrIds: ["PD-0042", "OF-0005"], job: "end-insurance-cover" }, "ending cover names the people, each once, and is a dry run until --apply");
  refused(["end-insurance-cover"], "ending cover is never aimed at everyone");
  refused(["end-insurance-cover", "--employee", "Amir Tawfik"], "an HR id, never a name");
  assert.deepEqual(plan(["reinstate-insurance-cover", "--employee", "B-76,OF-0005, B-76"]), { apply: false, hrIds: ["B-76", "OF-0005"], job: "reinstate-insurance-cover" }, "putting cover back names the people, each once, and is a dry run until --apply");
  refused(["reinstate-insurance-cover"], "putting cover back is never aimed at everyone");
  refused(["reinstate-insurance-cover", "--employee", "Sadek Gamal"], "an HR id, never a name");
  const why = "Rejected: the same train ticket was uploaded three times.";
  assert.deepEqual(plan(["reject-expense", "--claim", "399", "--reason", why]), { apply: false, job: "reject-expense", reason: why, requestId: 399 }, "rejecting a claim names one claim and the reason she reads, and is a dry run until --apply");
  assert.equal((plan(["reject-expense", "--claim", "399", "--reason", why, "--apply"]) as { apply: boolean }).apply, true);
  refused(["reject-expense", "--reason", why], "a rejection is never aimed at no claim");
  refused(["reject-expense", "--claim", "OUTSTATION-399", "--reason", why], "the claim's number, never its label");
  refused(["reject-expense", "--claim", "399"], "a rejection always carries the reason the employee reads");
  refused(["reject-expense", "--claim", "399", "--reason", "same"], "a one-word reason tells her nothing");
  refused(["reject-expense", "--claim", "399", "--reason", why, "--employee", "AI-0013"], "a flag of another job is refused");
  // Its twin: the History row's Approve on a claim he had rejected, by number, one at a time, dry unless --apply.
  const note = "A No ticket trip owes no photo.";
  assert.deepEqual(plan(["approve-rejected-expense", "--claim", "356", "--reason", note]), { apply: false, job: "approve-rejected-expense", reason: note, requestId: 356 });
  refused(["approve-rejected-expense", "--reason", note], "an approval is never aimed at no claim");
  refused(["approve-rejected-expense", "--claim", "356,388", "--reason", note], "one claim per run");
  refused(["approve-rejected-expense", "--claim", "356"], "the claim keeps why it was approved after a rejection");
}

type Call = { url: string; method: string };

async function theFenceSendsNoWrite() {
  const calls: Call[] = [];
  const real = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, method: String(init?.method ?? "GET").toUpperCase() });
    return new Response(JSON.stringify([{ id: PHARMACY, captured_latitude: null }]), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  const original = globalThis.fetch;
  const log: FencedWrite[] = [];
  try {
    assert.equal(installOwnerOpsDryRunFence(log, real), true, "the fence installs");
    assert.equal(installOwnerOpsDryRunFence(log, real), false, "a second install is refused, never a fence around a fence");

    const table = `${SUPABASE}/rest/v1/marketing_pharmacies`;
    const read = await fetch(`${table}?id=eq.${PHARMACY}&select=id`);
    assert.equal(read.status, 200, "a read comes back");
    await fetch(`${table}?id=eq.${PHARMACY}`, {
      method: "PATCH",
      headers: { prefer: "return=representation", "content-type": "application/json" },
      body: JSON.stringify({ captured_latitude: 29.95 }),
    });
    const inserted = await fetch(`${SUPABASE}/rest/v1/marketing_customer_pharmacy_links`, {
      method: "POST",
      headers: { prefer: "return=representation", "content-type": "application/json" },
      body: JSON.stringify({ customer_id: OTHER, pharmacy_id: PHARMACY }),
    });
    assert.equal(inserted.status, 201, "an insert is answered as PostgREST would answer it");
    await fetch(`${table}?id=eq.${OTHER}`, { method: "DELETE" });
    await fetch("https://api.telegram.org/bot0:stand-in-key/sendMessage", { method: "POST", body: "{}" });
    await fetch("https://api.resend.com/emails", { method: "POST", body: "{}" });

    // 🔴 THE TABLET SERVER'S SIGN-IN IS THE ONE POST THAT PASSES — it mints the token every Headwind
    // READ then carries, so fencing it made the dry run of every tablet job blind: it failed at the
    // sign-in and reported a credential fault that was not there. It is matched by its exact pathname,
    // so a configuration, a version row or a push to a device on the SAME host stays fenced.
    await fetch("https://mdm-console.satopharma.com/rest/public/jwt/login", { method: "POST", body: "{}" });
    await fetch("https://mdm-console.satopharma.com/rest/private/configurations", { method: "PUT", body: "{}" });
    await fetch("https://mdm-console.satopharma.com/rest/public/jwt/login/extra", { method: "POST", body: "{}" });
    // One method on one path. A DELETE to the sign-in address is not a sign-in, and the carve-out is
    // not a licence for the address — measured: with the method clause dropped, nothing else here
    // noticed.
    await fetch("https://mdm-console.satopharma.com/rest/public/jwt/login", { method: "DELETE" });

    const signIns = calls.filter((call) => call.url.endsWith("/rest/public/jwt/login"));
    assert.deepEqual(
      signIns.map((call) => call.method),
      ["POST"],
      "🔴 the sign-in POST went out as the read it is, and the DELETE to the same address did NOT — the carve-out is one method on one path, never a licence for the address",
    );
    assert.ok(
      log.some((write) => write.method === "DELETE" && write.target.endsWith("/rest/public/jwt/login")),
      "that DELETE was fenced and listed instead",
    );
    assert.ok(
      !log.some((write) => write.method === "POST" && write.target.endsWith("/rest/public/jwt/login")),
      "it is not listed as a write either — it changes nothing on the fleet",
    );
    assert.ok(
      log.some((write) => write.method === "PUT" && write.target.includes("/rest/private/configurations")),
      "🔴 but a configuration PUT to that very host is still fenced and listed",
    );
    assert.ok(
      log.some((write) => write.target.endsWith("/rest/public/jwt/login/extra")),
      "and the carve-out is the WHOLE pathname, never a prefix — a path that merely starts with it is fenced",
    );

    const writesSent = calls.filter((call) => call.method !== "GET" && !call.url.endsWith("/rest/public/jwt/login"));
    assert.deepEqual(writesSent, [], "NOTHING but a read reached the network — no table write, no Telegram, no e-mail");
    assert.equal(calls[0]?.url.includes("select=id"), true, "the read itself passed through untouched");
    assert.deepEqual(
      log.map((write) => `${write.method} ${write.target}`),
      [
        "PATCH marketing_pharmacies",
        "POST marketing_customer_pharmacy_links",
        "DELETE marketing_pharmacies",
        // The bot key is part of Telegram's address, and the list is printed: the address shows, the key never does.
        "POST api.telegram.org/bot(key hidden)/sendMessage",
        "POST api.resend.com/emails",
        "PUT mdm-console.satopharma.com/rest/private/configurations",
        "POST mdm-console.satopharma.com/rest/public/jwt/login/extra",
        "DELETE mdm-console.satopharma.com/rest/public/jwt/login",
      ],
      "every write is listed for the dry run's report, and the read is not",
    );
    assert.match(log[0]!.detail, /captured_latitude/, "the listed write says what it would have changed");
  } finally {
    globalThis.fetch = original;
  }
}

function theRunnerFencesBeforeItLoadsTheApp() {
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  assert.doesNotMatch(source, /^import[^;]*from\s+["'](?:@\/|\.\.\/src\/)/m, "no app module is imported statically — it would load before the fence");
  // The helpers above main() hold the app imports and run only when main() calls them, so the order
  // that matters is inside main(): the fence before the first app import or helper call it makes.
  const mainAt = source.indexOf("async function main()");
  assert.ok(mainAt > 0, "the runner has a main()");
  const body = source.slice(mainAt);
  const fence = body.indexOf("installOwnerOpsDryRunFence(fenced)");
  const firstAppUse = Math.min(
    ...[/await import\(["']@\//, /await liveAccessContext\(/, /await run(?:LinkDoctor|MergeVenues|PinPharmacy|LoadCrmList|SeatInBuilding|EnterMissedVisits)\(/]
      .map((pattern) => body.search(pattern))
      .filter((at) => at >= 0),
  );
  assert.ok(fence > 0, "main() installs the dry-run fence");
  assert.ok(Number.isFinite(firstAppUse), "main() reaches the app's own code");
  assert.ok(fence < firstAppUse, "the fence is installed BEFORE main() first reaches an app module");
  assert.match(source, /^await main\(\);\s*$/m, "main() is the one thing the script runs");
  assert.match(
    source,
    /if \(plan\.apply\) \{[^]{0,200}?assertTreeIsCurrent\("owner-ops"\);\s*\} else \{\s*installOwnerOpsDryRunFence\(fenced\);/,
    "only --apply skips the fence, and --apply first refuses a tree behind origin/main",
  );
  assert.match(source, /refuseUnknownFlags\(/, "an unknown flag (--aply) is refused, never read as a dry run the caller thinks wrote");
  // load-crm-list goes through the SFE's own upload — never a hand insert into the customer table.
  const crmJob = source.slice(source.indexOf("async function runLoadCrmList("), source.indexOf("async function crmListProof("));
  assert.ok(crmJob.length > 0, "the load-crm-list job is found");
  assert.match(crmJob, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the route's own gate");
  assert.match(crmJob, /buildListTemplateFor\(viewer, plan\.seatId, false\)/, "the territory's own template, seat marker and all");
  assert.match(crmJob, /importListTemplate\(viewer, form\)/, "handed to the upload's own function");
  assert.doesNotMatch(crmJob, /\.from\("phoenix_crm_customers"\)/, "and never written to the customer table by hand");
  // seat-in-building goes through the Super Admin's own door — never a hand insert of a place, and never
  // a validation written by the runner: only the board's settle validates.
  const seatJob = source.slice(source.indexOf("async function runSeatInBuilding("), source.indexOf("async function seatInBuildingRows("));
  assert.ok(seatJob.length > 0, "the seat-in-building job is found");
  assert.match(seatJob, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the module's own gate");
  assert.match(seatJob, /seatWaitingCustomersInVenue\(viewer, \{/, "handed to the door's own function");
  assert.doesNotMatch(seatJob, /\.(?:insert|update|upsert|delete)\(/, "and the runner itself writes no row");
  assert.doesNotMatch(seatJob, /validated_at\s*:/, "nor stamps a validation");
  // merge-customers goes through the screen's own merge, as the owner in a real session: the
  // dev-preview guard is passed, never bypassed, and the runner moves no row itself.
  const customersJob = source.slice(source.indexOf("async function runMergeCustomers("), source.indexOf("async function runPinPharmacy("));
  assert.ok(customersJob.length > 0, "the merge-customers job is found");
  assert.match(customersJob, /mergeMarketingCustomers\(owner, \{/, "handed to the merge's own function, as the owner");
  assert.match(customersJob, /carryEvidence: false/, "the retired copy's photo stays on the retired row unless asked");
  assert.doesNotMatch(customersJob, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.doesNotMatch(customersJob, /assertRealSessionForDecision|devPreview|dev_preview/, "nor touches the real-session guard");
  // remove-customer-pharmacy goes through the Customer Check page's own "Remove": switched off with
  // the reason in the notes and the audit, never deleted, never written by the runner itself.
  const unlinkJob = source.slice(source.indexOf("async function runRemoveCustomerPharmacy("), source.indexOf("async function runPinPharmacy("));
  assert.ok(unlinkJob.length > 0, "the remove-customer-pharmacy job is found");
  assert.match(unlinkJob, /removePharmacyFromMarketingCustomer\(owner, plan\.customerId, \{/, "handed to the page's own function, as the owner");
  assert.doesNotMatch(unlinkJob, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  // rename-marketing-customer goes through the same page's name edit, which writes the speciality and the phone in
  // the same press: the two on file are sent back, or a rename would empty them.
  const renameJob = source.slice(source.indexOf("async function runRenameMarketingCustomer("), source.indexOf("async function readVenueCodes("));
  assert.ok(renameJob.length > 0, "the rename-marketing-customer job is found");
  assert.match(renameJob, /updateMarketingCustomerDetails\(owner, plan\.customerId, \{/, "handed to the page's own function, as the owner");
  assert.match(renameJob, /mobileNumber: before\.contact\?\.mobile_number/, "the phone on file is kept");
  assert.match(renameJob, /speciality: before\.contact\?\.specialty/, "the speciality on file is kept");
}

// The joiner's papers (owner, 30 Nov 2026): one employee, a body file, a dry run until --apply; and the
// facts body sets only the fields read off papers, never pay, the hire date or a contract term.
function theHiringJobsAreNarrow() {
  for (const job of ["file-hiring-documents", "hiring-facts"]) {
    assert.deepEqual(plan([job, "--employee", "pd-0043", "--body", "b.json"]), { apply: false, bodyPath: "b.json", hrId: "PD-0043", job }, `${job} names one employee and is a dry run until --apply`);
    refused([job, "--body", "b.json"], "never aimed at nobody");
    refused([job, "--employee", "PD-0043,PD-0042", "--body", "b.json"], "one employee per run");
    refused([job, "--employee", "Yasmeen Yacob", "--body", "b.json"], "an HR id, never a name");
    refused([job, "--employee", "PD-0043"], "the body says what is filed or saved");
  }
  const ok = parseHiringFactsBody({ facts: { socialInsuranceNumber: " 90000001 " }, master: { kaabElamaalIssueDate: "2026-06-29" }, profile: { nationality: "مصرية", addressBuilding: "" } });
  assert.equal(ok.ok, true);
  assert.deepEqual((ok as Extract<typeof ok, { ok: true }>).body, { facts: { socialInsuranceNumber: "90000001" }, master: { kaabElamaalIssueDate: "2026-06-29" }, profile: { addressBuilding: null, nationality: "مصرية" } }, "values are trimmed and an empty one is a clear");
  assert.equal(parseHiringFactsBody({ facts: { baseSalary: "15000" } }).ok, false, "pay is never set from a paper");
  assert.equal(parseHiringFactsBody({ facts: { hireDate: "2026-12-01" } }).ok, false, "nor the hire date");
  assert.equal(parseHiringFactsBody({ profile: { contractDurationMonths: "12" } }).ok, false, "nor a contract term");
  assert.equal(parseHiringFactsBody({ master: { kaabElamaalIssueDate: "29/06/2026" } }).ok, false, "a date is written 2026-06-29");
  assert.equal(parseHiringFactsBody({ salary: {} }).ok, false, "an unknown section is refused, never ignored");
  assert.equal(parseHiringFactsBody({ facts: {} }).ok, false, "a body that names nothing saves nothing");
}

// "Accept its validation" on a rejected place (owner, 5 Dec 2026: Ahmed Helal's hospital, renamed on his word):
// Place checks' own "Approve it after all", then the Super Admin's own name edit — the runner writes no row itself.
function theRestoreJobIsPlaceChecksApproveAfterAll() {
  assert.deepEqual(plan(["restore-crm-validation", "--review", PHARMACY.toUpperCase()]), { apply: false, job: "restore-crm-validation", name: null, reviewId: PHARMACY }, "one review, a dry run until --apply, no rename unless asked");
  assert.deepEqual(plan(["restore-crm-validation", "--review", PHARMACY, "--name", " مستشفى بورسعيد ", "--apply"]), { apply: true, job: "restore-crm-validation", name: "مستشفى بورسعيد", reviewId: PHARMACY }, "the corrected name rides along");
  refused(["restore-crm-validation"], "the review is named");
  refused(["restore-crm-validation", "--review", "d38c2b10"], "a review id is a whole uuid");
  refused(["restore-crm-validation", "--review", PHARMACY, "--name", "ab"], "a name is a whole name");
  refused(["restore-crm-validation", "--review", PHARMACY, "--reason", "because"], "no note is sent to the rep");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runRestoreCrmValidation(");
  assert.ok(jobAt > 0, "the restore-crm-validation job is found");
  const job = source.slice(jobAt, source.indexOf("async function ", jobAt + 1));
  assert.match(job, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the route's own gate");
  assert.match(job, /restoreValidation\(viewer, \{ reviewId: plan\.reviewId \}\)/, "Place checks' own function, with no note");
  assert.match(job, /editCustomerName\(viewer, \{/, "the rename is the Super Admin's own name edit");
  assert.ok(job.indexOf("restoreValidation(viewer") < job.indexOf("editCustomerName(viewer"), "restored first: the edit refuses a dropped customer");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
}

// A waiting validation approved, a building approved and a building declared with no timetable (owner, 14 Dec 2026:
// Phoenix Support PS-1008 "Approve it after all" and PS-1007 "No-timetable exception"): each is Place checks' own
// function behind its own route gate, and the runner writes no row itself.
function theDeskDecisionJobsArePlaceChecksOwnPresses() {
  assert.deepEqual(plan(["approve-crm-validation", "--review", PHARMACY.toUpperCase()]), { apply: false, job: "approve-crm-validation", reviewId: PHARMACY }, "one review, a dry run until --apply");
  assert.deepEqual(plan(["approve-crm-building", "--building", PHARMACY, "--apply"]), { apply: true, buildingId: PHARMACY, job: "approve-crm-building" }, "one building");
  assert.deepEqual(plan(["crm-building-no-timetable", "--building", PHARMACY]), { apply: false, buildingId: PHARMACY, job: "crm-building-no-timetable" }, "one building");
  refused(["approve-crm-validation"], "the review is named");
  refused(["approve-crm-validation", "--review", "2b3bbef4"], "a review id is a whole uuid");
  refused(["approve-crm-validation", "--review", PHARMACY, "--reason", "because"], "no note is sent to the rep");
  refused(["approve-crm-building"], "the building is named");
  refused(["crm-building-no-timetable", "--building", "6afea414"], "a building id is a whole uuid");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobOf = (name: string) => {
    const at = source.indexOf(`async function ${name}(`);
    assert.ok(at > 0, `${name} is found`);
    return source.slice(at, source.indexOf("async function ", at + 1));
  };
  const review = jobOf("runApproveCrmValidation");
  assert.match(review, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the route's own gate");
  assert.match(review, /decideValidationReview\(viewer, \{ reviewId: plan\.reviewId, decision: "approve" \}\)/, "Place checks' own Approve, with no note");
  assert.match(review, /before\.review\.status !== "pending"/, "a rejected review is the take-back's, never this job's");
  // "Send back the 7" (owner, 24 Dec 2026): Place checks' own Reject, with one of its fixed reasons.
  assert.deepEqual(plan(["reject-crm-validation", "--review", PHARMACY.toUpperCase(), "--reason", "schedule_other_name"]), { apply: false, job: "reject-crm-validation", reason: "schedule_other_name", reviewId: PHARMACY }, "one review and its reason, a dry run until --apply");
  refused(["reject-crm-validation", "--review", PHARMACY], "a send-back always says what is wrong with the photo");
  refused(["reject-crm-validation", "--reason", "schedule_other_name"], "the review is named");
  refused(["reject-crm-validation", "--review", PHARMACY, "--reason", "not on the board"], "the reason is a key, never free words the rep would not get");
  const sendBack = jobOf("runRejectCrmValidation");
  assert.match(sendBack, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the route's own gate");
  assert.match(sendBack, /decideValidationReview\(viewer, \{ reviewId: plan\.reviewId, decision: "reject", refusalReason: reason \}\)/, "Place checks' own Reject, with no note");
  assert.ok(sendBack.indexOf('before.review.status !== "pending"') > 0 && sendBack.indexOf('before.review.status !== "pending"') < sendBack.indexOf("await decideValidationReview("), "🔴 asked first: the service would also reject a review he had approved");
  assert.doesNotMatch(sendBack, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.ok(source.includes('plan.job === "reject-crm-validation") outcome = await'), "it is dispatched");
  const building = jobOf("runApproveCrmBuilding");
  assert.match(building, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the route's own gate");
  assert.match(building, /decideSharedPlace\(viewer, \{ sharedPlaceId: plan\.buildingId, decision: "approve" \}\)/, "the building's own Approve");
  const exempt = jobOf("runCrmBuildingNoTimetable");
  assert.match(exempt, /await assertPermission\(owner, "phoenix_crm", "update"\)/, "the no-timetable route's own gate");
  assert.match(exempt, /setSharedPlaceNoTimetable\(viewer, \{ sharedPlaceId: plan\.buildingId, declared: true \}\)/, "the one database function's door");
  for (const job of [review, building, exempt]) assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  for (const name of ["approve-crm-validation", "approve-crm-building", "crm-building-no-timetable"]) assert.ok(source.includes(`plan.job === "${name}") outcome = await`), `${name} is dispatched`);

  // Boards sent from the Phoenix Camera (owner, 22 Dec 2026: "validate those for Hagar Abdelmejid CNS line and
  // remove them then from camera reviews"): onto the building's timetable, the seats confirmed, the items closed.
  assert.deepEqual(plan(["add-camera-boards", "--building", PHARMACY, "--items", `${OTHER.toUpperCase()},${PHARMACY}`]), { apply: false, buildingId: PHARMACY, itemIds: [OTHER, PHARMACY], job: "add-camera-boards" }, "the boards, a dry run until --apply");
  assert.deepEqual(plan(["confirm-seated", "--building", PHARMACY, "--customers", OTHER]), { apply: false, buildingId: PHARMACY, customerIds: [OTHER], job: "confirm-seated" }, "the seated customers");
  assert.deepEqual(plan(["close-camera-items", "--items", OTHER, "--reason", "validated from these boards"]), { apply: false, itemIds: [OTHER], job: "close-camera-items", reason: "validated from these boards" }, "the items, with why");
  refused(["add-camera-boards", "--building", PHARMACY, "--items", `${OTHER},${OTHER}`], "a board named twice");
  refused(["add-camera-boards", "--items", OTHER], "the building is named");
  refused(["confirm-seated", "--building", PHARMACY, "--customers", OTHER, "--reason", "his own word"], "no comment is sent to the rep");
  refused(["close-camera-items", "--items", OTHER], "the archive says why");
  const boards = jobOf("runAddCameraBoards");
  assert.match(boards, /addCameraBoardsToVenue\(viewer, \{ sharedPlaceId: plan\.buildingId, itemIds: plan\.itemIds \}\)/, "the Super Admin's own door");
  const confirm = jobOf("runConfirmSeated");
  assert.match(confirm, /confirmSeatedCustomers\(viewer, \{ sharedPlaceId: plan\.buildingId, customerIds: plan\.customerIds \}\)/, "Place checks' Approve on each seat, with no comment");
  assert.match(jobOf("buildingForCameraBoards"), /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "both behind the module's own gate");
  const close = jobOf("runCloseCameraItems");
  assert.match(close, /await assertPermission\(owner, "phoenix_crm", "update"\)/, "Camera reviews' own gate");
  assert.ok(close.indexOf("await waitingCameraItems(plan.itemIds)") > 0 && close.indexOf("await waitingCameraItems(plan.itemIds)") < close.indexOf("decideCameraItem(viewer, {"), "only an item still waiting: a recorded one's Reject deletes its visit");
  for (const job of [boards, confirm, close]) {
    assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
    assert.match(job, /if \(plan\.apply\) \{?/, "the dry run stops before the door");
  }
  for (const name of ["add-camera-boards", "confirm-seated", "close-camera-items"]) assert.ok(source.includes(`plan.job === "${name}") outcome = await`), `${name} is dispatched`);

  // An off-plan visit approved as the Administrator (owner, 21 Dec 2026: "approve the 4 Mohamed Hamdy visits"):
  // the Team tab's own Approve, one step per run, with the version the visit holds now.
  assert.deepEqual(plan(["approve-offplan-visit", "--visit", PHARMACY.toUpperCase()]), { apply: false, job: "approve-offplan-visit", visitId: PHARMACY }, "one visit, a dry run until --apply");
  refused(["approve-offplan-visit"], "the visit is named");
  refused(["approve-offplan-visit", "--visit", "b5dc17f3"], "a visit id is a whole uuid");
  refused(["approve-offplan-visit", "--visit", PHARMACY, "--reason", "because"], "an approval carries no note");
  const offPlan = jobOf("runApproveOffPlanVisit");
  assert.match(offPlan, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the route's own gate");
  assert.match(offPlan, /decideUnplannedVisit\(viewer, \{ visitId: plan\.visitId, decision: "approve", expectedVersion: Number\(before\.version\) \}\)/, "the card's own Approve, on the version it holds now");
  assert.match(offPlan, /before\.is_test === true/, "a test visit is the Test accounts tab's");
  assert.doesNotMatch(offPlan, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.ok(source.includes('plan.job === "approve-offplan-visit") outcome = await'), "approve-offplan-visit is dispatched");
}

// A validated place moved to a map point (owner, 17 Dec 2026: AI-0020's Dr Ismail El-Galil, pinned in Basyoun
// while his clinic is in El-Delgamoun): the place-move screen's own movePlace, on --apply alone.
function theMovePlaceJobIsTheScreensOwnMove() {
  const base = ["move-crm-place", "--customer", PHARMACY, "--lat", "30.8087711", "--lng", "30.8313789", "--reason", "the rep sent the clinic's real pin"];
  assert.deepEqual(plan(base), { apply: false, job: "move-crm-place", customerId: PHARMACY, latitude: 30.8087711, longitude: 30.8313789, reason: "the rep sent the clinic's real pin" }, "one customer, one point, a dry run until --apply");
  refused(base.slice(0, 7), "the reason is written");
  refused([...base.slice(0, 8), "moved"], "a reason under 10 characters, which the database refuses");
  refused(["move-crm-place", "--customer", "a8268db6", ...base.slice(3)], "a customer id is a whole uuid");
  refused(["move-crm-place", "--customer", PHARMACY, "--lat", "north", ...base.slice(5)], "a coordinate is a number");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const at = source.indexOf("async function runMoveCrmPlace(");
  assert.ok(at > 0, "the move-crm-place job is found");
  const job = source.slice(at, source.indexOf("async function ", at + 1));
  assert.match(job, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the move route's own gate");
  assert.match(job, /if \(plan\.apply\) \{[^}]*\}[^}]*movePlace\(viewer, \{/, "the screen's own move, on --apply alone");
  assert.match(job, /before\.places\.length !== 1/, "never a guess between two clinics");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.ok(source.includes('plan.job === "move-crm-place") outcome = await'), "it is dispatched");
}

// A pharmacy linked to a PM doctor taken off (owner, 17 Dec 2026: CN-0016's five Desouk pharmacies, typed by hand as
// "direct order" the day before the picker offered the distributors' shops): the potential section's own Super Admin
// remove, on --apply alone, and the proof is the doctor's picker opened as the rep who linked it.
function theRemoveCrmPharmacyJobIsTheSectionsOwnRemove() {
  const base = ["remove-crm-pharmacy", "--link", PHARMACY];
  assert.deepEqual(plan(base), { apply: false, job: "remove-crm-pharmacy", linkId: PHARMACY }, "one link, a dry run until --apply");
  assert.deepEqual(plan([...base, "--apply"]), { apply: true, job: "remove-crm-pharmacy", linkId: PHARMACY }, "--apply writes");
  refused(["remove-crm-pharmacy"], "the link is named");
  refused(["remove-crm-pharmacy", "--link", "418b6724"], "a link id is a whole uuid");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const at = source.indexOf("async function runRemoveCrmPharmacy(");
  assert.ok(at > 0, "the remove-crm-pharmacy job is found");
  const job = source.slice(at, source.indexOf("async function ", at + 1));
  assert.match(job, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the administer route's own gate");
  assert.match(job, /else if \(plan\.apply\) \{[^}]*administerCustomerPotential\(viewer, \{[^}]*action: "remove_pharmacy"/, "the section's own remove, on --apply alone");
  assert.match(job, /before\.link\.is_test === true\) throw/, "a test link is refused");
  assert.match(job, /removed_at && plan\.apply\) throw/, "a removed link is never removed twice");
  assert.match(job, /loadCustomerPotential\(repViewer, /, "the proof is the rep's own picker");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.ok(source.includes('plan.job === "remove-crm-pharmacy") outcome = await'), "it is dispatched");
}

// The owner's reply on a Phoenix Support ticket (owner, 14 Dec 2026: "Send both" for PS-1007 and PS-1008): the desk's
// own gate and replyToSupportTicket, and a dry run that never reaches the sender, since the fence holds database
// writes and not a Telegram send.
function theSupportReplyJobSendsOnlyOnApply() {
  assert.deepEqual(plan(["support-reply", "--ticket", "PS-1008", "--text-file", "reply.txt"]), { apply: false, job: "support-reply", textPath: "reply.txt", ticketNumber: 1008 }, "a ticket and a file, a dry run until --apply");
  assert.deepEqual(plan(["support-reply", "--ticket", "1007", "--text-file", "reply.txt", "--apply"]), { apply: true, job: "support-reply", textPath: "reply.txt", ticketNumber: 1007 }, "the bare number too");
  refused(["support-reply", "--text-file", "reply.txt"], "the ticket is named");
  refused(["support-reply", "--ticket", "PS-1008"], "the words come from a file");
  refused(["support-reply", "--ticket", "ticket-8", "--text-file", "reply.txt"], "a ticket is its number");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const at = source.indexOf("async function runSupportReply(");
  assert.ok(at > 0, "the support-reply job is found");
  const job = source.slice(at, source.indexOf("async function ", at + 1));
  assert.match(job, /await supportChatDesk\(owner\)/, "the desk's own gate");
  const stop = job.indexOf("if (!plan.apply) {");
  const send = job.indexOf("await replyToSupportTicket(");
  assert.ok(stop > 0 && send > stop, "the dry run returns before the sender is called");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.ok(source.includes('plan.job === "support-reply") outcome = await runSupportReply(plan, owner.access)'), "dispatched");
}

// A film of Phoenix (owner, 15 Dec 2026: "make the Phoenix at a glance film in Egyptian Arabic"): ordered and read
// through the ChatGPT connector's own two tools, so the page checks, the masking and the limit of three stay theirs.
function theFilmJobsUseTheConnectorsOwnTools() {
  assert.deepEqual(plan(["make-film", "--body", "film.json"]), { apply: false, bodyPath: "film.json", job: "make-film" }, "a script file, a dry run until --apply");
  assert.deepEqual(plan(["make-film", "--body", "film.json", "--apply"]), { apply: true, bodyPath: "film.json", job: "make-film" }, "and --apply orders it");
  refused(["make-film"], "the script file is named");
  refused(["make-film", "--body", "film.json", "--out", "film.mp4"], "an order saves no file");
  assert.deepEqual(plan(["film-file"]), { apply: false, job: "film-file", outPath: null }, "where the newest film stands");
  assert.deepEqual(plan(["film-file", "--out", "C:/films/glance.mp4"]), { apply: false, job: "film-file", outPath: "C:/films/glance.mp4" }, "and its file on this computer");
  refused(["film-file", "--out", "film.json"], "a film is saved as an .mp4, never over a script");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const bodyOf = (name: string) => {
    const at = source.indexOf(`async function ${name}(`);
    assert.ok(at > 0, `${name} is found`);
    return source.slice(at, source.indexOf("async function ", at + 1));
  };
  const make = bodyOf("runMakeFilm");
  assert.match(make, /z\.object\(filmScriptShape\)\.strict\(\)/, "the tool's own script shape, no unknown field");
  assert.match(make, /await makeFilmTool\.run\(owner, parsed\.data\)/, "ordered as the owner through the tool");
  const file = bodyOf("runFilmFile");
  assert.match(file, /await filmStatusTool\.run\(owner, \{\}\)/, "read through the tool");
  assert.match(file, /flag: "wx"/, "a film already on the disk is never overwritten");
  for (const job of [make, file]) assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  for (const [name, run] of [["make-film", "runMakeFilm"], ["film-file", "runFilmFile"]]) assert.ok(source.includes(`plan.job === "${name}") outcome = await ${run}(plan, owner.access)`), `${name} is dispatched`);
}

// "Same customer" on the other-line card (owner, 5 Dec 2026: "Approve the 3", PD-0038's Pedia doctors in
// Port Said - Domiat): the card's own answerLineLookalike, one pair a run — the runner writes no row itself.
function theSameCustomerJobIsTheCardsOwnAnswer() {
  const other = "11111111-2222-4333-8444-555555555555";
  assert.deepEqual(plan(["crm-same-customer", "--waiting", PHARMACY.toUpperCase(), "--source", other]), { apply: false, job: "crm-same-customer", sourceCustomerId: other, waitingCustomerId: PHARMACY }, "one pair, a dry run until --apply");
  refused(["crm-same-customer", "--waiting", PHARMACY], "the source is named");
  refused(["crm-same-customer", "--waiting", PHARMACY, "--source", PHARMACY], "two different customers");
  refused(["crm-same-customer", "--waiting", "d38c2b10", "--source", other], "a customer id is a whole uuid");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runCrmSameCustomer(");
  assert.ok(jobAt > 0, "the crm-same-customer job is found");
  const job = source.slice(jobAt, source.indexOf("async function ", jobAt + 1));
  assert.match(job, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the route's own gate");
  assert.match(job, /answerLineLookalike\(viewer, \{ answer: "same"/, "the card's own function");
  // Owner, 22 Dec 2026, "Same doctors": two rows both validated are joined, never sent as a waiting row.
  assert.match(job, /const join = ids\.every\(.*validated_at.*\);[\s\S]*\.\.\.\(join \? \{ mode: "join" \} : \{\}\)/, "both validated is the card's join mode");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
}

// "Approve" on a held full name (owner, 8 Dec 2026: "approve the full name" on B-91's list): the
// screen's own decideHeldFullName, the name exactly as held — the runner never sends a spelling of its own, never
// refuses a name and writes no row itself.
function theFullNameJobApprovesTheHeldNameAsItStands() {
  assert.deepEqual(plan(["approve-crm-full-name", "--customer", PHARMACY.toUpperCase()]), { apply: false, customerId: PHARMACY, job: "approve-crm-full-name" }, "one customer, a dry run until --apply");
  refused(["approve-crm-full-name"], "the customer is named");
  refused(["approve-crm-full-name", "--customer", "682b71cc"], "a customer id is a whole uuid");
  refused(["approve-crm-full-name", "--customer", PHARMACY, "--name", "x"], "a corrected spelling stays on the screen");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runApproveCrmFullName(");
  assert.ok(jobAt > 0, "the approve-crm-full-name job is found");
  const job = source.slice(jobAt, source.indexOf("const WEEKDAYS", jobAt));
  assert.match(job, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the route's own gate");
  assert.match(job, /decideHeldFullName\(viewer, \{ customerId: plan\.customerId, decision: "approve" \}\)/, "the screen's own function, approve only, the name as held");
  assert.doesNotMatch(job, /nameParts|"reject"/, "never a corrected spelling, never a refusal");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.match(job, /if \(!before\.full_name_held\) throw/, "a customer with nothing held is refused before the call, on a dry run too");
}

// "Refuse" on a held full name (owner, 8 Dec 2026: "clean the screen, approve what is to be approved, reject what is
// to be rejected"): the same decideHeldFullName with the screen's own "reject" — the doctor keeps the name he has,
// the runner never approves from this job, never sends a spelling and writes no row itself.
function theFullNameRefusalKeepsTheDoctorsNameAsItStands() {
  assert.deepEqual(plan(["refuse-crm-full-name", "--customer", PHARMACY.toUpperCase()]), { apply: false, customerId: PHARMACY, job: "refuse-crm-full-name" }, "one customer, a dry run until --apply");
  refused(["refuse-crm-full-name"], "the customer is named");
  refused(["refuse-crm-full-name", "--customer", "682b71cc"], "a customer id is a whole uuid");
  refused(["refuse-crm-full-name", "--customer", PHARMACY, "--name", "x"], "a refusal carries no name");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runRefuseCrmFullName(");
  assert.ok(jobAt > 0, "the refuse-crm-full-name job is found");
  const job = source.slice(jobAt, source.indexOf("async function runApproveCrmFullName(", jobAt));
  assert.match(job, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the route's own gate");
  assert.match(job, /decideHeldFullName\(viewer, \{ customerId: plan\.customerId, decision: "reject" \}\)/, "the screen's own function, refuse only");
  assert.doesNotMatch(job, /nameParts|"approve" \}/, "never a spelling of its own, never an approval");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.match(job, /if \(!before\.full_name_held\) throw/, "a customer with nothing held is refused before the call, on a dry run too");
  assert.match(job, /String\(after\?\.name\) !== kept/, "and the proof is the name he had, still there");
}

// A doctor renamed with no decision attached (owner, 8 Dec 2026: "remove the speciality word from …"): Place checks'
// own editCustomerName, the name read through the edit's own rule first, the same-name guard left on, and never on
// a customer whose full name is still held — the runner writes no row itself.
function theRenameJobIsTheSuperAdminsOwnNameEdit() {
  assert.deepEqual(plan(["rename-crm-customer", "--customer", PHARMACY.toUpperCase(), "--name", " ريتا إدوارد "]), { apply: false, customerId: PHARMACY, job: "rename-crm-customer", name: "ريتا إدوارد" }, "one customer and his whole new name, a dry run until --apply");
  refused(["rename-crm-customer", "--name", "ريتا إدوارد"], "the customer is named");
  refused(["rename-crm-customer", "--customer", PHARMACY], "the new name is given");
  refused(["rename-crm-customer", "--customer", "682b71cc", "--name", "ريتا إدوارد"], "a customer id is a whole uuid");
  refused(["rename-crm-customer", "--customer", PHARMACY, "--name", "ab"], "a name is a whole name");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runRenameCrmCustomer(");
  assert.ok(jobAt > 0, "the rename-crm-customer job is found");
  const job = source.slice(jobAt, source.indexOf("async function runRefuseCrmFullName(", jobAt));
  assert.match(job, /await assertPermission\(owner, "phoenix_crm", "approve"\)/, "the route's own gate");
  assert.match(job, /editCustomerName\(viewer, \{ customerId: plan\.customerId, name \}\)/, "Place checks' own name edit");
  assert.match(job, /customerNameOf\(String\(before\.list_type \?\? ""\), \{ name: plan\.name \}\)/, "the edit's own rule for the name, read before anything is sent");
  assert.doesNotMatch(job, /allowSameName|decideHeldFullName/, "the same-name guard stays on, and this is never a decision");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.match(job, /if \(before\.full_name_held\) throw/, "a held full name is decided first");
  assert.match(job, /if \(plan\.apply\) \{\s+const renamed = await editCustomerName/, "and a dry run never sends the edit");
}

// A rep's paper sheet (owner, 30 Nov 2026: PD-0035's visits of 14, 15 and 17 Nov): one territory,
// a body file, a dry run until --apply. 🔴 "planned" is the owner's answer and is never defaulted; the job
// goes through the Super Admin's own "Enter a missed record" door and never writes a visit by hand.
function theMissedVisitsJobIsTheOwnersPanel() {
  assert.deepEqual(plan(["enter-missed-visits", "--seat", "SEAT-PED-REP-AB1", "--body", "v.json"]), { apply: false, bodyPath: "v.json", job: "enter-missed-visits", seatId: "SEAT-PED-REP-AB1" }, "one territory, a dry run until --apply");
  refused(["enter-missed-visits", "--seat", "PD-0035", "--body", "v.json"], "an HR id is not a territory seat id");
  refused(["enter-missed-visits", "--seat", "SEAT-PED-REP-AB1"], "the body names the visits");
  const ok = parseMissedVisitsBody({ visits: [{ date: "2026-11-14", customerId: PHARMACY.toUpperCase(), planned: true, sheetName: " علي راضي " }] });
  assert.equal(ok.ok, true);
  assert.deepEqual((ok as Extract<typeof ok, { ok: true }>).visits, [{ comment: null, customerId: PHARMACY, date: "2026-11-14", planned: true, reason: null, sheetName: "علي راضي", time: null }], "the id is read in lower case and the sheet's name is kept beside it");
  assert.equal(parseMissedVisitsBody({ visits: [{ date: "2026-11-14", customerId: PHARMACY }] }).ok, false, "planned is never guessed");
  assert.equal(parseMissedVisitsBody({ visits: [{ date: "2026-11-14", customerId: PHARMACY, planned: false, reason: "late" }] }).ok, false, "an unplanned visit carries a real reason");
  assert.equal(parseMissedVisitsBody({ visits: [{ date: "2026-11-14", customerId: PHARMACY, planned: false, reason: "the sheet says he went off plan" }] }).ok, true);
  assert.equal(parseMissedVisitsBody({ visits: [{ date: "2026-11-14", customerId: PHARMACY, planned: true }, { date: "2026-11-14", customerId: PHARMACY, planned: true }] }).ok, false, "one visit a customer a day");
  assert.equal(parseMissedVisitsBody({ visits: [{ date: "14/11", customerId: PHARMACY, planned: true }] }).ok, false, "a date is written 2026-11-14");
  assert.equal(parseMissedVisitsBody({ visits: [{ date: "2026-11-14", customerId: PHARMACY, planned: true, kind: "double" }] }).ok, false, "a single visit only — a sheet never says who went with him");
  assert.equal(parseMissedVisitsBody({ visits: Array.from({ length: MISSED_VISITS_MAX_PER_RUN + 1 }, (_, day) => ({ date: "2026-11-14", customerId: `eea2f512-0000-4000-8000-${String(day).padStart(12, "0")}`, planned: true })) }).ok, false, "a week of sheets, never a history load");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runEnterMissedVisits(");
  assert.ok(jobAt > 0, "the enter-missed-visits job is found");
  const job = source.slice(jobAt, source.indexOf("async function ", jobAt + 1));
  assert.match(job, /await assertPermission\(owner, "phoenix_crm", "update"\)/, "the route's own gate");
  assert.match(job, /loadMissedRecordForm\(viewer, \{/, "each day's panel form is read first");
  assert.match(job, /enterMissedVisit\(viewer, \{/, "handed to the panel's own function");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no visit");
}

// The visits an accepted calendar review request names (owner, 5 Dec 2026: "find them in their list, add them,
// count them as visits", then "there must be confirmation first" — he chose "You tick each one"). Without
// --customers the job LISTS what each accepted request finds and enters nothing; with --request and --customers
// it enters only those keys, and --apply without them is refused, so no run can enter a visit he did not tick.
function theRequestVisitsJobListsAndEntersOnlyTheTicked() {
  const DOCTOR = "eea2f512-0000-4000-8000-000000000001";
  const OWN = "eea2f512-0000-4000-8000-000000000002";
  assert.deepEqual(plan(["enter-request-visits"]), { apply: false, customerKeys: null, employeeHrId: null, job: "enter-request-visits", requestId: null }, "every accepted request, listed");
  assert.deepEqual(plan(["enter-request-visits", "--employee", "pd-0043"]), { apply: false, customerKeys: null, employeeHrId: "PD-0043", job: "enter-request-visits", requestId: null }, "one person's requests");
  assert.deepEqual(
    plan(["enter-request-visits", "--request", PHARMACY.toUpperCase(), "--customers", `${DOCTOR}, M:${OWN.toUpperCase()}`, "--apply"]),
    { apply: true, customerKeys: [DOCTOR, `m:${OWN}`], employeeHrId: null, job: "enter-request-visits", requestId: PHARMACY },
    "the ticked keys of one request, read in lower case",
  );
  assert.deepEqual(
    plan(["enter-request-visits", "--request", PHARMACY, "--customers", `c:${DOCTOR}`]),
    { apply: false, customerKeys: [`c:${DOCTOR}`], employeeHrId: null, job: "enter-request-visits", requestId: PHARMACY },
    "a manager's rep-list key, a dry run",
  );
  refused(["enter-request-visits", "--apply"], "--apply with no tick enters nothing he did not choose");
  refused(["enter-request-visits", "--request", PHARMACY, "--apply"], "one request, still no tick");
  refused(["enter-request-visits", "--customers", DOCTOR], "the ticks belong to one request");
  refused(["enter-request-visits", "--request", PHARMACY, "--customers", "Dr Ahmed"], "a key, never a name");
  refused(["enter-request-visits", "--request", PHARMACY, "--customers", `x:${DOCTOR}`], "only c: and m: prefixes");
  refused(["enter-request-visits", "--request", PHARMACY, "--customers", `${DOCTOR},${DOCTOR.toUpperCase()}`], "a customer once");
  refused(["enter-request-visits", "--request", "6c600f43"], "a request id is a whole uuid");
  refused(["enter-request-visits", "--employee", "Yasmeen Yusuf"], "an HR id, never a name");
  refused(["enter-request-visits", "--seat", "SEAT-PED-REP-AB1"], "the request names the person, never a seat");

  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runEnterRequestVisits(");
  assert.ok(jobAt > 0, "the enter-request-visits job is found");
  const job = source.slice(jobAt, source.indexOf("async function ", jobAt + 1));
  assert.match(job, /await assertPermission\(owner, "phoenix_crm", "update"\)/, "the missed-record doors' own gate");
  assert.match(job, /listAcceptedWholeDayDisputes\(owner, \{ requestId: plan\.requestId, employeeHrId: plan\.employeeHrId \}\)/, "the requests come from the review desk's own read");
  const listing = job.slice(job.indexOf("if (!plan.customerKeys) {"), job.indexOf("const request = requests[0]!;"));
  assert.match(listing, /previewNamedVisits\(owner, request\)/, "without ticks it lists, through the box's own read");
  assert.ok(!listing.includes("enterTickedNamedVisits"), "and the listing enters nothing");
  assert.match(listing, /NOTHING was entered/, "and says so");
  assert.match(job, /enterTickedNamedVisits\(owner, request, plan\.customerKeys\)/, "the box's own entry, with his ticks only");
  assert.ok(!/enterNamedVisitsForRequests/.test(source), "no job enters every name a request finds");
  assert.doesNotMatch(job, /\.(?:from|insert|update|upsert|delete|rpc)\(/, "and the runner itself reads or writes no row");
  assert.match(source, /plan\.job === "enter-request-visits"\) outcome = await runEnterRequestVisits\(plan, owner\.access\)/, "dispatched");
}

// A Direct Orders venue's codes (owner, 6 Dec 2026: "exchange the EGD code with 1559824" on B-12's
// حمزة السيد اللبودي): the registry's own replaceDirectOrderPharmacyCodes, the WHOLE set, codes kept as
// written. 🔴 The app deletes before it inserts, and one venue may hold a code — so a code another venue
// holds is refused BEFORE the app is called, and "none" frees a code only on a switched-off copy.
function theVenueCodesJobIsTheRegistrysOwnEdit() {
  assert.deepEqual(plan(["replace-venue-codes", "--pharmacy", PHARMACY.toUpperCase(), "--codes", "PS:0001559824"]), { apply: false, codes: [{ customerCode: "0001559824", distributorCode: "PS" }], job: "replace-venue-codes", pharmacyId: PHARMACY }, "the leading zeros are part of the code");
  const codesOf = (list: string) => {
    const parsed = plan(["replace-venue-codes", "--pharmacy", PHARMACY, "--codes", list]);
    assert.equal(parsed.job, "replace-venue-codes");
    return parsed.job === "replace-venue-codes" ? parsed.codes : null;
  };
  assert.deepEqual(codesOf(" EG:142410 , IS-S:88 "), [{ customerCode: "142410", distributorCode: "EG" }, { customerCode: "88", distributorCode: "IS-S" }], "the whole set, in order");
  assert.deepEqual(codesOf("none"), [], "none is an empty set");
  refused(["replace-venue-codes", "--pharmacy", PHARMACY, "--codes", "PS:1,PS:2"], "one code per distributor");
  refused(["replace-venue-codes", "--pharmacy", PHARMACY, "--codes", "1559824"], "a code names its distributor");
  refused(["replace-venue-codes", "--pharmacy", PHARMACY, "--codes", "PS:829575 \\ 1533576"], "two codes in one field");
  refused(["replace-venue-codes", "--pharmacy", PHARMACY, "--codes", ","], "an empty list is not none");
  refused(["replace-venue-codes", "--pharmacy", "8be9d2b6", "--codes", "PS:1"], "a venue id is a whole uuid");
  refused(["replace-venue-codes", "--codes", "PS:1"], "the venue is named");

  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runReplaceVenueCodes(");
  assert.ok(jobAt > 0, "the replace-venue-codes job is found");
  const job = source.slice(jobAt, source.indexOf("async function ", jobAt + 1));
  const call = job.indexOf("await replaceDirectOrderPharmacyCodes(owner, { pharmacyId: plan.pharmacyId, distributorCodes: plan.codes })");
  assert.ok(call > 0, "the registry's own function");
  assert.ok(job.indexOf(".neq(\"pharmacy_id\", plan.pharmacyId)") > 0 && job.indexOf(".neq(\"pharmacy_id\", plan.pharmacyId)") < call, "a code another venue holds is refused before the app deletes anything");
  assert.ok(job.indexOf("plan.codes.length === 0 && venue.active") < call, "none never strips an active venue");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.match(source, /plan\.job === "replace-venue-codes"\) outcome = await runReplaceVenueCodes\(plan, owner\.access\)/, "dispatched");
}

// "remove the deduction i put" (owner, 8 Dec 2026) — half a day pushed by hand to six reps, then set to
// "Do Not Take Action", which stops the charge and leaves each row on the rep's own Deductions page.
function theRemovePushedDayJobIsTheAppsOwnRetire() {
  assert.deepEqual(
    plan(["remove-pushed-day", "--employee", "b-189, AI-0024,B-189", "--date", "2026-11-07"]),
    { apply: false, date: "2026-11-07", hrIds: ["B-189", "AI-0024"], job: "remove-pushed-day" },
    "it names the people, each once and in capitals as the row's key holds them, and the day; a dry run until --apply",
  );
  assert.equal((plan(["remove-pushed-day", "--employee", "B-189", "--date", "2026-11-07", "--apply"]) as { apply: boolean }).apply, true);
  refused(["remove-pushed-day", "--date", "2026-11-07"], "a removal is never aimed at everyone");
  refused(["remove-pushed-day", "--employee", "Ghoneim Merna", "--date", "2026-11-07"], "an HR id, never a name");
  refused(["remove-pushed-day", "--employee", "B-189"], "the day is named");
  refused(["remove-pushed-day", "--employee", "B-189", "--date", "7 Nov 2026"], "the day as YYYY-MM-DD");
  refused(["remove-pushed-day", "--employee", "B-189", "--date", "2026-13-07"], "a month that does not exist");
  refused(["remove-pushed-day", "--employee", "B-189", "--date", "2026-11-07", "--reason", "by mistake"], "a flag of another job is refused");
  refused(["reject-expense", "--claim", "399", "--reason", "the same ticket three times", "--date", "2026-11-07"], "and the day is no flag of another job");

  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runRemovePushedDay(");
  assert.ok(jobAt > 0, "the remove-pushed-day job is found");
  const job = source.slice(jobAt, source.indexOf("\n}\n", jobAt));
  assert.match(job, /await removeDayReviewDeduction\(\{ access: owner, date: plan\.date, employeeHrId: hrId \}\)/, "the app's own function, one person at a time");
  assert.match(job, /refusals\.push\(/, "a refusal for one person is named");
  assert.match(job, /if \(refusals\.length > 0\) throw new Error\(/, "and it fails the run, after the others were done and the proof was read");
  assert.ok(job.indexOf("await livePushedDays(plan.hrIds, plan.date)") < job.indexOf("if (refusals.length > 0) throw"), "the proof read comes before the run fails");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.match(source, /plan\.job === "remove-pushed-day"\) outcome = await runRemovePushedDay\(plan, owner\.access\)/, "dispatched");
}

// "implement this calculation for her" (owner, 9 Dec 2026) — a Medical Rep's November sick leave, typed
// on Part 2's "Any more deductions?" through the grid's own save instead of a hand-written row.
function thePayrollDeductionJobIsTheGridsOwnSave() {
  const flags = ["payroll-deduction", "--month", "2026-11", "--employee", "pd-0043", "--amount", "1750", "--reason", "Sick Leave"];
  assert.deepEqual(
    plan(flags),
    { amount: 1750, apply: false, hrId: "PD-0043", job: "payroll-deduction", month: 11, reason: "Sick Leave", year: 2026 },
    "it names the month, one person, the figure and its reason; a dry run until --apply",
  );
  assert.equal((plan([...flags, "--apply"]) as { apply: boolean }).apply, true);
  assert.equal((plan(["payroll-deduction", "--month", "2026-11", "--employee", "PD-0043", "--amount", "1750.5", "--reason", "Sick Leave"]) as { amount: number }).amount, 1750.5, "piastres are kept");
  const without = (flag: string) => flags.filter((_, index) => flags[index] !== flag && flags[index - 1] !== flag);
  refused(without("--month"), "the month is named, never guessed as the current one");
  refused(without("--employee"), "a deduction is never aimed at everyone");
  refused(without("--amount"), "the figure is named");
  refused(without("--reason"), "a typed deduction always carries its reason");
  const swapped = (flag: string, value: string) => flags.map((token, index) => (flags[index - 1] === flag ? value : token));
  refused(swapped("--month", "11-2026"), "the month as YYYY-MM");
  refused(swapped("--month", "2026-13"), "a month that does not exist");
  refused(swapped("--employee", "Ghoneim Merna"), "an HR id, never a name");
  refused(swapped("--employee", "PD-0043,PD-0044"), "one person a run");
  refused(swapped("--amount", "1,750"), "a thousands comma would be read as 1");
  refused(swapped("--amount", "0"), "zero is no deduction");
  refused(swapped("--amount", "-1750"), "a deduction is never negative");
  refused(swapped("--amount", "1750.555"), "money stops at the piastre");
  refused(swapped("--amount", "1e3"), "no exponent");
  refused(swapped("--reason", "x"), "a one-letter reason says nothing");
  refused([...flags, "--date", "2026-11-15"], "a flag of another job is refused");
  refused(["remove-pushed-day", "--employee", "B-189", "--date", "2026-11-07", "--amount", "1750"], "and the amount is no flag of another job");

  // The job's own refusal, called: the amount is her whole figure on the step, never laid over another.
  assert.equal(writesOverAnotherFigure(0, 1750), false, "an empty cell takes the figure");
  assert.equal(writesOverAnotherFigure(undefined, 1750), false, "a cell the step shows nothing for takes it too");
  assert.equal(writesOverAnotherFigure(1750, 1750), false, "the very figure already there is a re-run, not an overwrite");
  assert.equal(writesOverAnotherFigure(1750.004, 1750), false, "the same figure to the piastre");
  assert.equal(writesOverAnotherFigure(1500, 1750), true, "a figure from the Deductions module or a typed one is never written over");
  assert.equal(writesOverAnotherFigure(0.01, 1750), true, "even one piastre is a figure somebody put there");

  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runPayrollDeduction(");
  assert.ok(jobAt > 0, "the payroll-deduction job is found");
  const job = source.slice(jobAt, source.indexOf("\n}\n", jobAt));
  assert.match(job, /await payroll\.getStepRecommendation\(owner, run\.id, STEP\)/, "the step is read as the grid reads it");
  assert.match(job, /expectedRevision: view\.revision/, "and the save carries that reading's revision, so a step that moved since is refused");
  assert.match(job, /recommended: before\.recommended/, "with the proposal the step showed, as the grid sends it");
  assert.ok(job.indexOf("if (writesOverAnotherFigure(shown, plan.amount))") > 0, "the overwrite refusal is asked");
  assert.ok(job.indexOf("if (writesOverAnotherFigure(shown, plan.amount))") < job.indexOf("await payroll.saveStep("), "before the save");
  assert.match(job, /await payroll\.saveStep\(\s*owner,\s*run\.id,\s*STEP,/, "the app's own save");
  assert.doesNotMatch(job, /confirmStep|confirmPart2|publishToPayslips/, "it confirms and publishes nothing");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.match(source, /plan\.job === "payroll-deduction"\) outcome = await runPayrollDeduction\(plan, owner\.access\)/, "dispatched");
}

// "Validate with my photo" from the runner (owner, 12 Dec 2026: "validate him for [PD-0026]" — a doctor whose
// clinic has no readable sign): the screen's own armAdminPhotoValidation on a photo the territory's OWN rep took in
// the app, then its own applyAdminPhotoValidation once her live reading is in. The watch validates nobody by
// itself, the photo is never one the Super Admin took, and the runner writes no row itself.
function thePhotoWatchJobsAreTheScreensOwnSteps() {
  const photo = "SEAT-PED-REP-AB4/2026/12/place/f358abab-9d89-474e-bbac-0fb63d6ac23d.jpg";
  assert.deepEqual(plan(["crm-photo-watch", "--customer", PHARMACY.toUpperCase(), "--photo", photo]), { apply: false, customerId: PHARMACY, job: "crm-photo-watch", photoPath: photo }, "one customer and one photo, a dry run until --apply");
  assert.deepEqual(plan(["crm-photo-apply", "--customer", PHARMACY]), { apply: false, customerId: PHARMACY, job: "crm-photo-apply" }, "the apply names the customer only");
  refused(["crm-photo-watch", "--customer", PHARMACY], "the photo is named");
  refused(["crm-photo-watch", "--customer", PHARMACY, "--photo", "test/SEAT-PED-REP-AB4/2026/12/place/f358abab-9d89-474e-bbac-0fb63d6ac23d.jpg"], "never a test photo");
  refused(["crm-photo-watch", "--customer", PHARMACY, "--photo", "SEAT-PED-REP-AB4/2026/12/visit/f358abab-9d89-474e-bbac-0fb63d6ac23d.jpg"], "a place photo, never a visit's");
  refused(["crm-photo-watch", "--customer", "84ec593c", "--photo", photo], "a customer id is a whole uuid");
  refused(["crm-photo-apply"], "the customer is named");
  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const watchAt = source.indexOf("async function runCrmPhotoWatch(");
  const applyAt = source.indexOf("async function runCrmPhotoApply(");
  assert.ok(watchAt > 0 && applyAt > watchAt, "both jobs are found");
  const watch = source.slice(watchAt, applyAt);
  const apply = source.slice(applyAt, source.indexOf("const WEEKDAYS", applyAt));
  for (const job of [watch, apply]) {
    assert.match(job, /await assertPermission\(owner, "phoenix_crm", "update"\)/, "the route's own gate");
    assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  }
  assert.match(watch, /armAdminPhotoValidation\(viewer, \{ customerId: plan\.customerId, imageDataUrl:/, "the screen's own step 1");
  assert.match(watch, /if \(issuedTo === String\(owner\.hrId \?\? ""\)\.trim\(\)\.toUpperCase\(\)\) throw/, "a photo the Super Admin uploaded is refused");
  assert.match(watch, /if \(!plan\.photoPath\.startsWith\(`\$\{seatId\}\/`\)\) throw/, "and one from another territory");
  assert.doesNotMatch(watch, /applyAdminPhotoValidation/, "opening the watch validates nobody");
  assert.match(apply, /applyAdminPhotoValidation\(viewer, open\.id\)/, "the screen's own step 3, on the open watch");
  assert.match(source, /plan\.job === "crm-photo-watch"\) outcome = await runCrmPhotoWatch\(plan, owner\.access\)/, "dispatched");
  assert.match(source, /plan\.job === "crm-photo-apply"\) outcome = await runCrmPhotoApply\(plan, owner\.access\)/, "dispatched");
}

// "move X to report to Y" (14 Dec 2026: the QPPV moved from the Toll Manufacturing Manager to the CEO by a
// one-off script) — saved as a job: the Employee Master's own manager checks, then the app's own PATCH of
// manager_hr_id alone, named to employee_change_log as the owner. Requests still waiting on the old manager
// are listed and never moved.
async function theChangeManagerJobIsTheAppsOwnManagerMove() {
  const flags = ["change-manager", "--hr-id", "a-3", "--manager", "aa"];
  assert.deepEqual(plan(flags), { apply: false, hrId: "A-3", job: "change-manager", managerHrId: "AA" }, "one employee and the new manager, in capitals; a dry run until --apply");
  assert.equal((plan([...flags, "--apply"]) as { apply: boolean }).apply, true);
  assert.equal((plan(["change-manager", "--hr-id", "PD-0043", "--manager", "B-10"]) as { managerHrId: string }).managerHrId, "B-10", "a numbered HR id is taken as well as a letters-only one");
  const without = (flag: string) => flags.filter((_, index) => flags[index] !== flag && flags[index - 1] !== flag);
  refused(without("--hr-id"), "a manager move is never aimed at nobody");
  refused(without("--manager"), "the new manager is named, never guessed");
  const swapped = (flag: string, value: string) => flags.map((token, index) => (flags[index - 1] === flag ? value : token));
  refused(swapped("--hr-id", "Dr. Ahmed"), "an HR id, never a name");
  refused(swapped("--manager", "the CEO"), "and the manager by HR id too");
  refused(swapped("--hr-id", "A-3,A-4"), "one employee a run");
  refused(swapped("--manager", "A-3"), "nobody reports to themselves");
  refused([...flags.slice(0, 4), "--manager", "a-3"], "whatever the spelling");
  refused([...flags, "--employee", "A-3"], "--employee belongs to other jobs");
  refused([...flags, "--reason", "reorganisation"], "a flag of another job is refused");
  refused(["reject-expense", "--claim", "399", "--reason", "the same ticket three times", "--manager", "AA"], "and --manager is no flag of another job");

  // The write, called: manager_hr_id alone, carrying the owner as the actor the history log names.
  const employee = { employment_status: "active", hr_id: "A-3", manager_hr_id: "AB", organogram_visible: true };
  const ceo = { employment_status: "active", hr_id: "AA", manager_hr_id: null, organogram_visible: true };
  const gone = { employment_status: "resigned", hr_id: "AC", manager_hr_id: "AA", organogram_visible: false };
  const seen = await withPostgrestStandIn({ tables: { employees: [{ ...employee }, { ...ceo }, { ...gone }] } }, async () => {
    await assertManagerAssignable("aa", "A-3");
    await assert.rejects(assertManagerAssignable("ZZ-9", "A-3"), /was not found/, "a manager nobody holds is refused");
    await assert.rejects(assertManagerAssignable("AC", "A-3"), /not active for hierarchy assignment/, "a manager who left is refused");
    await assert.rejects(assertManagerAssignable("a-3", "A-3"), /own manager/, "and the employee, whatever the spelling");
    const rows = await bulkUpdateEmployees(["A-3"], { managerHrId: "aa" }, { actorHrId: "B-10", actorLoginId: "B-10" });
    assert.equal(rows.length, 1, "one row is changed");
    await bulkUpdateEmployees(["A-3"], { managerHrId: "AB" });
  });
  assert.equal(seen.filter((entry) => entry.kind === "write" && entry.table !== "employees").length, 0, "the checks write nothing");
  const [moved, unnamed] = writesTo(seen, "employees");
  assert.ok(moved && unnamed, "both PATCHes reached the employees table");
  assert.equal(moved.method, "PATCH");
  assert.deepEqual(Object.keys(moved.body as Record<string, unknown>).sort(), ["manager_hr_id", "updated_at"], "manager_hr_id alone, nothing else of the record");
  assert.equal((moved.body as Record<string, unknown>).manager_hr_id, "AA", "stored in capitals");
  assert.equal(moved.headers.get("x-phoenix-actor-hr-id"), "B-10", "the history log names the owner");
  assert.equal(moved.headers.get("x-phoenix-actor-login-id"), "B-10");
  assert.equal(unnamed.headers.get("x-phoenix-actor-hr-id"), null, "with no actor passed, nothing is added — every other caller is unchanged");

  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runChangeManager(");
  assert.ok(jobAt > 0, "the change-manager job is found");
  const job = source.slice(jobAt, source.indexOf("\n}\n", jobAt));
  assert.match(job, /await assertPermission\(owner, "employees", "update"\)/, "the Employee Master save's own gate");
  assert.match(job, /await assertCanEditEmployeeRecord\(owner, plan\.hrId\)/, "and its edit scope");
  const checked = job.indexOf("await assertManagerAssignable(plan.managerHrId, before.hr_id)");
  const listed = job.indexOf("await requestsStillWithManager(before.hr_id, oldManagerHrId)");
  const written = job.indexOf("await bulkUpdateEmployees([before.hr_id], { managerHrId: plan.managerHrId }, actor)");
  assert.ok(checked > 0 && written > checked, "the manager checks run before the write");
  assert.ok(listed > 0 && written > listed, "the requests left with the old manager are read before the write");
  assert.match(job, /actorHrId: hrIdForStorage\(owner\.hrId\)/, "the actor is the owner, in the stored spelling");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.match(source, /plan\.job === "change-manager"\) outcome = await runChangeManager\(plan, owner\.access\)/, "dispatched");
}

function theRecordResignationJobIsEmployeeMastersResign() {
  const flags = ["record-resignation", "--hr-id", "pd-0013", "--date", "2026-12-08"];
  assert.deepEqual(plan(flags), { apply: false, hrId: "PD-0013", job: "record-resignation", lastWorkingDate: "2026-12-08" }, "one person and the last working day; a dry run until --apply");
  assert.equal(plan([...flags, "--apply"]).apply, true);
  refused(["record-resignation", "--hr-id", "PD-0013"], "the last day is the owner's, never defaulted to today");
  refused(["record-resignation", "--date", "2026-12-08"], "and the person is named");
  refused(["record-resignation", "--hr-id", "Ebtissam", "--date", "2026-12-08"], "an HR id, never a name");
  refused(["record-resignation", "--hr-id", "PD-0013", "--date", "2026-11-31"], "a day the calendar does not hold");
  refused(["record-resignation", "--hr-id", "PD-0013", "--date", "8 Dec 2026"], "a date in words");

  const source = stripComments(readFileSync(RUNNER, "utf8").replace(/\r\n/g, "\n"));
  const jobAt = source.indexOf("async function runRecordResignation(");
  assert.ok(jobAt > 0, "the job is found");
  const job = source.slice(jobAt, source.indexOf("\n}\n", jobAt));
  const written = job.indexOf("await resignEmployeeAndOpenVacancy(");
  for (const gate of ['"employees", "update"', '"resignations", "create"', '"vacancies", "create"']) {
    const at = job.indexOf(`await assertPermission(owner, ${gate})`);
    assert.ok(at > 0 && at < written, `the resign route's own gate (${gate}) runs before the write`);
  }
  assert.match(job, /suppressWorkflowNotification: true/, "it sends no notice");
  assert.doesNotMatch(job, /runResignationWorkflow|\.(?:insert|update|upsert|delete|rpc)\(/, "it never approves or completes, and writes no row itself");
  assert.match(source, /plan\.job === "record-resignation"\) outcome = await runRecordResignation\(plan, owner\.access\)/, "dispatched");
}

// "X is part time, PM only" (owner, 17 Dec 2026: "save the part-time change as an owner job") — the contract
// type and the half it covers, written together and alone, named to employee_change_log as the owner.
// Deductions already raised for the half left out are listed and never decided.
async function thePartTimeJobWritesTheTwoContractColumns() {
  const flags = ["part-time", "--hr-id", "cn-0017", "--half", "PM"];
  assert.deepEqual(plan(flags), { apply: false, hrId: "CN-0017", job: "part-time", workHalf: "pm_only" }, "one employee and the half worked; a dry run until --apply");
  assert.equal((plan([...flags, "--apply"]) as { apply: boolean }).apply, true);
  const half = (value: string) => ["part-time", "--hr-id", "CN-0017", "--half", value];
  assert.equal((plan(half("am")) as { workHalf: string }).workHalf, "am_only");
  assert.equal((plan(half("full")) as { workHalf: string }).workHalf, "full_day", "the way back");
  refused(["part-time", "--hr-id", "CN-0017"], "part time alone names no half, so the half is never guessed");
  refused(["part-time", "--half", "pm"], "never aimed at nobody");
  refused(half("afternoon"), "only pm, am or full");
  refused(half("pm,am"), "one half");
  refused(["part-time", "--hr-id", "Merna Goda", "--half", "pm"], "an HR id, never a name");
  refused(["part-time", "--hr-id", "CN-0017,AI-0020", "--half", "pm"], "one employee a run");
  refused([...flags, "--manager", "AA"], "a flag of another job is refused");
  refused(["change-manager", "--hr-id", "A-3", "--manager", "AA", "--half", "pm"], "and --half is no flag of another job");

  // The write, called: the two columns together and nothing else, carrying the owner as the actor.
  const employee = { base_salary: 1, contract_type: "full time", employment_status: "active", hr_id: "CN-0017", work_half: "full_day" };
  const seen = await withPostgrestStandIn({ tables: { employees: [{ ...employee }] } }, async () => {
    const owner = { actorHrId: "B-10", actorLoginId: "B-10" };
    await setEmployeeWorkHalf({ hrId: "CN-0017", workHalf: "pm_only" }, owner);
    await setEmployeeWorkHalf({ hrId: "CN-0017", workHalf: "full_day" }, owner);
    await assert.rejects(setEmployeeWorkHalf({ hrId: "ZZ-9", workHalf: "pm_only" }, owner), /was not found/, "an HR id nobody holds is refused");
  });
  const [partTime, fullTime] = writesTo(seen, "employees");
  assert.ok(partTime && fullTime, "both PATCHes reached the employees table");
  assert.equal(partTime.method, "PATCH");
  const body = partTime.body as Record<string, unknown>;
  assert.deepEqual(Object.keys(body).sort(), ["contract_type", "updated_at", "work_half"], "the two contract columns alone, no pay");
  assert.deepEqual([body.contract_type, body.work_half], ["part time", "pm_only"]);
  const back = fullTime.body as Record<string, unknown>;
  assert.deepEqual([back.contract_type, back.work_half], ["full time", "full_day"], "full puts both back");
  assert.equal(partTime.headers.get("x-phoenix-actor-hr-id"), "B-10", "the history log names the owner");

  const source = stripComments(readFileSync(RUNNER, "utf8"));
  const jobAt = source.indexOf("async function runPartTime(");
  assert.ok(jobAt > 0, "the part-time job is found");
  const job = source.slice(jobAt, source.indexOf("\n}\n", jobAt));
  assert.match(job, /await assertPermission\(owner, "employees", "update"\)/, "the Employee Master save's own gate");
  assert.match(job, /await assertCanEditEmployeeRecord\(owner, plan\.hrId\)/, "and its edit scope");
  const listed = job.indexOf("await deductionsForHalfNotOwed(before.hr_id, plan.workHalf)");
  const written = job.indexOf("await setEmployeeWorkHalf({ hrId: before.hr_id, workHalf: plan.workHalf }, actor)");
  assert.ok(listed > 0 && written > listed, "the deductions already raised are read before the write");
  assert.doesNotMatch(job, /\.(?:insert|update|upsert|delete|rpc)\(/, "and the runner itself writes no row");
  assert.match(source, /plan\.job === "part-time"\) outcome = await runPartTime\(plan, owner\.access\)/, "dispatched");
}

export async function runOwnerOpsRunnerTests() {
  dryRunIsTheDefault();
  theRecordResignationJobIsEmployeeMastersResign();
  await thePartTimeJobWritesTheTwoContractColumns();
  await theChangeManagerJobIsTheAppsOwnManagerMove();
  thePayrollDeductionJobIsTheGridsOwnSave();
  theRemovePushedDayJobIsTheAppsOwnRetire();
  theVenueCodesJobIsTheRegistrysOwnEdit();
  theRequestVisitsJobListsAndEntersOnlyTheTicked();
  theHiringJobsAreNarrow();
  theMissedVisitsJobIsTheOwnersPanel();
  theRestoreJobIsPlaceChecksApproveAfterAll();
  theDeskDecisionJobsArePlaceChecksOwnPresses();
  theMovePlaceJobIsTheScreensOwnMove();
  theRemoveCrmPharmacyJobIsTheSectionsOwnRemove();
  theSupportReplyJobSendsOnlyOnApply();
  theFilmJobsUseTheConnectorsOwnTools();
  theSameCustomerJobIsTheCardsOwnAnswer();
  theFullNameJobApprovesTheHeldNameAsItStands();
  theFullNameRefusalKeepsTheDoctorsNameAsItStands();
  theRenameJobIsTheSuperAdminsOwnNameEdit();
  thePhotoWatchJobsAreTheScreensOwnSteps();
  await theFenceSendsNoWrite();
  theRunnerFencesBeforeItLoadsTheApp();
}
