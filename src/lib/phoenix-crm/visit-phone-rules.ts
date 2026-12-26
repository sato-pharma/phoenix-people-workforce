/**
 * Phoenix CRM: is this visit from a phone the account is known to use, and if not, what says so.
 *
 * Owner, 26 Dec 2026, on a rep who records visits on a colleague's account: register each rep's phone and *"if the visit
 * came from a phone that is not theirs, we get a notification"*. The number a browser install carries (device-install.ts)
 * is the phone's name here. What a number cannot say is why it is new: clearing the browser gives the SAME phone another
 * one. So a new number is read beside four things a cleared browser cannot change: another sign-in of the account working
 * on another internet line at that minute, the make, the exact model where Android names it, and a browser that is older
 * than the one the phone already had.
 *
 * 🔴 IT NAMES A PHONE, NEVER A PERSON. A borrowed phone, a new one and a colleague's look the same from here, so every
 * sentence below speaks about the phone, nothing is refused, and the Super Admin alone is told and decides
 * (server/visit-phones.ts). Pure: no clock, no database.
 *
 * Account and measurements: docs/phoenix-crm-visit-phones.md.
 */

import { phoneInWords } from "@/lib/phoenix-crm/fake-location-notice";

/** `phoenix_crm_account_phones.status`, in its CHECK's order. */
export const PHONE_STATUSES = ["own", "not_own", "waiting"] as const;
export type PhoneStatus = (typeof PHONE_STATUSES)[number];

/** `phoenix_crm_other_phone_visits.reason`, the strongest first: a visit keeps the strongest it was ever given. */
export const OTHER_PHONE_REASONS = ["not_own", "another_person", "elsewhere", "another_make", "another_model", "older_system", "new_number"] as const;
export type OtherPhoneReason = (typeof OTHER_PHONE_REASONS)[number];

/**
 * Two sign-ins of one account used this close in time, on two internet lines, are two devices at work. It is not proof of
 * two places: a person who carries two phones, each on its own SIM, reads the same.
 */
export const ELSEWHERE_SECONDS = 10 * 60;
/** This many numbers in 14 days, none of them used on three days, is a private window: every visit is a new number. */
export const OFTEN_NUMBERS = 5;

export type PhoneLook = { userAgent: string | null; model: string | null };
export type KnownPhone = PhoneLook & { installId: string; status: PhoneStatus };

/** One visit with everything the database knows about the phone that sent it (phoenix_crm_visit_phone_facts). */
export type VisitPhone = PhoneLook & {
  installId: string;
  at: string;
  /** How many numbers the account carried in the 14 days before, and how many of them were used on three days. */
  numbers14d: number;
  steady14d: number;
  /** Another account this phone is registered to. */
  ownerHrId: string | null;
  /** The nearest page another sign-in of the account opened within 15 minutes. `sameLine` is null when not known. */
  other: OtherSignIn | null;
};
export type OtherSignIn = { at: string; userAgent: string | null; sameLine: boolean | null };

/** The maker, as far as a browser says it. A phone asked for the "desktop site" calls itself a Mac or a Linux computer. */
export function phoneMake(userAgent: string | null): "Apple" | "Android" | null {
  if (!userAgent) return null;
  if (/iPhone|iPad|Macintosh/.test(userAgent)) return "Apple";
  return /Android|X11; Linux/.test(userAgent) ? "Android" : null;
}

/** The browser and its version. Two different browsers on one phone are never compared. */
function browserVersion(userAgent: string | null): { browser: string; version: number[] } | null {
  for (const [browser, mark] of [["Samsung", /SamsungBrowser\/([\d.]+)/], ["Firefox", /(?:Firefox|FxiOS)\/([\d.]+)/], ["Edge", /Edg(?:A|iOS)?\/([\d.]+)/], ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/], ["Safari", /Version\/([\d.]+)/]] as const) {
    const found = userAgent?.match(mark)?.[1];
    if (found) return { browser, version: found.split(".").map(Number) };
  }
  return null;
}

