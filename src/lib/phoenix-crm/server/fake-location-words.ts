/**
 * Phoenix CRM — each sign of a fake location in the Super Admin's own words, naming the app where the app is known.
 *
 * 🔴 IN THE SERVER FOLDER ON PURPOSE. Every other Phoenix CRM file is one a rep's phone may be handed, and Golden Rule #1
 * allows none of these words there (tests/phoenix-crm-blind-half.test.ts). A screen receives the finished sentence.
 */

import { type FakeLocationSign } from "@/lib/phoenix-crm/fake-location-rules";

export const FAKE_LOCATION_SIGN_TEXT: Record<FakeLocationSign, string> = {
  mock_reported: "The phone itself said this position came from a fake-location app.",
  reader_replaced: "The browser's own location reader had been replaced on the page, so the position did not come from the phone.",
  app_fake_traveler: "The app is FakeTraveler: the altitude, heading and speed are the exact figures it puts on every position it makes up.",
  app_fake_gps: "The app is Fake GPS, by ByteRev: the error, altitude and heading are the exact figures it puts on every position it makes up.",
  app_gps_emulator: "The app is GPS Emulator: both coordinates are written in a number format that, of the apps tested, only this one uses. A real phone never sends it.",
  zero_accuracy: "The phone claimed an error of exactly 0 metres. A real phone never does; a fake-location app does.",
  one_metre_habit: "The phone claims an error of exactly 1 metre again and again, at different customers. A real phone's error changes every time.",
  repeated_points: "This is exactly the same point, to the last digit, that this phone sent on another day, and it keeps doing so at several customers. A real phone never measures the same point twice.",
};
