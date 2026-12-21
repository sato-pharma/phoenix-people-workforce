/**
 * THE CLINIC'S ADDRESS PICKS THE BRICK WHEN IT NAMES ONE OF THE REP'S OWN BRICKS (owner, 2026-12-21:
 * "Address picks the brick").
 *
 * A brick has one centre point and no border, so a clinic between two centres used to go to the
 * slightly closer one even when Google's address named the other. Measured that evening on Mohamed
 * Hamed's Cairo East 1 list: Dr. محمود ربيع عصمت sat in "Ain Shams Sharkeya" and was filed in المطريه
 * because its centre was 82 m nearer than عين شمس الشرقيه's; "Arab Al Hoson" went to عين شمس الغربيه
 * and "tomanbay" to حدائق الزيتون the same way.
 *
 * Pure, no I/O. It reads ONE part of Google's formatted address — the NEIGHBOURHOOD, the part just
 * before the district — and says which brick that part names, if exactly one does. Every guard below
 * stops a wrong move the sample showed:
 *   - the district itself is never read: "Zeitoun", "El Matareya" and "Ain Shams" are whole qisms,
 *     and reading them would pull every Toman Bay clinic into الزيتون and every Ain Shams West clinic
 *     into المطريه;
 *   - the street, the building and the plus code ("Mohamedan Light Hospital (Ain Shams)",
 *     "74 Al Mataria St") come before the neighbourhood and are never read;
 *   - the neighbourhood must BE the brick's name, never merely contain it: "Al Matareyah Al Bahreyah"
 *     (North Matareya) does not name المطريه, and "El-Zaytoun Sharkeya" does not name الزيتون —
 *     the same rule the sales importer keeps for "X شرقي / بحري" (address-brick.ts, REJECT_AFTER);
 *   - a part holding a digit or a "+" is a house number or a plus code, never a neighbourhood;
 *   - a governorate Google writes twice ("Shubra Al Kheimah, القليوبية، Al-Qalyubia Governorate") is
 *     taken off with the governorate part, so the district is never read as the neighbourhood;
 *   - a brick whose Google name covers more ground than the brick (`GOOGLE_NAME_WIDER_THAN_BRICK`) is
 *     never named — Google calls Tima's own streets "Salamoun".
 * The distance the named brick may lie at is brick-geo.ts's (`fileBrickForPoint`): the trust radius
 * when a brick is trusted there, so a namesake 8 km off ("Al Munib, Abu El Numrus" is not Giza's
 * المنيب) never pulls a clinic away from the centre it sits on.
 *
 * Google writes the neighbourhood in English or Arabic ("Ain Shams Sharkeya", "الزيتون الشرقية"),
 * and the brick master is Arabic, so both are reduced to one consonant key (`placeNameKey`):
 * articles and vowels dropped, the letters Egyptian transliteration swaps folded together
 * (ق/q/k, ج/j/g, ث/th/t, ذ ظ ز/z), a closing ه / ة / "-ah" dropped, doubled letters collapsed.
 * "Ain Shams Sharkeya" and "عين شمس الشرقيه" are both `nšmsšrk`; "tomanbay" and "طومان باى" are
 * both `tmnb`.
 */

/** A brick the address may name: its id and its Arabic name as the brick master holds it. */
export type NameableBrick = { readonly brickId: string; readonly brickName: string | null };

const ARABIC_LETTER: Readonly<Record<string, string>> = {
  ب: "b",
  ت: "t",
  ث: "t",
  ج: "g",
  ح: "h",
  خ: "x",
  د: "d",
  ذ: "z",
  ر: "r",
  ز: "z",
  س: "s",
  ش: "š",
  ص: "s",
  ض: "d",
  ط: "t",
  ظ: "z",
  غ: "ɣ",
  ف: "f",
  ق: "k",
  ك: "k",
  ل: "l",
  م: "m",
  ن: "n",
  ه: "h",
  ة: "h",
  // ا أ إ آ ء ئ ؤ ع و ي ى are vowels or glides in Google's spelling, and are dropped.
};

