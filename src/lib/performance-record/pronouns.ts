/**
 * Performance Record — the pronouns of the one named person the record is about.
 *
 * The record is a paper about ONE manager, named in full in its heading, and it is read by the HR
 * Manager beside that person's file. So it says "he" or "she" from the gender the employee record
 * holds, exactly as the English certificate of experience does (`pronounsFor` there). A record with
 * no gender on file reads "they" throughout — the neutral sentence is always available, and it is
 * the only one used when the system does not know.
 *
 * This is the one file of the module that spells the words out, which is why it is named in
 * `tests/neutral-wording.test.ts`. Every sentence elsewhere takes them from here.
 */

export type RecordPronouns = {
  /** "he" · "she" · "they" */
  subject: string;
  /** "him" · "her" · "them" */
  object: string;
  /** "his" · "her" · "their" */
  possessive: string;
  /** "his" · "hers" · "theirs" */
  independent: string;
  /** True for "they", which takes a plural verb: "they are", "they were". */
  plural: boolean;
};

const NEUTRAL: RecordPronouns = {
  independent: "theirs",
  object: "them",
  plural: true,
  possessive: "their",
  subject: "they",
};

/** The pronouns for the gender the employee record holds; neutral when it holds none. PURE. */
export function recordPronouns(gender: string | null | undefined): RecordPronouns {
  const value = String(gender ?? "").trim().toLowerCase();
  if (value === "male") return { independent: "his", object: "him", plural: false, possessive: "his", subject: "he" };
  if (value === "female") {
    return { independent: "hers", object: "her", plural: false, possessive: "her", subject: "she" };
  }
  return NEUTRAL;
}

/** "he" → "He", for a sentence that opens on the pronoun. PURE. */
export function capitalised(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}
