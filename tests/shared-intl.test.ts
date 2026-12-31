import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

import { formatterKey, SHARED_FORMATTERS_MAX, shareIntlFormatters } from "../src/lib/platform/shared-intl.ts";
import { stripComments } from "./support/comment-strip.ts";

// 🔴 A DATE FORMATTER BUILT ON EVERY CALL FROZE THE SITE (31 Dec 2026). One costs ~320 microseconds to build and ~9 to
// use; Expense Approvals built one for every trip against every other (6.6 s in one block) and the nightly ranks one
// for every customer (6.9 s). Since then the server keeps one per format. Pinned here, in a realm of its own so the
// rest of the suite keeps the engine's own Intl:
//   (1) every shape Phoenix writes answers exactly what a formatter built fresh answers;
//   (2) the same format is the same formatter, and what is not certain goes to the engine untouched;
//   (3) the server installs it at boot, before anything formats, and never in a browser.

type Realm = { Date: DateConstructor; Intl: typeof Intl; Number: NumberConstructor; String: StringConstructor };

/** Two fresh realms: one with the shared formatters, one with the engine's own. */
function realms(): { shared: Realm; engine: Realm } {
  const make = () => vm.runInContext("({ Date, Intl, Number, String })", vm.createContext({})) as Realm;
  const shared = make();
  assert.equal(shareIntlFormatters(shared as never), true, "the first call installs them");
  assert.equal(shareIntlFormatters(shared as never), false, "a second call changes nothing");
  return { engine: make(), shared };
}

const INSTANTS = ["2026-01-01T00:00:00Z", "2026-07-31T21:30:00Z", "2026-10-29T22:15:09.120Z", "2026-12-31T23:59:59Z"];
const DATE_SHAPES: Array<[string | undefined, Intl.DateTimeFormatOptions | undefined]> = [
  ["en-CA", { day: "2-digit", month: "2-digit", timeZone: "Africa/Cairo", year: "numeric" }],
  ["en-CA", { timeZone: "Africa/Cairo" }],
  ["en-GB", { day: "numeric", month: "long", timeZone: "UTC", year: "numeric" }],
  ["en-GB", { day: "2-digit", hour: "2-digit", hour12: false, minute: "2-digit", month: "short", timeZone: "Africa/Cairo" }],
  ["en-US", { hour: "2-digit", hour12: true, minute: "2-digit", timeZone: "Africa/Cairo" }],
  ["en-US", { timeZone: "UTC", weekday: "long" }],
  ["ar-EG", { dateStyle: "full", timeZone: "Africa/Cairo" }],
  ["en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }],
  ["en-GB", undefined],
  [undefined, { month: "short", timeZone: "UTC" }],
];
const NUMBER_SHAPES: Array<[string | undefined, Intl.NumberFormatOptions | undefined]> = [
  ["en-US", undefined],
  ["en-US", { maximumFractionDigits: 2 }],
  ["en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 }],
  ["en-GB", { style: "percent" }],
  ["en-EG", { currency: "EGP", style: "currency" }],
  ["ar-EG", { maximumFractionDigits: 0 }],
];

function theSameAnswers() {
  const { engine, shared } = realms();
  for (const at of INSTANTS) {
    for (const [locale, options] of DATE_SHAPES) {
      const what = `${at} ${locale} ${JSON.stringify(options)}`;
      const [own, theirs] = [new shared.Date(at), new engine.Date(at)];
      // Asked twice: the second answer comes from the kept formatter.
      for (const round of ["first", "kept"]) {
        assert.equal(new shared.Intl.DateTimeFormat(locale, options).format(own), new engine.Intl.DateTimeFormat(locale, options).format(theirs), `${round} ${what}`);
        assert.deepEqual(JSON.stringify(shared.Intl.DateTimeFormat(locale, options).formatToParts(own)), JSON.stringify(engine.Intl.DateTimeFormat(locale, options).formatToParts(theirs)), `${round} parts ${what}`);
        for (const method of ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"] as const) {
          const answer = (realm: Realm, date: Date) => {
            try {
              return date[method](locale, options);
            } catch (error) {
              return `throws ${(error as Error).name}`;
            }
          };
          assert.equal(answer(shared, own), answer(engine, theirs), `${round} ${method} ${what}`);
        }
      }
    }
  }
  for (const value of [0, -0, 1234.5, -98765.4321, 1e21, NaN, Infinity]) {
    for (const [locale, options] of NUMBER_SHAPES) {
      for (const round of ["first", "kept"]) {
        assert.equal(new shared.Intl.NumberFormat(locale, options).format(value), new engine.Intl.NumberFormat(locale, options).format(value), `${round} ${value} ${locale}`);
        const [own, theirs] = [new shared.Number(value), new engine.Number(value)];
        assert.equal(own.toLocaleString(locale, options), theirs.toLocaleString(locale, options), `${round} toLocaleString ${value} ${locale} ${JSON.stringify(options)}`);
      }
    }
  }
  const never = new shared.Date("not a date");
  assert.equal(never.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }), "Invalid Date", "a date that is none still says so, and never throws");
  assert.throws(() => new shared.Intl.DateTimeFormat("en-GB", { timeZone: "Nowhere/Here" }), "a zone that does not exist is refused, every time");
  assert.throws(() => new shared.Intl.DateTimeFormat("en-GB", { timeZone: "Nowhere/Here" }));
}

