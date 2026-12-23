import assert from "node:assert/strict";

import { GET as fuelPriceCron } from "../app/api/cron/fuel-price-watch/route.ts";
import { JOBS } from "../scripts/cronjob-sync.mjs";
import { INTEGRATIONS } from "../src/lib/integrations/registry.ts";
import { findJobSchedule } from "../src/lib/observability/job-schedule.ts";
import {
  agreedPrice,
  FUEL_PRICE_PAGES,
  fuelPriceNotice,
  fuelRateLines,
  monthlyDifferenceText,
  petrol92On,
  readBanklivePage,
  readMasrawyPage,
  type FuelDecision,
  type PetrolPrices,
} from "../src/lib/outstation/fuel-price.ts";
import { checkFuelPrice, loadFuelPriceView } from "../src/lib/outstation/fuel-price-watch.ts";
import { getOutstationPolicies } from "../src/lib/outstation/service.ts";
import type { OutstationPolicyRule } from "../src/lib/outstation/types.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";
import { withPostgrestStandIn, type Row, type StandIn } from "./support/postgrest-stand-in.ts";

// Every page here is made up, in the shape the two real pages had on 23 Dec 2026. No request leaves the machine.

const NOW = new Date("2026-12-23T07:13:00Z");
const TODAY = "2026-12-23";
const at = (p92: number, p95: number, p80: number): PetrolPrices => ({ "80": p80, "92": p92, "95": p95 });
const MARCH: FuelDecision = { effectiveOn: "2026-03-10", prices: at(22.25, 24, 20.75) };
const DECEMBER: FuelDecision = { effectiveOn: "2026-12-10", prices: at(24.5, 26.5, 22.75) };

const ORDER = ["بنزين 95", "بنزين 92", "بنزين 80"];
function masrawyPage(decisions: FuelDecision[], headings = ORDER): string {
  const cell = ({ prices }: FuelDecision, heading: string) => `<td>${prices[heading.slice(-2) as keyof PetrolPrices] ?? "—"}</td>`;
  return `<table class="other"><tr><td>1</td></tr></table>
<table class="fpTbl"><thead><tr><th>تاريخ القرار</th>${headings.map((name) => `<th>${name}</th>`).join("")}<th>السولار</th></tr></thead><tbody>
${decisions.map((decision) => `<tr class=""><td><time datetime="${decision.effectiveOn}">يوم</time><em> (الحالي)</em></td>\n${headings.map((name) => cell(decision, name)).join("")}<td>22.50</td></tr>`).join("\n")}
</tbody></table>`;
}

function banklivePage(prices: PetrolPrices, grades: (keyof PetrolPrices)[] = ["80", "92", "95"]): string {
  const menu = grades.map((grade) => `<a href="https://banklive.net/en/petroleum-price/gasoline-${grade}">Gasoline ${grade}</a>`).join("");
  const rows = grades.map(
    (grade) => `<tr><td><a href="https://banklive.net/en/petroleum-price/gasoline-${grade}" class="x">Gasoline ${grade}</a></td>
<td class="petrol-rate-new fs-4">\n  ${prices[grade].toFixed(2)}\n</td><td class="petrol-rate-old">${(prices[grade] - 2).toFixed(2)}</td></tr>`,
  );
  return `<nav>${menu}</nav><table>${rows.join("")}</table>`;
}

export function runFuelPricePagesTests() {
  // The newest decision in force is read by its headings, not by its place in the row.
  assert.deepEqual(readMasrawyPage(masrawyPage([DECEMBER, MARCH]), TODAY), DECEMBER);
  assert.deepEqual(readMasrawyPage(masrawyPage([MARCH, DECEMBER], ["بنزين 80", "بنزين 95", "بنزين 92"]), TODAY), DECEMBER);
  const january = { effectiveOn: "2027-01-01", prices: at(30, 32, 28) };
  assert.deepEqual(readMasrawyPage(masrawyPage([january, DECEMBER]), TODAY), DECEMBER, "a price announced for a later day is not today's price");
  assert.equal(readMasrawyPage(masrawyPage([DECEMBER], ["بنزين 95", "بنزين 92"]), TODAY), null, "a grade that is missing is no price at all");
  assert.equal(readMasrawyPage(masrawyPage([{ ...DECEMBER, prices: { ...DECEMBER.prices, "92": Number.NaN } }]), TODAY), null);
  assert.equal(readMasrawyPage("<html>Just a moment</html>", TODAY), null);

  assert.deepEqual(readBanklivePage(banklivePage(DECEMBER.prices)), DECEMBER.prices, "today's price, never the old one beside it or the menu");
  assert.equal(readBanklivePage(banklivePage(DECEMBER.prices, ["80", "92"])), null);

  const both = (banklive: PetrolPrices) => agreedPrice({ banklive: banklivePage(banklive), masrawy: masrawyPage([DECEMBER, MARCH]) }, TODAY);
  assert.deepEqual(both(DECEMBER.prices), { decision: DECEMBER });
  const split = both({ ...DECEMBER.prices, "80": 20.75 });
  assert.match("reason" in split ? split.reason : "", /disagree.*80 at 22\.75.*80 at 20\.75/, "one grade apart is enough to refuse the price");
}

