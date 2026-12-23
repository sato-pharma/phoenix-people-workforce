// Recruitment / ATS — the CV a Facebook applicant sends on WhatsApp joins the record their form made.
//
// Owner, 23 Dec 2026, "proceed with all ur recommendations": a person who fills in a Facebook hiring form
// and then sends their CV on WhatsApp was two people until somebody merged them.
//
// 🔴 A PHONE NUMBER STILL NEVER DECIDES WHO SOMEBODY IS (candidate-matching.ts). One handset forwards other
// people's CVs, and matching on it once put three applicants in one record. So this asks for all of it: the
// CV came from the person's own live chat, a Facebook applicant gave that very number, the name on the CV is
// theirs, their record is still open, and it holds no CV yet. One person must answer that, not two.
//
// 🔴 AND THE CV ITSELF HAS THE LAST WORD. Printing their number or their email settles it. Printing any other,
// even one the reader was unsure of, keeps the two apart, and so does a name that is only alike ("عمار" and "Omar", "Samer" and "Sameer")
// or a message forwarded from another chat, unless their number or email is on the page.
// Anything short of it, or a read that fails, leaves the CV as a record of its own, as before.

import { logError } from "@/lib/observability/log";
import { latinNameWords, samePersonNameWord } from "@/lib/phoenix-crm/signboard-name-spelling";
import { personNameWords } from "@/lib/phoenix-crm/signboard-rules";
import { normalizeEmail, normalizePhone } from "@/lib/recruitment/candidate-matching";
import { resolveCandidateFullNameFromCv } from "@/lib/recruitment/candidate-name-from-cv";
import type { ExtractedCandidateFields } from "@/lib/recruitment/cv-extraction-fields";
import { clearlyOneGivenName } from "@/lib/recruitment/given-names";
import { recruitmentDb, textOrNull } from "@/lib/recruitment/db";
import { listCandidateFilesByCandidate } from "@/lib/recruitment/files";
import type { InboundCvIntakeInput } from "@/lib/recruitment/inbound/cv-intake-service";
import { containsArabicLetter } from "@/lib/text/arabic-fold";

/**
 * What people type in front of a name: "Ph. Sara", "Eng/ Karim", "ص/ سارة", "Name: Sara". Counted as a word it is
 * everybody's given name. Any lone letter is one too, unless an apostrophe follows it: the A of "A'laa" is a letter
 * of the name. Not here: "السيد", a given name as well, and "Mrs." or "مدام", which can stand before the husband's.
 */
const TITLES = new RegExp(
  `^(?:[^\\p{L}]*(?:${[
    "\\p{L}|dr|doctor|prof|professor|ph|phd|pharm|pharma|pharmd|pharmacist|chemist|dentist|nurse|vet|eng|engineer|acc|accountant",
    "mr|ms|miss|cap|capt|captain|medical|rep|representative|bsc|sc|msc|mba|bachelor|cv|resume|of|name",
    "(?:ال)?(?:دكتور[ةه]?|صيدلي|صيدلاني[ةه]?|كيميائي[ةه]?|مهندس[ةه]?|طبيب[ةه]?|ممرض[ةه]?|محاسب[ةه]?|[اأ]خصائي[ةه]?|[اأ]ستاذ[ةه]?|كابتن|حاج[ةه]?|[اآأ]نس[ةه]|اسم)",
    "السيد[ةه]",
  ].join("|")})(?![\\p{L}'’\`]))+`,
  "iu",
);

/** One alphabet for a name in a fancy font, and no vowel marks or stretched letters: "يُسرى" and "يسـرى" are يسرى. */
const plain = (name: string) => name.normalize("NFKC").replace(/[\p{M}\p{Cf}ـ]/gu, "");

/** And nothing in front of it. */
const untitled = (name: string) => plain(name).replace(TITLES, "");

/** "Nour El Din", "Nour Eldeen" and "Noureddin" all end in one word, the way the shared rules expect it. */
const withOneElDin = (latin: string) => latin.replace(/(?:[ea]l|[eu]d)[\s-]*d(?:i|ee|ie)n(?![a-z])/gi, "eldin");

function nameWords(name: string): string[] {
  const own = untitled(name);
  return containsArabicLetter(own) ? personNameWords(own).map((part) => part.word) : latinNameWords(withOneElDin(own));
}

