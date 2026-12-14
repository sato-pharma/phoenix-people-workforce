import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import { createAccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { PRODUCTION_EXTENSIONS } from "../scripts/lib/schema-baseline.mjs";
import {
  CV_MEANING_MAX_TERMS,
  CvMeaningSearchUnavailable,
  cleanCvMeaningTerms,
  rankCvMeaningMatches,
  searchCvsByMeaning,
} from "../src/lib/recruitment/cv-meaning-search.ts";
import { stripComments } from "./support/comment-strip.ts";

// CV MEANING SEARCH (free-integrations list item 30, 15 Dec 2026; on Claude since the owner's "make the key
// here the anthropic"). Claude widens what was typed into the words a CV would use, and the CV index answers
// each. What is pinned:
//   1. What was typed always leads the widened list, so a meaning search never finds less than the word
//      search; anything that looks like contact data is dropped whatever the model said; the list is capped.
//   2. Candidates found by more widened words rank first, and each row says which words found it.
//   3. The same gate as CV Lookup: cv_lookup:read, asserted in the service before any AI call, and the route
//      keeps the fence and the audit row for the meaning mode.
//   4. No AI key = "unavailable", never a silent empty list; the call goes through the one AI door, Claude
//      first, and only the typed text is sent.
//   5. The unused pgvector table from the first build stays locked away from the browser roles.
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

  // ── 3 · The gate: cv_lookup:read, before any AI call ──────────────────────────────────────────
  const context = (role: PhoenixRole) => createAccessContext({ hrId: "X-1", loginId: "x-1", role });
  await assert.rejects(
    searchCvsByMeaning(context("Medical Rep"), "pharmacist with sales experience"),
    /Forbidden/,
    "a seat without cv_lookup:read is refused in the service, not only at the route",
  );

  // ── 4 · No key = unavailable (and a short query is answered empty before anything) ─────────────
  const saved = { anthropic: process.env.ANTHROPIC_API_KEY, openai: process.env.OPENAI_API_KEY };
  try {
    process.env.OPENAI_API_KEY = "";
    process.env.ANTHROPIC_API_KEY = "";
    const short = await searchCvsByMeaning(context("Super Admin"), "ph");
    assert.deepEqual(short.hits, [], "under three characters nothing is asked");
    assert.deepEqual(short.widenedTo, []);
    await assert.rejects(
      searchCvsByMeaning(context("Super Admin"), "pharmacist with sales experience"),
      (error: unknown) => error instanceof CvMeaningSearchUnavailable,
      "no AI key says 'unavailable' — never an empty list that reads as 'nobody matches'",
    );
  } finally {
    for (const [name, value] of [["ANTHROPIC_API_KEY", saved.anthropic], ["OPENAI_API_KEY", saved.openai]] as const) {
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
  assert.ok(!/from\s+["']openai["']|from\s+["']@anthropic-ai|api\.openai\.com|api\.anthropic\.com/.test(service), "no side door to an AI provider");

  const route = stripComments(read("app/api/recruitment/cv-lookup/route.ts"));
  assert.ok(/requireRecruitmentAccess\(request, "cv_lookup", "read"\)/.test(route), "the route keeps its own gate");
  assert.ok(/searchCvsByMeaning\(access, query\)/.test(route), "mode=meaning reaches the meaning search");
  assert.ok(/fenceCandidateIds\(access/.test(route), "the Talent Acquisition fence still applies to meaning hits");
  assert.ok(/recordCvLookupSearch\(\{\s*access,\s*mode,/.test(route), "every meaning search is audited as one");
  assert.ok(/CvMeaningSearchUnavailable/.test(route) && /status: 503/.test(route), "unavailable is a 503 with words, not a 500");

  // ── 5 · The first build's table stays locked, and the weekly rebuild knows pgvector ──────────────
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