function theSameOrder() {
  const { engine, shared } = realms();
  const names = ["Rep 10", "rep 9", "Rep 9", "صيدلية النور", "صيدليه النور", "إبراهيم", "ابراهيم", "Élan", "elan", "", "10", "9", "a-b", "ab"];
  const rules: Array<[string | string[] | undefined, Intl.CollatorOptions | undefined]> = [
    [undefined, undefined],
    ["ar", undefined],
    ["en", { numeric: true }],
    [undefined, { sensitivity: "base" }],
    ["en-GB", { ignorePunctuation: true, numeric: true, sensitivity: "accent" }],
    [["ar", "en"], { sensitivity: "variant" }],
  ];
  const order = (realm: Realm, left: string, right: string, rule: (typeof rules)[number]) => realm.String.prototype.localeCompare.call(left, right, ...rule);
  for (const rule of rules) {
    for (const left of names) for (const right of names) assert.equal(order(shared, left, right, rule), order(engine, left, right, rule), `"${left}" against "${right}" by ${JSON.stringify(rule)}`);
  }
  assert.throws(() => order(shared, "a", "b", ["en", { sensitivity: "nonsense" as never }]), "a rule that does not exist is refused");
  assert.equal(new shared.Intl.Collator("en", { numeric: true }), new shared.Intl.Collator("en", { numeric: true }), "one rule is one sorter");

  // The point of it: a sort by a rule builds one sorter, not one a pair.
  let built = 0;
  const realm = vm.runInContext("({ Date, Intl, Number, String })", vm.createContext({})) as Realm;
  const Native = realm.Intl.Collator;
  realm.Intl.Collator = new Proxy(Native, { construct: (target, args) => ((built += 1), new target(...(args as [string]))) });
  shareIntlFormatters(realm as never);
  for (let pair = 0; pair < 500; pair += 1) order(realm, `Rep ${pair}`, `Rep ${500 - pair}`, ["en", { numeric: true }]);
  assert.equal(built, 1);
}

function oneFormatterAFormat() {
  const { shared } = realms();
  const { DateTimeFormat, NumberFormat } = shared.Intl;
  const cairo = new DateTimeFormat("en-CA", { day: "2-digit", timeZone: "Africa/Cairo" });
  assert.equal(new DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", day: "2-digit" }), cairo, "one format is one formatter, however its options are written");
  assert.notEqual(new DateTimeFormat("en-CA", { day: "2-digit", timeZone: "UTC" }), cairo, "another zone is another formatter");
  assert.notEqual(new DateTimeFormat("en-GB", { day: "2-digit", timeZone: "Africa/Cairo" }), cairo, "another language too");
  assert.equal(new NumberFormat("en-US", { maximumFractionDigits: 1 }), new NumberFormat("en-US", { maximumFractionDigits: 1 }));
  assert.ok(cairo instanceof DateTimeFormat, "it is still a DateTimeFormat");
  assert.deepEqual(JSON.stringify(DateTimeFormat.supportedLocalesOf(["en-GB"])), '["en-GB"]', "with its own statics");
  class Own extends DateTimeFormat {}
  assert.ok(new Own("en-GB") instanceof Own, "a subclass builds its own");

  // Not certain: the engine answers, and nothing is kept.
  assert.equal(formatterKey("en-GB", new Map()), null);
  assert.equal(formatterKey("en-GB", Object.create({ timeZone: "UTC" })), null, "an inherited option would be missed by the key");
  assert.equal(formatterKey("en-GB", { timeZone: { toString: () => "UTC" } }), null);
  assert.equal(formatterKey({} as string, undefined), null);
  assert.equal(formatterKey("en-GB", { day: undefined, month: "long" }), formatterKey("en-GB", { month: "long" }), "an option left undefined is an option not given");
  assert.notEqual(formatterKey("en-GB", { hour12: true }), formatterKey("en-GB", { hour12: "true" } as never), "true and \"true\" are not one option");
  assert.notEqual(formatterKey(["en-GB", "ar"], undefined), formatterKey("en-GB", undefined));

  // A caller that never repeats a format cannot fill the memory.
  let made = 0;
  const Native = shared.Intl.NumberFormat;
  for (let index = 0; index <= SHARED_FORMATTERS_MAX; index += 1) made += new Native("en-US", { minimumIntegerDigits: 1 + (index % 21), maximumFractionDigits: index % 50 }) ? 1 : 0;
  assert.equal(made, SHARED_FORMATTERS_MAX + 1);
}

function installedAtBoot() {
  const read = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n"));
  const boot = read("instrumentation.ts");
  const at = boot.indexOf("shareIntlFormatters()");
  assert.ok(at > 0, "the server installs the shared formatters");
  assert.ok(boot.indexOf('process.env.NEXT_RUNTIME === "nodejs"') < at, "in Node only");
  for (const later of ["installTestDryRunFetchFence()", "pinKeepAliveDispatcher()"]) assert.ok(at < boot.indexOf(later), `before ${later}, so before any page or job formats anything`);
  // The two that froze the site keep their own formatter as well, so a script or a test is spared too.
  assert.match(read("src/lib/outstation/departure-evidence.ts"), /const parts = CAIRO_DATE\.format\(date\);/);
  assert.match(read("src/lib/rep-ranks/server/compute.ts"), /return CAIRO_DAY\.format\(at\);/);
}

export async function runSharedIntlTests() {
  theSameAnswers();
  theSameOrder();
  oneFormatterAFormat();
  installedAtBoot();
}