function isOlder(left: readonly number[], right: readonly number[]): boolean {
  for (let part = 0; part < Math.max(left.length, right.length); part += 1) {
    const difference = (left[part] ?? 0) - (right[part] ?? 0);
    if (difference !== 0) return difference < 0;
  }
  return false;
}

/** Older than EVERY phone the account owns of that make and browser: an update goes forward, never back. */
function runsAnOlderSystem(visit: PhoneLook, own: readonly PhoneLook[]): boolean {
  const here = browserVersion(visit.userAgent);
  if (!here) return false;
  const make = phoneMake(visit.userAgent);
  const theirs = own.flatMap((phone) => {
    const known = phoneMake(phone.userAgent) === make ? browserVersion(phone.userAgent) : null;
    return known && known.browser === here.browser ? [known.version] : [];
  });
  return theirs.length > 0 && theirs.every((version) => isOlder(here.version, version));
}

/** Whether another sign-in of the account was working on another internet line at that minute. Not known is "no". */
export function wasElsewhere(visit: Pick<VisitPhone, "at" | "other">): boolean {
  return visit.other?.sameLine === false && Math.abs(Date.parse(visit.other.at) - Date.parse(visit.at)) <= ELSEWHERE_SECONDS * 1000;
}

/** A private window or a browser cleared every day: the number says nothing at all about whose phone it is. */
export function changesNumberOften(visit: Pick<VisitPhone, "numbers14d" | "steady14d">): boolean {
  return visit.numbers14d >= OFTEN_NUMBERS && visit.steady14d === 0;
}

/**
 * What says this visit did not come from one of the account's own phones. Null is nothing to say: it did, or it is the
 * account's first phone ever, or all that is new is the number of a phone that changes its number all the time.
 */
export function judgeVisitPhone(visit: VisitPhone, known: readonly KnownPhone[]): OtherPhoneReason | null {
  const status = known.find((phone) => phone.installId === visit.installId)?.status ?? null;
  if (status === "own" || known.length === 0) return null;
  if (status === "not_own") return "not_own";
  if (visit.ownerHrId) return "another_person";
  if (wasElsewhere(visit)) return "elsewhere";
  const own = known.filter((phone) => phone.status === "own");
  const make = phoneMake(visit.userAgent);
  const makes = own.map((phone) => phoneMake(phone.userAgent));
  if (make && makes.length > 0 && makes.every((entry) => entry !== null && entry !== make)) return "another_make";
  // Only when every phone of that make has said its model: one that has not may be this very phone.
  const alike = own.filter((phone) => phoneMake(phone.userAgent) === make);
  if (visit.model && alike.length > 0 && alike.every((phone) => phone.model && phone.model !== visit.model)) return "another_model";
  if (runsAnOlderSystem(visit, own)) return "older_system";
  // `waiting` is a question he was already asked, so its next visit is not silenced by the habit.
  return status === null && changesNumberOften(visit) ? null : "new_number";
}

/** How often one phone may tell him. A phone he refused, another person's, or one of two at work is told each time. */
export function toldHowOften(reason: OtherPhoneReason): "every_visit" | "once_a_day" | "once" {
  if (reason === "not_own" || reason === "another_person" || reason === "elsewhere") return "every_visit";
  return reason === "new_number" ? "once" : "once_a_day";
}

/** The stronger of two reasons for one visit: the other phone is often opened a minute AFTER it. */
export function strongerReason(left: OtherPhoneReason, right: OtherPhoneReason): OtherPhoneReason {
  return OTHER_PHONE_REASONS.indexOf(left) <= OTHER_PHONE_REASONS.indexOf(right) ? left : right;
}

/** "Android phone SM-A155F, Chrome 159". */
export function phoneNamed(phone: PhoneLook): string {
  const words = phoneInWords(phone.userAgent) ?? "A phone that did not say what it is";
  if (!phone.model) return words;
  const [device, ...rest] = words.split(", ");
  return [`${device} ${phone.model}`, ...rest].join(", ");
}

