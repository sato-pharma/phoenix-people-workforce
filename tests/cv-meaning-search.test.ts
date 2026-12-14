import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { createAccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { PRODUCTION_EXTENSIONS } from "../scripts/lib/schema-baseline.mjs";
import {
  CV_MEANING_FIELDS,
  CV_MEANING_NEVER_FIELDS,
  CvMeaningSearchUnavailable,
  buildCvMeaningText,
  cvMeaningHash,
  searchCvsByMeaning,
  toVectorLiteral,
} from "../src/lib/recruitment/cv-meaning-search.ts";
import { CV_MEANING_REFRESH_EVERY_MS, cvMeaningRefreshDue } from "../src/lib/recruitment/cv-meaning-refresh.ts";
import { stripComments } from "./support/comment-strip.ts";

// CV MEANING SEARCH (pgvector, free-integrations list item 30, 15 Dec 2026). What is pinned:
//   1. Only a CV's professional content is read for meaning — never a name, phone, e-mail, national ID or
//      address, at the top level or nested inside a work-history entry.
//   2. The same gate as CV Lookup: cv_lookup:read, asserted in the service — a seat without it is refused
//      before any AI call — and the route keeps the fence and the audit row for the meaning mode.
//   3. No OpenAI key = "unavailable", never a silent empty list; the vector comes through the one AI door.
//   4. The migration keeps the table and the function away from the browser roles, and the weekly rebuild
//      knows the new extension.
export async function runCvMeaningSearchTests() {
  const read = (relative: string) => readFileSync(path.join(process.cwd(), relative), "utf8");

  // ── 1 · Professional content only ─────────────────────────────────────────────────────────────
  const allowed = new Set(CV_MEANING_FIELDS.map(([key]) => key));
  for (const key of CV_MEANING_NEVER_FIELDS) {
    assert.equal(allowed.has(key), false, `${key} must never be read for meaning`);
  }
  const text = buildCvMeaningText({
    address: "12 Tahrir St, Cairo",
    currentJobTitle: "Medical Representative",
    email: "someone@example.com",
    faculty: "كلية الصيدلة",
    fullName: "Ahmed Mohamed Ali",
    nationalId: "29801011234567",
    phone: "01012345678",
    skills: ["Territory sales", "Pediatrics"],
    whatsapp: "01198765432",
    workHistory: [{ employer: "Pharma Co", fullName: "Ahmed Mohamed Ali", phone: "01012345678", role: "Sales rep" }],
  });
  assert.match(text, /Current job: Medical Representative/);
  assert.match(text, /كلية الصيدلة/, "Arabic content is read as written");
  assert.match(text, /Territory sales; Pediatrics/);
  assert.match(text, /employer: Pharma Co/, "a nested work-history entry keeps its professional fields");
  for (const personal of ["Ahmed", "01012345678", "01198765432", "29801011234567", "someone@example.com", "Tahrir"]) {
    assert.ok(!text.includes(personal), `"${personal}" never leaves for the meaning model, even nested`);
  }
  assert.equal(buildCvMeaningText(null), "");
  assert.equal(buildCvMeaningText({ fullName: "Only A Name", phone: "0100" }), "", "a record with nothing professional is not read");
  assert.equal(buildCvMeaningText({ hasMedicalRepExperience: false }), "", "a bare 'false' says nothing worth reading");

  assert.equal(cvMeaningHash("a"), cvMeaningHash("a"));
  assert.notEqual(cvMeaningHash("a"), cvMeaningHash("b"), "a changed CV is read again");
  assert.equal(toVectorLiteral([0.5, -1, 2]), "[0.5,-1,2]");
  assert.throws(() => toVectorLiteral([1, Number.NaN]), /not a number/);

  // ── 2 · The gate: cv_lookup:read, before any AI call ──────────────────────────────────────────
  const context = (role: PhoenixRole) => createAccessContext({ hrId: "X-1", loginId: "x-1", role });
  await assert.rejects(
    searchCvsByMeaning(context("Medical Rep"), "pharmacist with sales experience"),
    /Forbidden/,
    "a seat without cv_lookup:read is refused in the service, not only at the route",
  );

  // ── 3 · No key = unavailable (and a short query is answered empty before anything) ─────────────
  const savedKey = process.env.OPENAI_API_KEY;
  try {
    process.env.OPENAI_API_KEY = "";
    const short = await searchCvsByMeaning(context("Super Admin"), "ph");
    assert.deepEqual(short.hits, [], "under three characters nothing is asked");
    await assert.rejects(
      searchCvsByMeaning(context("Super Admin"), "pharmacist with sales experience"),
      (error: unknown) => error instanceof CvMeaningSearchUnavailable,
      "no OpenAI key says 'unavailable' — never an empty list that reads as 'nobody matches'",
    );
  } finally {
    if (savedKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = savedKey;
  }

  const service = stripComments(read("src/lib/recruitment/cv-meaning-search.ts"));
  assert.ok(/await assertPermission\(access, "cv_lookup", "read"\)/.test(service), "the service asserts the CV Lookup gate");
  assert.ok(/createOpenAiEmbeddings\(/.test(service), "the vector comes through the one AI door");
  assert.ok(!/from\s+["']openai["']|api\.openai\.com|OPENAI_API_KEY/.test(service), "no side door to the AI provider");

  const route = stripComments(read("app/api/recruitment/cv-lookup/route.ts"));
  assert.ok(/requireRecruitmentAccess\(request, "cv_lookup", "read"\)/.test(route), "the route keeps its own gate");
  assert.ok(/searchCvsByMeaning\(access, query\)/.test(route), "mode=meaning reaches the meaning search");
  assert.ok(/fenceCandidateIds\(access/.test(route), "the Talent Acquisition fence still applies to meaning hits");
  assert.ok(/recordCvLookupSearch\(\{\s*access,\s*mode,/.test(route), "every meaning search is audited as one");
  assert.ok(/CvMeaningSearchUnavailable/.test(route) && /status: 503/.test(route), "unavailable is a 503 with words, not a 500");

  // The background refresh: at most once per window, never two at once.
  assert.equal(cvMeaningRefreshDue(CV_MEANING_REFRESH_EVERY_MS, 0, false), true);
  assert.equal(cvMeaningRefreshDue(CV_MEANING_REFRESH_EVERY_MS - 1, 0, false), false);
  assert.equal(cvMeaningRefreshDue(CV_MEANING_REFRESH_EVERY_MS * 5, 0, true), false, "never two refreshes at once");

  // ── 4 · The migration and the weekly rebuild ─────────────────────────────────────────────────
  const migration = read("supabase/migrations/20261215002416_cv_meaning_search_pgvector.sql");
  assert.match(migration, /create extension if not exists vector with schema extensions/);
  assert.match(migration, /alter table public\.ats_candidate_cv_embeddings enable row level security/);
  assert.match(migration, /revoke all on table public\.ats_candidate_cv_embeddings from public, anon, authenticated/);
  assert.match(
    migration,
    /revoke execute on function public\.ats_match_cv_embeddings\(extensions\.vector, integer\) from public, anon, authenticated/,
  );
  assert.ok(
    PRODUCTION_EXTENSIONS.some((extension: { name: string; schema: string }) => extension.name === "vector" && extension.schema === "extensions"),
    "the weekly rebuild creates pgvector, or it goes red",
  );
}
