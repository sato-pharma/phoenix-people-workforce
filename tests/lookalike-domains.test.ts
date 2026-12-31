import assert from "node:assert/strict";

import { GET as lookalikeCron } from "../app/api/cron/lookalike-domains/route.ts";
import { JOBS } from "../scripts/cronjob-sync.mjs";
import { INTEGRATIONS } from "../src/lib/integrations/registry.ts";
import { findJobSchedule } from "../src/lib/observability/job-schedule.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";
import { COMPANY_DOMAIN, lookalikeNames, lookalikeNotice, type Lookalike } from "../src/lib/security/lookalike-domains.ts";
import { checkCompanyAddress, companyAddressNotice, readRegistry, REGISTRY, WARN_FROM_DAYS, type RegistryEntry } from "../src/lib/security/company-address.ts";
import { checkLookalikeDomains, NAME_SERVICES } from "../src/lib/security/lookalike-watch.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// The name services and the registry are made up here, in the shape the real ones answered on 26 Dec 2026.
// No request leaves the machine.

const SUNDAY = new Date("2026-12-27T07:29:00Z");
const NEXT_SUNDAY = new Date("2027-01-03T07:29:00Z");

type World = { down?: string[]; mail?: string[]; nullMail?: string[]; ourEnd?: string | null; ourStatus?: string[]; registered: string[]; since?: Record<string, string>; silent?: (name: string) => boolean };

/** Verisign's answer about satopharma.com, in the shape it had on 31 Dec 2026. */
const ourEntry = (end: string, status: string[]) => ({
  entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["version", {}, "text", "4.0"], ["fn", {}, "text", "Tucows Domains Inc."]]] }],
  events: [{ eventAction: "registration", eventDate: "2014-08-26T06:58:36Z" }, { eventAction: "expiration", eventDate: `${end}T06:58:36Z` }],
  status,
});

/** Google's and Cloudflare's answers, and Verisign's, for a world where only these addresses exist. */
function world({ down = [], mail = [], nullMail = [], ourEnd = "2027-08-26", ourStatus = ["active"], registered, since = {}, silent = () => false }: World) {
  const asked: URL[] = [];
  const fetchImpl = (async (url: string) => {
    const at = new URL(url);
    asked.push(at);
    if (down.some((service) => url.startsWith(service))) return new Response("", { status: 503 });
    if (url.startsWith(REGISTRY)) {
      const name = at.pathname.split("/").pop()!;
      if (name === COMPANY_DOMAIN) return ourEnd ? Response.json(ourEntry(ourEnd, ourStatus)) : new Response("", { status: 503 });
      const day = since[name];
      return day ? Response.json({ events: [{ eventAction: "expiration", eventDate: "2030-01-01T00:00:00Z" }, { eventAction: "registration", eventDate: `${day}T10:00:00Z` }] }) : new Response("", { status: 404 });
    }
    const name = at.searchParams.get("name")!;
    if (silent(name)) return Response.json({ Status: 2 });
    if (!registered.includes(name)) return Response.json({ Status: 3 });
    if (at.searchParams.get("type") === "NS") return Response.json({ Answer: [{ data: "ns1.example.", type: 2 }], Status: 0 });
    const record = mail.includes(name) ? "10 mx.example." : nullMail.includes(name) ? "0 ." : null;
    return Response.json({ Status: 0, ...(record ? { Answer: [{ data: record, type: 15 }] } : {}) });
  }) as unknown as typeof fetch;
  return { asked, fetchImpl };
}

const known = (domain: string, change: Row = {}): Row => ({
  domain,
  first_seen_at: "2026-12-26T15:00:00Z",
  last_seen_at: "2026-12-26T15:00:00Z",
  mail_since: null,
  registered_on: "2026-11-24",
  told_at: "2026-12-26T15:00:00Z",
  ...change,
});

const database = (rows: Row[]): StandIn => ({
  tables: {
    app_auth_users: [
      { auth_email: "admin@example.com", hr_id: "B-10", is_active: true, role: "Super Admin" },
      { auth_email: "hr@example.com", hr_id: "HR-1", is_active: true, role: "HR Operations" },
    ],
    lookalike_domains: rows,
    notification_deliveries: [],
    notification_events: [],
  },
});

const rowsOf = (standIn: StandIn) => standIn.tables.lookalike_domains!;
const noticesOf = (standIn: StandIn) => standIn.tables.notification_events!;
const rowFor = (standIn: StandIn, domain: string) => rowsOf(standIn).find((row) => row.domain === domain)!;

