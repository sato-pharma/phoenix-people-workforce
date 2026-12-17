import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  cleanNationalId,
  normalizeDocumentRead,
  planEmployeeFill,
  READABLE_DOCUMENT_SLOTS,
  storableFields,
  textFormatForSlot,
  toDocumentReadView,
  westernDigits,
} from "@/lib/hiring-documents/document-reader";

import { stripComments } from "./support/comment-strip.ts";

/**
 * The document reader (owner, 10 Dec 2026: "add an ocr to read and extract data and put in employee records what's
 * needed and the docs itself in hiring docs of the employee"). A joiner's papers fill the record's BLANK fields only;
 * a paper that disagrees about the national ID or the birth date is flagged, never corrected; the national ID and the
 * birth date are never stored on the read.
 */

const NOW = new Date("2026-12-10T00:00:00Z");

/** Source with its comments removed, so a comment naming a call can never stand in for the call. */
function code(path: string): string {
  return stripComments(readFileSync(path, "utf8").replace(/\r\n/g, "\n"));
}

export function runHiringDocumentReaderTests() {
  // 1. Arabic-Indic digits become Western digits before any check.
  assert.equal(westernDigits("٢٠١٩"), "2019");
  assert.equal(westernDigits("۱۲۳"), "123");

  // 2. A graduation certificate keeps only its own four fields, each in its stored shape.
  const graduation = normalizeDocumentRead(
    "graduation_certificate",
    {
      birth_place: "القاهرة",
      college_major: "Pharmaceutical Sciences",
      graduation_year: "٢٠١٩",
      is_expected_document: true,
      national_id: "29901011234567",
      qualification: "Bachelor",
      social_insurance_number: "12345678",
      university_name: "Cairo University",
    },
    NOW,
  );
  assert.deepEqual(graduation, {
    fields: { collegeMajor: "Pharmaceutical Sciences", graduationYear: "2019", qualification: "Bachelor", universityName: "Cairo University" },
    status: "read",
  });

  // 3. A qualification outside the list, a year in the future and an English birth place are all dropped.
  assert.deepEqual(normalizeDocumentRead("graduation_certificate", { graduation_year: "2031", is_expected_document: true, qualification: "Bachelors" }, NOW), {
    status: "unreadable",
  });
  assert.deepEqual(normalizeDocumentRead("birth_certificate", { birth_place: "Cairo", is_expected_document: true }, NOW), { status: "unreadable" });

  // 4. A birth certificate: place in Arabic, a real date, and only a well-formed 14-digit national ID.
  assert.deepEqual(
    normalizeDocumentRead("birth_certificate", { birth_date: "1999-01-01", birth_place: "الدقهلية - مركز دكرنس", is_expected_document: true, national_id: "2990101123456" }, NOW),
    { fields: { birthDate: "1999-01-01", birthPlace: "الدقهلية - مركز دكرنس" }, status: "read" },
  );
  assert.deepEqual(normalizeDocumentRead("birth_certificate", { birth_date: "1999-02-30", is_expected_document: true }, NOW), { status: "unreadable" });
  // 4b. An ID no Egyptian could carry is a misread, dropped — never a disagreement to flag. Two digits swapped turned
  // governorate "16" into "61" on a real criminal record (Hassan Mohamed, 10 Dec 2026).
  assert.equal(cleanNationalId("29901016134567"), "", "governorate 61 does not exist");
  assert.equal(cleanNationalId("29913011234567"), "", "month 13 is not a birth date");
  assert.equal(cleanNationalId("29901011234567"), "29901011234567");
  const misread = normalizeDocumentRead("criminal_record", { criminal_record_clear: true, is_expected_document: true, national_id: "29901016134567" }, NOW);
  assert.deepEqual(misread, { fields: { criminalRecordClear: true }, status: "read" });
  assert.deepEqual(planEmployeeFill(misread.status === "read" ? misread.fields : {}, { national_id: "29901011634567" }).mismatches, []);

  // 5. The wrong paper is said to be the wrong paper, never read.
  assert.deepEqual(normalizeDocumentRead("work_record", { is_expected_document: false, kaab_number: "123456" }, NOW), { status: "wrong_document" });
  assert.deepEqual(normalizeDocumentRead("work_record", null, NOW), { status: "unreadable" });

  // 6. The insurance print's number is digits only, 7 to 11 of them.
  assert.deepEqual(normalizeDocumentRead("insurance_print", { is_expected_document: true, social_insurance_number: "١٢٣٤٥٦٧٨" }, NOW), {
    fields: { socialInsuranceNumber: "12345678" },
    status: "read",
  });
  assert.deepEqual(normalizeDocumentRead("insurance_print", { is_expected_document: true, social_insurance_number: "123" }, NOW), { status: "unreadable" });

  // 7. Military and criminal record keep their status on the read only.
  assert.deepEqual(normalizeDocumentRead("military_status", { is_expected_document: true, military_status: "exempted" }, NOW), {
    fields: { militaryStatus: "exempted" },
    status: "read",
  });
  assert.deepEqual(normalizeDocumentRead("criminal_record", { criminal_record_clear: true, is_expected_document: true, issue_date: "2026-12-01" }, NOW), {
    fields: { criminalRecordClear: true, issueDate: "2026-12-01" },
    status: "read",
  });

  // 8. THE BLANK-ONLY RULE: a field already on the record is never replaced; a NULL one is filled.
  const plan = planEmployeeFill(
    { collegeMajor: "Pharmaceutical Sciences", graduationYear: "2019", qualification: "Bachelor", universityName: "Cairo University" },
    { college_major: null, qualification: "License", senior_year: "", university_name: undefined },
  );
  assert.deepEqual(plan.fill, { college_major: "Pharmaceutical Sciences", university_name: "Cairo University" });
  assert.equal("qualification" in plan.fill, false, "a qualification HR typed is never overwritten");
  assert.equal("senior_year" in plan.fill, false, "a stored value, even empty, is left for HR (the write only admits NULL)");
  assert.deepEqual(plan.mismatches, []);

  // 9. A paper that disagrees about the national ID or the birth date is FLAGGED, never written.
  const disagree = planEmployeeFill(
    { birthDate: "1999-01-02", birthPlace: "الجيزة", nationalId: "29901021234567" },
    { birth_date: "1999-01-01", birth_place: null, national_id: "29901011234567" },
  );
  assert.deepEqual(disagree.fill, { birth_place: "الجيزة" });
  assert.deepEqual(disagree.mismatches, ["national_id", "birth_date"]);
  assert.equal("national_id" in disagree.fill || "birth_date" in disagree.fill, false);
  assert.deepEqual(planEmployeeFill({ criminalRecordClear: false }, {}).mismatches, ["criminal_record_not_clear"]);

  // 10. The national ID and the birth date never reach the stored read.
  assert.deepEqual(storableFields({ birthDate: "1999-01-01", birthPlace: "الجيزة", nationalId: "29901011234567" }), { birthPlace: "الجيزة" });

  // 11. The card's view names the paper and every field in words.
  const view = toDocumentReadView({
    fields: { militaryStatus: "completed" },
    filled: [],
    mismatches: ["national_id"],
    read_at: "2026-12-10T00:00:00Z",
    slot: "military_status",
    status: "read",
  });
  assert.equal(view?.documentLabel, "Military certificate");
  assert.deepEqual(view?.fields, [{ label: "Military status", value: "Service completed" }]);
  assert.deepEqual(view?.mismatches, ["The national ID on this paper is not the one on the record"]);
  const filledView = toDocumentReadView({
    fields: { kaabNumber: "12345" },
    filled: ["kaab_elamaal_number"],
    mismatches: [],
    read_at: "2026-12-10T00:00:00Z",
    slot: "work_record",
    status: "read",
  });
  assert.deepEqual(filledView?.filled, ["Kaab Elamaal number"]);
  assert.equal(toDocumentReadView({ fields: {}, filled: [], mismatches: [], read_at: "", slot: "contract", status: "read" }), null);

  // 11b. ONE SMALL SCHEMA PER PAPER: each slot asks only for its own fields, every field nullable, no enum
  // (a single 15-field schema was refused by Claude's JSON outputs and Haiku answered with the schema).
  const graduationSchema = textFormatForSlot("graduation_certificate").format.schema;
  assert.deepEqual(Object.keys(graduationSchema.properties).sort(), ["college_major", "graduation_year", "is_expected_document", "qualification", "university_name"]);
  assert.deepEqual([...graduationSchema.required].sort(), Object.keys(graduationSchema.properties).sort());
  for (const slot of READABLE_DOCUMENT_SLOTS) {
    const { format } = textFormatForSlot(slot);
    const properties = Object.values(format.schema.properties) as Array<Record<string, unknown>>;
    assert.ok(properties.length <= 5, `${slot} asks for ${properties.length} fields — keep each paper's schema small`);
    assert.equal(properties.some((p) => "enum" in p), false, `${slot} carries an enum`);
    assert.equal(format.name, `hiring_document_read_${slot}`);
  }
  assert.equal("qualification" in textFormatForSlot("insurance_print").format.schema.properties, false);

  // 12. The write admits only a field still NULL, names the reader as the actor, and skips a file already read.
  const reader = code("src/lib/hiring-documents/document-reader.ts");
  assert.match(reader, /update = update\.is\(column, null\)/);
  assert.match(reader, /setHeader\("x-phoenix-actor-login-id", DOCUMENT_READER_ACTOR\)/);
  assert.match(reader, /!slot \|\| alreadyRead\.has\(file\.id\)/);

  // 13. Both doors read the papers: the joining form after it files them, and HR's own upload.
  const joining = code("src/lib/offers/joining-form-service.ts");
  const filedAt = joining.indexOf("const documentsOutcome = await fileJoiningDocuments(");
  const readCall = 'afterResponse("joining_form_document_reads", () => readAndApplyHiringDocuments(hrId, "joining-form"))';
  assert.ok(filedAt > 0 && joining.indexOf(readCall, filedAt) > filedAt, "the joining form reads the papers after filing them");
  // A work record that comes after the hire (owner, 2026-12-17) is filed by its own step, and read there too.
  const lateAt = joining.indexOf("async function fileOwedWorkRecord(");
  const lateStep = joining.slice(lateAt, joining.indexOf("\n}", lateAt));
  const lateFiledAt = lateStep.indexOf("await attachHiringDocumentFiles(");
  assert.ok(lateAt > 0 && lateFiledAt > 0 && lateStep.indexOf(readCall) > lateFiledAt, "a work record that comes after the hire is read once it is filed");
  const upload = code("app/api/hiring-documents/files/route.ts");
  assert.match(upload, /readAndApplyHiringDocuments\(employeeHrId, [^)]*\{ documentId \}\)/);
  const board = code("app/api/hiring-documents/route.ts");
  assert.match(board, /selected\.employee \? await loadEmployeeDocumentReads\(selected\.employee\.hrId\) : \[\]/);
}
