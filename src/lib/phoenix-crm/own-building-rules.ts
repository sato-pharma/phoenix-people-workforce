/**
 * Phoenix CRM — a customer who IS the building: a hospital, a centre, a company's clinic.
 *
 * Owner, 25 Dec 2026 ("Do both"): a hospital needs only a photo of its sign, never a timetable. A timetable
 * lists the PEOPLE who receive in a building, so the building's own name is never on it: that morning 49 of them
 * had been sent back for a timetable that did not name them, however many times their reps photographed the board.
 * What names a hospital is the sign over its door, and that sign was photographed and read when the rep added the
 * building. So when the building's door sign names the AM customer, he is validated from that photograph, with a
 * place of his own (`own_building_id`, never a seat), and nothing is photographed again.
 *
 * 🔴 THE SIGN ANSWERS, NEVER THE NAME THE REP TYPED FOR THE BUILDING. Typed names agree with anything; the sign
 * was read off the photograph blind. An unread sign therefore answers nothing here, and the timetable is asked
 * exactly as before.
 *
 * 🔴 AN AM CUSTOMER ONLY. A PM customer is a person behind a shared door, and the timetable is what names him.
 *
 * 🔴 THE JUDGE IS THE CUSTOMER'S OWN DOOR'S (`signNamesCustomerOnSign`), NEVER THE BUILDING'S LOOSER ONE: a customer's
 * place is never forgiven a letter. On top of it the sign must carry EVERY word that says which place this is
 * (`signSaysThisVeryPlace`), because here no Google listing stands beside the sign and nobody looks before he is
 * validated. Measured on production that day: the looser judge read "المركز الطبي بكفر صقر" on the sign of
 * "مستشفى كفر الزيات المركزي", and the door's own let "ملوي العام" stand on "ملوي التخصصي".
 *
 * Pure: no I/O.
 */

import {
  nameWordIsThere,
  type PhoenixCrmSign,
  type PhoenixCrmSignboardCheck,
  placeWordsJoined,
  placeWordsOnSign,
  signboardNameIsUsable,
  signNamesCustomerOnSign,
} from "@/lib/phoenix-crm/signboard-rules";
import type { PhoenixCrmScheduleCheck } from "@/lib/phoenix-crm/schedule-rules";
import type { PhoenixCrmListType } from "@/lib/phoenix-crm/types";

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []);

/** The signs a building's stored check holds, each one safe to judge; none when the photo was never read. */
function signsOf(stored: unknown): PhoenixCrmSign[] {
  const signs = stored !== null && typeof stored === "object" ? (stored as { signs?: unknown }).signs : null;
  if (!Array.isArray(signs)) return [];
  return signs
    .filter((sign): sign is PhoenixCrmSign => sign !== null && typeof sign === "object")
    .map((sign) => ({ ...sign, personNames: strings(sign.personNames), placeNames: strings(sign.placeNames), text: typeof sign.text === "string" ? sign.text : null }));
}

const HAS_ARABIC = /[\u0600-\u06FF]/;
/** What level of hospital a name says: a town's general and its university hospital are two places. */
const LEVELS: ReadonlyArray<readonly [level: string, said: RegExp]> = [
  // A district's hospital is called both (مستشفى ميت غمر العام is the list's "ميت غمر المركزى").
  ["general", /(?:^|\s)(?:ال)?(?:عام|مركز[يى])(?=\s|$)|\b(?:general|central)\b/i],
  ["specialised", /(?:^|\s)(?:ال)?تخصص[يى](?=\s|$)|\bspeciali[sz]ed\b/i],
  ["university", /جامع[يىةه]|\buniversity\b/i],
  ["teaching", /تعليم[يى]|\bteaching\b/i],
  ["international", /(?:^|\s)(?:ال)?دول[يى](?=\s|$)|\binternational\b/i],
  ["military", /عسكر[يى]|\bmilitary\b/i],
];
/** One illness or one kind of patient: a town's chest or fever hospital is never its general one. */
const ONE_SPECIALITY = /صدر|حميات|رمد|كبد|كل[يى](?=\s|$)|[أا]ورام|نفس[يى]ة|[أا]طفال|ولادة|\b(?:chest|fever|eye|liver|kidney|cancer|children|maternity)\b/i;
/** A shop or a laboratory that shares the name, on a board that never calls itself a place that receives. */
const SHOP = /صيدلي|معمل|معامل|مختبر|pharmac|laborator/i;
const RECEIVES = /مستشف|عياد|مركز|مستوصف|حضان|hospital|clinic|cent(?:er|re)/i;

