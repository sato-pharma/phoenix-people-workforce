/**
 * Phoenix CRM — every word about a fake location: each sign for the people told, the app's name, and the Arabic
 * sentence the person refused reads.
 *
 * 🔴 IN THE SERVER FOLDER ON PURPOSE. Every other Phoenix CRM file is one a rep's phone may be handed, and Golden Rule #1
 * allows none of these words there (tests/phoenix-crm-blind-half.test.ts). A screen receives the finished sentence.
 */

import { type FakeLocationSign } from "@/lib/phoenix-crm/fake-location-rules";
import { type RefusedSubject } from "@/lib/phoenix-crm/refused-readings-rules";

export const FAKE_LOCATION_SIGN_TEXT: Record<FakeLocationSign, string> = {
  mock_reported: "The phone itself said this position came from a fake-location app.",
  reader_replaced: "The browser's own location reader had been replaced on the page, so the position did not come from the phone.",
  app_fake_traveler: "The app is FakeTraveler or one built on its open code, as Easy Fake GPS Location is: the altitude, heading and speed are the exact figures that code puts on every position it makes up.",
  app_fake_gps: "The app is Fake GPS, by ByteRev: the error, altitude and heading are the exact figures it puts on every position it makes up.",
  app_gps_emulator: "The app is GPS Emulator: both coordinates are kept in a number format a real phone never sends, at an error of exactly 1 metre. Of the apps tested, only this one writes the two together.",
  app_fake_gps_professional: "The app is Fake GPS Location Professional: every reading gives one single point about 100 metres above the sea, with an error between 4 and 25 metres and a direction that wanders by itself. That is how this app writes a position; a real phone gives a new point each time.",
  app_vpna: "The app is AnyTo, VPNa, Dr.Fone or Fake GPS Joystick and Route, four apps built on one code: the error, altitude and heading are the exact figures it puts on every position it makes up.",
  app_location_changer: "The app is Location Changer: it puts a speed of exactly 10 kilometres an hour, with no direction, on every position it makes up.",
  app_fake_gps_joystick: "The app is Fake GPS and Joystick: it says the phone moves at exactly 5 metres a second while every reading gives one single point. A real phone that moves gives a new point each time.",
  app_imockgo: "The app is iMockGo or Gmocker, two apps built on one code: it puts an error of 1 centimetre, a height of 50 metres and a speed of 360 kilometres an hour on every position it makes up.",
  app_mocpogo: "The app is AnyGo, FonesGo or MocPOGO, three apps built on one code: the error, height, heading and speed are the exact figures it puts on every position it makes up.",
  app_fake_gps_ymwm: "The app is Fake GPS - Mock Location: the error, height, heading and speed are the exact figures it puts on every position it makes up.",
  app_fake_gps_turbo: "The app is Fake GPS - GPS Emulator: the heading and speed are the exact figures it puts on every position it makes up, while every reading gives one single point.",
  app_fake_gps_appanchor: "The app is Fake GPS Location and Joystick: it says the phone moves at exactly 1 metre a second while every reading gives one single point, with the error and height it puts on every position it makes up.",
  app_fake_gps_spoofer: "The app is Fake GPS Location Spoofer: the height, heading and speed are the exact figures it puts on every position it makes up.",
  app_fake_gps_hope: "The app is Fake GPS Location Spoofer, by Hope Factory: an error of exactly 5 metres at a height of exactly 0, with no speed and no direction, while every reading gives one single point. That is how this app writes a position.",
  app_locaedit: "The app is LocaEdit: the error, height, direction and speed all lie inside the narrow bands it shakes them in, while every reading gives one single point. A real phone that moves gives a new point each time.",
  app_fake_gps_go: "The app is Fake GPS Go: the phone faces 72.3 degrees at about 100 metres above the sea, the figures fixed in that app.",
  app_ds_fake_gps: "The app is DS Fake GPS Location: both coordinates are kept in a number format a real phone never sends, at a height of exactly 135 metres. Of the apps tested, only this one writes the two together.",
  made_up_figures: "This position, or the error, height, speed or direction beside it, is one no phone sends: a figure an app fills in, leaves empty or keeps in its own format. Which app it is cannot be told.",
  long_android_point: "The position or its error is written with more decimals than this phone's own location service gives them: seven for the place and three for the error. Its earlier saves were ordinary. An app that makes up a position writes more. Which app it is cannot be told.",
  zero_accuracy: "The phone claimed an error of exactly 0 metres. A real phone never does; a fake-location app does.",
  one_metre_long_point: "The phone claimed an error of exactly 1 metre on a position with more than eight decimals. An app writes the two together; no real phone that writes positions this long has ever claimed less than 1.5 metres.",
  one_metre_habit: "The phone claims an error of exactly 1 metre again and again, at different customers. A real phone's error changes every time.",
  repeated_points: "This is exactly the same point, to the last digit, that this phone sent on another day, and it keeps doing so at several customers. A real phone never measures the same point twice.",
  same_point_third_day: "This is exactly the same point, to the last digit, on at least three different days, and with a different error. A real phone that measures again never lands on the same digits.",
};

