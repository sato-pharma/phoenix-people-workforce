/**
 * Prospection — the doctor's own name inside what the open map calls his place, for the boxes of "Add new customer".
 *
 * The map writes a shop front, not a name: "عيادة د/ سامي فريد نوار لجراحات ومناظير الأنف", "Dr. Nader Halim - دكتور نادر
 * حليم". His name is the words after his title, up to the first that says what he does or what the place is.
 *
 * 🔴 A BOX LEFT EMPTY IS THE CHEAP MISTAKE. The sign at his door is read against what is saved, so a name the form's own
 * rules would refuse, fewer than two names, or a place with no title on it fills nothing: he writes the name himself.
 */

import { doctorFullNameProblem, EMPTY_DOCTOR_NAME, splitDoctorName, type DoctorNameParts } from "@/lib/phoenix-crm/pm-name-rules";
import { defaultCustomerType } from "@/lib/phoenix-crm/speciality-list";
import type { ProspectHandOff } from "@/lib/prospection/hand-off";
import { foldPlaceName } from "@/lib/prospection/open-places";

const TITLE = /^(?:(?:ال|لل)?(?:دكتور|دكتوره|بروفيسور|بروفسور|استاذ|استاذه)|د|اد|امد|dr|doctor|prof|professor)$/;
/** The letters of "ا.م.د" on their own, which stand before a title and never begin a name. */
const TITLE_LETTER = /^[ام]$/;
/** What ends his name: what he is, what the place is, or a "for" that opens what he treats. */
const ENDS_NAME =
  /^(?:(?:ال)?(?:استشار\S*|اخصائ\S*|اختصاص\S*|مدرس|زميل|ماجستير|دكتوراه|طبيب|جراح\S*|عياده|عيادات|مركز|مجمع|مستشفي|مستشفيات|طب|طبيه|امراض|تخصص|رئيس|عضو|فرع)|لل\S+|ل(?:طب|امراض|مرضي|جراح\S*|علاج|صحه|رعايه|حساسيه|مناظير|تشخيص|حديثي|تاخر|متابعه)|clinics?|cent(?:er|re)s?|medical|hospital|kids?|child\S*|bab(?:y|ies)|consultant|specialist|lecturer|for|of|and|md|phd|mrcp\S*|frcs|ent|ear|chest|heart|care|family|official|page)$/;
/** What he treats, whole words only: "عسكر" is a family name with "سكر" in it. */
const TREATS =
  /^و?(?:ال|لل)?(?:باطنه|باطني\S*|اطفال|اطفالك|انف|اذن|حنجره|مخ|اعصاب|مسالك|ذكوره|كبد|كلي|اوعيه|نفسي\S*|هضمي|غدد|روماتيزم|مناظير|صدريه|تخصصيه)$|^(?:p(?:a)?ediatric\S*|neuro\S*|cardio\S*|gastro\S*|uro\S*|nephro\S*|psych\S*|derma\S*|ortho\S*|diabet\S*|bariatric|laparosc\S*|surg\S*|general|internal|vascular|obesity|lactation|nutri\S*|skin|eye|nose|section)$/;
/** What he treats and a family name both, so it ends a name only once he has two. */
const TREATS_OR_FAMILY = /^و?(?:ال|لل)?(?:سكر|قلب|صدر)$/;
const LATIN_HEAD = /^(?:el|al|abd|abdel|abdul|abdal|abu|abo|abou|aboul)$/;
const LATIN_TAIL = /^(?:el|al)?(?:din|deen|dien|eldin|eldeen)$/;
/** More than this many words is a sentence, not a name. */
const MOST_WORDS = 7;

const isLatin = (word: string) => /[A-Za-z]/.test(word);

