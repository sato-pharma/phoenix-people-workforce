# The production schema baseline

`supabase/schema/production.sql` is what production's database structure **is**, written down: a
schema-only `pg_dump` of production's application schemas, committed. Before it existed, nothing in the
repository could answer that question. The migration folder records the changes that were made through a
file, but not the ones made by hand, and it cannot rebuild production from nothing (enterprise audit
2026-11-13, REC-041 / F-DB-010).

## What is in it

- The six schemas the application owns: `public`, `au`, `private`, `analytics`, `recovery`, `internal`.
  Supabase's own schemas (`auth`, `storage`, `realtime`, `vault`, `cron`, `extensions`, `graphql`) are
  left out because Supabase builds them itself. The dated snapshot schemas are left out because they are
  data, not structure, and they are being dropped (REC-040).
- Structure only: tables, columns, constraints, indexes, functions, views, triggers, policies, grants,
  comments. **Never a row of data**: `--schema-only`, and the test refuses a `COPY` or `INSERT`.
- First written 13 Nov 2026: 4.59 MB, 7,944 objects.

## Normalised so that "no change" means byte-identical

Two dumps of an unchanged database differ in three ways that are not schema, and
`scripts/lib/schema-baseline.mjs` removes exactly those:

- pg_dump 18 writes a `\restrict <key>` / `\unrestrict <key>` pair with a **random key on every run**;
- it stamps the server and client versions (`-- Dumped from` / `-- Dumped by`);
- on Windows, a pg_dump piped through stdout writes CRLF line endings, which is why the script always
  writes with `-f`.

Measured: a dump compared with itself after normalising shows 0 differences, and a second dump of
production minutes later showed 0 of 7,944 objects different.

**pg_dump's major version is pinned to 18** (`PG_DUMP_MAJOR`). A different major prints a different
preamble and the whole file would read as drift. The laptop's pg_dump is 18.4, and the nightly runner uses
the `postgres:18.4-alpine` image.

## Refresh it after every migration applied to production

```bash
node scripts/schema-baseline.mjs --write
```

Commit the refreshed file in the same pull request as the migration. It needs a production database URL:
`DATABASE_URL`, else `PHOENIX_PRODUCTION_DATABASE_URL`, else `SUPABASE_DB_URL` in `.env.local` (the
primary checkout and every worktree already have that). The script refuses any URL that does not name the
production project. On the home network a dump can hang while connecting; the script gives up after 240
seconds.

**A dump that gave up can leave its connection open on production** (31 Dec 2026). The pooler kept one
`idle in transaction` ten minutes after `pg_dump` had ended here, still holding read locks on 888 tables and
indexes, and any migration that alters one of them waits behind it. So after a timeout, look before running it
again: in `pg_stat_activity`, `application_name = 'Supavisor'`, `query like 'EXECUTE dumpFunc%'`, and a
`state_change` minutes old. Close that one `pid` with `pg_terminate_backend`, only when its `backend_start` is
the minute your own run started. A dump at work has a `state_change` under a second old: leave it. When the
network here is slow, use the button below: it needs nothing from this laptop.

### From a cloud session: the Schema Baseline Refresh button

A cloud session holds no production database URL, so it cannot run the line above (owner, 6 Dec 2026:
"Build a CI button"). `.github/workflows/schema-baseline-refresh.yml` runs the same script with `--write`
on GitHub, in the main-only `main-secrets` environment that holds `PHOENIX_PRODUCTION_DATABASE_URL`, and
saves the file as the run's artifact `production-schema-baseline` (kept 3 days). Its summary says whether
the file differs from `main`'s copy. It writes nothing to the repository: a pull request opened with the
run's own token starts no CI. So the session opens the pull request itself:

```bash
gh api -X POST repos/<owner>/<repo>/actions/workflows/schema-baseline-refresh.yml/dispatches -f ref=main
gh api "repos/<owner>/<repo>/actions/workflows/schema-baseline-refresh.yml/runs?per_page=1" --jq '.workflow_runs[0].id'
gh run download <run id> -n production-schema-baseline -D supabase/schema
```