/** Google's article spellings, sun letters included ("Ash Shamaleyah", "Ad Doqi", "Az Zahraa"). */
const LATIN_ARTICLES = new Set(["al", "el", "il", "ad", "an", "ar", "as", "ash", "at", "az", "ed", "en", "er", "es", "esh", "et", "ez"]);

const isArabic = (token: string) => /[\u0600-\u06ff]/u.test(token);

function arabicTokenKey(raw: string): string {
  let token = raw.replace(/[\u064b-\u065f\u0670\u0640]/gu, "");
  if (token.length >= 4 && token.startsWith("ال")) token = token.slice(2);
  token = token.replace(/[هة]$/u, "");
  let key = "";
  for (const letter of token) {
    if (/\d/u.test(letter)) key += letter;
    else if (/[٠-٩]/u.test(letter)) key += String(letter.charCodeAt(0) - 0x660);
    else key += ARABIC_LETTER[letter] ?? "";
  }
  return key;
}

function latinTokenKey(raw: string): string {
  let token = raw.toLowerCase();
  if (LATIN_ARTICLES.has(token)) return "";
  // A closing "-ah", "-eh", "-yah" is the Arabic ة / ه, which the Arabic side drops too.
  token = token.replace(/([aeiouy])h$/u, "$1");
  token = token
    .replace(/sh/gu, "š")
    .replace(/kh/gu, "x")
    .replace(/gh/gu, "ɣ")
    .replace(/th/gu, "t")
    .replace(/dh/gu, "z")
    .replace(/ph/gu, "f")
    .replace(/[qc]/gu, "k")
    .replace(/j/gu, "g")
    .replace(/[aeiouyw]/gu, "");
  return token.replace(/[^a-z0-9šxɣ]/gu, "");
}

/** One spelling-free key for a place name, in either script. Empty when nothing is left of it. */
export function placeNameKey(value: string | null | undefined): string {
  const tokens = String(value ?? "")
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const key = tokens.map((token) => (isArabic(token) ? arabicTokenKey(token) : latinTokenKey(token))).join("");
  return key.replace(/(.)\1+/gu, "$1");
}

const BIDI_MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;
const COUNTRY = /^(egypt|مصر)$/iu;
const GOVERNORATE = /governorate|^محافظ[ةه]/iu;

/**
 * The governorates whose name is no city's or district's, which Google sometimes writes a second time,
 * bare, before the governorate part: "92 Ahmed Oraby, Shubra Al Kheimah, القليوبية، Al-Qalyubia
 * Governorate". Read as the district, it made "Shubra Al Kheimah" the neighbourhood and filed a
 * بيجام clinic in شبرا الخيمه (21 Dec 2026). A governorate named after its capital (الجيزة, سوهاج,
 * أسيوط …) is never on this list: there the bare name IS the district ("Faisal, Al Giza, Giza Governorate").
 * Matched by SPELLING, never by the consonant key: "Menouf" (a district) and "Monufia" share one key.
 */
const bareSpelling = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064b-\u065f\u0670\u0640]/gu, "")
    .replace(/[أإآ]/gu, "ا")
    .replace(/ى/gu, "ي")
    .replace(/^(?:al|el)[\s-]+/u, "")
    .replace(/^ال/u, "")
    .replace(/[ةه]$/u, "")
    .replace(/[\s-]+/gu, " ")
    .trim();
const NON_CITY_GOVERNORATES = new Set(
  [
    "القليوبية",
    "Qalyubia",
    "Qalyubiyah",
    "الشرقية",
    "Sharqia",
    "Sharkia",
    "الدقهلية",
    "Dakahlia",
    "الغربية",
    "Gharbia",
    "المنوفية",
    "Monufia",
    "Menofia",
    "البحيرة",
    "Beheira",
    "البحر الأحمر",
    "Red Sea",
    "الوادي الجديد",
    "New Valley",
    "شمال سيناء",
    "North Sinai",
    "جنوب سيناء",
    "South Sinai",
  ].map(bareSpelling),
);
const isBareGovernorate = (part: string) => NON_CITY_GOVERNORATES.has(bareSpelling(part));

