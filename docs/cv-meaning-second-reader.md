# CV meaning search — the second reader (Cloudflare Workers AI)

CV Lookup finds CVs by meaning: what was typed is read into a meaning vector and compared with every CV's
(`src/lib/recruitment/cv-meaning-vectors.ts`). Since 15 Dec 2026 two readers can make that vector. OpenAI
(`text-embedding-3-small`) is asked first. Cloudflare Workers AI (`@cf/baai/bge-m3`, free daily allowance) is
asked when OpenAI cannot answer: out of credit, refused, timed out or no key.

## Two models, two spaces

- bge-m3 makes 1,024 numbers per text and OpenAI makes 1,536. A vector can only be compared with vectors from
  the same model.
- Each CV is therefore kept twice:
  - `ats_candidate_cv_embeddings` (OpenAI), searched with `ats_match_cv_embeddings`
  - `ats_candidate_cv_embeddings_bge_m3` (Workers AI), searched with `ats_match_cv_embeddings_bge_m3`
- A search compares only within the space of the reader that answered.
- `CV_MEANING_READERS` holds both readers in the order they are asked. `cvMeaningHash(text, model)` makes one
  CV due once in each space.
- A refresh runs every reader that is switched on. It throws only when every reader failed.

## The token

- `CLOUDFLARE_AI_TOKEN` is read only by `src/lib/ai/cloudflare-embeddings.ts`, which also holds the address
  with the account number written out (`tests/ai-one-door.test.ts`).
- The token is made from Cloudflare's "Workers AI" token template (Workers AI Read + Edit) and limited to the
  one Sato Pharma account. It was made on 15 Dec 2026 and is set on Railway production, service
  `phoenix-people-workforce`.
- The DNS token `CLOUDFLARE_API_TOKEN` is refused by Workers AI (measured: 401).
- A 429 is `rate_limited` (the free daily allowance, which resets at midnight UTC), never `quota_exceeded`, so
  it never pages a top-up.

## One request holds at most 60,000 tokens in all

Measured on production, 15 Dec 2026:

- The first backfill sent 50 real CVs in one request. They came to 75,550 tokens, and Workers AI refused the
  whole request (HTTP 400, code 8007, "Max context reached"). The same overflow on synthetic text answers HTTP
  413 with code 5021.
- One CV alone, an Arabic CV, ten 6,000-character texts together and 50 short texts were all read fine.

So `cloudflareRequestsFor` cuts a batch at `CLOUDFLARE_EMBEDDING_BATCH_CHARS` (40,000 characters) as well as
`CLOUDFLARE_EMBEDDING_BATCH` (50 texts). Real CVs ran to about half a token a character, so 40,000 characters
stays under the ceiling even at one token a character. A refusal logs Cloudflare's own reason
(`cloudflareRefusalFrom`); its answer never echoes the text sent.

## The match floor is 0.50, measured

bge-m3's similarities run higher than OpenAI's, so its floor (`CV_MEANING_MIN_SIMILARITY_BGE_M3`) is higher
than OpenAI's 0.30. Measured on all 654 production CVs, 15 Dec 2026:

| Search | OpenAI CVs at 0.30 | bge-m3 closest CV | bge-m3 CVs at 0.45 | at 0.50 | at 0.55 |
| --- | --- | --- | --- | --- | --- |
| hospital pharmacist | 100 | 0.638 | 100 | 100 | 100 |
| quality control chemist | 100 | 0.616 | 100 | 54 | 13 |
| محاسب (accountant) | 2 | 0.546 | 100 | 14 | 0 |
| driver | 0 | 0.487 | 64 | 0 | 0 |
| chocolate cake recipe | 0 | 0.370 | 0 | 0 | 0 |
| how to fix a car engine | 0 | 0.442 | 0 | 0 | 0 |

A count of 100 is the most the read returns, not the true total.

- The five off-topic searches came nearest at 0.442, so the first guess of 0.45 sat on the noise.
- "driver", which OpenAI finds nowhere, kept 64 CVs at 0.45 and none at 0.50.
- At 0.55, real job searches fall to a handful of CVs.
- `tests/ai-moderation-and-second-reader.test.ts` holds the floor between 0.47 and 0.52.

## The backfill

The token lives only on Railway, so the backfill runs under production's own settings, from a checkout linked
to the Railway project:

```bash
railway run -s phoenix-people-workforce -e production -- bash <script that runs scripts/cv-meaning-backfill.ts>
```

Put the node command in a small script file. Passed inline through `railway run` on Windows, its quoting
breaks before anything runs. The run is safe to repeat, because an unchanged CV costs nothing.

On 15 Dec 2026 it stored 654 of 654 CVs in the bge-m3 space. The 53 candidates with no CV text have no vector
in either space.
