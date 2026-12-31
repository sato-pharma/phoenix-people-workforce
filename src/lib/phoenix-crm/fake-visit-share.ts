/**
 * Phoenix CRM — how sure it is that a visit left out of the KPIs carries a fake location, as one percentage (owner, 27 Dec
 * 2026: the fake visits show in red on the Potential summary, "this visit is not counted because with a percentage of 95%
 * it is fake").
 *
 * 🔴 MEASURED, NEVER CHOSEN. Each mark was counted on production on 27 December 2026 over the 39,844 visits logged in
 * Phoenix with a position, by 96 people: how many carrying the mark were ruled fake, and how many were not. The share is the
 * first out of both, plus ONE honest visit nobody has met yet, rounded DOWN, so no mark ever reads 100%. The query is in
 * docs/phoenix-crm-fake-location.md, "How sure each mark is".
 *
 * 🔴 THE MARK ITSELF IS NEVER SAID: the page says the percentage alone. Naming the mark would teach the next person what
 * to avoid. Pure, and imported by the server only.
 */

type FakeMark = { mark: string; said: RegExp; fake: number; honest: number };

/** Read off the reason kept with the visit (`phoenix_crm_visits_left_out.reason`), the first that fits. */
const FAKE_MARKS: ReadonlyArray<FakeMark> = [
  { mark: "an error of exactly 0 m", said: /exactly 0 m\b/, fake: 515, honest: 0 },
  { mark: "an error of exactly 1 m", said: /exactly 1 m\b/, fake: 591, honest: 12 },
  { mark: "a longer number than an Android phone writes", said: /longer number than an Android/, fake: 1205, honest: 0 },
  { mark: "the same point on different days", said: /same point, to the last digit/, fake: 283, honest: 8 },
  { mark: "one point that never moved, at the app's own height", said: /never moved/, fake: 7, honest: 0 },
];

/** The percentage for a reason, or null where the reason carries none of the marks measured. */
export function fakeVisitPercent(reason: string | null | undefined): number | null {
  const found = FAKE_MARKS.find((entry) => entry.said.test(reason ?? ""));
  return found ? Math.floor((100 * found.fake) / (found.fake + found.honest + 1)) : null;
}
