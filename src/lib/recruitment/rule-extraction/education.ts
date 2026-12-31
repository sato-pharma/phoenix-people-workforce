// Recruitment / ATS — the education block, plus the list sections (skills, languages, courses).
//
// Education is the rule engine's best structured field after contact details: 82% of the careers
// inbox has a literal EDUCATION heading, 77% names a university, and the vocabulary is small and
// closed — there are only so many Egyptian universities, faculties, degrees and grades. Section
// scoping does the heavy lifting: "Cairo University" appearing in a duty bullet is not where the
// candidate studied, and only the education section is consulted.

import {
  DEGREE_KEYWORDS,
  DEGREE_QUALIFIER_KEYWORDS,
  EGYPT_UNIVERSITIES,
  FACULTY_KEYWORDS,
  FACULTY_KEYWORDS_WEAK,
  GRADE_KEYWORDS,
  LANGUAGE_KEYWORDS,
  LANGUAGE_PROFICIENCY,
} from "@/lib/recruitment/rule-extraction/dictionaries";
import type { EducationParts } from "@/lib/recruitment/rule-extraction/education-line";
import { isOngoingEducationLine, splitEducationLine } from "@/lib/recruitment/rule-extraction/education-line";
import { containsPhrase, indexOfPhrase, matchDictionary } from "@/lib/recruitment/rule-extraction/patterns";
import { high, low } from "@/lib/recruitment/rule-extraction/result";
import type { CvSection } from "@/lib/recruitment/rule-extraction/sections";
import { linesOfKind, textOfKind } from "@/lib/recruitment/rule-extraction/sections";
import type { ExtractedField } from "@/lib/recruitment/cv-extraction-fields";

// ---------------------------------------------------------------------------
// Education
// ---------------------------------------------------------------------------

/** Title-cases a dictionary hit so the record reads "Cairo University", never "cairo university". */
function titleCase(value: string): string {
  return value
    .split(" ")
    .map((word) => (word.length > 2 ? word[0]!.toUpperCase() + word.slice(1) : word))
    .join(" ");
}

export function findUniversity(sections: readonly CvSection[]): ExtractedField<string> | null {
  const text = textOfKind(sections, "education");
  if (!text) return null;
  // Longest first: "Misr University for Science and Technology" must beat the "university" inside it.
  for (const name of [...EGYPT_UNIVERSITIES].sort((a, b) => b.length - a.length)) {
    if (containsPhrase(text, name)) return high(name.length <= 4 ? name.toUpperCase() : titleCase(name));
  }
  // An unknown institution still names itself on the line that says "University".
  const line = linesOfKind(sections, "education").find((candidate) => /universit|academy|institute|جامعة/i.test(candidate));
  return line && line.length <= 90 ? low(line.trim()) : null;
}

// The dashes a CV writes ("Bachelor of Arts – Damanhur University – 2026") are already folded to a
// plain hyphen by normalizeCvText before any rule sees this text — see rule-extraction/normalize.ts
// (DASHES). So a bare "-" is the only dash variant either pattern below needs to recognise.
//
// Both patterns capture lazily up to the FIRST thing that plainly ends a degree title or a labeled
// value — a dash, a comma, an opening paren, "from"/"at"/"university"/"academy"/"institute", a slash
// or newline, or the end of the text — so "Bachelor of Arts – Damanhur University" stops at "Arts"
// rather than swallowing the institution name that follows it.

/**
 * The word(s) right after "Bachelor of/in" (or Master/Diploma/PhD/Licence) — what a degree TITLE
 * calls the faculty when the CV never writes "Faculty of X" as a line of its own. "Bachelor of Arts"
 * is the common case a CV actually uses instead of ever spelling out "Faculty of Arts".
 */
