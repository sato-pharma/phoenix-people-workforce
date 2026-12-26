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
  app_fake_traveler: "The app is FakeTraveler: the altitude, heading and speed are the exact figures it puts on every position it makes up.",
  app_fake_gps: "The app is Fake GPS, by ByteRev: the error, altitude and heading are the exact figures it puts on every position it makes up.",
  app_gps_emulator: "The app is GPS Emulator: both coordinates are written in a number format that, of the apps tested, only this one uses. A real phone never sends it.",
  app_fake_gps_professional: "The app is Fake GPS Location Professional: the phone says it is moving, at about 100 metres above the sea, while every reading gives one single point. That is how this app writes a position; a real phone that moves gives a new point each time.",
  app_vpna: "The app is VPNa: the error, altitude and heading are the exact figures it puts on every position it makes up.",
  app_location_changer: "The app is Location Changer: it puts a speed of exactly 10 kilometres an hour, with no direction, on every position it makes up.",
  app_fake_gps_joystick: "The app is Fake GPS and Joystick: it says the phone moves at exactly 5 metres a second while every reading gives one single point. A real phone that moves gives a new point each time.",
  app_imockgo: "The app is iMockGo or Gmocker, two apps built on one code: it puts an error of 1 centimetre, a height of 50 metres and a speed of 360 kilometres an hour on every position it makes up.",
  app_mocpogo: "The app is MocPOGO: the error, height, heading and speed are the exact figures it puts on every position it makes up.",
  app_fake_gps_ymwm: "The app is Fake GPS - Mock Location: the error, height, heading and speed are the exact figures it puts on every position it makes up.",
  app_fake_gps_turbo: "The app is Fake GPS - GPS Emulator: the heading and speed are the exact figures it puts on every position it makes up, while every reading gives one single point.",
  app_fake_gps_appanchor: "The app is Fake GPS Location and Joystick: it says the phone moves at exactly 1 metre a second while every reading gives one single point, with the error and height it puts on every position it makes up.",
  app_fake_gps_spoofer: "The app is Fake GPS Location Spoofer: the height, heading and speed are the exact figures it puts on every position it makes up.",
  made_up_figures: "Every reading gave one single point, beside a height, speed or direction that no phone measures: figures an app fills in or leaves empty. A real phone moves a little with every reading, even on a desk. Which app it is cannot be told.",
  long_android_point: "The position is written with more than seven decimals. This phone's own location service writes seven, as its earlier saves show, and an app that makes up the position writes more. Which app it is cannot be told.",
  zero_accuracy: "The phone claimed an error of exactly 0 metres. A real phone never does; a fake-location app does.",
  one_metre_long_point: "The phone claimed an error of exactly 1 metre on a position with more than eight decimals. An app writes the two together; no real phone that writes positions this long has ever claimed less than 1.5 metres.",
  one_metre_habit: "The phone claims an error of exactly 1 metre again and again, at different customers. A real phone's error changes every time.",
  repeated_points: "This is exactly the same point, to the last digit, that this phone sent on another day, and it keeps doing so at several customers. A real phone never measures the same point twice.",
  same_point_third_day: "This is exactly the same point, to the last digit, on at least three different days, and with a different error. A real phone that measures again never lands on the same digits.",
};

/** The app's own name as its user sees it on the phone. Only a sign that proves WHICH app has one. */
const APP_NAMES: Partial<Record<FakeLocationSign, string>> = {
  app_fake_traveler: "FakeTraveler",
  app_fake_gps: "Fake GPS",
  app_gps_emulator: "GPS Emulator",
  app_fake_gps_professional: "Fake GPS Location Professional",
  app_vpna: "VPNa",
  app_location_changer: "Location Changer",
  app_fake_gps_joystick: "Fake GPS and Joystick",
  app_imockgo: "iMockGo or Gmocker",
  app_mocpogo: "MocPOGO",
  app_fake_gps_ymwm: "Fake GPS - Mock Location",
  app_fake_gps_turbo: "Fake GPS - GPS Emulator",
  app_fake_gps_appanchor: "Fake GPS Location and Joystick",
  app_fake_gps_spoofer: "Fake GPS Location Spoofer",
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
