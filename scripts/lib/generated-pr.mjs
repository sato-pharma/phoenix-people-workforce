// One generated pull request, kept mergeable — shared by the nightly cloud-mirror refresh
// (scripts/cloud-mirror/refresh.mjs) and the memory fold (scripts/module-memory/fold.mjs).
//
// 🔴 WHY (2026-12-16, "the memory is lost"). Both jobs keep ONE open PR, and neither ever took `main` into it:
// the refresh stacked each night's commit on its old branch, the fold stopped while its PR was open. Any other PR
// that carries the mirror then left them CONFLICTING, a conflicting PR gets no checks at all, and it sat until
// somebody closed it: of the twenty or so refresh PRs since 4 November five merged, and from 15 December 09:00
// no new note was filed at all. What both jobs commit is GENERATED, so the answer is never to merge two copies:
// build it again on today's `main`, and make the old head a parent so a plain push is still a fast-forward.
//
// Node builtins only, and no git of its own: the caller passes `git(args) => stdout`, bound to its checkout.

/**
 * Subjects of the commits on a generated branch that its job did not write. Work done by hand is never rebuilt over.
 * @param {(args: string[]) => string} git
 * @param {string} branch
 * @param {string[]} ownSubjects how the job's own commit subjects begin
 */
export function foreignCommits(git, branch, ownSubjects) {
  return git(["log", "--no-merges", "--format=%s", `origin/main..origin/${branch}`])
    .split(/\r?\n/)
    .filter((subject) => subject && !ownSubjects.some((own) => subject.startsWith(own)));
}

/**
 * Whether GitHub would call the branch CONFLICTING, answered from git so nothing waits for its "UNKNOWN".
 * @param {(args: string[]) => string} git
 * @param {string} branch
 */
export function conflictsWithMain(git, branch) {
  try {
    git(["merge-tree", "--write-tree", "--name-only", "origin/main", `origin/${branch}`]);
    return false;
  } catch (error) {
    // Exit 1 is git's "conflicts", and also its "no such branch": only a conflict prints the merged tree first.
    if (error?.status === 1 && /^[0-9a-f]{40,64}\b/.test(String(error.stdout ?? ""))) return true;
    throw error;
  }
}

/**
 * Keep the current commit's files exactly as they are and record the old branch head as its second parent.
 * Call it after the fresh commit on top of `main`: the push is a fast-forward, and `main` is already inside.
 * @param {(args: string[]) => string} git
 * @param {string} branch
 */
export function supersede(git, branch) {
  git(["merge", "-q", "-s", "ours", "-m", `chore(memory): rebuilt on today's main, replacing the earlier run on ${branch}`, `origin/${branch}`]);
}
