// The GitHub reads and writes of `scripts/rollup-prs.mjs`, made over REST. Each one returns the shape the
// `gh pr … --json` call it replaced returned, so the grouping, the wait and every guard read them unchanged.
//
// WHY REST. `gh pr list`, `gh pr view`, `gh pr create` and `gh pr close` all use GraphQL, and a Claude Code
// cloud session is refused GraphQL (HTTP 403). On 5 and 6 Dec 2026 the roll-up could not even list the open
// PRs from one, so a cloud session could not build or check a roll-up at all. The deploy tools moved to REST
// for the same reason (remote-check.mjs, verify-shipped.mjs, post-deploy-errors.mjs). `gh api` REST behaves
// the same on the laptop.
//
// Every function takes `run`, which defaults to the `gh` door of rollup-exec.mjs (the shared 64 MiB ceiling,
// and its rule that a failed call ends the run unless `allowFail` asks for ''). So tests/rollup-prs.test.ts
// drives the shape mapping with recorded answers and no network.
'use strict';

import { gh } from './rollup-exec.mjs';
import { GITHUB_OWNER, REPO } from '../required-check-names.mjs';

/** GitHub's own ceiling for `per_page` on every list read here. A shorter page is therefore the last one. */
const PAGE = 100;
/** 30 pages is 3,000 rows, the most GitHub lists of a PR's files, and far past any open-PR count here. */
const MAX_PAGES = 30;

/**
 * The same ending `gh()` gives a failed call that was not allowed to fail: say why, and stop.
 *
 * @param {string} what
 * @returns {never}
 */
function stop(what) {
  console.error(`[rollup] could not reach GitHub: ${what}`);
  process.exit(1);
}

/**
 * One REST read, parsed. `null` only when `allowFail`; otherwise a failed or unparseable read ends the run.
 *
 * @param {typeof gh} run
 * @param {string} path
 * @param {boolean} allowFail
 */
function readJson(run, path, allowFail) {
  const raw = run(['api', path], { allowFail });
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      // fall through: an answer that is not JSON is no answer
    }
  }
  if (allowFail) return null;
  return stop(`${path} gave no readable answer`);
}

/**
 * Every row of a paged list, page after page until a short one. `key` names the array inside an object
 * answer (`check_runs`). Paged by hand, never `gh api --paginate`, which can stop after the first page and
 * say nothing.
 *
 * @param {typeof gh} run
 * @param {string} path
 * @param {{ allowFail?: boolean, key?: string | null }} [options]
 * @returns {any[] | null}
 */
function readAllPages(run, path, { allowFail = false, key = null } = {}) {
  const rows = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const answer = readJson(run, `${path}${path.includes('?') ? '&' : '?'}per_page=${PAGE}&page=${page}`, allowFail);
    const list = key ? answer?.[key] : answer;
    if (!Array.isArray(list)) return allowFail ? null : stop(`${path} did not return a list`);
    rows.push(...list);
    if (list.length < PAGE) return rows;
  }
  return allowFail ? null : stop(`${path} ran past ${MAX_PAGES} pages`);
}

const upper = (value) => String(value ?? '').toUpperCase();

/**
 * A REST check run as `statusCheckRollup` gives it: upper-case `status` and `conclusion`, and an EMPTY
 * conclusion while it runs (REST says null; rollup-check-state.mjs reads the first non-empty of the three).
 *
 * @param {Record<string, any>} run
 */
export function checkRunEntry(run) {
  return {
    __typename: 'CheckRun',
    name: run.name,
    status: upper(run.status),
    conclusion: upper(run.conclusion),
    startedAt: run.started_at ?? null,
    completedAt: run.completed_at ?? null,
    detailsUrl: run.details_url ?? run.html_url ?? '',
  };
}

/**
 * A REST commit status as `statusCheckRollup` gives it. It carries `context` and no `name`, which is how
 * requiredCheckState() tells this shape from a check run.
 *
 * @param {Record<string, any>} status
 */
export function statusEntry(status) {
  return {
    __typename: 'StatusContext',
    context: status.context,
    state: upper(status.state),
    targetUrl: status.target_url ?? '',
    startedAt: status.created_at ?? null,
  };
}

/**
 * The head commit's checks: every check run, then every commit status. `null` only when `allowFail` and a
 * read failed, which the wait treats as no news, never as green.
 *
 * @param {string} sha
 * @param {{ run?: typeof gh, allowFail?: boolean }} [options]
 */
export function readStatusCheckRollup(sha, { run = gh, allowFail = false } = {}) {
  const runs = readAllPages(run, `repos/${REPO}/commits/${sha}/check-runs`, { allowFail, key: 'check_runs' });
  if (runs === null) return null;
  const statuses = readAllPages(run, `repos/${REPO}/commits/${sha}/statuses`, { allowFail });
  if (statuses === null) return null;
  // `commits/<sha>/statuses` lists every status ever posted, newest first. The rollup holds one per context,
  // the latest, so keep the first of each.
  const latest = new Map();
  for (const status of statuses) if (!latest.has(status.context)) latest.set(status.context, status);
  return [...runs.map(checkRunEntry), ...[...latest.values()].map(statusEntry)];
}

