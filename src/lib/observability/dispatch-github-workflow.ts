import { logError, logWarning } from "@/lib/observability/log";
import {
  SYNTHETIC_DISPATCH_TOKEN_UNSET,
  SYNTHETIC_DISPATCH_UNREACHABLE,
  syntheticDispatchOtherStatus,
  syntheticDispatchRefused,
} from "@/lib/observability/synthetic-dispatch-reasons";

// ─────────────────────────────────────────────────────────────────────────────
// Start a GitHub Actions workflow now, from Phoenix's own clock (cron-job.org → a Phoenix cron route →
// here). The second user of the pattern dispatch-synthetic-journeys.ts set up, for the same reason:
// GitHub's scheduler does not keep time in this repository.
//
// MEASURED 10 Dec 2026, deploy-drift-check.yml, 20 Nov to 10 Dec: declared every 30 minutes, so about
// 1,000 runs were due, and GitHub started 53. Median gap 8.7 hours, longest 25 hours, and 42 of the 52
// gaps were longer than the 6-hour limit the GitHub watch holds it to. Every one of the 53 runs
// succeeded, so the "Deploy drift check overdue" alarm was GitHub not starting the check, never the
// check failing.
//
// The token stays in Railway, never at cron-job.org; see dispatch-synthetic-journeys.ts for why. The
// failure sentences are the synthetic dispatch's own (synthetic-dispatch-reasons.ts), because they
// describe the same token and the same account.
// ─────────────────────────────────────────────────────────────────────────────

const OWNER = "sato-pharma";
const REPO = "phoenix-people-workforce";
const DISPATCH_TIMEOUT_MS = 15000;

export type GithubWorkflowDispatchResult =
  | { dispatched: false; reason: string }
  | { dispatched: true; workflow: string; ref: string };

/**
 * Ask GitHub to run `workflowFile` (by FILENAME, never the numeric id, which changes if the file is
 * recreated) on `ref`. Never throws for a normal outcome: an unset token, a refusal or an unreachable
 * GitHub comes back as `{ dispatched: false, reason }`, and the calling route turns that into a failed
 * heartbeat.
 */
export async function dispatchGithubWorkflow(workflowFile: string, ref = "main"): Promise<GithubWorkflowDispatchResult> {
  const token = process.env.GITHUB_ACTIONS_DISPATCH_TOKEN?.trim();
  if (!token) return { dispatched: false, reason: SYNTHETIC_DISPATCH_TOKEN_UNSET };

  const url = `https://api.github.com/repos/${OWNER}/${REPO}/actions/workflows/${workflowFile}/dispatches`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref }),
      signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
    });
  } catch (error) {
    logError(`GitHub workflow dispatch failed to reach GitHub (${workflowFile})`, {
      labels: { event: "github_workflow_dispatch_unreachable", workflow: workflowFile },
      error,
    });
    return { dispatched: false, reason: SYNTHETIC_DISPATCH_UNREACHABLE };
  }

  // 204 No Content is success. Never log the body: a GitHub error body can echo request headers back.
  if (response.status === 204) return { dispatched: true, workflow: workflowFile, ref };

  // A fine-grained token made on another account is answered 404 by the organization's repository, and
  // 404 is also a renamed or deleted workflow file or a missing ref, so the log names both causes.
  if (response.status === 401 || response.status === 403 || response.status === 404) {
    logError(`GitHub workflow dispatch was refused: check the token's resource owner (it must be ${OWNER}), scope and expiry; a 404 also means ${workflowFile} or the ref ${ref} no longer exists`, {
      labels: { event: "github_workflow_dispatch_forbidden", workflow: workflowFile },
      error: new Error(`GitHub returned ${response.status}`),
    });
    return { dispatched: false, reason: syntheticDispatchRefused(response.status) };
  }

  logWarning(`GitHub workflow dispatch returned an unexpected status (${workflowFile})`, {
    labels: { event: "github_workflow_dispatch_unexpected_status", workflow: workflowFile },
    error: new Error(`GitHub returned ${response.status}`),
  });
  return { dispatched: false, reason: syntheticDispatchOtherStatus(response.status) };
}