/** The app's own name as its user sees it on the phone. Only a sign that proves WHICH app has one. */
const APP_NAMES: Partial<Record<FakeLocationSign, string>> = {
  app_fake_traveler: "FakeTraveler or a copy of it",
  app_fake_gps: "Fake GPS",
  app_gps_emulator: "GPS Emulator",
  app_fake_gps_professional: "Fake GPS Location Professional",
  app_vpna: "AnyTo, VPNa, Dr.Fone or Fake GPS Joystick and Route",
  app_location_changer: "Location Changer",
  app_fake_gps_joystick: "Fake GPS and Joystick",
  app_imockgo: "iMockGo or Gmocker",
  app_mocpogo: "AnyGo, FonesGo or MocPOGO",
  app_fake_gps_ymwm: "Fake GPS - Mock Location",
  app_fake_gps_turbo: "Fake GPS - GPS Emulator",
  app_fake_gps_appanchor: "Fake GPS Location and Joystick",
  app_fake_gps_spoofer: "Fake GPS Location Spoofer",
  app_fake_gps_hope: "Fake GPS Location Spoofer, by Hope Factory",
  app_locaedit: "LocaEdit",
  app_fake_gps_go: "Fake GPS Go",
  app_ds_fake_gps: "DS Fake GPS Location",
};

/** The app behind these signs, or null when they prove an app and not which. Never a guess. */
export function fakeAppName(signs: readonly FakeLocationSign[]): string | null {
  for (const sign of signs) {
    const name = APP_NAMES[sign];
    if (name) return name;
  }
  return null;
}

/** "First", "Second", "Third", then "Attempt 4". */
export function attemptInWords(attempt: number): string {
  return ["First attempt", "Second attempt", "Third attempt"][attempt - 1] ?? `Attempt ${attempt}`;
}

/** A Latin name inside an Arabic sentence keeps its own direction, or its full stop jumps to the wrong side. */
function latin(name: string): string {
  return `\u2066${name}\u2069`;
}

/** The three things a person can be refused on. Arabic agrees with each: a visit is feminine, a place masculine. */
const SAID_OF = {
  visit: { blocked: "الزيارة دي اتمنعت ومتسجلتش", went: "الزيارة راحت", goes: "هتروح", recorded: "واتسجلت في تقرير", willBeRecorded: "هتتسجل في تقرير", all: "بكل تفاصيلها", again: "وسجل الزيارة من مكانك." },
  place: { blocked: "المكان ده اتمنع ومتسجلش", went: "الموضوع راح", goes: "هيروح", recorded: "واتسجل في تقرير", willBeRecorded: "هيتسجل في تقرير", all: "بكل تفاصيله", again: "وسجل المكان وانت فيه." },
  day_start: { blocked: "بداية الشغل دي اتمنعت ومتسجلتش", went: "الموضوع راح", goes: "هيروح", recorded: "واتسجل في تقرير", willBeRecorded: "هيتسجل في تقرير", all: "بكل تفاصيله", again: "واضغط زرار بداية الشغل تاني من مكانك." },
} as const;

/**
 * What the person refused reads (owner, 26 Dec 2026): the app's name first, in English, and every sentence after it in
 * Arabic. The try is blocked and went to HR only; the second goes to the direct manager too; the third to the National
 * Sales Manager, and onto the report named Suspicious.
 *
 * 🔴 IT SAYS ONLY WHAT IS TRUE. `direct` and `national` are whether those people exist above him and are told, so a rep
 * with no manager is never told that one will read it. It speaks about the phone, never about him, which also spares a
 * sentence that would have to choose between a man and a woman.
 */
export function fakeLocationRefusalText(input: {
  subjectKind: RefusedSubject;
  signs: readonly FakeLocationSign[];
  /** Which try this is. Null when the count could not be read: he is told it went to HR, and nothing about a next try. */
  attempt: number | null;
  direct: boolean;
  /** A National Sales Manager who is not already the direct manager. */
  national: boolean;
}): string {
  const said = SAID_OF[input.subjectKind];
  const app = fakeAppName(input.signs);
  const addOn = !app && input.signs.includes("reader_replaced");
  const title = app ? `Fake location app: ${app}` : addOn ? "Browser add-on that changes the location" : "Fake location app";
  const why = addOn ? "علشان المتصفح عليه إضافة بتغيّر الموقع" : "علشان الموبايل شغال عليه تطبيق بيغيّر الموقع";
  // Held together by a no-break space, so the line never ends on the bare particle.
  const hr = `للـ\u00a0${latin("HR")}`;
  const manager = `${hr} ومديرك المباشر`;
  const report = latin("Suspicious");

  let told: string;
  if (!input.direct || input.attempt === null) {
    told = `${said.went} ${hr}.`;
  } else if (input.attempt === 1) {
    told = `${said.went} ${hr} بس. لو حاولت مرة تانية، ${said.goes} ${manager}.`;
  } else if (input.attempt === 2) {
    told = `دي تاني محاولة. ${said.went} ${manager}. لو حاولت مرة تالتة، ${input.national ? `${said.goes} كمان لمدير المبيعات القومي، و` : ""}${said.willBeRecorded} ${report} ${said.all}.`;
  } else {
    told = `دي المحاولة رقم ${input.attempt}. ${said.went} ${manager}${input.national ? " ومدير المبيعات القومي" : ""}، ${said.recorded} ${report} ${said.all}.`;
  }
  return [title, `${said.blocked}، ${why}.`, told, `اقفل ${addOn ? "الإضافة دي" : "التطبيق ده"} ${said.again}`].join("\n");
}