const DEGREE_QUALIFIER_LINE =
  /\b(?:bachelor(?:'s)?|licence|master(?:'s)?|diploma|ph\.?\s?d\.?|doctorate|b\.?\s?sc\.?|m\.?\s?sc\.?)\s+(?:degree\s+)?(?:of|in)\s+([A-Za-z][A-Za-z\s&']{1,45}?)(?=\s*[-|,(]|\s+(?:from|at|university|academy|institute)\b|[\n/]|$)/i;

/**
 * A labeled department/major line — "Department: Archaeology", "Major: Chemistry" — a transcript-style
 * CV uses instead of, or alongside, naming its faculty by name.
 */
const DEPARTMENT_LABEL_LINE =
  /\b(?:department|dept\.?|major|specialization|specialisation|field of study)\s*(?:of|:|-)\s*([A-Za-z][A-Za-z\s&']{1,45}?)(?=\s*[-|,(]|\s+(?:from|at|university|academy|institute)\b|[\n/]|$)/i;

/**
 * The DEGREE_QUALIFIER_KEYWORDS entry contained in `text`, longest alias first.
 *
 * Flattened and re-sorted per call rather than once at module load: the list is a handful of short
 * entries, so the cost is negligible, and doing it here (rather than trusting DEGREE_QUALIFIER_KEYWORDS'
 * own declaration order) is what guarantees "Computer Science" is read whole before the generic
 * "Science" sitting inside it, the same specific-before-generic reasoning findFaculty's own dictionary
 * scan below already relies on.
 */
function matchDegreeQualifier(text: string): string | null {
  const flattened = DEGREE_QUALIFIER_KEYWORDS.flatMap((entry) =>
    entry.aliases.map((alias) => ({ alias, canonical: entry.canonical })),
  ).sort((a, b) => b.alias.length - a.alias.length);
  for (const { alias, canonical } of flattened) {
    if (containsPhrase(text, alias)) return canonical;
  }
  return null;
}

/**
 * The faculty named in the education section.
 *
 * "Faculty of Pharmacy" is unambiguous and is trusted outright. A bare "Pharmacy" is not — it is an
 * ordinary word that can turn up in an education section for reasons that have nothing to do with
 * the candidate's own faculty, so it is only offered at LOW confidence: enough to show a reviewer,
 * never enough to overwrite a candidate's real faculty gone unwritten. See FACULTY_KEYWORDS_WEAK in
 * dictionaries.ts for the incident this split fixes.
 */
export function findFaculty(sections: readonly CvSection[]): ExtractedField<string> | null {
  const text = textOfKind(sections, "education");
  if (!text) return null;
  for (const name of [...FACULTY_KEYWORDS].sort((a, b) => b.length - a.length)) {
    if (containsPhrase(text, name)) return high(titleCase(name));
  }

  // The dictionary above only catches a CV that names its faculty the way a SECTION HEADING would.
  // Just as many name it the way a degree TITLE does ("Bachelor of Arts") or a transcript LABEL does
  // ("Department: Archaeology") — see the two patterns above. Read from the actual document, against
  // the same closed vocabulary, so these stay HIGH confidence exactly like the dictionary scan above.
  const degreeQualifier = DEGREE_QUALIFIER_LINE.exec(text)?.[1];
  const fromDegreeTitle = degreeQualifier ? matchDegreeQualifier(degreeQualifier) : null;
  if (fromDegreeTitle) return high(fromDegreeTitle);

  const department = DEPARTMENT_LABEL_LINE.exec(text)?.[1]?.trim();
  if (department) {
    const fromDepartment = matchDegreeQualifier(department);
    if (fromDepartment) return high(fromDepartment);
    // Named a real department, just not one of the disciplines either dictionary recognises
    // ("Marketing", "Human Resources Management" — real strings in this corpus). Still worth keeping
    // at LOW confidence, the same treatment findUniversity gives an institution line it cannot
    // validate: a human sees exactly what the CV said instead of an empty field.
    if (department.length <= 60) return low(titleCase(department));
  }

  // Last resort: a bare word that MIGHT name a faculty but is also ordinary vocabulary (a training
  // rotation, a former employer, a course title). Kept separate and LOW so it never outranks an
  // explicit signal above — see FACULTY_KEYWORDS_WEAK in dictionaries.ts for the incident this fixes.
  for (const name of [...FACULTY_KEYWORDS_WEAK].sort((a, b) => b.length - a.length)) {
    if (containsPhrase(text, name)) return low(titleCase(name));
  }

  return null;
}

export function findDegree(sections: readonly CvSection[]): ExtractedField<string> | null {
  const text = textOfKind(sections, "education");
  if (!text) return null;
  const matched = matchDictionary(text, DEGREE_KEYWORDS);
  return matched ? high(matched) : null;
}

/** "Overall Grade: C+", "GPA: B" — the letter grades of the credit-hour faculties, only where labelled as one. */
const LETTER_GRADE = /(?:[Gg]rade|GRADE|GPA|التقدير|تقدير)\s*[:\-–]?\s*([A-D][+-]?)(?![\p{L}\p{N}+-])/u;
const PROJECT_GRADE = /project|مشروع/i;

export function findGrade(sections: readonly CvSection[]): ExtractedField<string> | null {
  // The graduation PROJECT has a grade of its own, usually beside the real one and usually better:
  // "Overall Grade: C+ | Graduation Project: Excellent" was filed as Excellent (31 Dec 2026).
  const text = textOfKind(sections, "education")
    .split(/[\n|•;,]|\.\s/)
    .filter((part) => !PROJECT_GRADE.test(part))
    .join("\n");
  if (!text) return null;
  // Only when the CV frames it as a grade. "Good" is an ordinary English word and would otherwise
  // match a sentence about good communication skills.
  if (!/grade|gpa|estimate|التقدير|تقدير/i.test(text)) return null;
  const matched = matchDictionary(text, GRADE_KEYWORDS) ?? LETTER_GRADE.exec(text)?.[1] ?? null;
  return matched ? high(matched) : null;
}

/**
 * Graduation year — the LATEST plausible year in the education section.
 *
 * Latest, because the section routinely carries a range ("2015 - 2019") and the qualification is
 * dated by when it finished. Bounded to the last fifty years and to no later than next year, so a
 * stray phone fragment or a course code cannot be read as a date. A line describing an ONGOING
 * degree ("2023 – Present") contributes no year at all — its start year is not a graduation.
 */
export function findGraduationYear(sections: readonly CvSection[]): ExtractedField<number> | null {
  const text = textOfKind(sections, "education");
  if (!text) return null;
  const thisYear = new Date().getUTCFullYear();
  const years = text
    .split("\n")
    .filter((line) => !isOngoingEducationLine(line))
    .flatMap((line) => [...line.matchAll(/\b(19[7-9]\d|20[0-4]\d)\b/g)].map((match) => Number(match[1])))
    .filter((year) => year >= thisYear - 50 && year <= thisYear + 1);
  if (years.length === 0) return null;
  return high(Math.max(...years));
}

export type EducationEntry = EducationParts;

/**
 * One entry per line of the education section that names an institution or a degree, each line taken
 * apart into degree, field of study, university, year and grade — see splitEducationLine. A line that
 * will not split cleanly is stored the way it always was: the whole line under the university.
 */
export function extractEducationHistory(sections: readonly CvSection[]): EducationEntry[] {
  const entries: EducationEntry[] = [];
  for (const line of linesOfKind(sections, "education")) {
    const hasInstitution = /universit|academy|institute|college|school|جامعة|معهد|أكاديمية/i.test(line);
    const degree = matchDictionary(line, DEGREE_KEYWORDS);
    if (!hasInstitution && !degree) continue;
    entries.push(splitEducationLine(line));
  }
  return entries;
}

// ---------------------------------------------------------------------------
// Skills, languages, certifications
// ---------------------------------------------------------------------------

/** Splits a skills block into items, whether it is one per line or comma/bullet separated. */
function splitListItems(lines: readonly string[]): string[] {
  const items: string[] = [];
  for (const line of lines) {
    const cleaned = line.replace(/^[•\-–—*]\s*/, "").trim();
    if (!cleaned) continue;
    // A long prose line is a sentence about the candidate, not a list of skills.
    if (cleaned.length > 120) continue;
    const parts = cleaned.includes("•")
      ? cleaned.split("•")
      : /[,;|]/.test(cleaned) && cleaned.length > 24
        ? cleaned.split(/[,;|]/)
        : [cleaned];
    for (const part of parts) {
      const item = part.replace(/^[•\-–—*\s]+|[\s.]+$/g, "").trim();
      if (item.length >= 2 && item.length <= 60) items.push(item);
    }
  }
  return [...new Set(items)];
}

export function findSkills(sections: readonly CvSection[]): ExtractedField<Array<Record<string, unknown>>> | null {
  const items = splitListItems(linesOfKind(sections, "skills"));
  if (items.length === 0) return null;
  // Capped: a CV that lists sixty "skills" is listing adjectives, and a review board cannot show
  // them all usefully.
  return high(items.slice(0, 30).map((name) => ({ name })));
}

export function findCertifications(sections: readonly CvSection[]): ExtractedField<Array<Record<string, unknown>>> | null {
  const items = splitListItems(linesOfKind(sections, "certifications"));
  if (items.length === 0) return null;
  return high(
    items.slice(0, 20).map((name) => {
      const year = /\b(19[7-9]\d|20[0-4]\d)\b/.exec(name);
      return year ? { name: name.replace(year[0], "").replace(/[(),\s]+$/, "").trim(), year: Number(year[1]) } : { name };
    }),
  );
}

/** Where on the line each language it names begins and ends, in the order they are printed. */
function languageSpans(line: string): Array<{ readonly start: number; readonly end: number; readonly aliases: readonly string[] }> {
  return LANGUAGE_KEYWORDS.flatMap(({ aliases }) => {
    const found = aliases
      .map((alias) => ({ aliases, end: indexOfPhrase(line, alias) + alias.length, start: indexOfPhrase(line, alias) }))
      .filter((span) => span.start >= 0)
      .sort((a, b) => a.start - b.start);
    return found.slice(0, 1);
  }).sort((a, b) => a.start - b.start);
}

/**
 * The part of a line that speaks about one language.
 *
 * "Arabic: Native | English: Upper-Intermediate" is one line about two languages, and reading the whole line for
 * each filed the English as Native too (31 Dec 2026). A line that names one language is read whole. Otherwise the
 * piece between separators is read, and where that piece still names several, the words between this language and
 * its neighbour: after it ("Arabic Native English Good"), or before it when the line leads with a level ("Native
 * Arabic and fluent English"). A language with no level of its own in that part is left without one, never given
 * its neighbour's.
 */
function partAboutLanguage(line: string, aliases: readonly string[]): string {
  if (languageSpans(line).length < 2) return line;
  const piece = line.split(/[|•;,،/]/).find((part) => aliases.some((alias) => containsPhrase(part, alias))) ?? line;
  const spans = languageSpans(piece);
  if (spans.length < 2) return piece;
  const own = spans.findIndex((span) => span.aliases === aliases);
  const levelComesFirst = matchDictionary(piece.slice(0, spans[0]!.start), LANGUAGE_PROFICIENCY) !== null;
  return levelComesFirst
    ? piece.slice(spans[own - 1]?.end ?? 0, spans[own]!.end)
    : piece.slice(spans[own]!.start, spans[own + 1]?.start);
}

/**
 * Languages, with the level where the CV states one, under the key the form shows: `level`. Until 31 Dec 2026 it
 * was written as `proficiency`, which no screen reads, so 789 levels were stored and none was ever seen.
 *
 * Driven by the language dictionary rather than by splitting the block into items: the section is
 * written as "Arabic: Native", "English (Very Good)", or a two-column table that collapses
 * unpredictably, and looking for the nine languages anyone actually lists is far more robust than
 * parsing whichever layout this CV used.
 */
export function findLanguages(sections: readonly CvSection[]): ExtractedField<Array<Record<string, unknown>>> | null {
  const lines = linesOfKind(sections, "languages");
  if (lines.length === 0) return null;

  const found: Array<Record<string, unknown>> = [];
  for (const entry of LANGUAGE_KEYWORDS) {
    const line = lines.find((candidate) => entry.aliases.some((alias) => containsPhrase(candidate, alias)));
    if (!line) continue;
    // The level is read from the same line only — the word "Native" three lines down belongs to
    // whichever language is printed beside it, not to this one.
    const level = matchDictionary(partAboutLanguage(line, entry.aliases), LANGUAGE_PROFICIENCY);
    found.push(level ? { language: entry.canonical, level } : { language: entry.canonical });
  }
  return found.length > 0 ? high(found) : null;
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

/**
 * The candidate's own professional summary, copied verbatim.
 *
 * Verbatim is the point: this field exists to show a reviewer how the candidate describes
 * themselves, so paraphrasing it — which is what an AI would do — actively destroys its value.
 */
// Stored whole, never abbreviated: the owner's standing rule is that text is not truncated with an
// ellipsis anywhere a human will read it, and this value goes straight to the review board.
export function findProfessionalSummary(sections: readonly CvSection[]): ExtractedField<string> | null {
  const text = textOfKind(sections, "summary").replace(/\n+/g, " ").replace(/\s{2,}/g, " ").trim();
  if (text.length < 40) return null;
  return high(text);
}