export function runLookalikeNamesTests() {
  const names = lookalikeNames();
  assert.equal(new Set(names).size, names.length, "nothing is asked twice");
  assert.ok(!names.includes(COMPANY_DOMAIN), "our own address is never one of them");
  assert.ok(names.every((name) => /^[a-z0-9-]+(\.[a-z]+)+$/.test(name)), "every one can be asked about");
  // The ten that really existed on 26 December 2026: a spelling dropped from the list would stop being watched.
  for (const real of ["sagopharma", "sitopharma", "sayopharma", "datopharma", "saopharma", "satpharma", "satopharm", "sato-pharma", "sotopharma", "satopharrma"]) {
    assert.ok(names.includes(`${real}.com`), `${real}.com is asked about`);
  }
  for (const other of ["satopharmajobs.com", "satopharma-careers.com", "satopharma.net", "satopharma.com.eg", "5atopharma.com", "satopharrna.com", "satofarma.com"]) {
    assert.ok(names.includes(other), `${other} is asked about`);
  }

  const at = SUNDAY.toISOString();
  const one = (change: Partial<Lookalike> = {}): Lookalike => ({ domain: "satopharma.net", firstSeenAt: at, mailSince: null, registeredOn: "2026-12-24", ...change });
  assert.equal(lookalikeNotice([one()]).title, "A new web address looks like satopharma.com: satopharma.net");
  assert.match(lookalikeNotice([one()]).message, /^satopharma\.net: registered on 24 Dec 2026, no email set up yet\.\n/);
  assert.match(lookalikeNotice([one({ mailSince: at, registeredOn: null })]).message, /^satopharma\.net: registration day not known, and it can receive email\.\n/);
  const gained = lookalikeNotice([one({ firstSeenAt: "2026-12-20T07:29:00Z", mailSince: at })]);
  assert.equal(gained.title, "satopharma.net looks like satopharma.com and can now receive email");
  assert.match(gained.message, /was already on the list\. It can now receive email\./);
  assert.match(lookalikeNotice([one(), one({ domain: "satopharma.org" })]).title, /^2 web addresses/);
  for (const { message, title } of [lookalikeNotice([one()]), gained]) {
    assert.doesNotMatch(`${title} ${message}`, /fraud|fake|scam|copy|imperson/i, "an address that exists is not an accusation");
  }
}

