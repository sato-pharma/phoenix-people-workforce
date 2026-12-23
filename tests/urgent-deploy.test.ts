import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import {
  DRY_RUN_BRANCH,
  MARKER_PATH,
  URGENT_BRANCH,
  branchVerdict,
  classifyLive,
  guardMove,
  readEvery,
  formatTrailers,
  parseTrailers,
} from "../scripts/urgent-deploy.mjs";
import { stripComments, stripHashComments } from "./support/comment-strip.ts";

/**
 * The urgent "live in five minutes" route (owner, 2026-10-18; docs/deployment.md, "The urgent route").
 *
 * Two properties carry the whole design, and each would fail SILENTLY if lost:
 *
 *   1. The workflow runs only on a push to its own `urgent-deploy/*` branches. A run on `main` would
 *      attach a check suite to main HEAD, and Railway's Wait for CI would hold — or, on a red finish,
 *      permanently withhold — the NORMAL deploy. Nothing turns red when that happens.
 *   2. The guard's verdict. "handed-over" must require EVERY urgent PR's merge inside the live build;
 *      a guard that stood down early would let the next normal deploy remove the fix with no alarm.
 *
 * And the plumbing that makes the live build nameable: a `railway up` upload has no git sha, so the
 * probes read public/urgent-deploy.json, which must never be committed.
 */
