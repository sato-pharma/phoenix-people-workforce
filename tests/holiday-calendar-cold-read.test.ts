import assert from "node:assert/strict";

import { configuredHolidayCalendarId, getEgyptianNationalHolidays } from "../src/lib/vacation/national-holidays.ts";

// THE COLD-READ 404s (30 Nov 2026, "fix the Google holiday calendar that fails on cold reads").
// `.env.local` held GOOGLE_HOLIDAY_CALENDAR_ID_EG=en.eg#holiday@group.v.calendar.google.com
// unquoted, every env-file reader cut it at the `#`, and the app asked Google for a calendar called
// `en.eg`. Google answered 404 on the feed and 404 on the Calendar API, on every month that missed
// the cache, before the built-in id answered: about a second per cold month, and the API once per
// month. The cut id is now put back, a 404 is remembered for ten minutes, and the dead
// `en.egyptian` candidate is gone.
//
// YEAR 2092 IS RESERVED BY THIS FILE, AND SO ARE DECEMBER 2091 AND JANUARY 2093. The per-month
// holiday cache is keyed by year-month alone and shared by the whole suite, so every month here is
// asked exactly once (2096 belongs to the substitute day-off test, 2098 to the feed-sharing test,
// 2099 to the observance filter).

const FULL_ID = "en.eg#holiday@group.v.calendar.google.com";

function holidayIcs(date: string, name: string) {
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    `DTSTART;VALUE=DATE:${date}`,
    `UID:${date}@test`,
    `SUMMARY:${name}`,
    "DESCRIPTION:Public holiday",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

const FEED = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  ...["20920505", "20920610", "20920715", "20920820", "20920925", "20921006", "20921120"].flatMap((date) =>
    holidayIcs(date, `Holiday ${date}`).split("\r\n").slice(2, -1),
  ),
  "END:VCALENDAR",
].join("\r\n");

/** `ics:<calendar id>` or `api:<calendar id>` for a Google URL; null for anything else. */
function googleAsk(input: string | URL | Request): string | null {
  const url = String(input instanceof Request ? input.url : input);
  const ics = /\/calendar\/ical\/([^/]+)\/public\/basic\.ics/.exec(url);
  if (ics) return `ics:${decodeURIComponent(ics[1])}`;
  const api = /\/calendar\/v3\/calendars\/([^/]+)\/events/.exec(url);
  if (api) return `api:${decodeURIComponent(api[1])}`;
  return null;
}

/** A fetch that answers each calendar from `answers` (by `ics:`/`api:` key) and counts every ask. */
function countingFetch(answers: Record<string, number>) {
  const asks = new Map<string, number>();
  const fetchImpl = (async (input: string | URL | Request) => {
    const ask = googleAsk(input);
    if (!ask) throw new TypeError("not a Google calendar URL");
    asks.set(ask, (asks.get(ask) ?? 0) + 1);
    const status = answers[ask] ?? 404;
    if (status !== 200) return new Response("not found", { status });
    return ask.startsWith("ics:")
      ? new Response(FEED, { status: 200 })
      : new Response(JSON.stringify({ items: [] }), { status: 200 });
  }) as typeof fetch;
  const count = (ask: string) => asks.get(ask) ?? 0;
  const total = () => [...asks.values()].reduce((sum, value) => sum + value, 0);
  return { count, fetchImpl, total };
}

