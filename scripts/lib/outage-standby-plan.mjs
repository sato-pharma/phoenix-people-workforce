// The pure half of the STANDBY route (scripts/outage-standby.mjs; docs/deployment.md, "The standby route").
// Everything here is a decision with no side effect, so tests/outage-standby.test.ts can drive the real thing.

/** GitHub's own status-page name for the service every normal route runs on. */
export const ACTIONS_COMPONENT = "Actions";
export const GITHUB_STATUS_URL = "https://www.githubstatus.com/api/v2/components.json";

export const STANDBY_HOST = "gitlab.com";
/** The branch on GitLab that carries one PR's snapshot. A push to it is what starts the pipeline. */
export const standbyBranch = (pr) => `standby/pr-${pr}`;
/** The branch on GitHub that names the uploaded commit, so the drift check and the ship skill can resolve it. */
export const STANDBY_GITHUB_BRANCH = "standby/production";

/** The two Windows user variables the owner sets himself. The token is never passed on a command line. */
export const STANDBY_ENV = Object.freeze({ project: "PHOENIX_GITLAB_STANDBY_PROJECT", token: "PHOENIX_GITLAB_STANDBY_TOKEN" });

/**
 * What the standby needs from the environment, or the plain reasons it cannot run.
 * `project` is the GitLab path, e.g. `sato-standby/phoenix-standby`.
 * @param {Record<string, string | undefined>} [env]
 */
export function standbyConfig(env = process.env) {
  const project = String(env[STANDBY_ENV.project] ?? "").trim().replace(/^https?:\/\/gitlab\.com\//i, "").replace(/\.git$/i, "").replace(/^\/+|\/+$/g, "");
  const token = String(env[STANDBY_ENV.token] ?? "").trim();
  const problems = [];
  if (!project) problems.push(`${STANDBY_ENV.project} is not set (the GitLab project's path, like group/phoenix-standby).`);
  else if (!/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)+$/.test(project)) problems.push(`${STANDBY_ENV.project} is not a GitLab project path (group/name).`);
  if (!token) problems.push(`${STANDBY_ENV.token} is not set (a GitLab access token with the api and write_repository scopes).`);
  return { problems, project, token };
}

/**
 * One variable's value out of `reg query HKCU\Environment /v <name>`, or null. A Windows user variable set
 * after the app started is not in a running program's environment (a program reads its variables once, when
 * it starts), so the script reads a missing one from the user's own registry key instead of asking the owner
 * to restart anything.
 */
export function userVariableFromRegistry(output, name) {
  const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`^\\s*${escaped}\\s+REG_(?:EXPAND_)?SZ\\s+(\\S.*?)\\s*$`, "m").exec(String(output ?? ""));
  return match ? match[1] : null;
}

/**
 * The environment that lets ONE git command sign in to GitLab with the token. It rides in git's own
 * configuration variables, so the token is never in the command line, the remote's address or a config file.
 */