/** "5 seconds before", "4 minutes after". */
export function gapInWords(at: string, otherAt: string): string {
  const seconds = Math.round((Date.parse(otherAt) - Date.parse(at)) / 1000);
  const size = Math.abs(seconds);
  if (size < 2) return "at the same second";
  const [count, unit] = size < 90 ? [size, "second"] : [Math.round(size / 60), "minute"];
  return `${count} ${unit}${count === 1 ? "" : "s"} ${seconds < 0 ? "before" : "after"}`;
}

/** What the other sign-in of the account was doing, when anything is known. It can be a computer, so it is named. */
export function otherPhoneInUse(visit: Pick<VisitPhone, "at" | "other">): string | null {
  if (!visit.other) return null;
  const device = phoneInWords(visit.other.userAgent);
  const line = visit.other.sameLine === null ? "" : visit.other.sameLine ? ", on the same internet line" : ", on another internet line";
  return `Another sign-in of this account${device ? ` (${device})` : ""} was in use ${gapInWords(visit.at, visit.other.at)}${line}.`;
}

const WHY: Record<Exclude<OtherPhoneReason, "another_person" | "elsewhere">, string> = {
  not_own: "You said this phone is not theirs.",
  another_make: "It is another make of phone.",
  another_model: "It is another model of phone.",
  older_system: "Its browser is older than the one their own phone already had, and a phone never goes back.",
  new_number: "It looks like their own phone after its browser was cleared, or a new phone of the same kind.",
};

/**
 * Why the phone is not taken for one of theirs, in one or two sentences he can read out. `ownUsedAgain`: their own phone
 * saved a visit after this one, under its old number, so its browser was not cleared.
 */
export function otherPhoneInWords(reason: OtherPhoneReason, visit: Pick<VisitPhone, "at" | "other">, ownerName: string, ownUsedAgain = false): string {
  const inUse = otherPhoneInUse(visit);
  if (reason === "elsewhere") return inUse ?? "Another sign-in of this account was in use on another internet line.";
  const why =
    reason === "another_person"
      ? `It is the phone ${ownerName || "another person"} uses for their own visits.`
      : reason === "new_number" && ownUsedAgain
        ? "It is another phone, or another browser on theirs: their own was used again after it."
        : WHY[reason];
  return inUse ? `${why} ${inUse}` : why;
}

/** One phone of an account as its own history shows it (phoenix_crm_account_phone_use). */
export type PhoneUse = PhoneLook & { installId: string; visits: number; firstAt: string; lastAt: string };

/**
 * The first list, from the visits already on file: which phones are the account's own and which are a question for him.
 *
 * The phone used most since `since` is theirs. Another one is theirs too when the two were never in use over the same
 * days: a phone that took over from another is a new phone, or the same one after its browser was cleared. A phone used
 * WHILE another was still in use is asked about, whoever's it turns out to be: many people own two. One not seen since
 * `askSince` is left out instead: if it ever comes back it is asked about then.
 */
export function firstPhoneList(phones: readonly PhoneUse[], since: string, askSince: string = since): Map<string, PhoneStatus> {
  const live = phones.filter((phone) => Date.parse(phone.lastAt) >= Date.parse(since));
  const main = live.reduce<PhoneUse | null>((best, phone) => (best === null || phone.visits > best.visits || (phone.visits === best.visits && phone.lastAt > best.lastAt) ? phone : best), null);
  const list = new Map<string, PhoneStatus>();
  if (!main) return list;
  const own = [main];
  list.set(main.installId, "own");
  const overlaps = (left: PhoneUse, right: PhoneUse) => Date.parse(left.firstAt) < Date.parse(right.lastAt) && Date.parse(right.firstAt) < Date.parse(left.lastAt);
  for (const phone of [...live].sort((left, right) => right.visits - left.visits || (left.installId < right.installId ? -1 : 1))) {
    if (phone === main) continue;
    const alone = own.every((entry) => !overlaps(entry, phone));
    if (alone) own.push(phone);
    if (alone || Date.parse(phone.lastAt) >= Date.parse(askSince)) list.set(phone.installId, alone ? "own" : "waiting");
  }
  return list;
}
