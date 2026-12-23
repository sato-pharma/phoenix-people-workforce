/**
 * Phoenix CRM — names in one order, on the server and on every phone (owner, 2026-10-31, on My Map: "make all
 * names arabic").
 *
 * A bare `localeCompare` sorts by the ENGINE'S own language. Node (en-US) puts the English-written names first
 * and orders أحمد / احمد and مستشفى / مستشفي one way; a phone set to Arabic orders them the other. A list a
 * client component sorts is drawn on the server and again on hydrate, so one row apart is React #418 (System
 * Audit, "/employee-portals/my-map", 28 Oct 2026).
 *
 * Every list of people's or places' names such a component sorts goes through here: My Map
 * (`compareMyMapNames`), and on Place checks a building's customers, the filter lists and the scorecard's reps
 * (code review, 23 Dec 2026). No imports, so any pure rules file may use it.
 */
const ARABIC_NAME_ORDER = new Intl.Collator("ar");

export function compareNamesInArabicOrder(left: string, right: string): number {
  return ARABIC_NAME_ORDER.compare(left, right);
}