/**
 * The neighbourhood part of a Google formatted address: the part just before the district, once the
 * country and the governorate are taken off the end. Null when the address has no part before the
 * district, or that part is a house number, a street number or a plus code.
 */
export function addressNeighbourhood(address: string | null | undefined): string | null {
  const parts = String(address ?? "")
    .replace(BIDI_MARKS, "")
    .split(/[,،]/u)
    .map((part) => part.trim())
    .filter(Boolean);
  while (parts.length > 0 && COUNTRY.test(parts[parts.length - 1])) parts.pop();
  // 🔴 No governorate part, no reading: without it the last part may be the city or the district, and
  // the part before it a district too (68 of 10,361 live addresses on 21 Dec 2026, "595J+RP El Marg").
  if (parts.length === 0 || !GOVERNORATE.test(parts[parts.length - 1])) return null;
  while (parts.length > 0 && (GOVERNORATE.test(parts[parts.length - 1]) || isBareGovernorate(parts[parts.length - 1]))) parts.pop();
  // What is left ends with the district; the neighbourhood is the part before it.
  if (parts.length < 2) return null;
  const neighbourhood = parts[parts.length - 2];
  if (/[\d٠-٩+]/u.test(neighbourhood)) return null;
  return neighbourhood;
}

/** A brick name as an address would say it: the part before " - " ("باب الشعريه - القاهرة شرق 1"). */
const spokenBrickName = (name: string) => name.split(/\s+-\s+/u)[0];

/** The shortest key that may name a brick: two letters match too much by chance. */
const MIN_KEY_LENGTH = 3;

/**
 * 🔴 THE BRICKS WHOSE NAME GOOGLE GIVES TO MORE GROUND THAN THE BRICK HOLDS — an address never picks
 * them, and the nearest centre decides as before. Each was found on the 21 Dec 2026 re-file, against
 * the company's own pharmacy filing (`source_of_sales_customer_map`), never by a guess:
 *   - سلامون (Sohag 1): Google calls Tima's own streets "Salamoun" — El-Geish, El-Itihad, El-Thawra,
 *     El Gomhoreya — and the طما brick holds those streets' pharmacies ("ش الجيش - طما",
 *     "ش الاتحاد - طما", "ش الجمهورية - طما"), while سلامون's 22 are the village itself. Read, it
 *     would have moved 47 Tima doctors out of طما.
 *   - بيجام (Qalyubia): of the company's pharmacies whose address says بيجام, 51 are filed in
 *     شبرا الخيمه and 28 in بيجام — 43 doctors would have moved.
 *   - ميت يزيد (Sharqia): 11 in منيا القمح, 7 in ميت يزيد — 4 doctors would have moved.
 * A brick joins this list only when the company files MORE pharmacies that carry its name in the
 * brick the address would move them out of than in the brick itself.
 */
export const GOOGLE_NAME_WIDER_THAN_BRICK: ReadonlySet<string> = new Set(["B164-4", "B38-59", "B211-11"]);

/**
 * The ONE brick among `candidates` that the address's neighbourhood names, or null — when the address
 * has no neighbourhood, when it names none of them, when it names more than one (two bricks with one
 * spoken name are never told apart by a guess), and when the one it names is a brick whose Google
 * name covers more than the brick (`GOOGLE_NAME_WIDER_THAN_BRICK`).
 */
export function brickNamedByAddress<T extends NameableBrick>(
  address: string | null | undefined,
  candidates: readonly T[],
): T | null {
  const key = placeNameKey(addressNeighbourhood(address));
  if (key.length < MIN_KEY_LENGTH) return null;
  const named = candidates.filter(
    (candidate) =>
      candidate.brickName && !GOOGLE_NAME_WIDER_THAN_BRICK.has(candidate.brickId) && placeNameKey(spokenBrickName(candidate.brickName)) === key,
  );
  const distinct = new Set(named.map((candidate) => candidate.brickId));
  return distinct.size === 1 ? named[0] : null;
}
