import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { checkinPlace, sharedPlaceKeys } from "../src/lib/crm/visit-workload.ts";
import { foldRepeatCheckins, routeTripDay, type RouteCheckinRow } from "../src/lib/outstation/route-checkins.ts";

// AN OUTSTATION TRIP'S ROUTE IS THE PLACES, NOT THE PHONE'S TAPS — AND A BORROWED ROUTE IS ONLY THE
// STOPS THAT WERE SHARED (owner, 2026-11-07). B-119's 6 Sep Alexandria claim listed 35 check-ins
// for 16 places: the rep's phone had saved five taps at one doctor inside four seconds. B-184's
// 20 Sep Damietta claim drew all 21 of her rep's check-ins across Talkha and Mansoura as B-184's route,
// though the rep had tagged her on two visits; B-184's own six visits in New Damietta had no GPS at all.

function source(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");
}

function checkin(at: string, extra: Partial<RouteCheckinRow> = {}): RouteCheckinRow {
  return { address: null, at, contact: "Dr. Hany Samir", contactCrmId: 106601, lat: 31.2001, lon: 29.9187, via: "Yehya Khalaf", ...extra };
}

export function runOutstationRouteCheckinsTests() {
  // 1. B-119's five taps at one doctor in four seconds are ONE stop, carrying the tap count.
  const taps = foldRepeatCheckins([
    checkin("2026-09-06T09:13:16"),
    checkin("2026-09-06T09:13:17"),
    checkin("2026-09-06T09:13:18"),
    checkin("2026-09-06T09:13:19"),
    checkin("2026-09-06T09:13:20"),
    checkin("2026-09-06T09:40:02", { contact: "El Shefa Pharmacy", contactCrmId: 220410 }),
  ]);
  assert.equal(taps.length, 2, "HEADLINE: five taps at one place inside four seconds are one stop on the route");
  assert.equal(taps[0].taps, 5, "and the stop says how many taps the phone saved");
  assert.equal(taps[0].at, "2026-09-06T09:13:16", "the stop keeps the time of the first tap");
  assert.equal(taps[1].taps, 1, "the next place is its own stop");

  // 2. The same place again outside the window is a second visit, never folded into the first.
  const revisit = foldRepeatCheckins([checkin("2026-09-06 09:13:16"), checkin("2026-09-06 09:16:00")]);
  assert.equal(revisit.length, 2, "a tap three minutes later at the same doctor is a separate check-in");
  // The window is measured from the group's FIRST tap, so a steady tapper cannot chain a stop forever.
  const chained = foldRepeatCheckins([
    checkin("2026-09-06T10:00:00"),
    checkin("2026-09-06T10:01:30"),
    checkin("2026-09-06T10:03:00"),
  ]);
  assert.deepEqual(chained.map((row) => row.taps), [2, 1], "the 120-second window counts from the stop's first tap");
  // Different reps at the same place are two people's check-ins, never one.
  const twoReps = foldRepeatCheckins([checkin("2026-09-06T10:00:00"), checkin("2026-09-06T10:00:05", { via: null })]);
  assert.equal(twoReps.length, 2, "a borrowed check-in and the person's own are never folded together");
  // With no contact, the place is the GPS to four decimals.
  const byGps = foldRepeatCheckins([
    checkin("2026-09-06T11:00:00", { contact: null, contactCrmId: null, lat: 31.20011, lon: 29.91871 }),
    checkin("2026-09-06T11:00:03", { contact: null, contactCrmId: null, lat: 31.20013, lon: 29.91874 }),
  ]);
  assert.equal(byGps.length, 1, "a contact-less tap at the same GPS point folds too");

  // 3. B-184's borrowed route: only the stops she was visited at are hers; the rest are counted apart.
  const sally = routeTripDay({
    checkins: [
      checkin("2026-09-20T11:09:00", { contact: "Dr. Mona Talkha", contactCrmId: 1, via: "Basma Raafat", withoutPerson: true }),
      checkin("2026-09-20T12:08:00", { contact: "Delta Distributors", contactCrmId: 2, via: "Basma Raafat", withoutPerson: false }),
      checkin("2026-09-20T12:53:00", { contact: "Nile Distributors", contactCrmId: 3, via: "Basma Raafat", withoutPerson: false }),
      checkin("2026-09-20T16:40:00", { contact: "Dr. Samy Mansoura", contactCrmId: 4, via: "Basma Raafat", withoutPerson: true }),
      checkin("2026-09-20T18:07:00", { contact: "Dr. Adel Mansoura", contactCrmId: 5, via: "Basma Raafat", withoutPerson: true }),
    ],
    visits: [
      { kind: "regular", role: "partner" },
      { kind: "regular", role: "partner" },
      ...Array.from({ length: 6 }, () => ({ kind: "regular", role: "agent" })),
    ],
  });
  assert.deepEqual(
    sally.checkins.map((row) => row.contact),
    ["Delta Distributors", "Nile Distributors"],
    "HEADLINE: a borrowed route is only the stops shared with the person, never the rep's whole day",
  );
  assert.deepEqual(sally.hiddenCheckins, [{ count: 3, via: "Basma Raafat" }], "the rep's other check-ins are counted apart, by rep");
  assert.equal(sally.ownVisitsWithoutGps, 6, "HEADLINE: her own six visits with no GPS check-in are said, never hidden by the rep's route");
  // A check-in that could not be matched either way (no flag) stays on the route.
  const unmatched = routeTripDay({ checkins: [checkin("2026-09-20T12:00:00", { via: "Basma Raafat" })], visits: [] });
  assert.equal(unmatched.checkins.length, 1, "a borrowed check-in the server could not judge stays on the route");
  // A meeting is not a visit with a missing GPS point.
  const meetingOnly = routeTripDay({ checkins: [], visits: [{ kind: "meeting", role: "agent" }] });
  assert.equal(meetingOnly.ownVisitsWithoutGps, 0, "a recorded meeting is never counted as a visit without GPS");

  // 4. The server matches a borrowed check-in to the shared visits by contact id or name.
  assert.deepEqual(sharedPlaceKeys(106601, " Dr. Hany Samir "), ["id:106601", "n:dr. hany samir"], "matched by the contact's id and its name");
  assert.deepEqual(sharedPlaceKeys(null, null), [], "a check-in naming no place has no key, so it is never judged");
  const reader = source("../src/lib/crm/visit-workload.ts");
  assert.match(reader, /ampm, contact_crm_id, contact_name, crm_save_date,/, "the visit read carries the contact's id to match on");
  assert.match(
    reader,
    /withoutPerson: !places\.some\(\(place\) => sharedPlaces\?\.has\(place\) === true\)/,
    "HEADLINE: a borrowed check-in is flagged when its place is not one the person was visited at",
  );

  // 5. The screens read the route, and the AM/PM tag is the customer's list, never the clock.
  const panel = source("../src/components/outstation/trip-workload-evidence.tsx");
  assert.match(panel, /\.map\(\(day\) => routeTripDay\(day\)\), \[state\.data\]\)/, "HEADLINE: the panel numbers and maps the routed days, memoised on the payload");
  assert.match(panel, /×\{fmt\(checkin\.taps \?\? 1\)\} taps/, "a folded stop says its taps");
  assert.match(panel, /if \(\/\^am\$\/i\.test\(value\)\) return "AM list";/, "HEADLINE: AM reads 'AM list' beside the name");
  assert.doesNotMatch(panel, /\{visit\.ampm \? ` · \$\{visit\.ampm\}` : ""\}/, "and never sits beside the saved time as if it were the clock");
  // The approvals desk (rebuilt 2026-11-23): each day's map carries a short legend under it.
  const dayBox = source("../src/components/outstation/approvals-desk/desk-day-map.tsx");
  const legendList = dayBox.match(/<ul className="([^"]*)" data-day-map-legend>/)?.[1];
  assert.ok(legendList, "the day's legend is one list");
  assert.doesNotMatch(legendList, /grid-cols|columns-/, "HEADLINE: the map legend reads down — one column, never rows that read zig-zag");
  assert.ok(
    dayBox.includes('{map.checkins.length === 1 ? "The day\'s visit" : "The day\'s visits, numbered in the order they were saved"}'),
    "the visits are numbered in the order they were saved, and the legend says so",
  );
  assert.ok(
    source("../src/lib/outstation/approvals/day-map.ts").includes("const ordered = [...placed].sort((left, right) => left.checkDate.localeCompare(right.checkDate));"),
    "that order is the saved time on Cairo's clock, decided in one place",
  );

  // 6. Zebra tables (owner, 2026-11-07: "tidy this part by putting in a zebra table, premium polish").
  const zebra = source("../src/components/outstation/evidence-table.tsx");
  assert.match(zebra, /export const evidenceRowClassName = "align-top even:bg-slate-50";/, "HEADLINE: every second evidence row sits on a faint band");
  assert.match(zebra, /className="w-full table-fixed border-collapse[^"]*"/, "fixed columns, so the table fits its panel");
  assert.match(zebra, /<colgroup>/);
  assert.match(zebra, /<div className="hidden md:block">\s*<table /, "HEADLINE: desktop only, like every outstation table");
  assert.match(zebra, /<ul className="[^"]*md:hidden">[\s\S]*?even:bg-slate-50/, "HEADLINE: below md the same rows are zebra cards");
  assert.match(zebra, /\{column\.label\}<\/span>\s*<span className="tabular-nums[^"]*">\{row\[column\.role\]\}/, "a card's time keeps its column's label");
  assert.doesNotMatch(zebra, /overflow-x-auto|min-w-\[|w-max|truncate|rounded/, "never a sideways scroll, a cut-off name or a round corner");
  assert.match(panel, /label: "Saved", role: "time", width: "4\.25rem"/, "HEADLINE: the visits are a zebra table, the saved time a column of its own");
  assert.match(panel, /label: "Check-in", role: "time", width: "5\.25rem"/, "HEADLINE: the check-ins are a zebra table, the check-in time a column of its own");
  assert.doesNotMatch(panel, /<(ul|ol) className="mt-1 space-y-1">/, "the old bullet lists are gone");

  // 7. Brick · area · region, and the name opens its place (owner, 2026-11-07: "show me brick area and
  //    region and make the dr name clickable to location").
  const match = { areaCode: "FAY", areaName: " Fayoum ", brickId: "B-77", brickName: "إطسا", distanceKm: 1.26, regionCode: "GZ", regionName: "Giza" };
  assert.deepEqual(checkinPlace(match), { area: "Fayoum", brick: "إطسا", km: 1.3, region: "Giza" }, "HEADLINE: a check-in's GPS reads as its brick, area and region");
  assert.deepEqual(checkinPlace({ ...match, areaName: null }), { area: "Giza", brick: "إطسا", km: 1.3, region: "Giza" }, "no area: the region one rung up stands in, never a blank");
  assert.equal(checkinPlace({ ...match, brickName: "" })?.brick, "B-77", "no brick name: its id, never nothing");
  assert.equal(checkinPlace(null), null, "no position, no brick — nothing is invented");
  assert.match(reader, /const place = checkinPlace\(resolveBrickForPoint\(checkin\.lat, checkin\.lon, centroids\)\);\s*if \(place\) checkin\.place = place;/, "HEADLINE: every positioned check-in carries its brick from the server");
  assert.match(panel, /<PlaceLink lat=\{checkin\.lat\} lon=\{checkin\.lon\}>/, "HEADLINE: the check-in's name opens its GPS point on Google Maps");
  assert.match(panel, /<BrickLine place=\{checkin\.place\} \/>/, "HEADLINE: each check-in prints its brick, area and region");
  assert.match(panel, /<PlaceLink lat=\{atPlace\?\.lat\} lon=\{atPlace\?\.lon\}>/, "HEADLINE: a visit's name opens the point of its check-in at the same place");
  assert.match(panel, /<BrickLine place=\{atPlace\?\.place\} \/>/);
  assert.match(panel, /https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=\$\{encodeURIComponent\(`\$\{lat\},\$\{lon\}`\)\}/);
  assert.match(panel, /if \(!hasPoint\(lat, lon\)\) return <bdi className="font-semibold text-slate-900">\{children\}<\/bdi>;/, "no position, no link — nothing pretends to a pin");
  assert.match(panel, /\{place\.km > 10 \? <span className="font-semibold text-amber-700">nearest brick \{fmt\(place\.km\)\} km away<\/span> : null\}/, "a far brick says so");
  assert.ok(
    dayBox.includes("href={mapsHref(line.point.lat, line.point.lon)}") && dayBox.includes("const mapsHref = (lat: number, lon: number) => `https://www.google.com/maps?q=${lat},${lon}`;"),
    "and on the approvals desk every photo and stop in the map's legend opens its own point",
  );

  // 8. Two views of a trip day (owner, 2026-11-07: "another view … same concept as field activity but
  //    the data up and the map down so I have 2 views").
  assert.match(panel, /export type DayOrder = "data-first" \| "map-first";/);
  assert.match(panel, /\{order === "data-first" \? \(\s*<>\s*<DayFacts checkins=\{checkins\} visits=\{visits\} \/>\s*\{dayTables\(visits, checkins, day, firstCheckinNumber\)\}\s*\{map\}/, "HEADLINE: data first — the day's facts and tables, the map at the foot");
  assert.match(panel, /\) : \(\s*<>\s*\{map\}\s*\{dayTables\(visits, checkins, day, firstCheckinNumber\)\}/, "HEADLINE: map first stays exactly as it was");
  assert.match(panel, /order=\{dayOrder\}/, "the panel hands the choice to every day");
  assert.match(panel, /\["GPS window", gpsWindow\]/, "the facts read like Field Activity's");
  assert.match(panel, /return first === last \? first : `\$\{first\} to \$\{last\}`;/, "a window of one reading is just that reading");
  // Rebuilt 2026-11-23 (approvals-desk/): one trip is ONE scroll, data then map for every day, so
  // the Data first / Map first switch of 7 Nov has nothing left to switch and is retired with the
  // screen it lived on. The old system's record is still drawn by this panel, data first.
  const tripFile = source("../src/components/outstation/approvals-desk/desk-trip-file.tsx");
  const deskDays = source("../src/components/outstation/approvals-desk/desk-days.tsx");
  assert.match(tripFile, /<TripWorkloadEvidencePanel\s+alwaysOpen\s+dayOrder="data-first"/, "HEADLINE: the reviewer draws the old record data first, the default he chose on 7 Nov");
  assert.ok(!tripFile.includes("map-first") && !deskDays.includes("map-first"), "and offers no second order: a day reads top to bottom, once");
  assert.ok(
    deskDays.indexOf("<DayReading day={day} pins={map.pins} />") > 0 &&
      deskDays.indexOf("<DayReading day={day} pins={map.pins} />") < deskDays.indexOf("<DeskDayMapBox credit={credit} map={map} road={road} routeLine={routeLine} />"),
    "HEADLINE: on the desk a day is its facts first, then its map",
  );
  assert.doesNotMatch(tripFile + deskDays, /localStorage/, "screen state only — nothing new is stored in the browser");
}
