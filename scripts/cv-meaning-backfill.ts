// Reads every CV for meaning that has no vector yet, or whose text changed since (pgvector CV search,
// src/lib/recruitment/cv-meaning-vectors.ts). Safe to run again: an unchanged CV costs nothing.
// Writes ONLY public.ats_candidate_cv_embeddings, on whichever database .env.local names (production).
//
//   node --experimental-strip-types --experimental-specifier-resolution=node \
//     --import ./tests/register-alias-loader.mjs --env-file=.env.local scripts/cv-meaning-backfill.ts
//
// The meaning search also refreshes changed CVs in the background after each search (cv-meaning-refresh.ts),
// so this is for the first fill and after a bulk CV import.

import { refuseArguments } from "./lib/refuse-arguments.mjs";
import { flushAiCallTraces } from "../src/lib/observability/langfuse-traces.ts";
import { refreshCvMeaningVectors } from "../src/lib/recruitment/cv-meaning-vectors.ts";

refuseArguments({
  name: "cv-meaning-backfill",
  usage: "node --experimental-strip-types --import ./tests/register-alias-loader.mjs --env-file=.env.local scripts/cv-meaning-backfill.ts\n" +
    "Reads every CV with no meaning vector, or whose text changed, and stores its vector. Takes no arguments.",
});

// The AI calls' Langfuse traces are sent before the script ends, a refused call's included.
try {
  const result = await refreshCvMeaningVectors({ limit: 5_000 });
  console.log(JSON.stringify(result));
} finally {
  await flushAiCallTraces();
}