What lands is byte for byte what the script wrote, so the never-by-hand rule holds. It dispatches only on
`main`, because `main-secrets` admits no other ref.

`gh run download` fetches the zip from GitHub's artifact storage, not from `api.github.com`. In a cloud
session that host must be on the environment's allowed hosts, or the download answers `Forbidden (agent
proxy: no rule or network setting allows this host)`. First press, 6 Dec 2026: the host was
`productionresultssa2.blob.core.windows.net`, added to this repository's cloud environment on the owner's
approval. A refusal naming a different `productionresultssa<N>` host means GitHub moved the storage; add
that exact host the same way. Second press, the same night (the Phoenix Support tables): the host was
`productionresultssa1.blob.core.windows.net`, so the number changes from one run to the next. `gh run
download` is refused in a cloud session; the same zip comes from
`gh api repos/<owner>/<repo>/actions/artifacts/<artifact id>/zip`, with the id read from the run's
`artifacts` list.

## The nightly check

`migration-drift-check.yml` runs `pnpm run check:schema-baseline` in its leg **Check schema baseline
(production)**. It dumps production again and compares it with the committed file, object by object,
using the table-of-contents comment pg_dump writes above every object (`-- Name: …; Type: …; Schema: …`).

| What it finds | Verdict |
| --- | --- |
| No difference | green |
| Differences, every one named by a migration added to `main` since 24 hours before the baseline was last committed | green, with a `::warning::` saying the baseline is behind. Refresh it. |
| A difference that no such migration names | **red**: a change made by hand, or a migration applied to production whose pull request has not merged |
| The dump could not run (no URL, wrong pg_dump, a timeout) | **red**: nothing measured is never a pass |

The 24-hour lookback exists because a migration is applied to production before its pull request merges:
one merged shortly before the baseline commit can still have been applied after the dump it holds. It only
turns red into a named warning; every difference is still listed.

"Named" is a plain text match: the object's own name (a function without its argument list, a constraint
without its table) must appear in one of those migration files. A name of two letters or fewer never
counts, because it appears in every file.

The leg runs on production only, like the advisor leg, and only when the repository has the
`PHOENIX_PRODUCTION_DATABASE_URL` secret; without it the run prints a warning that production was not
compared. A red leg reaches the run's report, the Telegram alarm and the run's own verdict.

**The runner has no IPv6, and production's direct host `db.<ref>.supabase.co` has only an IPv6 address.**
The first run from GitHub on 13 Nov 2026 failed with `Network unreachable`. The script therefore
rewrites a direct URL to production's IPv4 session pooler, `aws-1-eu-central-1.pooler.supabase.com:5432`
(aws-1, not the aws-0 the staging tools assume), before pg_dump runs. `SCHEMA_BASELINE_POOLER_HOST`
overrides it if production ever moves.

## Rebuilding from it: the weekly restore check

Since 19 Nov 2026 a weekly job restores this file into a throwaway `supabase/postgres` database at
production's Postgres major, dumps what it built and compares it with the file, object for object. It
creates the roles and extensions the file needs and clears the image's default privileges first. Any restore
error or difference turns it red and alerts Telegram. That is the rebuild procedure, and its account is in
[docs/security/schema-restore-check.md](security/schema-restore-check.md).

## What it does not do yet

- The loose SQL files (F-ENG-016) moved to `supabase/scripts/`, and the `summarize-thread` edge
  function's source (F-DB-013) is in `supabase/functions/`, on 13 Nov 2026; the function itself was
  deleted from production the same day.

## Files

- `scripts/lib/schema-baseline.mjs`: the pure half (normalising, splitting into objects, comparing,
  explaining).
- `scripts/schema-baseline.mjs`: the command (`--write`, `--check`, `--restore-check`).
- `tests/schema-baseline.test.ts`: pins the normalising, the comparison, the committed file and the
  nightly wiring.