export function runUrgentDeployTests(): void {
  // ── 1. Trailers round-trip, and an unknown service name is dropped ───────────────────────────
  {
    const message = `urgent deploy: #6080 on top of main\n\n${formatTrailers({ prs: [6080, 6081], services: ["web", "worker"] })}\n`;
    assert.deepEqual(parseTrailers(message), { prs: [6080, 6081], services: ["web", "worker"] });
    assert.deepEqual(parseTrailers("Urgent-PR: 7\r\nUrgent-Services: web,bogus\r\n"), { prs: [7], services: ["web"] });
    assert.deepEqual(parseTrailers("no trailers here"), { prs: [], services: ["web"] });
  }

  // ── 2. The guard's verdict ───────────────────────────────────────────────────────────────────
  {
    const urgentSha = "u".repeat(40);
    const history: Record<string, string[]> = { live1: ["m1"], live2: [] };
    const contains = (ancestor: string, descendant: string) => (history[descendant] ?? []).includes(ancestor);

    assert.equal(classifyLive({ live: null, urgentSha, prs: [{ mergeSha: null }], contains }), "unknown");
    assert.equal(classifyLive({ live: urgentSha, urgentSha, prs: [{ mergeSha: null }], contains }), "urgent-serving");
    assert.equal(classifyLive({ live: "live1", urgentSha, prs: [{ mergeSha: "m1" }], contains }), "handed-over");
    assert.equal(
      classifyLive({ live: "live1", urgentSha, prs: [{ mergeSha: "m1" }, { mergeSha: null }], contains }),
      "regressed",
      "one urgent PR still unmerged: a normal build cannot carry it, so the fix is gone",
    );
    assert.equal(
      classifyLive({ live: "live2", urgentSha, prs: [{ mergeSha: "m1" }], contains }),
      "regressed",
      "merged, but the live build predates the merge: the fix is not serving",
    );
    assert.equal(classifyLive({ live: "live1", urgentSha, prs: [], contains }), "regressed", "an empty PR list never counts as handed over");
    assert.equal(
      classifyLive({ live: "live1", urgentSha: "live1", prs: [{ mergeSha: "m1" }], contains }),
      "handed-over",
      "every PR merged and the guard uploaded main's own tip: that build carries every merge, so the watch ends instead of reading as still urgent",
    );
  }

  // ── 2b. The guard stands down only when the branch provably moved ─────────────────────────────
  {
    const mine = "a".repeat(40);
    assert.equal(branchVerdict({ remote: mine, expected: mine }), "ours");
    assert.equal(branchVerdict({ remote: "", expected: mine }), "gone", "stop (or the hand-over) deleted the branch");
    assert.equal(branchVerdict({ remote: "b".repeat(40), expected: mine }), "replaced", "a newer launch owns the branch");
    assert.equal(
      branchVerdict({ remote: null, expected: mine }),
      "unknown",
      "an unreadable branch is never a reason to stand down — the guard keeps the fix live",
    );
  }

  // ── 2c. One failed GitHub read never ends the guard, and never makes it act ──────────────────
  // It ran inside the main loop where no test reached it: a 502 on one read ended the watch, a kept reading
  // called a PR that had merged and gone live "regressed", and a rebuild died on one failed fetch.
  {
    const read = (number: number) => {
      if (number === 2) throw new Error("gh api failed (1): HTTP 502\nsecond line");
      return { number };
    };
    assert.deepEqual(readEvery([1, 3], read), { infos: [{ number: 1 }, { number: 3 }], error: null });
    assert.deepEqual(readEvery([1, 2], read), { infos: null, error: "gh api failed (1): HTTP 502" }, "a failed read is an answer, never a throw");

    assert.equal(guardMove({ state: "regressed", fresh: true }), "rebuild");
    assert.equal(guardMove({ state: "regressed", fresh: false }), "watch", "🔒 production is never uploaded again on a reading kept from an earlier pass");
    assert.equal(guardMove({ state: "handed-over", fresh: false }), "hand-over", "a merge commit once read does not change");
    for (const state of ["unknown", "urgent-serving"]) assert.equal(guardMove({ state, fresh: true }), "watch");

    const script = stripComments(readFileSync("scripts/urgent-deploy.mjs", "utf8"));
    const guard = script.slice(script.indexOf("async function guard()"), script.indexOf("async function stop()"));
    assert.ok(guard.length > 0 && !/prs\.map\(prInfo\)/.test(guard), "the guard reads PRs only through readEvery");
    assert.match(guard, /guardMove\(\{ state, fresh: readFailures === 0 \}\)/, "and acts only through guardMove");
    assert.match(
      guard,
      /try \{\s*built = buildUrgentCommit\(\{ prs, services \}\);[\s\S]*?\} catch \(error\) \{[\s\S]*?await sleep\(30_000\);\s*continue;\s*\}\s*rebuilds \+= 1;/,
      "a rebuild that fails is tried again next pass, and is not counted as one of the rebuilds",
    );
  }

  // ── 3. The workflow can never run on main ────────────────────────────────────────────────────
  {
    const workflow = stripHashComments(readFileSync(".github/workflows/urgent-deploy.yml", "utf8")).replace(/\r\n/g, "\n");
    const on = /^on:\n([\s\S]*?)\n(?=\S)/m.exec(workflow)?.[1] ?? "";
    assert.ok(on.length > 0, "the workflow must have an on: block");
    assert.match(on, /^ {2}push:\n {4}branches:\n/m, "triggered by push");
    const branches = [...on.matchAll(/^ {6}- (\S+)$/gm)].map((m) => m[1]);
    assert.deepEqual(branches.sort(), [DRY_RUN_BRANCH, URGENT_BRANCH].sort(), "exactly the two urgent branches");
    for (const forbidden of ["pull_request", "schedule", "workflow_dispatch", "workflow_run", "main"]) {
      assert.ok(!on.includes(forbidden), `the on: block must not mention ${forbidden}`);
    }
    assert.match(workflow, /cancel-in-progress: true/, "a newer launch replaces an older guard");
    assert.match(workflow, /if: \$\{\{ !github\.event\.deleted \}\}/, "deleting the branch (stop) starts no deploy");
    assert.match(
      workflow,
      /if: github\.ref_name == 'urgent-deploy\/production'\n\s+run: node scripts\/urgent-deploy\.mjs guard/,
      "the guard runs on the production branch only, never on a dry run",
    );
  }

  // ── 4. The probes name an urgent build, and the marker is never committed ────────────────────
  {
    for (const route of ["app/api/healthz/route.ts", "app/api/readyz/route.ts"]) {
      const source = stripComments(readFileSync(route, "utf8"));
      assert.match(source, /revision: readUrgentDeployRevision\(\) \?\? getDeployRevision\(\)/, `${route} reads the urgent marker first`);
    }
    const marker = stripComments(readFileSync("src/lib/observability/urgent-deploy-marker.ts", "utf8"));
    assert.ok(marker.includes(`"public", "urgent-deploy.json"`), "the probe reads the file the script writes");
    assert.equal(MARKER_PATH, "public/urgent-deploy.json");
    assert.ok(!existsSync(MARKER_PATH), `${MARKER_PATH} must never be committed — a normal build would then claim to be urgent`);
  }
}
