// Web addresses spelled almost like satopharma.com (owner, 26 Dec 2026, "BUILD 210"). The spellings to ask
// about, and the words he reads when one of them turns up. Pure: the asking is in lookalike-watch.ts.
//
// 🔴 An address on this list EXISTS. It is never called a fraud, a fake or a copy: most belong to ordinary
// companies with a similar name, and Phoenix cannot see who owns one.

import { formatDateOnly } from "@/lib/date-only";

export const COMPANY_DOMAIN = "satopharma.com";
const NAME = "satopharma";

/** The keys beside each letter of the name on a keyboard: a slip of the finger. */
const BESIDE: Record<string, string> = { a: "qwsz", h: "gybnj", m: "njk", o: "iklp", p: "ol", r: "edft", s: "awedxz", t: "rfgy" };

/** What passes for the same letters at a glance. */
const ALIKE: [string, string][] = [
  ["a", "4"], ["a", "e"], ["o", "0"], ["o", "u"], ["s", "5"], ["s", "z"], ["t", "7"], ["t", "tt"],
  ["m", "rn"], ["m", "nn"], ["p", "b"], ["h", "n"], ["ph", "f"],
];

/** Words somebody would add to look like one of our own sites. */
const ADDED = ["egypt", "eg", "jobs", "careers", "hr", "online", "group", "store"];

/** The right name under another ending. */
const ENDINGS = [
  "net", "org", "co", "info", "eg", "com.eg", "online", "shop", "store", "site", "xyz", "io",
  "app", "me", "biz", "pharmacy", "health", "jobs", "ae", "sa", "cm", "om",
];

/** Every address the weekly check asks about, and never our own. */
export function lookalikeNames(): string[] {
  const names = new Set<string>();
  for (let i = 0; i < NAME.length; i += 1) {
    const before = NAME.slice(0, i);
    const letter = NAME[i]!;
    const after = NAME.slice(i + 1);
    names.add(before + after);
    names.add(before + letter + letter + after);
    if (after) names.add(before + after[0] + letter + after.slice(1));
    for (const key of BESIDE[letter] ?? "") {
      names.add(before + key + after);
      names.add(before + key + letter + after);
    }
    if ("aeiou".includes(letter)) for (const vowel of "aeiou") names.add(before + vowel + after);
    if (i > 0) names.add(`${before}-${letter}${after}`);
    for (const [ours, theirs] of ALIKE) if (NAME.startsWith(ours, i)) names.add(before + theirs + NAME.slice(i + ours.length));
  }
  for (const word of ADDED) {
    names.add(NAME + word);
    names.add(`${NAME}-${word}`);
  }
  names.delete(NAME);
  return [...[...names].map((name) => `${name}.com`), ...ENDINGS.map((ending) => `${NAME}.${ending}`)];
}

export type Lookalike = {
  domain: string;
  firstSeenAt: string;
  /** When it was first seen able to receive email, or null. */
  mailSince: string | null;
  registeredOn: string | null;
};

/** It was on the list already, and since then it became able to receive email. */
const gainedEmail = (one: Lookalike) => Boolean(one.mailSince && Date.parse(one.mailSince) > Date.parse(one.firstSeenAt));

function lineFor(one: Lookalike): string {
  if (gainedEmail(one)) return `${one.domain} was already on the list. It can now receive email.`;
  const day = formatDateOnly(one.registeredOn, "en-GB", { day: "numeric", month: "short", year: "numeric" }, "");
  const when = day ? `registered on ${day}` : "registration day not known";
  return `${one.domain}: ${when}, ${one.mailSince ? "and it can receive email" : "no email set up yet"}.`;
}

export function lookalikeNotice(found: readonly Lookalike[]): { message: string; title: string } {
  const [first] = found;
  const title =
    found.length > 1
      ? `${found.length} web addresses look like ${COMPANY_DOMAIN}`
      : gainedEmail(first!)
        ? `${first!.domain} looks like ${COMPANY_DOMAIN} and can now receive email`
        : `A new web address looks like ${COMPANY_DOMAIN}: ${first!.domain}`;
  return {
    message: [
      ...found.map(lineFor),
      "Phoenix cannot see who owns it, and it may be an ordinary company. Unless you bought it, an email from it is not from Sato Pharma.",
    ].join("\n"),
    title,
  };
}