const ruleRow = (role_name: string, change: Row = {}): Row => ({
  active: true,
  created_at: "2026-05-09T10:00:00Z",
  fuel_rate_per_km: 1.8,
  fuel_rate_set_at: "2026-05-09T10:00:00Z",
  id: role_name.length,
  role_name,
  updated_at: "2026-05-09T10:00:00Z",
  ...change,
});

const trip = (employee_role: string, fuel_amount: number, trip_start_date: string, status = "approved_by_admin"): Row => ({ employee_role, fuel_amount, status, trip_start_date });

const stored = (decision: FuelDecision, change: Row = {}): Row => ({
  confirmed_at: "2026-12-22T07:13:00Z",
  effective_on: decision.effectiveOn,
  petrol_80: decision.prices["80"],
  petrol_92: decision.prices["92"],
  petrol_95: decision.prices["95"],
  told_at: "2026-05-01T07:00:00Z",
  ...change,
});

function database(prices: Row[], change: Partial<StandIn> = {}): StandIn {
  return {
    ...change,
    tables: {
      app_auth_users: [
        { auth_email: "admin@example.com", hr_id: "B-10", is_active: true, role: "Super Admin" },
        { auth_email: "hr@example.com", hr_id: "HR-1", is_active: true, role: "HR Operations" },
      ],
      fuel_price_decisions: prices,
      notification_deliveries: [],
      notification_events: [],
      outstation_expense_requests: [
        trip("District Manager", 3_000, "2026-09-10T08:00:00Z"),
        trip("Product Manager", 3_000, "2026-10-10T08:00:00Z"),
        trip("Medical Rep", 3_000, "2026-08-31T22:00:00Z"), // 1 September, 01:00 in Cairo
        // None of these four is a paid trip of September, October or November.
        trip("Medical Rep", 90_000, "2026-08-31T20:00:00Z"),
        trip("Medical Rep", 90_000, "2026-11-30T23:00:00Z"),
        trip("Medical Rep", 90_000, "2026-12-15T08:00:00Z"),
        trip("Medical Rep", 90_000, "2026-10-10T08:00:00Z", "rejected_by_admin"),
      ],
      outstation_policy_rules: [ruleRow("District Manager"), ruleRow("Medical Rep"), ruleRow("National Sales Manager")],
      ...change.tables,
    },
  };
}

function pages(decisions: FuelDecision[], banklive = decisions[0]!.prices) {
  const asked: { headers: Headers; url: string }[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    asked.push({ headers: new Headers(init?.headers), url });
    return new Response(url === FUEL_PRICE_PAGES.masrawy ? masrawyPage(decisions) : banklivePage(banklive));
  }) as unknown as typeof fetch;
  return { asked, fetchImpl };
}

