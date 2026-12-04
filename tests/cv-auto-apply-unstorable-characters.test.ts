import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { selectAutoApplyFields } from "../src/lib/recruitment/cv-auto-apply.ts";
import { finishCvRead } from "../src/lib/recruitment/cv-extraction.ts";
import { withoutUnstorableText } from "../src/lib/recruitment/cv-extraction-fields.ts";

// One NUL in one value read off a CV threw away EVERY high-confidence field intake would have
// filled in for that candidate.
//
// Inbound CV intake fills a new candidate's empty columns (governorate, university, faculty and the
// rest) from the high-confidence half of the read — selectAutoApplyFields, then updateCandidate. The
// 2026-09-04 NUL fix cleaned the extraction row's INSERT and the re-read path, but intake handed the
// raw read straight to that write. Postgres refuses U+0000 (and a lone UTF-16 surrogate) in text and
// jsonb, so the whole UPDATE raised 22P05 "unsupported Unicode escape sequence" and was logged as
// cv_auto_apply_failed. The retry without email and phone could not help: the NUL sat in an ordinary
// field. Production: 21 Nov 2026 17:04 and 3 Dec 2026 22:58 Cairo, a different candidate each time.
//
// Since 2026-12-04 the scrub runs ONCE, in finishCvRead, at the exported exit every CV read leaves
// through — so identity, the extraction row and the gap-fill write all get the same clean text.

// Built from code points so no editor, heredoc or copy-paste can eat or mangle them.
const NUL = String.fromCharCode(0);
const LONE_HIGH_SURROGATE = String.fromCharCode(0xd800);
const LONE_LOW_SURROGATE = String.fromCharCode(0xdc00);
// The six characters JSON.stringify emits for a NUL — what actually travels to Postgres.
const ESCAPED_NUL = JSON.stringify(NUL).slice(1, -1);
// JSON.stringify emits an UNPAIRED surrogate as a \udXXX escape and a paired one as the raw
// character, so an escape in the payload is exactly a surrogate Postgres would refuse.
const ESCAPED_SURROGATE = /\\ud[89a-f][0-9a-f]{2}/i;

type ProposedValue = string | boolean | number | Array<Record<string, unknown>> | null;
const high = (value: ProposedValue) => ({ confidence: "high" as const, value });

// A candidate as it looks straight out of createCandidate: identity set, every enrichment column empty.
function freshCandidate() {
  return {
    email: null,
    faculty: null,
    fullName: "Mona Adel",
    governorate: null,
    hasMedicalRepExperience: null,
    hasPriorWorkExperience: null,
    medicalRepEmployer: null,
    medicalRepExperienceFrom: null,
    medicalRepExperienceTo: null,
    phone: "01234567890",
    positionSpecificFields: {},
    university: null,
  };
}

function readOf(fields: Record<string, ReturnType<typeof high>>) {
  return { fields, isCv: true, model: "gpt-5.4-nano+rules", positionKey: "medical_rep" };
}

export function runCvAutoApplyUnstorableCharactersTests() {
  // --- THE HEADLINE: the auto-apply payload intake writes holds "Cairo", not "Cairo\u0000" ---------
  const finished = finishCvRead(
    readOf({
      governorate: high("Cairo" + NUL),
      hasPriorWorkExperience: high(true),
      university: high("Ain Shams" + LONE_HIGH_SURROGATE + " University"),
      // Two lone LOW surrogates in a row: a capture-the-previous-character pattern removes only the
      // first, because its match swallows the character the second needs.
      faculty: high("Faculty of " + LONE_LOW_SURROGATE + LONE_LOW_SURROGATE + "Pharmacy"),
    }),
  );
  const payload = selectAutoApplyFields({
    candidate: freshCandidate(),
    candidateWasCreatedByThisIntake: true,
    extractedFields: finished.fields,
    positionKey: finished.positionKey,
  }) as Record<string, unknown>;

  assert.equal(
    payload.governorate,
    "Cairo",
    "a NUL read off the CV must not reach the candidate write — Postgres raises 22P05 and every field is lost",
  );
  assert.equal(
    payload.university,
    "Ain Shams University",
    "a lone surrogate is dropped, not replaced — jsonb and text refuse it just as they refuse a NUL",
  );
  assert.equal(payload.faculty, "Faculty of Pharmacy", "two lone low surrogates in a row are both dropped");
  assert.equal(payload.hasPriorWorkExperience, true, "the clean fields beside the dirty ones still land");

  const serialized = JSON.stringify(payload);
  assert.ok(
    !serialized.includes(ESCAPED_NUL) && !serialized.includes(NUL),
    "the serialized auto-apply payload — what PostgREST sends — carries no NUL",
  );
  assert.ok(!ESCAPED_SURROGATE.test(serialized), "the serialized auto-apply payload carries no lone surrogate");

  // --- the scrub runs BEFORE the email correction, so a NUL cannot hide a misspelt ending ---------
  const withEmail = finishCvRead(readOf({ email: high("mona.adel@gmail.con" + NUL) }));
  assert.equal(
    withEmail.fields.email?.value,
    "mona.adel@gmail.com",
    "finishCvRead scrubs first: a trailing NUL used to stop gmail.con from being put right",
  );
  assert.equal(withEmail.fields.email?.confidence, "high", "the read keeps its confidence");

  // --- real text is never touched ------------------------------------------------------------------
  const emoji = String.fromCodePoint(0x1f31f);
  assert.equal(withoutUnstorableText(`Dr Mona ${emoji}`), `Dr Mona ${emoji}`, "a correctly paired surrogate is real text");
  assert.equal(withoutUnstorableText("جامعة عين شمس"), "جامعة عين شمس", "Arabic passes untouched");
  assert.equal(withoutUnstorableText("Line one\nLine\ttwo"), "Line one\nLine\ttwo", "tab and newline are kept");
  const cleanRead = readOf({ governorate: high("Giza") });
  assert.deepEqual(finishCvRead(cleanRead).fields, cleanRead.fields, "a clean read comes back equal");

  // --- wiring: intake's auto-apply reads the finished read, and nothing else ----------------------
  const engine = readFileSync(new URL("../src/lib/recruitment/cv-extraction.ts", import.meta.url), "utf8");
  assert.match(
    engine,
    /export async function extractCvFieldsFromBytes\([\s\S]{0,120}\): Promise<CvFieldExtraction> \{\s*return finishCvRead\(await readCvFieldsFromBytes\(input\)\);\s*\}/,
    "every CV read leaves through extractCvFieldsFromBytes, and it returns the read finished",
  );
  const intake = readFileSync(
    new URL("../src/lib/recruitment/inbound/cv-intake-service.ts", import.meta.url),
    "utf8",
  );
  const assignments = intake.match(/\bextraction = [^;]*/g) ?? [];
  assert.ok(assignments.length > 0, "intake must still assign its extraction");
  for (const assignment of assignments) {
    assert.ok(
      assignment.startsWith("extraction = await extractCvFieldsFromBytes("),
      `intake's extraction must come only from extractCvFieldsFromBytes, never another source: ${assignment.slice(0, 80)}`,
    );
  }
  assert.match(
    intake,
    /selectAutoApplyFields\(\{[\s\S]{0,200}extractedFields: extraction\.fields,/,
    "intake's auto-apply must read the finished extraction's fields",
  );
}