export function gitAuthEnv(token, host = STANDBY_HOST) {
  const basic = Buffer.from(`oauth2:${token}`, "utf8").toString("base64");
  return {
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: `http.https://${host}/.extraheader`,
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basic}`,
    // No credential helper and no prompt: a refused token must fail, never open a sign-in window.
    GIT_CONFIG_KEY_1: "credential.helper",
    GIT_CONFIG_VALUE_1: "",
    GIT_TERMINAL_PROMPT: "0",
  };
}

export const standbyRemoteUrl = (project, host = STANDBY_HOST) => `https://${host}/${project}.git`;
export const standbyApi = (project, path = "", host = STANDBY_HOST) => `https://${host}/api/v4/projects/${encodeURIComponent(project)}${path}`;

/**
 * The fixed identity and date of a snapshot commit. With these, one tree always makes the same commit,
 * so `ship` can ask GitLab about exactly the code `test` sent without either remembering anything.
 */
export const SNAPSHOT_IDENTITY = Object.freeze({
  GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z",
  GIT_AUTHOR_EMAIL: "standby@phoenix.invalid",
  GIT_AUTHOR_NAME: "phoenix-standby",
  GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z",
  GIT_COMMITTER_EMAIL: "standby@phoenix.invalid",
  GIT_COMMITTER_NAME: "phoenix-standby",
});

export const snapshotBaseMessage = () => "standby: main as it stood\n";
export const snapshotHeadMessage = (pr) => `standby: PR #${pr} merged onto main\n`;

/** The trailer on the commit that is uploaded, naming the PR it serves. */
export const standbyTrailer = (pr) => `Standby-PR: ${pr}`;
export function parseStandbyTrailer(message) {
  const match = /^Standby-PR:\s*(\d+)\s*$/m.exec(String(message ?? ""));
  return match ? Number(match[1]) : null;
}

/**
 * GitLab's pipelines for one commit, as one word.
 *   passed   the newest pipeline for that commit finished with success
 *   failed   it finished any other way (failed, canceled, skipped)
 *   running  it has not finished
 *   none     GitLab holds no pipeline for that commit
 * The NEWEST pipeline decides: a retry that passed outranks the failure before it, and a retry that failed
 * outranks an earlier pass.
 */
export function pipelineVerdict(pipelines, sha) {
  const own = (Array.isArray(pipelines) ? pipelines : []).filter((pipeline) => pipeline && pipeline.sha === sha);
  if (own.length === 0) return { pipeline: null, verdict: "none" };
  const newest = own.reduce((a, b) => (Number(b.id) > Number(a.id) ? b : a));
  const status = String(newest.status ?? "");
  if (status === "success") return { pipeline: newest, verdict: "passed" };
  if (["failed", "canceled", "canceling", "skipped"].includes(status)) return { pipeline: newest, verdict: "failed" };
  return { pipeline: newest, verdict: "running" };
}

/** True when GitHub's status page says its Actions service is working normally. */
export function actionsAreWorking(components) {
  const actions = (Array.isArray(components) ? components : []).find((component) => component?.name === ACTIONS_COMPONENT);
  return actions?.status === "operational";
}

/**
 * Why `ship` must not upload, or null when it may. Every reason is one the owner can read.
 *   - the standby is for an outage: while GitHub Actions works, the normal route is the route
 *   - the code must be exactly what GitLab tested, and GitLab must have passed it
 *   - a migration the PR carries must already be on production (the route ships code only)
 */
export function shipRefusal({ actionsWorking, force, migrationsOnProduction, prState, verdict }) {
  if (prState === "merged") return "This PR is already merged: the normal route carries it. Nothing to upload.";
  if (prState !== "open") return "This PR is closed without merging. Nothing to upload.";
  if (actionsWorking === true && !force) return "GitHub Actions is working, so the normal route is the route: merge the PR when its checks are green. The standby is for an outage.";
  if (verdict === "none") return "GitLab has not tested this exact code. Run `test <pr>` first (main or the PR may have moved since the last test).";
  if (verdict === "running") return "GitLab is still testing this exact code. Wait for its verdict.";
  if (verdict !== "passed") return "GitLab's tests FAILED on this exact code. Nothing is uploaded.";
  if (migrationsOnProduction !== true) return "A migration this PR carries is not on production yet. Apply it first: the standby ships code only.";
  return null;
}

/** The marker the upload carries; the release gate lets a marked upload through and healthz reports its commit. */
export function standbyMarker({ builtAt, pr, sha }) {
  return `${JSON.stringify({ revision: sha, prs: [pr], builtAt, route: "standby" }, null, 2)}\n`;
}

/** The flags that pin a Railway command to production's own service. A folder outside the repo may be linked elsewhere. */
export function railwayTarget({ environment, project, service }) {
  return ["--service", service, "--environment", environment, "--project", project];
}