export function runFuelRateSumsTests() {
  const rule = (roleName: string, change: Partial<OutstationPolicyRule> = {}) =>
    ({ active: true, fuelRatePerKm: 1.8, fuelRateSetAt: "2026-05-09T10:00:00Z", roleName, ...change }) as OutstationPolicyRule;
  const lines = (policies: OutstationPolicyRule[], fuel: [string, number][] = []) =>
    fuelRateLines({ decisions: [DECEMBER, MARCH], monthlyFuelByRole: new Map(fuel), petrolNow: 24.5, policies });

  assert.equal(petrol92On([DECEMBER, MARCH], "2026-12-09"), 22.25, "the day before a change is still the old price");
  assert.equal(petrol92On([MARCH, DECEMBER], "2026-12-10"), 24.5);
  assert.equal(petrol92On([MARCH], "2026-03-09"), null);

  const three = [rule("District Manager"), rule("National Sales Manager"), rule("Medical Rep")];
  const [line, ...rest] = lines(three, [["District Manager", 4_000], ["Product Manager", 5_000], ["Medical Rep", 1_000]]);
  assert.equal(rest.length, 0, "rules on one rate set on one day read as one line");
  assert.deepEqual(line!.roles, ["District Manager", "National Sales Manager", "Everyone else"]);
  assert.deepEqual([line!.matchingRate, line!.petrolWhenSet, line!.setOn], [1.98, 22.25, "2026-05-09"]);
  assert.equal(Math.round(line!.monthlyDifference!), 1_000, "ten per cent of all 10,000, a role with no rule of its own included");

  // Raising the rate for one role splits it off, and measures it from its own day.
  const raised = lines([rule("District Manager", { fuelRatePerKm: 1.98, fuelRateSetAt: "2026-12-23T08:00:00Z" }), rule("Medical Rep")]);
  assert.deepEqual(raised.map((one) => [one.roles.join(), one.matchingRate]), [["District Manager", 1.98], ["Everyone else", 1.98]]);
  assert.deepEqual(lines([rule("Medical Rep", { fuelRateSetAt: "2025-01-01T10:00:00Z" })])[0]!.matchingRate, null, "no price for that day is no suggestion");
  assert.equal(lines([rule("Medical Rep", { active: false })]).length, 0);

  assert.deepEqual([1_472, -1_472, 4].map(monthlyDifferenceText), ["about EGP 1,470 more a month", "about EGP 1,470 less a month", "no change in cost"]);

  const notice = fuelPriceNotice({ decision: DECEMBER, lines: [line!], previous: MARCH });
  assert.equal(notice.title, "Petrol 92 went up to EGP 24.50 a litre");
  assert.match(notice.message, /petrol 92 EGP 24\.50 \(was 22\.25\)/);
  assert.match(notice.message, /it would be EGP 1\.98, about EGP 1,000 more a month\./);
  assert.match(notice.message, /The rate has not changed\. You set it on Outstation Policy\.$/);
  assert.match(fuelPriceNotice({ decision: MARCH, lines: [], previous: DECEMBER }).title, /went down/);
}