/** The map's words, each separator a "|" of its own; the hyphen of El-Nawar is no separator. */
function wordsOf(name: string): string[] {
  return name
    .normalize("NFKC")
    .replace(/[\u064B-\u0652\u0640\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, "")
    .replace(/['’]s\b/g, "")
    .replace(/(?<=\b(?:el|al|abd|abdel|abdul|abu|abo|abou|ezz))-(?=[a-z])/gi, "")
    .replace(/(?<=[A-Za-z])['’](?=[A-Za-z])/g, "")
    .replace(/(?<=[A-Za-z])(?=[\u0621-\u064A])|(?<=[\u0621-\u064A])(?=[A-Za-z])/g, " ")
    // "الدكتورمحمد" is a title and a name; "دكتورة" and "دكتوراه" are one word.
    .replace(/دكتور(?=[\u0621-\u064A]{3})/g, "دكتور ")
    .replace(/(?<=\s)[A-Za-z]\.(?=\s)/g, " ")
    .replace(/[^\p{L}\p{N}\s]+/gu, " | ")
    .split(/\s+/)
    .filter(Boolean);
}

/** "El Nawar" and "Nour El Din" written as the form takes them: one name, one word. */
function joinLatin(words: readonly string[]): string[] {
  const joined: string[] = [];
  let open = false;
  for (const word of words) {
    const lower = word.toLowerCase();
    const closes = joined.length > 0 && (open || LATIN_TAIL.test(lower));
    if (closes) joined[joined.length - 1] += word;
    else joined.push(word);
    open = LATIN_HEAD.test(lower);
  }
  // "Nour El Din": the head opened a word of its own, and the tail shows it belongs to the name before it.
  return joined.flatMap((word, at) => (LATIN_TAIL.test((joined[at + 1] ?? "").toLowerCase()) ? [word + joined[at + 1]] : at > 0 && LATIN_TAIL.test(word.toLowerCase()) ? [] : [word]));
}

function nameAfter(words: readonly string[], title: number): DoctorNameParts | null {
  let at = title;
  while (at < words.length && (words[at] === "|" || TITLE.test(foldPlaceName(words[at])) || TITLE_LETTER.test(foldPlaceName(words[at])))) at += 1;
  const taken: string[] = [];
  for (; at < words.length; at += 1) {
    const word = words[at];
    const folded = foldPlaceName(word);
    if (word === "|" || folded.length < 2 || TITLE.test(folded) || ENDS_NAME.test(folded) || TREATS.test(folded) || /\d/.test(word)) break;
    if (taken.length > 0 && isLatin(word) !== isLatin(taken[0])) break;
    if (taken.length >= 2 && TREATS_OR_FAMILY.test(folded)) break;
    taken.push(word);
  }
  if (taken.length === 0 || taken.length > MOST_WORDS) return null;
  const parts = splitDoctorName((isLatin(taken[0]) ? joinLatin(taken) : taken).join(" "));
  // Four names on the map: his first, his father's and the family name are the three the form asks for.
  const rest = splitDoctorName(parts.last);
  const three = rest.last ? { ...parts, last: rest.last } : parts;
  return doctorFullNameProblem(three) ? null : three;
}

/** His name in the form's three boxes, the Arabic writing first, or three empty boxes. */
export function doctorNameOnMap(name: string): DoctorNameParts {
  const words = wordsOf(name);
  const found = words.flatMap((word, at) => {
    const parts = TITLE.test(foldPlaceName(word)) ? nameAfter(words, at) : null;
    return parts ? [parts] : [];
  });
  return found.find((parts) => !isLatin(parts.first)) ?? found[0] ?? { ...EMPTY_DOCTOR_NAME };
}

export type NewCustomerStart = { customerType: string; listType: "AM" | "PM" | null; name: string; nameParts: DoctorNameParts; speciality: string };

/**
 * What the form opens on. A doctor is PM with his own name, a hospital AM with its own. A clinic or a centre may be
 * either, so AM or PM stays his to choose: chosen AM the place's name is there, chosen PM the doctor in it is still to be
 * written. A hospital carries no speciality on our list, whatever it is named for.
 */
export function newCustomerStart(place: Pick<ProspectHandOff, "kind" | "name" | "speciality"> | null | undefined): NewCustomerStart {
  if (!place) return { customerType: "", listType: null, name: "", nameParts: EMPTY_DOCTOR_NAME, speciality: "" };
  if (place.kind === "hospital") return { customerType: defaultCustomerType("AM"), listType: "AM", name: place.name, nameParts: EMPTY_DOCTOR_NAME, speciality: "" };
  const speciality = place.speciality ?? "";
  if (place.kind === "clinic") return { customerType: "", listType: null, name: place.name, nameParts: EMPTY_DOCTOR_NAME, speciality };
  return { customerType: defaultCustomerType("PM"), listType: "PM", name: "", nameParts: doctorNameOnMap(place.name), speciality };
}