/**
 * One REST pull request in the field names the `gh pr --json` reads used. A merged PR is `closed` with
 * `merged_at` on REST, and `MERGED` here, as GraphQL says it. No `body`: the open list never asked for one,
 * and a dependabot body alone runs to tens of kilobytes, which `--json` would then print for every PR.
 *
 * @param {Record<string, any>} pull
 * @param {Array<Record<string, unknown>> | null} [statusCheckRollup]
 */
export function prFromRest(pull, statusCheckRollup = null) {
  return {
    number: pull.number,
    title: pull.title ?? '',
    headRefName: pull.head?.ref ?? '',
    headRefOid: pull.head?.sha ?? '',
    changedFiles: pull.changed_files ?? 0,
    additions: pull.additions ?? 0,
    deletions: pull.deletions ?? 0,
    mergeStateStatus: upper(pull.mergeable_state || 'unknown'),
    isDraft: pull.draft === true,
    author: { login: pull.user?.login ?? '' },
    state: pull.merged_at ? 'MERGED' : upper(pull.state),
    statusCheckRollup,
  };
}

/**
 * Every open PR with its counts and its head commit's checks. The list read has no file counts, so each
 * PR is read once more on its own. A failed read ends the run, as the `gh pr list` it replaces did.
 *
 * @param {{ run?: typeof gh }} [options]
 */
export function readOpenPrs({ run = gh } = {}) {
  const listed = /** @type {any[]} */ (readAllPages(run, `repos/${REPO}/pulls?state=open`));
  return listed.map((row) => {
    const pull = readJson(run, `repos/${REPO}/pulls/${row.number}`, false);
    return prFromRest(pull, readStatusCheckRollup(pull.head.sha, { run }));
  });
}

/**
 * The paths a PR touches and its head commit's own date (the committer date, what GraphQL calls
 * `committedDate`). Neither may fail quietly: a PR read as touching no files is disjoint from everything.
 *
 * 🔴 A RENAME OR A MOVE COUNTS AT BOTH NAMES. GitHub lists it once, under the NEW `filename`, with the old
 * path in `previous_filename`. Read by the new name alone, a PR that moved a protected file or a migration
 * was not recognised as touching one, and a PR renaming `x` beside a PR editing `x` read as disjoint.
 *
 * @param {number} number
 * @param {string} headSha
 * @param {{ run?: typeof gh }} [options]
 */
export function readPrPathsAndHeadDate(number, headSha, { run = gh } = {}) {
  const files = /** @type {any[]} */ (readAllPages(run, `repos/${REPO}/pulls/${number}/files`));
  const commit = readJson(run, `repos/${REPO}/commits/${headSha}`, false);
  const paths = files.flatMap((file) => (file.previous_filename ? [file.filename, file.previous_filename] : [file.filename]));
  return { paths: [...new Set(paths)], headCommittedAt: commit?.commit?.committer?.date ?? null };
}

/**
 * One PR with its `body` (REST says null for an empty one, '' here), or `null` when it could not be read.
 * Callers keep an unread PR as UNKNOWN, never as evidence.
 *
 * @param {number} number
 * @param {{ run?: typeof gh }} [options]
 */
export function readPr(number, { run = gh } = {}) {
  const pull = readJson(run, `repos/${REPO}/pulls/${number}`, true);
  return pull && typeof pull.number === 'number' ? { ...prFromRest(pull), body: pull.body ?? '' } : null;
}

/**
 * Every PR, in any state, whose head is this branch. `null` when the read failed, which the branch-name
 * check counts as TAKEN.
 *
 * @param {string} branch
 * @param {{ run?: typeof gh }} [options]
 */
export function prsWithHead(branch, { run = gh } = {}) {
  const list = readJson(run, `repos/${REPO}/pulls?state=all&head=${GITHUB_OWNER}:${branch}&per_page=${PAGE}`, true);
  return Array.isArray(list) ? list.map((pull) => ({ number: pull.number })) : null;
}

/**
 * Open a PR. A failure ends the run, as `gh pr create` did. `-f` sends each value as a plain string and
 * never reads a file.
 *
 * @param {{ head: string, base: string, title: string, body: string }} pr
 * @param {{ run?: typeof gh }} [options]
 */
export function createPr({ head, base, title, body }, { run = gh } = {}) {
  const raw = run(['api', '-X', 'POST', `repos/${REPO}/pulls`, '-f', `title=${title}`, '-f', `head=${head}`, '-f', `base=${base}`, '-f', `body=${body}`]);
  try {
    return JSON.parse(raw);
  } catch {
    return stop(`opening the PR for ${head} gave no readable answer`);
  }
}

/**
 * Comment on a PR, then close it, as `gh pr close --comment` did. Allowed to fail, as it was called. Says
 * whether the close was answered.
 *
 * @param {number} number
 * @param {string} comment
 * @param {{ run?: typeof gh }} [options]
 */
export function closePr(number, comment, { run = gh } = {}) {
  run(['api', '-X', 'POST', `repos/${REPO}/issues/${number}/comments`, '-f', `body=${comment}`], { allowFail: true });
  return run(['api', '-X', 'PATCH', `repos/${REPO}/pulls/${number}`, '-f', 'state=closed'], { allowFail: true }) !== '';
}