export async function runLookalikeWatchTests() {
  // A new address: a dry run leaves everything alone, then the real one stores it and tells the Super Admin once.
  const fresh = database([known("satopharrma.com")]);
  const now = world({ mail: ["satopharmajobs.com"], registered: [COMPANY_DOMAIN, "satopharrma.com", "satopharmajobs.com"], since: { "satopharmajobs.com": "2026-12-24" } });
  await withPostgrestStandIn(fresh, async (seen) => {
    const dry = await checkLookalikeDomains({ dryRun: true, fetchImpl: now.fetchImpl, now: SUNDAY });
    assert.deepEqual([dry.fresh, dry.outcome, dry.told], [["satopharmajobs.com"], "success", 0]);
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "a dry run writes nothing and tells nobody");

    const check = await checkLookalikeDomains({ fetchImpl: now.fetchImpl, now: SUNDAY });
    assert.deepEqual([check.fresh, check.gainedEmail, check.outcome, check.told], [["satopharmajobs.com"], [], "success", 1]);
    const again = await checkLookalikeDomains({ fetchImpl: now.fetchImpl, now: NEXT_SUNDAY });
    assert.deepEqual([again.fresh, again.told], [[], 0], "one address is told once");
    assert.ok(!seen.some((entry) => entry.table === "notification_outbox"), "and never by email");
  });
  assert.ok(now.asked.every((url) => [...NAME_SERVICES, REGISTRY].some((host) => url.href.startsWith(host))), "only the name services and the registry are asked");
  const jobs = rowFor(fresh, "satopharmajobs.com");
  assert.deepEqual([rowsOf(fresh).length, jobs.registered_on, jobs.mail_since, jobs.last_seen_at], [2, "2026-12-24", SUNDAY.toISOString(), NEXT_SUNDAY.toISOString()]);
  assert.ok(jobs.told_at);
  assert.deepEqual(noticesOf(fresh).map((row) => [row.employee_hr_id, row.event_type, row.module]), [["B-10", "lookalike_domain_found", "system"]], "one notice, to the Super Admin alone");
  assert.match(JSON.stringify(noticesOf(fresh)[0]), /satopharmajobs\.com: registered on 24 Dec 2026, and it can receive email/);
  const channels = fresh.tables.notification_deliveries!.map((row) => row.channel);
  assert.ok(channels.includes("in_app") && !channels.includes("email"), `in-app and never email: ${channels.join()}`);

  // A known one that becomes able to receive email is told again; "0 ." means it takes none; given up, it is forgotten.
  const old = database([known("satopharrma.com"), known("satopharm.com"), known("sotopharma.com", { mail_since: "2026-12-26T15:00:00Z" })]);
  await withPostgrestStandIn(old, async () => {
    const { fetchImpl } = world({ mail: ["satopharrma.com"], nullMail: ["satopharm.com"], registered: [COMPANY_DOMAIN, "satopharrma.com", "satopharm.com"] });
    const check = await checkLookalikeDomains({ fetchImpl, now: SUNDAY });
    assert.deepEqual([check.fresh, check.gainedEmail, check.told], [[], ["satopharrma.com"], 1]);
  });
  assert.deepEqual([rowFor(old, "satopharm.com").mail_since, rowFor(old, "sotopharma.com").mail_since], [null, null]);
  assert.equal(rowFor(old, "sotopharma.com").last_seen_at, "2026-12-26T15:00:00Z", "one that is gone keeps the day it was last seen, and its row");
  assert.match(JSON.stringify(noticesOf(old)), /satopharrma\.com was already on the list\. It can now receive email/);
  assert.equal(noticesOf(old).length, 1);

  // One name service down: the other answers. Both down, or one that cannot find even us: nothing was checked.
  const one = database([known("satopharrma.com")]);
  await withPostgrestStandIn(one, async (seen) => {
    const real = [COMPANY_DOMAIN, "satopharrma.com"];
    const half = await checkLookalikeDomains({ fetchImpl: world({ down: [NAME_SERVICES[0]], registered: real }).fetchImpl, now: SUNDAY });
    assert.deepEqual([half.outcome, half.fresh], ["success", []]);
    const writes = seen.filter((entry) => entry.kind === "write").length;
    for (const blind of [world({ down: [...NAME_SERVICES], registered: real }), world({ registered: ["satopharrma.com"] })]) {
      const check = await checkLookalikeDomains({ fetchImpl: blind.fetchImpl, now: SUNDAY });
      assert.equal(check.outcome, "fail");
      assert.match(check.detail, /could not find satopharma\.com itself/);
      assert.ok(blind.asked.filter((url) => !url.href.startsWith(REGISTRY)).length <= 2, "and it stops there");
      assert.equal(check.companyAddressEndsOn, "2027-08-26", "our own last day is still read");
    }
    // A handful of silent names is a normal week. A fifth of them is a week that was not looked at.
    const few = await checkLookalikeDomains({ fetchImpl: world({ registered: real, silent: (name) => name === "satopharm.com" }).fetchImpl, now: SUNDAY });
    assert.deepEqual([few.outcome, /1 not answered: satopharm\.com/.test(few.detail)], ["success", true]);
    const many = await checkLookalikeDomains({ dryRun: true, fetchImpl: world({ registered: real, silent: (name) => name !== COMPANY_DOMAIN && name.length > 15 }).fetchImpl, now: SUNDAY });
    assert.equal(many.outcome, "fail");
    assert.ok(writes > 0 && noticesOf(one).length === 0);
  });

  // A notice that could not go out leaves the address stored and untold, and goes out the next week, blind or not.
  const mute = database([]);
  const logins = mute.tables.app_auth_users!;
  mute.tables.app_auth_users = [];
  await withPostgrestStandIn(mute, async () => {
    const { fetchImpl } = world({ registered: [COMPANY_DOMAIN, "satopharma.net"] });
    await assert.rejects(checkLookalikeDomains({ fetchImpl, now: SUNDAY }), /nobody to tell/);
    assert.deepEqual([rowsOf(mute).length, rowsOf(mute)[0]!.told_at ?? null, noticesOf(mute).length], [1, null, 0]);
    mute.tables.app_auth_users = logins;
    assert.equal((await checkLookalikeDomains({ fetchImpl: world({ down: [...NAME_SERVICES], registered: [] }).fetchImpl, now: NEXT_SUNDAY })).told, 1);
  });
  assert.equal(noticesOf(mute).length, 1);
}

