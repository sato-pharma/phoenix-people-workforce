// One date or number formatter per distinct (locale, options), kept, instead of a new one on every call.
//
// 🔴 WHY (31 Dec 2026, "fix the 113 shorter freezes"). `new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", … })`
// costs about 320 microseconds; formatting with one already made costs about 9. Written inside a small helper it
// reads as free, and a helper is called once per row. Profiled on production's own rows that day:
//   - Expense Approvals (`cairoDateOnly`): one 6.6 s block. The two longest of 171 freezes were that page opening.
//   - Phoenix Ranks, nightly at 04:17 (`cairoDayOf`): one 6.9 s block, every night.
//   - Field Workforce Compliance and the managers' team calendar (`cairoMinutesOfDay`): one 7.2 s block for December.
// It had already cost the SFE Command Center 1.3 s on 13 Nov 2026 and was fixed there alone. 314 other places on the
// server still wrote it, so it is fixed here, once, for every one of them and the next one.
//
// WHAT IT DOES. At boot (instrumentation.ts) `Intl.DateTimeFormat` and `Intl.NumberFormat` start answering from a
// keyed store, and `toLocaleString` and its two date siblings go through it when they carry options. So does
// `localeCompare`: with options it builds a collator for every pair it compares, 20 microseconds against 1, and a sort
// of 10,000 names compares about 130,000 pairs. A formatter holds no state, so two callers sharing one cannot see each other. Every answer is the engine's own:
// tests/shared-intl.test.ts compares each shape with a formatter built fresh.
//
// Anything it is not certain about goes to the engine untouched: a subclass, an options object that is not plain,
// a value that is not a primitive, an invalid date, a call that relies on the defaults the engine fills in.
//
// Server only. A browser formats a screenful, not a table.

/** Far above the distinct formats Phoenix writes (about 150). Past it a formatter is built and not kept. */
export const SHARED_FORMATTERS_MAX = 1_000;

type Locales = Intl.LocalesArgument;
type Constructor = new (locales?: Locales, options?: object) => object;

const INSTALLED = Symbol.for("phoenix.shared-intl");
const DATE_FIELDS = ["weekday", "year", "month", "day"];
const TIME_FIELDS = ["dayPeriod", "hour", "minute", "second", "fractionalSecondDigits"];

/** The store's key for a call, or null when the call is not one that can be answered from it. */
export function formatterKey(locales: unknown, options: unknown): string | null {
  if (locales !== undefined && typeof locales !== "string" && !(Array.isArray(locales) && locales.every((locale) => typeof locale === "string"))) return null;
  if (options === undefined) return JSON.stringify([locales]);
  if (options === null || typeof options !== "object") return null;
  const prototype = Object.getPrototypeOf(options);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const given: unknown[] = [];
  for (const name of Object.keys(options).sort()) {
    const value = (options as Record<string, unknown>)[name];
    if (value === undefined) continue;
    if (typeof value !== "string" && typeof value !== "boolean" && !(typeof value === "number" && Number.isFinite(value))) return null;
    given.push(name, value);
  }
  return JSON.stringify([locales, given]);
}

function sharing<T extends Constructor>(Native: T): T {
  const kept = new Map<string, object>();
  const make = (args: unknown[]): object => {
    const key = args.length <= 2 ? formatterKey(args[0], args[1]) : null;
    const held = key === null ? undefined : kept.get(key);
    if (held) return held;
    const made = Reflect.construct(Native, args) as object;
    if (key !== null && kept.size < SHARED_FORMATTERS_MAX) kept.set(key, made);
    return made;
  };
  const shared: T = new Proxy(Native, {
    apply: (_target, _self, args: unknown[]) => make(args),
    construct: (target, args: unknown[], newTarget) => (newTarget === shared ? make(args) : (Reflect.construct(target, args, newTarget) as object)),
  });
  return shared;
}

/** Whether the options name a field themselves: without one the engine adds its own, and only it knows which. */
function names(options: unknown, fields: readonly string[]): boolean {
  if (options === null || typeof options !== "object") return false;
  const given = options as Record<string, unknown>;
  return given.dateStyle === undefined && given.timeStyle === undefined && fields.some((field) => given[field] !== undefined);
}

type Realm = { Date: DateConstructor; Intl: typeof Intl; Number: NumberConstructor; String: StringConstructor; [INSTALLED]?: boolean };

/** Installs the shared formatters in this process, once. Answers whether this call installed them. */
export function shareIntlFormatters(realm: Realm = globalThis as unknown as Realm): boolean {
  if (realm[INSTALLED]) return false;
  const DateFormat = sharing(realm.Intl.DateTimeFormat as unknown as Constructor) as unknown as typeof Intl.DateTimeFormat;
  const NumberFormat = sharing(realm.Intl.NumberFormat as unknown as Constructor) as unknown as typeof Intl.NumberFormat;
  const Collator = sharing(realm.Intl.Collator as unknown as Constructor) as unknown as typeof Intl.Collator;
  realm.Intl.DateTimeFormat = DateFormat;
  realm.Intl.NumberFormat = NumberFormat;
  realm.Intl.Collator = Collator;

  const dates = realm.Date.prototype;
  for (const [method, fields] of [
    ["toLocaleString", [...DATE_FIELDS, ...TIME_FIELDS]],
    ["toLocaleDateString", DATE_FIELDS],
    ["toLocaleTimeString", TIME_FIELDS],
  ] as const) {
    const native = dates[method] as (this: Date, locales?: Locales, options?: Intl.DateTimeFormatOptions) => string;
    dates[method] = function (this: Date, locales?: Locales, options?: Intl.DateTimeFormatOptions): string {
      if (!names(options, fields) || Number.isNaN(this.getTime())) return native.call(this, locales, options);
      return new DateFormat(locales, options).format(this);
    } as Date[typeof method];
  }

  const numbers = realm.Number.prototype;
  const nativeNumber = numbers.toLocaleString as (this: number, locales?: Locales, options?: Intl.NumberFormatOptions) => string;
  numbers.toLocaleString = function (this: number, locales?: Locales, options?: Intl.NumberFormatOptions): string {
    if (options === undefined) return nativeNumber.call(this, locales);
    return new NumberFormat(locales, options).format(Number(this));
  };

  const strings = realm.String.prototype;
  const nativeCompare = strings.localeCompare as (this: string, that: string, locales?: Locales, options?: Intl.CollatorOptions) => number;
  strings.localeCompare = function (this: string, that: string, locales?: Locales, options?: Intl.CollatorOptions): number {
    // Without options the engine already has its own quick way.
    if (options === undefined || typeof this !== "string" || typeof that !== "string") return nativeCompare.call(this, that, locales, options);
    return new Collator(locales, options).compare(this, that);
  };

  realm[INSTALLED] = true;
  return true;
}
