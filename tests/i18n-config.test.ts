import assert from "node:assert/strict";
import {
  defaultIntlLocale,
  localeDirection,
  resolveLocale,
} from "../src/lib/i18n/config.ts";
import {
  formatCurrencyValue,
  formatDateValue,
  formatDateTimeValue,
  formatNumberValue,
} from "../src/lib/i18n/format.ts";
import { toDateOnlyString } from "../src/lib/date-only.ts";
import { utcWeekdayDay } from "../src/lib/format/weekday-day.ts";

export function runI18nConfigTests() {
  assert.equal(resolveLocale("ar"), "ar");
  assert.equal(resolveLocale("ar-EG"), "ar");

  assert.equal(resolveLocale("fr"), "en");
  assert.equal(resolveLocale(null), "en");

  assert.equal(localeDirection("ar"), "rtl");
  assert.equal(localeDirection("en"), "ltr");

  assert.equal(defaultIntlLocale("ar"), "ar-EG");
  assert.equal(defaultIntlLocale("en"), "en-EG");

  assert.match(formatCurrencyValue(1250), /EGP|ج\.م|E£/);
  assert.equal(formatNumberValue(1234), "1,234");
  assert.equal(formatDateValue("2026-05-09T00:00:00Z"), "09 May 2026");
  assert.equal(formatDateValue("2025-09-01"), "01 Sept 2025");
  assert.equal(formatDateValue("2025-09-01T00:00:00.000Z"), "01 Sept 2025");
  assert.equal(toDateOnlyString(new Date(2025, 8, 1)), "2025-09-01");
  assert.equal(formatDateValue(null), "-");
  assert.equal(formatDateTimeValue("not-a-date"), "not-a-date");
  assert.equal(utcWeekdayDay("2026-12-24", "short"), "Thu 24 Dec", "no comma, on any engine: older ones print one and newer ones do not");
  assert.equal(utcWeekdayDay("2026-12-24"), "Thursday 24 December");
  assert.equal(utcWeekdayDay("2026-09-05", "short"), "Sat 05 Sept");
  assert.equal(utcWeekdayDay(null), "—");
  assert.equal(formatDateValue("2026-12-01", null, { day: undefined, month: "long", year: "numeric" }), "December 2026", "a whole month keeps its full name");
  assert.equal(formatDateTimeValue("2026-12-24T12:05:00Z"), "24 Dec 2026, 02:05 PM", "the day comes first, and the time is Cairo's");
}