export async function runCompanyAddressTests() {
  const entry = (change: Partial<RegistryEntry> = {}): RegistryEntry => ({ endsOn: "2027-08-26", registeredOn: "2014-08-26", seller: "Tucows Domains Inc.", status: ["active"], ...change });
  const title = (today: string, change: Partial<RegistryEntry> = {}) => companyAddressNotice(entry(change), today)?.title ?? null;
  assert.deepEqual(await readRegistry(COMPANY_DOMAIN, world({ registered: [] }).fetchImpl), entry());

  assert.equal(title("2027-07-28"), null, "29 days before, the day a renewal has reached the registry: silent");
  assert.equal(title("2027-07-29"), `satopharma.com runs out in ${WARN_FROM_DAYS} days`);
  assert.deepEqual([title("2027-08-25"), title("2027-08-26"), title("2027-08-27")], ["satopharma.com runs out in 1 day", "satopharma.com runs out today", "satopharma.com has run out"]);
  // The registry adds a year by itself when the end day passes, so a name given up can still show a far-off day.
  for (const status of ["redemption period", "pending delete"]) assert.equal(title("2027-01-03", { status: ["active", status] }), "satopharma.com is being given up by the registry");
  for (const status of ["client hold", "server hold"]) assert.equal(title("2027-01-03", { status: [status] }), "satopharma.com has been switched off");
  assert.equal(title("2027-01-03", { status: ["client transfer prohibited"] }), null, "an ordinary lock is not a fault");
  const { message } = companyAddressNotice(entry(), "2027-08-01")!;
  assert.match(message, /gives 26 August 2027 as its last day\. .*The registry names Tucows Domains Inc\.$/);
  assert.doesNotMatch(companyAddressNotice(entry({ seller: null }), "2027-08-01")!.message, /names/);

  const august = new Date("2027-08-01T06:29:00Z");
  const near = database([]);
  const { fetchImpl } = world({ registered: [COMPANY_DOMAIN] });
  await withPostgrestStandIn(near, async (seen) => {
    assert.deepEqual([(await checkCompanyAddress({ fetchImpl, now: SUNDAY })).told, (await checkCompanyAddress({ dryRun: true, fetchImpl, now: august })).told], [0, 0]);
    assert.equal(seen.filter((request) => request.kind === "write").length, 0, "a normal week and a dry run tell nobody");

    const check = await checkLookalikeDomains({ fetchImpl, now: august });
    assert.deepEqual([check.companyAddressEndsOn, check.outcome], ["2027-08-26", "success"]);
    assert.match(check.detail, /satopharma\.com runs out in 25 days \(last day 2027-08-26\)/);
    await checkCompanyAddress({ fetchImpl, now: august });
    assert.equal(noticesOf(near).length, 1, "the same Sunday asked twice is one notice");
    await checkCompanyAddress({ fetchImpl, now: new Date("2027-08-08T06:29:00Z") });
    assert.ok(!seen.some((request) => request.table === "notification_outbox"), "never by email");
  });
  assert.deepEqual(noticesOf(near).map((row) => [row.employee_hr_id, row.event_type]), [["B-10", "company_address_ending"], ["B-10", "company_address_ending"]], "and again the next Sunday, to the Super Admin alone");
  assert.ok(!near.tables.notification_deliveries!.some((row) => row.channel === "email"));

  // A registry that does not answer is asked twice, then the week is red: it is never read as "nothing to do".
  const silent = world({ ourEnd: null, registered: [COMPANY_DOMAIN] });
  await withPostgrestStandIn(database([]), async () => {
    const check = await checkLookalikeDomains({ fetchImpl: silent.fetchImpl, now: SUNDAY });
    assert.deepEqual([check.companyAddressEndsOn, check.outcome], [null, "fail"]);
    assert.match(check.detail, /The registry did not say when satopharma\.com runs out\./);
  });
  assert.equal(silent.asked.filter((url) => url.href.startsWith(REGISTRY)).length, 2);
}

export async function runLookalikeWiringTests() {
  await withPostgrestStandIn(
    database([]),
    async (seen) => {
      const denied = await lookalikeCron(new Request("https://phoenix.test/api/cron/lookalike-domains"));
      assert.equal(denied.status, 401);
      assert.equal(seen.length, 0, "a call without the secret reads nothing");
    },
    { env: { CRON_SECRET: "a-secret-for-this-test-only-0123456789" } },
  );
  const [minute, hour, , , weekday] = String(findJobSchedule("phoenix-lookalike-domains")?.schedule).split(" ").map(Number);
  const { path, schedule } = JOBS["lookalike-domains"];
  assert.deepEqual([path, schedule.hours, schedule.minutes, schedule.wdays], ["/api/cron/lookalike-domains", [hour], [minute], [weekday]]);
  assert.equal(findAccessRegistryEntry("/api/cron/lookalike-domains", "GET")?.authMode, "cron-secret");
  assert.deepEqual(INTEGRATIONS.find((integration) => integration.id === "lookalike-domains")?.health, { kind: "heartbeat", slugs: ["phoenix-lookalike-domains"] });
}
