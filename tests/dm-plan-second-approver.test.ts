import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolvePlanCeoDecision } from "../src/lib/weekly-planning/plan-v1.ts";
import { resolveApproverPlanStage } from "../src/lib/weekly-planning/service.ts";
import {
  isSecondApproverForManager,
  managerHrIdsForSecondApprover,
  planHasSecondApprover,
  secondApproverHrIdForManager,
} from "../src/lib/weekly-planning/second-approver.ts";

/**
 * Owner instruction 2026-09-20: the District Managers who report to PD-0001 take a longer road —
 * submit -> PD-0001 -> A-12 -> HR acknowledge (automatic). Every other DM plan keeps
 * submit -> NSM/RSM -> HR acknowledge with NO stage in between (dm-plan-has-no-ceo-stage.test.ts).
 * The stage reuses manager_approved -> final_approved, so no migration: the application decides WHO.
 */

const HANY = "PD-0001";
const ALI = "A-12";
const OTHER_MANAGER = "A-9";
const STAMPED_AT = "2026-09-20T10:00:00+00:00";

const ali = { hrId: ALI, role: "National Sales Manager", scope: "line" } as const;
const hany = { hrId: HANY, role: "Marketing Manager", scope: "company" } as const;
const ceo = { hrId: "AA", role: "CEO", scope: "company" } as const;
const superAdmin = { hrId: "B-10", role: "Super Admin", scope: "system" } as const;

export function runDmPlanSecondApproverTests() {
  // 1. The policy: PD-0001's plans have A-12 as second approver; nobody else's do.
  assert.equal(secondApproverHrIdForManager(HANY), ALI);
  assert.equal(secondApproverHrIdForManager("pd-0001"), ALI, "the manager id matches case-insensitively");
  assert.equal(secondApproverHrIdForManager(OTHER_MANAGER), null);
  assert.equal(secondApproverHrIdForManager(null), null);
  assert.equal(isSecondApproverForManager(ALI, HANY), true);
  assert.equal(isSecondApproverForManager("a-12", HANY), true);
  assert.equal(isSecondApproverForManager(ALI, OTHER_MANAGER), false, "Ali holds the stage only under Hany");
  assert.equal(isSecondApproverForManager("B-10", HANY), false);
  assert.deepEqual(managerHrIdsForSecondApprover(ALI), [HANY]);
  assert.deepEqual(managerHrIdsForSecondApprover("B-10"), []);

  // 2. Only a DISTRICT MANAGER's plan takes the stage — PD-0001's own report who is not a DM does not.
  assert.equal(planHasSecondApprover(HANY, true), true);
  assert.equal(planHasSecondApprover(HANY, false), false, "the stage is for the DMs reporting to PD-0001 only");
  assert.equal(planHasSecondApprover(OTHER_MANAGER, true), false);

  // 3. The headline: at manager_approved A-12 — not the CEO — holds the turn on a PD-0001 DM's plan.
  assert.equal(
    resolveApproverPlanStage("manager_approved", HANY, ali, "District Sales Manager"),
    "ceo",
    "Ali decides the stage after Hany",
  );
  for (const who of [ceo, superAdmin, hany]) {
    assert.equal(
      resolveApproverPlanStage("manager_approved", HANY, who, "District Sales Manager"),
      null,
      `${who.role} has no turn on a Hany DM plan at the second stage`,
    );
  }
  // An acting DM (medical-rep title, DM app role) resolved by the caller takes the stage too.
  assert.equal(resolveApproverPlanStage("manager_approved", HANY, ali, "Medical Representative", true), "ceo");
  // A-12 has no turn at the FIRST stage — PD-0001's approval comes first.
  assert.equal(resolveApproverPlanStage("submitted", HANY, ali, "District Sales Manager"), null);
  assert.equal(resolveApproverPlanStage("submitted", HANY, hany, "District Sales Manager"), "manager");

  // 4. Every other DM plan is unchanged: no stage for the CEO, none for A-12.
  assert.equal(resolveApproverPlanStage("manager_approved", OTHER_MANAGER, ceo, "District Sales Manager"), null);
  assert.equal(resolveApproverPlanStage("manager_approved", OTHER_MANAGER, ali, "District Sales Manager"), null);
  // And a non-DM plan (a product manager under PD-0001, say) keeps the CEO stage and gives A-12 nothing.
  assert.equal(resolveApproverPlanStage("manager_approved", HANY, ceo, "Product Manager"), "ceo");
  assert.equal(resolveApproverPlanStage("manager_approved", HANY, ali, "Product Manager"), null);

  // 5. The stamp: A-12's real decision shows on a PD-0001 DM plan; a stale CEO-column stamp still does not.
  assert.deepEqual(resolvePlanCeoDecision("District Sales Manager", STAMPED_AT, ALI, HANY), {
    decidedAt: STAMPED_AT,
    byHrId: ALI,
  });
  assert.equal(
    resolvePlanCeoDecision("District Sales Manager", STAMPED_AT, "B-10", HANY),
    null,
    "a stamp that is not the second approver's is residue, exactly as before",
  );
  assert.equal(resolvePlanCeoDecision("District Sales Manager", STAMPED_AT, ALI, OTHER_MANAGER), null);
  assert.equal(resolvePlanCeoDecision("District Sales Manager", STAMPED_AT, ALI), null);

  // 6. The wiring — a correct policy nobody enforces is how a stage becomes decoration.
  const service = readFileSync(new URL("../src/lib/weekly-planning/service.ts", import.meta.url), "utf8");
  assert.ok(service.includes("assertSecondApprover("), "decideEmployeePlan must gate the second stage on Ali's identity");
  assert.ok(
    /bypassCeo\s*=[^;]*!hasSecondApprover/.test(service),
    "a Hany DM plan must NOT bypass the CEO slot at manager approval, or it would skip Ali and go straight to HR",
  );
  const hub = readFileSync(new URL("../src/lib/approvals-hub/service.ts", import.meta.url), "utf8");
  assert.ok(hub.includes("planHasSecondApprover("), "the approvals hub must let Ali open and see these plans");
  const command = readFileSync(new URL("../src/lib/ceo/command-center.ts", import.meta.url), "utf8");
  // The landing's plan count is the viewer's own turn, read through the approvals hub's responder
  // path (owner, 27 Nov 2026), which resolves the second-approver stage itself.
  assert.ok(command.includes("getPlanAwaitingBadge(access)"), "the CEO pending count must be the viewer's own turn, which excludes plans waiting on Ali");
  assert.ok(!command.includes(`from("employee_plan_headers")`), "the landing must not count every plan at manager_approved itself");
}