const levelsOf = (text: string): string[] => LEVELS.filter(([, said]) => said.test(text)).map(([level]) => level);

/** Words that say what kind of place it is and never which one; its level is compared on its own. */
const KIND_ONLY: ReadonlySet<string> = new Set(placeWordsOnSign("مركزي المركزي تخصصي التخصصي مركز المركز عيادات عيادة حضانة الحضانة"));

/** Is this the very place, and not another one of the same town or the same name? */
function signSaysThisVeryPlace(sign: PhoenixCrmSign, customerName: string, photoBrick: string | null): boolean {
  const read = [...sign.placeNames, sign.text ?? ""].join(" ");
  if (SHOP.test(read) && !RECEIVES.test(read) && !SHOP.test(customerName)) return false;

  const asked = levelsOf(customerName);
  const said = levelsOf(read);
  if (asked.length > 0 && !asked.some((level) => said.includes(level))) {
    if (said.length > 0 || (ONE_SPECIALITY.test(read) && !ONE_SPECIALITY.test(customerName))) return false;
  }

  // Two scripts cannot be compared word by word; the door's own judge has already answered across them.
  if (HAS_ARABIC.test(customerName) !== HAS_ARABIC.test(read)) return true;
  const there = [...placeWordsOnSign(read), ...placeWordsJoined(customerName, read), ...placeWordsOnSign(photoBrick ?? "")].map((word) => ({ core: null, word }));
  return placeWordsOnSign(customerName).every((word) => word.length < 2 || KIND_ONLY.has(word) || nameWordIsThere({ core: null, word }, there));
}

/**
 * The building's door sign, read for THIS customer: the check his own place keeps when the sign names him, or
 * null when it does not (or he is not an AM customer, or nobody could read the sign).
 */
export function buildingSignNamesCustomer(input: {
  /** The building's `signboard_check`, as stored. */
  stored: unknown;
  customerName: string | null;
  listType: PhoenixCrmListType | null;
  /** The building's own brick, which answers for the town word of a name, as at a customer's own door. */
  photoBrick?: string | null;
}): PhoenixCrmSignboardCheck | null {
  if (input.listType !== "AM" || !input.customerName || !signboardNameIsUsable(input.customerName)) return null;
  for (const sign of signsOf(input.stored)) {
    // A note written by hand is no building's sign (owner, 27 Dec 2026).
    if (sign.handwrittenNote) continue;
    // The sign's trade is never asked: a company's clinic (تعاقد المطاحن, a factory) stands under the company's sign.
    const photoBrick = input.photoBrick ?? null;
    const { matches, score } = signNamesCustomerOnSign(sign, { customerName: input.customerName, listType: "AM", photoBrick });
    if (matches !== true || !signSaysThisVeryPlace(sign, input.customerName, photoBrick)) continue;
    return {
      ...(input.stored as PhoenixCrmSignboardCheck),
      nameScore: score,
      personNames: sign.personNames,
      placeNames: sign.placeNames,
      reason: null,
      retake: null,
      signText: sign.text,
      verdict: "match",
    };
  }
  return null;
}

/**
 * What a seat keeps in place of a timetable's verdict when the building is the customer itself: his building's new
 * timetable must never send him back for not being on it.
 */
export function timetableNotAsked(): PhoenixCrmScheduleCheck {
  return {
    checkedAt: new Date().toISOString(),
    croppedFraction: null,
    hoursRead: null,
    nameScore: null,
    note: "The sign on the building names this customer, so no timetable is needed.",
    personNames: [],
    reason: null,
    scheduleText: null,
    verdict: "match",
  };
}
