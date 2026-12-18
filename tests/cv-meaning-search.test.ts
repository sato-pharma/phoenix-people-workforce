import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { createAccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { PRODUCTION_EXTENSIONS } from "../scripts/lib/schema-baseline.mjs";
import { CV_MEANING_REFRESH_EVERY_MS, cvMeaningRefreshDue } from "../src/lib/recruitment/cv-meaning-refresh.ts";
import {
  CV_MEANING_MAX_TERMS,
  CvMeaningSearchUnavailable,
  cleanCvMeaningTerms,
  fuseCvMeaningMatches,
  rankCvMeaningMatches,
  searchCvsByMeaning,
} from "../src/lib/recruitment/cv-meaning-search.ts";
import {
  CV_MEANING_FIELDS,
  CV_MEANING_NEVER_FIELDS,
  buildCvMeaningText,
  cvMeaningHash,
  findCvsNearInMeaning,
  toVectorLiteral,
} from "../src/lib/recruitment/cv-meaning-vectors.ts";
import { stripComments } from "./support/comment-strip.ts";

// CV MEANING SEARCH (free-integrations list item 30, 15 Dec 2026). Two halves, merged (owner, "Both"): Claude
// widens what was typed into the words a CV would use and the CV index answers each, and the pgvector meaning
// vectors find the CVs nearest in meaning. What is pinned:
//   1. What was typed always leads the widened list, so a meaning search never finds less than the word
//      search; anything that looks like contact data is dropped whatever the model said; the list is capped.
//   2. Candidates found by more widened words rank first, and each row says which words found it.
//   3. The same gate as CV Lookup: cv_lookup:read, asserted in the service before any AI call, and the route
//      keeps the fence and the audit row for the meaning mode.
//   4. No AI key = "unavailable", never a silent empty list; the call goes through the one AI door, Claude
//      first, and only the typed text is sent.
//   5. The two halves merge by rank: a CV found both ways comes first, and its row gives both reasons.
//   6. A CV is read for meaning from its professional content only — never a name, phone, e-mail, national
//      ID or address, even nested — and never from the job applied for alone (44 identical vectors, 15 Dec).
//   7. The vector table stays locked away from the browser roles, the weekly rebuild knows pgvector, and the
//      route keeps refreshing changed CVs in the background, at most once per window.
export async function runCvMeaningSearchTests() {
  const read = (relative: string) => readFileSync(path.join(process.cwd(), relative), "utf8");

  // ── 1 · Cleaning the widened words ─────────────────────────────────────────────────────────────
  const cleaned = cleanCvMeaningTerms("medical rep", {
    terms: [
      "Medical Rep",
      "medical representative",
      "مندوب دعاية طبية",
      "someone@example.com",
      "01012345678",
      "https://linkedin.com/in/x",
      "ab",
      "x".repeat(41),
      42,
      "  pharmaceutical   sales  ",
    ],
  });
  assert.deepEqual(
    cleaned,
    ["medical rep", "medical representative", "مندوب دعاية طبية", "pharmaceutical sales"],
    "typed first, case-blind duplicates, contact-like, too-short, too-long and non-text terms dropped, spaces tidied",
  );
  assert.deepEqual(cleanCvMeaningTerms("pharmacist", null), ["pharmacist"], "a broken answer still searches what was typed");
  assert.deepEqual(cleanCvMeaningTerms("pharmacist", { terms: "pharmacy" }), ["pharmacist"]);
  const many = cleanCvMeaningTerms("sales", { terms: Array.from({ length: 30 }, (_, index) => `term number ${index}`) });
  assert.equal(many.length, CV_MEANING_MAX_TERMS, "never more index reads than the cap");
  assert.equal(many[0], "sales");

  // ── 2 · Ranking ────────────────────────────────────────────────────────────────────────────────
  const ranked = rankCvMeaningMatches([
    { candidateIds: ["a", "b"], term: "medical rep" },
    { candidateIds: ["c", "b"], term: "مندوب" },
    { candidateIds: ["d", "c"], term: "sales" },
  ]);
  assert.deepEqual(
    ranked.map((entry) => entry.candidateId),
    ["b", "c", "a", "d"],
    "more words matched first, then the earlier word, then the rank inside it",
  );
  assert.equal(ranked[0].matchedOn, "Matched on: medical rep · مندوب");
  assert.deepEqual(rankCvMeaningMatches([]), []);

  // ── 2b · Merging the two halves ────────────────────────────────────────────────────────────────
  const fused = fuseCvMeaningMatches(
    [
      { candidateId: "w1", matchedOn: "Matched on: medical rep" },
      { candidateId: "both", matchedOn: "Matched on: مندوب" },
      { candidateId: "w3", matchedOn: "Matched on: sales" },
    ],
    [
      { candidateId: "v1", similarity: 0.581 },
      { candidateId: "both", similarity: 0.5 },
    ],
  );
  assert.deepEqual(
    fused.map((entry) => entry.candidateId),
    ["both", "w1", "v1", "w3"],
    "found both ways first; then by place, the widened words winning a tie",
  );
  assert.equal(fused[0].matchedOn, "Meaning match 50% · Matched on: مندوب", "a row found both ways says both reasons");
  assert.equal(fused[2].matchedOn, "Meaning match 58%");
  assert.deepEqual(
    fuseCvMeaningMatches([], [{ candidateId: "v", similarity: 0.4 }]).map((entry) => entry.candidateId),
    ["v"],
    "the vectors alone still answer",
  );

  // ── 3 · The gate: cv_lookup:read, before any AI call ──────────────────────────────────────────
  const context = (role: PhoenixRole) => createAccessContext({ hrId: "X-1", loginId: "x-1", role });
  await assert.rejects(
    searchCvsByMeaning(context("Medical Rep"), "pharmacist with sales experience"),
    /Forbidden/,
    "a seat without cv_lookup:read is refused in the service, not only at the route",
  );
  await assert.rejects(
    findCvsNearInMeaning(context("Medical Rep"), "pharmacist"),
    /Forbidden/,
    "the vector half asserts the gate on its own too",
  );

  // ── 4 · No key = unavailable (and a short query is answered empty before anything) ─────────────
  const saved = { anthropic: process.env.ANTHROPIC_API_KEY, cloudflare: process.env.CLOUDFLARE_AI_TOKEN, openai: process.env.OPENAI_API_KEY };
  try {
    process.env.OPENAI_API_KEY = "";
    process.env.ANTHROPIC_API_KEY = "";
    process.env.CLOUDFLARE_AI_TOKEN = "";
    const short = await searchCvsByMeaning(context("Super Admin"), "ph");
    assert.deepEqual(short.hits, [], "under three characters nothing is asked");
    assert.deepEqual(short.widenedTo, []);
    await assert.rejects(
      searchCvsByMeaning(context("Super Admin"), "pharmacist with sales experience"),
      (error: unknown) => error instanceof CvMeaningSearchUnavailable,
      "both halves down says 'unavailable' — never an empty list that reads as 'nobody matches'",
    );
  } finally {
    for (const [name, value] of [["ANTHROPIC_API_KEY", saved.anthropic], ["CLOUDFLARE_AI_TOKEN", saved.cloudflare], ["OPENAI_API_KEY", saved.openai]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }

  const service = stripComments(read("src/lib/recruitment/cv-meaning-search.ts"));
  assert.ok(/await assertPermission\(access, "cv_lookup", "read"\)/.test(service), "the service asserts the CV Lookup gate");
  assert.ok(/createOpenAiResponseText\(/.test(service), "the widening goes through the one AI door");
  assert.ok(/preferProvider: "anthropic"/.test(service), "Claude answers first (owner, 15 Dec 2026)");
  assert.ok(/input: typed,/.test(service), "only what was typed is sent — never a CV");
  assert.ok(/searchCvLookupCvs\(access, term\)/.test(service), "each widened word goes through the gated CV index");
  assert.ok(/const terms = widened \? widening\.value : \[cleaned\];/.test(service), "Claude failing still searches what was typed");
  assert.ok(/Promise\.allSettled\(\[widenWithClaude\(cleaned\), findCvsNearInMeaning\(access, cleaned\)\]\)/.test(service), "both halves run at once, and one failing never sinks the other");
  assert.ok(/if \(!widened && !vectorsAnswered\) throw new CvMeaningSearchUnavailable\(\)/.test(service), "unavailable only when both halves are down");
  assert.ok(/fuseCvMeaningMatches\(rankCvMeaningMatches\(perTerm\), vectorsAnswered \? near\.value : \[\]\)/.test(service), "the vectors' hits are merged into the answer");
  const vectorsCode = stripComments(read("src/lib/recruitment/cv-meaning-vectors.ts"));
  assert.ok(/await assertPermission\(access, "cv_lookup", "read"\)/.test(vectorsCode), "the vector half asserts the gate");
  assert.ok(/createOpenAiEmbeddings\(/.test(vectorsCode), "the vector comes through the one AI door");
  assert.ok(!/from\s+["']openai["']|api\.openai\.com|OPENAI_API_KEY/.test(vectorsCode), "no side door to OpenAI");
  assert.ok(!/from\s+["']openai["']|from\s+["']@anthropic-ai|api\.openai\.com|api\.anthropic\.com/.test(service), "no side door to an AI provider");

  const route = stripComments(read("app/api/recruitment/cv-lookup/route.ts"));
  assert.ok(/requireRecruitmentAccess\(request, "cv_lookup", "read"\)/.test(route), "the route keeps its own gate");
  assert.ok(/searchCvsByMeaning\(access, query\)/.test(route), "mode=meaning reaches the meaning search");
  assert.ok(/fenceCandidateIds\(access/.test(route), "the Talent Acquisition fence still applies to meaning hits");
  assert.ok(/recordCvLookupSearch\(\{\s*access,\s*mode,/.test(route), "every meaning search is audited as one");
  assert.ok(/CvMeaningSearchUnavailable/.test(route) && /status: 503/.test(route), "unavailable is a 503 with words, not a 500");

  assert.ok(/after\(\(\) => refreshCvMeaningVectorsSoon\(\)\)/.test(route), "changed CVs are read for meaning after a search, off the reader's clock");

  // ── 6 · What a CV is read for meaning from ─────────────────────────────────────────────────────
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
  assert.equal(
    buildCvMeaningText({ appliedForJobTitle: "Medical Representative", fullName: "X" }),
    "",
    "the job applied for alone is nothing to read — 33 identical vectors flooded every rep search",
  );
  assert.match(
    buildCvMeaningText({ appliedForJobTitle: "Medical Representative", university: "Cairo University" }),
    /Applied for: Medical Representative\nUniversity: Cairo University/,
    "with anything else known, the job applied for is read with it",
  );
  assert.equal(cvMeaningHash("a"), cvMeaningHash("a"));
  assert.notEqual(cvMeaningHash("a"), cvMeaningHash("b"), "a changed CV is read again");
  assert.equal(toVectorLiteral([0.5, -1, 2]), "[0.5,-1,2]");
  assert.throws(() => toVectorLiteral([1, Number.NaN]), /not a number/);
  assert.ok(/const stale = \[\.\.\.nothing\]\.filter\(\(id\) => storedHash\.has\(id\)\)/.test(vectorsCode), "a CV with nothing left to read loses its stored vector, in each reader's table");

  // ── 7 · The table stays locked, the weekly rebuild knows pgvector, the refresh is throttled ──────
  assert.equal(cvMeaningRefreshDue(CV_MEANING_REFRESH_EVERY_MS, 0, false), true);
  assert.equal(cvMeaningRefreshDue(CV_MEANING_REFRESH_EVERY_MS - 1, 0, false), false);
  assert.equal(cvMeaningRefreshDue(CV_MEANING_REFRESH_EVERY_MS * 5, 0, true), false, "never two refreshes at once");
  const second = read("supabase/migrations/20261215040939_cv_meaning_bge_m3_second_reader.sql");
  assert.match(second, /alter table public\.ats_candidate_cv_embeddings_bge_m3 enable row level security/, "the second reader's table is as locked as the first");
  assert.match(second, /revoke all on table public\.ats_candidate_cv_embeddings_bge_m3 from public, anon, authenticated/);
  assert.match(second, /revoke execute on function public\.ats_match_cv_embeddings_bge_m3\(extensions\.vector, integer\) from public, anon, authenticated/);
  assert.match(second, /embedding extensions\.vector\(1024\)/, "bge-m3 vectors are 1,024 numbers");
  const migration = read("supabase/migrations/20261215002416_cv_meaning_search_pgvector.sql");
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
