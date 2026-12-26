/**
 * Phoenix CRM — what the people told about a refused fake location read. Pure: no I/O, no clock.
 *
 * Owner, 25 Dec 2026: *"SENT ME A NOTIFICATION AND EMAIL AND IN APP ALL DETAILS"*; 26 Dec 2026: the second try goes to
 * the direct manager too and the third to the National Sales Manager, each visit with all its details. One set of
 * facts, three shapes: labelled rows for the email's table and the Suspicious report, and the same rows as lines for
 * the bell, Telegram and the phone.
 * A fact that could not be read is left out, never printed as a guess or a zero.
 */

import { browserNameFromUserAgent } from "@/lib/phoenix-crm/browser-name";
import { type ReadingMarks } from "@/lib/phoenix-crm/reading-marks";
import { type RefusedSubject } from "@/lib/phoenix-crm/refused-readings-rules";

export type FakeLocationFacts = {
  subjectKind: RefusedSubject;
  person: string;
  territory: string;
  manager: string | null;
  customer: string | null;
  customerList: string | null;
  visitKind: string | null;
  companions: string[];
  products: string[];
  comment: string | null;
  /** Cairo time, already in words. */
  at: string;
  lat: number;
  lon: number;
  accuracyMeters: number | null;
  marks: ReadingMarks | null;
  metresFromPlace: number | null;
  phone: string | null;
  /** The try came through the internet line this person signs in from at night. */
  fromHome: boolean;
  lastOrdinary: { at: string; minutesBefore: number; metresAway: number; lat: number; lon: number } | null;
  /** "Second attempt", or null when it could not be counted. */
  attempt: string | null;
  /** The app's own name, or null when the signs prove an app and not which. */
  app: string | null;
  /** The names of the managers told; HR is told about every one. */
  toldManagers: string[];
  reasons: string[];
};

export type FakeLocationNotice = { title: string; summary: string; message: string; rows: Array<{ label: string; value: string }> };

/**
 * 🔴 WHO THE PERSON SAID WAS WITH HIM IS HR'S ALONE (owner, 26 Dec 2026: only the Super Admin sees whether the rep said a
 * manager was with him), and so is where he lives: the home line. A manager's notice and a manager's copy of the Suspicious
 * report never carry these rows.
 */
export const HR_ONLY_DETAILS: ReadonlySet<string> = new Set(["Visit type", "Said to be with", "Internet line"]);

const VISIT_KINDS: Record<string, string> = { single: "Single", double: "Double", chain: "Chain", product_manager: "With a product manager" };

/** What a refused start of work is called where a visit names its customer: the button, in the words it is known by. */
export const STARTED_WORKING = "“I started working”";

export function metresInWords(metres: number): string {
  return metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1)} km`;
}

/** At most two decimals: a phone hands over 3.9000000953674316 for 3.9. */
function figure(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** "Altitude 3 m, heading 1°, speed 0.01 m/s. 12 readings in a minute, all the same point." or null. */
export function marksInWords(marks: ReadingMarks | null): string | null {
  if (!marks) return null;
  const said = [
    marks.altitude === null ? null : `altitude ${figure(marks.altitude)} m`,
    marks.heading === null ? null : `heading ${figure(marks.heading)}°`,
    marks.speed === null ? null : `speed ${figure(marks.speed)} m/s`,
  ].filter((part): part is string => part !== null);
  const many = marks.readings !== null && marks.points !== null && marks.readings > 1;
  const count = many ? `${marks.readings} readings in a minute, ${marks.points === 1 ? "all the same point" : `${marks.points} different points`}.` : null;
  const first = said.length > 0 ? `${said.join(", ").replace(/^./, (letter) => letter.toUpperCase())}.` : null;
  return [first, count].filter(Boolean).join(" ") || null;
}

export function mapLink(point: { lat: number; lon: number }): string {
  return `https://www.google.com/maps?q=${point.lat},${point.lon}`;
}

/**
 * A detail in pieces, each address `mapLink` wrote apart from the words. 🔴 Only that address: a detail can be the rep's own
 * comment, and an address typed there stays plain words, never a link that says it opens a map.
 */