/** The given name as it was typed, "Abd El Rahman" and "Nour El Din" one word. Two that differ in a letter may be two brothers. */
function givenNameAsTyped(name: string): string {
  const own = untitled(name);
  // Without its title: "د. Sameer" is in English, and Sameer is not Samer.
  if (containsArabicLetter(own)) return nameWords(own)[0] ?? "";
  const bare = withOneElDin(own.normalize("NFD").replace(/[\u0300-\u036f'’`]/g, "").toLowerCase());
  const words = bare.split(/[^a-z]+/).filter((word) => latinNameWords(word).length > 0);
  let given = words.shift() ?? "";
  while (words.length > 0 && /^(?:(?:abd|ab[ou]u?)(?:[aeou]l)?|[ea]l)$/.test(given)) given += words.shift();
  return /^(?:eldin|[au]l+ah)$/.test(words[0] ?? "") ? given + words[0] : given;
}

/** The letter Egypt writes for a title, once and first, and a degree written with dots: "م. سارة", "D/ Sara", "Pharm.D Sara". */
const TITLE_LETTER = /^[^\p{L}]*(?:[دمأاص]|ph\.?d|pharm[\s.-]*d|[bm]\.?sc|\p{L}(?=\s*[/\\]))(?![\p{L}'’`])/iu;

/**
 * Only a letter stands where the given name should ("Dr. M. Adel" is Mohamed or Mona, and Adel their father), a
 * name without its dots that is a brother's as often as his sister's (يسرى is Yousry and Yousra), or "Mrs.": the
 * name after it can be her husband's.
 */
function givenNameIsUnsaid(name: string): boolean {
  const words = plain(name).replace(TITLE_LETTER, "").match(/[\p{L}'’`]+/gu) ?? [];
  const given = words.find((word) => word.length === 1 || nameWords(word).length > 0) ?? "";
  return given.length === 1 || /^(?:(?:يسر|بشر|حسن)[ىی]|mrs|madam)$/iu.test(given);
}

type SameName = (left: string, right: string) => boolean;

const sameGivenName: SameName = (left, right) => {
  const [[a], [b]] = [nameWords(left), nameWords(right)];
  return Boolean(a && b) && samePersonNameWord(a, b);
};

/** With nothing left to doubt: typed alike, or two spellings on one line of the list (given-names.ts). */
const surelySameGivenName: SameName = (left, right) =>
  ![left, right].some(givenNameIsUnsaid) &&
  clearlyOneGivenName(givenNameAsTyped(left), givenNameAsTyped(right));

/** "Aly" is Ali, "Moustafa" Mostafa, "Jamal" Gamal: their consonants are the same. For a father's name, never the person's own. */
function sameFamilyWord(left: string, right: string): boolean {
  const consonants = (word: string) => word.replace(/[aeiouy]/g, "").replace(/j/g, "g").replace(/q/g, "k");
  const bothLatin = !containsArabicLetter(left) && !containsArabicLetter(right);
  return samePersonNameWord(left, right) || (bothLatin && consonants(left) === consonants(right));
}

/**
 * Do two full names, each in Arabic or English, belong to one person? The same given name first, then every
 * other word of the shorter name inside the longer one, in order: "Mohamed Hassan" is "محمد أحمد علي حسن".
 * A father, a brother or a wife on the same handset has another given name. One word is never enough.
 */
export function sameApplicantName(left: string, right: string, same: { family?: SameName; given?: SameName } = {}): boolean {
  const { family = samePersonNameWord, given = sameGivenName } = same;
  const [short, long] = [nameWords(left), nameWords(right)].sort((a, b) => a.length - b.length);
  if (short.length < 2 || !given(left, right)) return false;
  let at = 1;
  for (const word of short.slice(1)) {
    while (at < long.length && !family(word, long[at])) at += 1;
    if (at >= long.length) return false;
    at += 1;
  }
  return true;
}

type ReadCv = { fields: ExtractedCandidateFields } | null;

type PrintedContact = { email: string | null; phone: string | null; sure: boolean };

/**
 * What the document says by itself: whose name, and which numbers and email are printed on it.
 *
 * 🔴 The CV reader fills two gaps from the CHAT, both marked unsure: a header it cannot read gets the sender's
 * profile name, and a CV with no email gets the sender's number as one (rule-extraction/identity.ts). Neither is
 * on the page, so a name that is only the chat's is no name here, and an email is one only with its "@".
 */
function printedOnTheCv(read: ReadCv, fileName: string | null | undefined, chatName: string | null | undefined) {
  const field = (key: string) => {
    const found = read?.fields?.[key];
    return { sure: found?.confidence === "high", text: typeof found?.value === "string" ? found.value.trim() : "" };
  };
  const letters = (value: string | null | undefined) => String(value ?? "").toLowerCase().replace(/[^\p{L}]/gu, "");
  const name = field("fullName");
  const isTheChats = !name.sure && letters(name.text) === letters(chatName);
  const email = field("email");
  const contacts: PrintedContact[] = [
    { email: email.text.includes("@") ? normalizeEmail(email.text) : null, phone: null, sure: email.sure },
    ...["phone", "whatsapp"].map((key) => ({ email: null, phone: normalizePhone(field(key).text), sure: field(key).sure })),
  ];
  return {
    contacts: contacts.filter((contact) => contact.email || contact.phone),
    name: resolveCandidateFullNameFromCv({
      extractedConfidence: name.sure ? "high" : "low",
      extractedName: isTheChats ? null : name.text,
      fileName,
      senderFullName: "",
    }),
  };
}

type Page = Pick<ReturnType<typeof printedOnTheCv>, "contacts" | "name">;

/** Is a number printed on both? By the last ten digits: a contact line can run two numbers together. */
function shareANumber(a: Page, b: Page): boolean {
  const oneNumber = (x: string, y: string) =>
    Math.min(x.length, y.length) >= 10 && (x.includes(y.slice(-10)) || y.includes(x.slice(-10)));
  return a.contacts.some((x) => b.contacts.some((y) => x.phone && y.phone && oneNumber(x.phone, y.phone)));
}

const shareAnEmail = (a: Page, b: Page) => a.contacts.some((x) => x.email && b.contacts.some((y) => x.email === y.email));

/**
 * Do two pages belong to one person, with nothing left to doubt? The name must be the same, always.
 *   * With a number or an email they share, a father's name may be spelled another way.
 *   * When both print a number, or both an email, and none is shared, the name has to be three words long with the
 *     given name typed alike: "Ahmed Mohamed" is half of Egypt.
 * 🔴 A shared number or email alone is nobody's proof: a sister prints the family's number, an agency prints its own
 * email on every CV it sends, and a name the reader could not read looks like no difference at all.
 */
function clearlyOnePerson(a: Page, b: Page): boolean {
  if (shareANumber(a, b) || shareAnEmail(a, b)) return sameApplicantName(a.name, b.name, { family: sameFamilyWord, given: surelySameGivenName });
  if (!sameApplicantName(a.name, b.name, { given: surelySameGivenName })) return false;
  const bothPrint = (kind: "email" | "phone") => [a, b].every((page) => page.contacts.some((contact) => contact[kind]));
  if (!bothPrint("email") && !bothPrint("phone")) return true;
  const words = Math.min(nameWords(a.name).length, nameWords(b.name).length);
  return words >= 3 && givenNameAsTyped(a.name) === givenNameAsTyped(b.name);
}

/** Two CVs sent from one phone. False is a doubt as much as a no. */
export function clearlyOnePersonsCvs(left: ReadCv, right: ReadCv, chatName: string | null): boolean {
  return clearlyOnePerson(printedOnTheCv(left, null, chatName), printedOnTheCv(right, null, chatName));
}

/**
 * Is this the CV of whoever sent it? For somebody who had sent us none until now, so theirs is the one we are
 * waiting for. Every word of their WhatsApp name is on it, given name first ("Mohamed Adel" is not Mohamed Samir);
 * or it prints the number they write from, and their given name, when WhatsApp shows one, is the one on it: a
 * brother prints that number too, "Sara Karim" is not Karim, and "S" is not nobody.
 */
export function clearlyTheSendersCv(read: ReadCv, sender: { chatName: string | null; phone: string | null }): boolean {
  const cv = printedOnTheCv(read, null, sender.chatName);
  const chatName = sender.chatName ?? "";
  const theirs = nameWords(chatName);
  if (nameWords(cv.name).length === 0) return false;
  const isTheGivenName = surelySameGivenName(chatName, cv.name);
  if (theirs.length === 1 ? isTheGivenName : sameApplicantName(chatName, cv.name, { given: surelySameGivenName })) return true;
  const phone = normalizePhone(sender.phone);
  if (!phone || !shareANumber({ contacts: [{ email: null, phone, sure: true }], name: "" }, cv)) return false;
  return isTheGivenName || (theirs.length === 0 && !givenNameIsUnsaid(chatName));
}

type FacebookApplicantRow = {
  archived_at: string | null;
  cv_external_url: string | null;
  email: string | null;
  full_name: string | null;
  id: string;
  phone_norm: string | null;
  status: string | null;
  whatsapp: string | null;
};

const COLUMNS = "id,full_name,status,archived_at,cv_external_url,email,phone_norm,whatsapp";

/** Everybody a Facebook form brought in who gave this number, as their phone or as their WhatsApp. */
async function facebookApplicantsOnNumber(phoneNorm: string): Promise<FacebookApplicantRow[]> {
  const onFacebook = () => recruitmentDb().from("ats_candidates").select(COLUMNS).eq("source", "facebook");
  // The WhatsApp answer is kept as typed, spaces and all, so it is found by its digits and then compared whole.
  const typed = `%${phoneNorm.slice(-10).split("").join("%")}%`;
  const [byPhone, byWhatsApp] = await Promise.all([
    onFacebook().eq("phone_norm", phoneNorm),
    onFacebook().ilike("whatsapp", typed),
  ]);
  if (byPhone.error) throw byPhone.error;
  if (byWhatsApp.error) throw byWhatsApp.error;
  const rows = [
    ...((byPhone.data ?? []) as FacebookApplicantRow[]),
    ...((byWhatsApp.data ?? []) as FacebookApplicantRow[]).filter((row) => normalizePhone(row.whatsapp) === phoneNorm),
  ];
  return [...new Map(rows.map((row) => [row.id, row])).values()];
}

/** Is this CV the applicant's own? Their number or email, read for sure, is proof; without it, nothing may speak against. */
function isTheirCv(row: FacebookApplicantRow, cv: ReturnType<typeof printedOnTheCv>, forwarded: boolean): boolean {
  const name = row.full_name ?? "";
  if (!sameApplicantName(name, cv.name)) return false;
  const theirEmail = normalizeEmail(row.email);
  // By their last ten digits: a CV's contact line can run two numbers together.
  const theirNumbers = [row.phone_norm, normalizePhone(row.whatsapp)].flatMap((phone) =>
    phone && phone.length >= 10 ? [phone.slice(-10)] : [],
  );
  const isTheirs = ({ email, phone }: PrintedContact) =>
    email ? email === theirEmail : theirNumbers.some((number) => phone?.includes(number));
  if (cv.contacts.some((contact) => contact.sure && isTheirs(contact))) return true;
  return cv.contacts.every(isTheirs) && !forwarded && givenNameAsTyped(name) === givenNameAsTyped(cv.name);
}

/** The Facebook applicant this WhatsApp CV belongs to, or null. Never throws: a doubt is a separate record. */
export async function facebookApplicantForCv(
  input: Pick<
    InboundCvIntakeInput,
    "attachment" | "bulkArrival" | "candidate" | "channel" | "identitySource" | "rawMetadata" | "senderDisplayName"
  >,
  read: ReadCv,
): Promise<string | null> {
  if (input.channel !== "whatsapp" || input.identitySource === "cv" || input.bulkArrival) return null;
  const phoneNorm = normalizePhone(input.candidate.phone);
  const cv = printedOnTheCv(read, input.attachment?.fileName, input.senderDisplayName);
  if (!phoneNorm || phoneNorm.length < 10 || !cv.name) return null;
  try {
    const theirs = (await facebookApplicantsOnNumber(phoneNorm)).filter(
      (row) =>
        !row.archived_at &&
        row.status !== "rejected" &&
        row.status !== "hired" &&
        !textOrNull(row.cv_external_url) &&
        isTheirCv(row, cv, input.rawMetadata?.forwarded === true),
    );
    if (theirs.length === 0) return null;
    const files = await listCandidateFilesByCandidate(theirs.map((row) => row.id));
    const waiting = theirs.filter((row) => !(files.get(row.id) ?? []).some((file) => (file.kind || "cv") === "cv"));
    return waiting.length === 1 ? waiting[0].id : null;
  } catch (error) {
    logError("The Facebook applicant lookup failed; the WhatsApp CV was filed as its own record", {
      error,
      labels: { event: "facebook_cv_join_lookup_failed" },
    });
    return null;
  }
}