export async function runHolidayCalendarColdReadTests() {
  // 1. The pure half: what reaches the app from `.env.local` is put back together.
  assert.equal(configuredHolidayCalendarId("en.eg"), FULL_ID, "the id an unquoted `#` cut is put back");
  assert.equal(configuredHolidayCalendarId(" en.eg#holiday "), FULL_ID, "a cut after `#holiday` is put back too");
  assert.equal(configuredHolidayCalendarId(FULL_ID), FULL_ID, "a whole id is left alone");
  assert.equal(configuredHolidayCalendarId(`"${FULL_ID}"`), FULL_ID, "quotes that survived a loader are dropped");
  assert.equal(
    configuredHolidayCalendarId("abc123@group.calendar.google.com"),
    "abc123@group.calendar.google.com",
    "a company's own calendar id is left alone",
  );
  assert.equal(configuredHolidayCalendarId(""), null);
  assert.equal(configuredHolidayCalendarId(undefined), null);
  assert.equal(configuredHolidayCalendarId("not a calendar"), null, "a value that is no calendar is skipped");

  const savedFetch = globalThis.fetch;
  const savedId = process.env.GOOGLE_HOLIDAY_CALENDAR_ID_EG;
  const savedKey = process.env.GOOGLE_CALENDAR_API_KEY;
  try {
    process.env.GOOGLE_CALENDAR_API_KEY = "test-key";

    // 2. The incident: `.env.local` hands the app `en.eg`. A cold month asks the whole id's feed
    // once and nothing else: no 404 from `en.eg`, and no Calendar API call at all.
    process.env.GOOGLE_HOLIDAY_CALENDAR_ID_EG = "en.eg";
    const cut = countingFetch({ [`ics:${FULL_ID}`]: 200 });
    globalThis.fetch = cut.fetchImpl;
    const may = await getEgyptianNationalHolidays({ month: 5, year: 2092 });
    assert.equal(cut.count("ics:en.eg"), 0, "the cut id `en.eg` is never asked for");
    assert.equal(cut.count("api:en.eg"), 0, "nor asked of the Calendar API");
    assert.equal(cut.count(`ics:${FULL_ID}`), 1, "the whole id's feed is downloaded once");
    assert.equal(cut.total(), 1, "and that one download is the only request a cold month sends");
    assert.equal(may.calendarReachable, true);
    assert.equal(may.calendarId, FULL_ID);
    assert.ok(may.holidays.some((holiday) => holiday.startDate === "2092-05-05"), "May reads its own holiday");

    // 3. A calendar Google says is not there is asked once, then skipped for ten minutes.
    const missingId = "missing-calendar@group.calendar.google.com";
    process.env.GOOGLE_HOLIDAY_CALENDAR_ID_EG = missingId;
    const missing = countingFetch({ [`ics:${FULL_ID}`]: 200 });
    globalThis.fetch = missing.fetchImpl;
    const june = await getEgyptianNationalHolidays({ month: 6, year: 2092 });
    assert.equal(missing.count(`ics:${missingId}`), 1, "the configured calendar's feed is tried for June");
    assert.equal(missing.count(`api:${missingId}`), 1, "and its Calendar API");
    assert.equal(june.calendarReachable, true, "June still reads Google's own calendar");
    assert.equal(june.calendarId, FULL_ID);
    const july = await getEgyptianNationalHolidays({ month: 7, year: 2092 });
    assert.equal(missing.count(`ics:${missingId}`), 1, "July never asks a feed that answered 404 again");
    assert.equal(missing.count(`api:${missingId}`), 1, "nor its Calendar API, which answered 404 for June");
    assert.equal(missing.count(`ics:${FULL_ID}`), 1, "and reads the kept feed of the calendar that answered");
    assert.ok(july.holidays.some((holiday) => holiday.startDate === "2092-07-15"), "July reads its own holiday");

    // 4. A failure that can pass in seconds is asked again, exactly as before.
    const flakyId = "flaky-calendar@group.calendar.google.com";
    process.env.GOOGLE_HOLIDAY_CALENDAR_ID_EG = flakyId;
    const flaky = countingFetch({ [`api:${flakyId}`]: 503, [`ics:${FULL_ID}`]: 200, [`ics:${flakyId}`]: 503 });
    globalThis.fetch = flaky.fetchImpl;
    await getEgyptianNationalHolidays({ month: 8, year: 2092 });
    await getEgyptianNationalHolidays({ month: 9, year: 2092 });
    assert.equal(flaky.count(`ics:${flakyId}`), 2, "a feed that answered 503 is asked again the next month");
    assert.equal(flaky.count(`api:${flakyId}`), 2, "and so is a Calendar API that answered 503");

    // 5. Nothing answers: the first month asks each calendar's feed and API once, and only the
    // configured and the built-in calendar are asked (the dead `en.egyptian` candidate is gone).
    // The next month sends nothing, and still says why it fell back.
    process.env.GOOGLE_HOLIDAY_CALENDAR_ID_EG = missingId;
    const outage = countingFetch({});
    globalThis.fetch = outage.fetchImpl;
    const october = await getEgyptianNationalHolidays({ month: 10, year: 2092 });
    assert.equal(outage.total(), 4, "two calendars, a feed and an API each: four requests");
    assert.equal(october.calendarReachable, false);
    const november = await getEgyptianNationalHolidays({ month: 11, year: 2092 });
    assert.equal(outage.total(), 4, "a month inside the ten minutes asks no calendar that answered 404");
    assert.equal(november.calendarReachable, false, "and still reports the calendar unreachable");
    assert.match(november.message ?? "", /Last status: 404\./, "with the status Google last gave");
    const asked = outage.total();
    await getEgyptianNationalHolidays({ month: 11, year: 2092 });
    assert.equal(outage.total(), asked, "and the month's own answer is kept for the reader that got it");

    // 6. A month another `fetch` could not read is read afresh (25 Dec 2026): one test's unreachable calendar, kept ten
    // minutes, refused the leave request of a later test in the same group.
    process.env.GOOGLE_HOLIDAY_CALENDAR_ID_EG = "";
    const back = countingFetch({ [`ics:${FULL_ID}`]: 200 });
    globalThis.fetch = back.fetchImpl;
    assert.equal((await getEgyptianNationalHolidays({ month: 11, year: 2092 })).calendarReachable, true, "a new reader is never handed the last one's outage");
  } finally {
    globalThis.fetch = savedFetch;
    if (savedId === undefined) delete process.env.GOOGLE_HOLIDAY_CALENDAR_ID_EG;
    else process.env.GOOGLE_HOLIDAY_CALENDAR_ID_EG = savedId;
    if (savedKey === undefined) delete process.env.GOOGLE_CALENDAR_API_KEY;
    else process.env.GOOGLE_CALENDAR_API_KEY = savedKey;
  }
}