export function splitMapLinks(value: string): Array<{ text: string; isMap: boolean }> {
  return value
    .split(/(?<!\S)(https:\/\/www\.google\.com\/maps\?q=-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?)(?!\S)/)
    .map((text, index) => ({ text, isMap: index % 2 === 1 }))
    .filter((part) => part.text !== "");
}

/** "Android phone, Firefox 162" from the request's own user agent, or null when it names nothing we can state. */
export function phoneInWords(userAgent: string | null): string | null {
  if (!userAgent) return null;
  const device = /iPhone/.test(userAgent) ? "iPhone" : /iPad/.test(userAgent) ? "iPad" : /Android/.test(userAgent) ? "Android phone" : "Computer";
  const browser = browserNameFromUserAgent(userAgent);
  if (!browser) return device;
  const mark = { Edge: /Edg(?:A|iOS|e)?\/(\d+)/, Opera: /OP[RT]\/(\d+)/, "Samsung Internet": /SamsungBrowser\/(\d+)/, Firefox: /(?:Firefox|FxiOS)\/(\d+)/, Chrome: /(?:Chrome|CriOS)\/(\d+)/, Safari: /Version\/(\d+)/ }[browser];
  const version = mark ? (userAgent.match(mark)?.[1] ?? null) : null;
  return `${device}, ${browser}${version ? ` ${version}` : ""}`;
}

export function fakeLocationNotice(facts: FakeLocationFacts, reader: "hr" | "manager"): FakeLocationNotice {
  const start = facts.subjectKind === "day_start";
  const what = start ? "start of work" : facts.subjectKind === "place" ? "validation" : "visit";
  const customer = facts.customer ?? "a new customer";
  const rows: FakeLocationNotice["rows"] = [{ label: "Who", value: `${facts.person}, ${facts.territory}` }];
  const add = (label: string, value: string | null) => {
    if (reader === "manager" && HR_ONLY_DETAILS.has(label)) return;
    if (value) rows.push({ label, value });
  };
  add("Attempt", facts.attempt);
  add("App", facts.app ?? "Not known");
  add("District manager", facts.manager);
  if (start) add("Button pressed", STARTED_WORKING);
  else add("Customer", facts.customerList ? `${customer} (${facts.customerList})` : customer);
  add("When", `${facts.at}, Cairo`);
  add("Visit type", facts.visitKind ? (VISIT_KINDS[facts.visitKind] ?? facts.visitKind) : null);
  add("Said to be with", facts.companions.join(", ") || null);
  add("Why it was refused", facts.reasons.join(" "));
  add(
    "Position the phone sent",
    `${facts.metresFromPlace === null ? "" : `${metresInWords(facts.metresFromPlace)} from the customer's saved place. `}Claimed error ${facts.accuracyMeters === null ? "not given" : `${figure(facts.accuracyMeters)} m`}. ${mapLink(facts)}`,
  );
  add("What else the phone said", marksInWords(facts.marks));
  add(
    "Last normal position",
    facts.lastOrdinary
      ? `${facts.lastOrdinary.at}, ${facts.lastOrdinary.minutesBefore <= 1 ? "a minute" : `${facts.lastOrdinary.minutesBefore} minutes`} before, ${metresInWords(facts.lastOrdinary.metresAway)} away. ${mapLink(facts.lastOrdinary)}`
      : null,
  );
  add("Phone", facts.phone);
  add("Internet line", facts.fromHome ? "The home line this person signs in from at night. The phone was at home when it sent this." : null);
  add("Products", facts.products.join(", ") || null);
  add("Comment written", facts.comment);
  add("Told", ["HR", ...facts.toldManagers].join(", "));
  const app = facts.app ? ` made by the app ${facts.app}` : "";
  const summary = `Phoenix blocked a ${what} because the phone sent a fake location${app}. The ${what} was not saved, and ${facts.person} was told why and who was told.`;
  return {
    title: `Suspicious: ${facts.person}, ${start ? STARTED_WORKING : customer}${facts.attempt ? ` (${facts.attempt.toLowerCase()})` : ""}`,
    summary,
    message: [summary, ...rows.map((row) => `${row.label}: ${row.value}`)].join("\n"),
    rows,
  };
}
