// Recruitment — how an area's name is PRINTED where an applicant reads it.
//
// The area list spells two areas in a way only we understand: "Down town", and "Giza - Giza Centers",
// which on a card read "Medical Representative — Giza - Giza Centers" (owner, 23 Dec 2026: "Fix the two
// names"). The list itself is never renamed: weekly sales, the closing and the seats all look an area up
// by that exact spelling. So the name changes only at the moment it is printed.
//
// 🔴 THE CAREERS COUNTS READ THIS TOO (`app/api/public/apply/counts/route.ts`). The website finds a card's
// applicants by looking for Phoenix's area name inside the card's title, so a name printed one way and
// counted another would show the whole region's number on that card.
//
// PURE: the browser, the picture and the routes all call it.

const PRINTED_AREA_NAMES: Readonly<Record<string, string>> = {
  "down town": "Downtown",
  "giza - giza centers": "Giza Centers",
};

/** The area's name as an applicant reads it. Every area but the two above prints as the list spells it. */
export function printedAreaName(area: string): string {
  return PRINTED_AREA_NAMES[area.trim().toLowerCase()] ?? area;
}