export async function runFuelPriceWatchTests() {
  const prices = (standIn: StandIn) => standIn.tables.fuel_price_decisions!;
  const notices = (standIn: StandIn) => standIn.tables.notification_events!;

  // A new price: a dry run leaves everything alone, then the real one stores it and tells the Super Admin once.
  const fresh = database([stored(MARCH)]);
  await withPostgrestStandIn(fresh, async (seen) => {
    const { asked, fetchImpl } = pages([DECEMBER, MARCH]);
    const dry = await checkFuelPrice({ dryRun: true, fetchImpl, now: NOW });
    assert.deepEqual([dry.state, dry.outcome, dry.told], ["changed", "success", 0]);
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "a dry run writes nothing and tells nobody");
    assert.deepEqual(asked.map((call) => call.url).sort(), Object.values(FUEL_PRICE_PAGES).sort());
    assert.ok(asked.every((call) => call.headers.get("user-agent") === "petrol-price-reader/1.0"), "neither a browser's name, which Masrawy refuses, nor ours");

    const check = await checkFuelPrice({ fetchImpl, now: NOW });
    assert.deepEqual([check.state, check.outcome, check.told], ["changed", "success", 1]);
    const again = await checkFuelPrice({ fetchImpl, now: new Date("2026-12-24T07:13:00Z") });
    assert.deepEqual([again.state, again.told], ["same", 0]);
    assert.ok(!seen.some((entry) => entry.kind === "write" && entry.table === "outstation_policy_rules"), "the rate is his: Phoenix never writes it");
    assert.ok(!seen.some((entry) => entry.table === "notification_outbox"), "and never emails about it");
  });
  assert.equal(prices(fresh).length, 2);
  const [, december] = prices(fresh);
  assert.deepEqual([december!.effective_on, december!.petrol_92, december!.confirmed_at], ["2026-12-10", 24.5, "2026-12-24T07:13:00.000Z"]);
  assert.ok(december!.told_at);
  assert.deepEqual(notices(fresh).map((row) => [row.employee_hr_id, row.event_type, row.module]), [["B-10", "fuel_price_changed", "system"]], "one notice, to the Super Admin alone");
  assert.match(JSON.stringify(notices(fresh)[0]!.metadata), /it would be EGP 1\.98, about EGP 300 more a month/);
  const channels = fresh.tables.notification_deliveries!.map((row) => row.channel);
  assert.ok(channels.includes("in_app") && !channels.includes("email"), `in-app and never email: ${channels.join()}`);

  // Pages that disagree, or a page that is down, store nothing. The job fails only after three days without a price.
  const down = (async (url: string) => new Response("", { status: url === FUEL_PRICE_PAGES.banklive ? 503 : 200 })) as unknown as typeof fetch;
  for (const [fetchImpl, reason] of [[pages([DECEMBER, MARCH], MARCH.prices).fetchImpl, /disagree/], [down, /Banklive answered 503/]] as const) {
    const unsure = database([stored(MARCH)]);
    await withPostgrestStandIn(unsure, async (seen) => {
      const today = await checkFuelPrice({ fetchImpl, now: NOW });
      assert.deepEqual([today.state, today.outcome], ["unread", "success"], "one bad day is not a broken job");
      assert.match(today.detail, reason);
      assert.equal((await checkFuelPrice({ fetchImpl, now: new Date("2026-12-26T07:13:00Z") })).outcome, "fail", "over three days without a price is");
      assert.equal(seen.filter((entry) => entry.kind === "write").length, 0);
    });
  }

  // Both pages on new prices but the old date: the day of the change is not known yet, so nothing is stored.
  const undated = database([stored(MARCH)]);
  await withPostgrestStandIn(undated, async () => {
    const check = await checkFuelPrice({ fetchImpl: pages([{ ...DECEMBER, effectiveOn: MARCH.effectiveOn }]).fetchImpl, now: NOW });
    assert.equal(check.state, "unread");
  });
  assert.deepEqual(prices(undated), [stored(MARCH)]);

  // A notice that could not go out leaves the price stored and untold, and goes out the next morning.
  const mute = database([stored(MARCH)]);
  const logins = mute.tables.app_auth_users!;
  mute.tables.app_auth_users = [];
  await withPostgrestStandIn(mute, async () => {
    const { fetchImpl } = pages([DECEMBER, MARCH]);
    await assert.rejects(checkFuelPrice({ fetchImpl, now: NOW }), /nobody to tell/);
    assert.deepEqual([prices(mute).length, prices(mute)[1]!.told_at ?? null, notices(mute).length], [2, null, 0]);
    mute.tables.app_auth_users = logins;
    assert.equal((await checkFuelPrice({ fetchImpl: down, now: NOW })).told, 1, "even on a morning the pages cannot be read");
  });
  assert.equal(notices(mute).length, 1);
}

export async function runFuelPriceCardTests() {
  await withPostgrestStandIn(database([stored(MARCH), stored(DECEMBER)]), async () => {
    const policies = await getOutstationPolicies();
    const view = await loadFuelPriceView(policies, NOW);
    assert.deepEqual([view!.current.effectiveOn, view!.stale], ["2026-12-10", false]);
    assert.equal(Math.round(view!.lines[0]!.monthlyDifference!), 300, "ten per cent of the 3,000 a month really paid for the last three months");
    assert.equal((await loadFuelPriceView(policies, new Date("2026-12-26T07:13:00Z")))!.stale, true, "an old price says it is old");
  });
  await withPostgrestStandIn(database([]), async () => assert.equal(await loadFuelPriceView([], NOW), null));
}

export async function runFuelPriceWiringTests() {
  await withPostgrestStandIn(
    database([stored(MARCH)]),
    async (seen) => {
      const denied = await fuelPriceCron(new Request("https://phoenix.test/api/cron/fuel-price-watch"));
      assert.equal(denied.status, 401);
      assert.equal(seen.length, 0, "a call without the secret reads nothing");
    },
    { env: { CRON_SECRET: "a-secret-for-this-test-only-0123456789" } },
  );
  const [minute, hour] = String(findJobSchedule("phoenix-fuel-price-watch")?.schedule).split(" ").map(Number);
  const { path, schedule } = JOBS["fuel-price-watch"];
  assert.deepEqual([path, schedule.hours, schedule.minutes], ["/api/cron/fuel-price-watch", [hour], [minute]]);
  assert.equal(findAccessRegistryEntry("/api/cron/fuel-price-watch", "GET")?.authMode, "cron-secret");
  assert.deepEqual(INTEGRATIONS.find((integration) => integration.id === "petrol-prices")?.health, { kind: "heartbeat", slugs: ["phoenix-fuel-price-watch"] });
}
