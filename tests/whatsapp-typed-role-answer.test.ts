import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  classifyRowId,
  jobTitleMenu,
  TYPED_ROLE_ANSWER_MAX_CHARS,
  typedRoleAnswerFamily,
  type ClassifyRow,
} from "../src/lib/recruitment/inbound/whatsapp-classify-menus.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * A role TYPED in answer to the role list is the same answer as the tap — when, and only when, it is
 * a short reply that plainly names a row the applicant was shown.
 *
 * THE BUG THIS PINS. Production, 19 Dec 2026, the HR line 011 59 888 247: 38 conversations had
 * stopped on the role list in 30 days, and seven of those applicants had TYPED their job instead of
 * tapping it. The list step understood only a tap, so each typed answer was filed as CV context and
 * the bot sent nothing back — the conversation stopped dead with the answer sitting in the chat.
 * The typed replies below are theirs, word for word.
 *
 * The other half matters as much: a message read as an answer is no longer kept as context, so a
 * greeting, a cover note or a paragraph must still return null and travel the old path.
 */
export function runWhatsAppTypedRoleAnswerTests() {
  const rows = jobTitleMenu().rows;

  // ── The real typed answers that got silence, and the list's own words ──────────────────────────
  const answered: Array<[string, string]> = [
    ["District Manager Giza", "district_manager"],
    ["District Manager", "district_manager"],
    ["Senior Personnel Specialist", "personnel"],
    ["Personnel specialist", "personnel"],
    ["medical representative", "medical_rep"],
    ["Medical Rep", "medical_rep"],
    ["OFFICE COORDINATOR", "office_coordinator"],
    ["Talent Acquisition", "talent_acquisition"],
    ["HR Section Head", "hr_section_head"],
    ["Product Manager", "product_manager"],
    ["Regional Sales Manager", "area_regional_manager"],
    ["National Sales Manager", "national_sales_manager"],
    ["District manger", "district_manager"],
  ];
  for (const [typed, family] of answered) {
    assert.equal(
      typedRoleAnswerFamily(typed, rows),
      family,
      `"${typed}" names a role on the list, so it must be taken as that answer instead of being met with silence`,
    );
  }

  // ── What must NOT be read as an answer ─────────────────────────────────────────────────────────
  const notAnswers = [
    "",
    "   ",
    "Thanks",
    "🙏🙏🙏",
    "السلام عليكم",
    "Hello",
    // Real cover notes from the same 30 days — each names a role, and each is still a note.
    "Dear,\nI hope you are doing well,\nI am seeking a position as a medical representative at Dakahlia.\nHere is my CV.",
    "مساء الخير، تحية طيبة لحضراتكم. أتشرف بالتقدم لشغل وظيفة Personnel Specialist بشركة Sato Pharma.",
    // A family that exists but is not a row on the list: it needs "Other", never a silent filing.
    "Accountant",
    "Pharmacist",
    "Sales",
    // "Other" itself is never taken from text: it needs its own typed follow-up.
    "Other",
  ];
  for (const typed of notAnswers) {
    assert.equal(
      typedRoleAnswerFamily(typed, rows),
      null,
      `"${typed}" is not a plain answer to the role list and must keep its old path (kept as CV context)`,
    );
  }

  // Over the length ceiling is never an answer, even when it starts with a role.
  const long = `District Manager ${"x".repeat(TYPED_ROLE_ANSWER_MAX_CHARS)}`;
  assert.equal(typedRoleAnswerFamily(long, rows), null, "a reply over the length ceiling is a note, not an answer");
  assert.equal(
    typedRoleAnswerFamily("I want to work as a district manager in Giza please", rows),
    null,
    "a sentence over the word ceiling is a note, not an answer",
  );

  // ── Only rows that were actually SENT count ────────────────────────────────────────────────────
  // The owner can hide a row on the Screening Questions screen; a typed answer naming a hidden row
  // must not file the person into a role the list no longer offers.
  const withoutDistrict = rows.filter((row) => row.id !== classifyRowId("job_title", "district_manager"));
  assert.equal(
    typedRoleAnswerFamily("District Manager", withoutDistrict),
    null,
    "a role the owner took off the list must not be taken from typed text",
  );
  // And a reworded row is matched as the applicant read it.
  const reworded: ClassifyRow[] = rows.map((row) =>
    row.id === classifyRowId("job_title", "personnel") ? { ...row, title: "HR Admin Officer" } : row,
  );
  assert.equal(
    typedRoleAnswerFamily("hr admin officer", reworded),
    "personnel",
    "a row the owner reworded must be matched by the words the applicant was shown",
  );
  assert.equal(typedRoleAnswerFamily("District Manager", []), null, "no rows sent means nothing can be answered");

  // ── Wiring: the typed-answer handler reads the list step through this function ─────────────────
  const session = stripComments(
    readFileSync(new URL("../src/lib/recruitment/inbound/whatsapp-classify-session.ts", import.meta.url), "utf8"),
  ).replace(/\r\n/g, "\n");
  const handlerStart = session.indexOf("export async function handleClassifyText(");
  assert.ok(handlerStart > 0, "handleClassifyText must exist");
  const handler = session.slice(handlerStart, session.indexOf("\nexport ", handlerStart + 10));
  assert.match(
    handler,
    /if \(LIST_STEPS\.has\(session\.step\)\) \{\s*const named = await rowTheyNamed\(session, input\);[\s\S]*?await takeRow\(session, named, input\.phoneNumberId\)/,
    "handleClassifyText must take a typed reply that names a row exactly as a tap on it",
  );
  const namedStart = session.indexOf("async function rowTheyNamed(");
  const named = session.slice(namedStart, session.indexOf("\n}\n", namedStart));
  assert.match(
    named,
    /const menu = applyPromptOverride\(prompt\.menu, await loadQuestionPromptOverrides\(\), prompt\.regionLabel\);\s*if \(menu\.step === "job_title"\) \{\s*const family = typedRoleAnswerFamily\(message\.text, menu\.rows\);/,
    "the typed role must be read against the list as SENT (owner's hidden and reworded rows applied)",
  );
}
