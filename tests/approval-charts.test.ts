import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { APPROVAL_CHARTS } from "@/lib/approval-charts/routes";
import { APPROVAL_CHART_TAB, type ApprovalChartId } from "@/lib/approval-charts/tabs";
import { AUTOMATED_PAYROLL_RUN_TRANSITIONS } from "@/lib/automated-payroll/run-transitions";
import { MR_STEPS } from "@/lib/recruitment/mr-hiring/vocabulary";
import { mapChartSteps, workflowChart, workflowChartXml, type ChartStep } from "@/lib/workflow-control/chart";
import { listWorkflowDomains } from "@/lib/workflow-control/definitions";

import { stripComments } from "./support/comment-strip.ts";

/**
 * THE APPROVALS TAB (owner, 25 Dec 2026: "in everything that have approval, you will add another tab in the same page
 * that called, for example, expenses approvals, vacation approvals, and you will put a chart of how the approvals should
 * be"). What it pins:
 *   1. Every chart is drawn whole: each step once, in order, its first outcome carrying on and every other one leaving,
 *      no box over another, and the file well formed.
 *   2. Every chart is on a page, and no page asks for one that does not exist.
 *   3. 🔴 No chart is on a screen a medical rep opens in Phoenix CRM.
 *   4. Two routes that code keeps as a list are held to that list.
 *   5. The chart and its buttons can be read under the portal's Dark switch.
 */

const REP_SCREENS = /src\/components\/phoenix-crm\/(plan-|list-|visit|my-map|home|today)|native-visit|rep-development-record/;

function sources(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = `${root}/${entry.name}`;
    return entry.isDirectory() ? sources(path) : /\.tsx$/.test(entry.name) ? [path] : [];
  });
}

function drawn(label: string, steps: readonly ChartStep[]) {
  const chart = workflowChart(steps);
  const boxes = chart.nodes.filter((node) => node.kind === "step");
  assert.deepEqual(
    boxes.map((node) => node.name),
    steps.map((step, index) => `${index + 1}. ${step.name}`),
    `${label}: every step is drawn once, in order`,
  );
  const sides = chart.nodes.filter((node) => node.kind === "leaves" || (node.kind === "refused" && node.id !== "done")).map((node) => node.name);
  assert.deepEqual(sides, steps.flatMap((step) => step.outcomes.slice(1)), `${label}: every outcome but the first leaves the path`);
  assert.equal(chart.nodes.at(-1)?.id, "done", `${label}: the chart ends`);
  assert.equal(chart.nodes.at(-1)?.name, steps.at(-1)?.outcomes[0] ?? "Done", `${label}: it ends on what the last step produces`);
  chart.nodes.forEach((one, index) => {
    assert.ok(one.x >= 0 && one.y >= 0 && one.x + one.width <= chart.width && one.y + one.height <= chart.height, `${label}: ${one.name} is inside the drawing`);
    for (const two of chart.nodes.slice(index + 1)) {
      const apart = one.x + one.width <= two.x || two.x + two.width <= one.x || one.y + one.height <= two.y || two.y + two.height <= one.y;
      assert.ok(apart, `${label}: ${one.name} covers ${two.name}`);
    }
  });
  const known = new Set(chart.nodes.map((node) => node.id));
  assert.equal(known.size, chart.nodes.length, `${label}: every box has its own id`);
  for (const edge of chart.edges) assert.ok(known.has(edge.from) && known.has(edge.to), `${label}: an arrow joins two boxes that exist`);
  const xml = workflowChartXml(chart);
  assert.equal((xml.match(/<bpmndi:BPMNShape /g) ?? []).length, chart.nodes.length, `${label}: every box has its place in the file`);
  assert.ok(!/name="[^"]*[<>]/.test(xml) && !/&(?!amp;|lt;|gt;|quot;)/.test(xml), `${label}: the words are escaped`);
}

export function runApprovalChartsTests() {
  // ── 1. The drawing ────────────────────────────────────────────────────────────────────────────
  drawn("a name that needs escaping", [{ actor: 'A "B" & <C>', name: "R&D <signs>", outcomes: ["Yes & no", "Refused"] }]);
  const many = ["Yes", "Returned to the person who sent it", "Held until the papers are complete", "Refused", "Cancelled by the person who sent it"];
  drawn("two crowded decisions close together", [{ actor: "HR", name: "First", outcomes: many }, { actor: "CEO", name: "Second", outcomes: many }]);
  const refused = workflowChart([{ actor: "HR", name: "Decide", outcomes: ["Approved", "Returned to edit", "Refused"] }]);
  assert.deepEqual(
    refused.nodes.filter((node) => node.id.startsWith("side_")).map((node) => node.kind),
    ["leaves", "refused"],
    "a return leaves the path and a refusal ends it",
  );
  assert.deepEqual(workflowChart([]).nodes, [], "no steps, no chart");
  for (const domain of listWorkflowDomains()) for (const subflow of domain.subflows) drawn(`map ${subflow.key}`, mapChartSteps(subflow.steps));

  let routes = 0;
  for (const [id, chart] of Object.entries(APPROVAL_CHARTS)) {
    assert.ok(chart.title.startsWith("How "), `${id} says what it shows`);
    assert.ok(chart.routes.length > 0, `${id} has a route`);
    assert.equal(new Set(chart.routes.map((route) => route.id)).size, chart.routes.length, `${id}: each route has its own id`);
    for (const source of chart.source) if (source.startsWith("src/")) assert.ok(existsSync(source), `${id} was read from ${source}, which must exist`);
    for (const route of chart.routes) {
      routes += 1;
      assert.ok(route.steps.length >= 2, `${id}/${route.id} is a route, not one box`);
      assert.ok(route.notes.length > 0 && new Set(route.notes).size === route.notes.length, `${id}/${route.id} carries its rules, each once`);
      for (const step of route.steps) assert.ok(step.outcomes.length > 0, `${id}/${route.id}: "${step.name}" says what it produces`);
      drawn(`${id}/${route.id}`, route.steps);
    }
  }
  assert.ok(routes >= 50, `the sweep must read the routes; it read ${routes}`);

  // ── 2 and 3. Where the charts are ─────────────────────────────────────────────────────────────
  const used = new Map<string, string[]>();
  for (const path of [...sources("src/components"), ...sources("app")]) {
    if (path.startsWith("src/components/approval-charts/")) continue;
    const code = stripComments(readFileSync(path, "utf8"));
    for (const [, id] of code.matchAll(/(?:<ApprovalRoutes|<ApprovalTabs|<ApprovalsWorkspace\s*\n?\s*approvalChart)[^>]*?="([a-z_]+)"/g)) {
      assert.ok(id in APPROVAL_CHART_TAB, `${path} asks for the chart ${id}, which does not exist`);
      assert.ok(!REP_SCREENS.test(path), `${path} is a screen a medical rep opens: no approvals chart there`);
      used.set(id, [...(used.get(id) ?? []), path]);
    }
  }
  assert.deepEqual(
    (Object.keys(APPROVAL_CHART_TAB) as ApprovalChartId[]).filter((id) => !used.has(id)),
    [],
    "every chart is on a page",
  );
  // The coaching tab is on the managers' list. Both pages send a rep to their own record before it is drawn.
  assert.deepEqual(used.get("coaching"), ["src/components/coaching/rep-development/rep-development-settings.tsx"]);
  const coachingList = readFileSync(join("app", "employee-portals", "rep-development", "page.tsx"), "utf8");
  assert.ok(coachingList.indexOf("if (data.viewer.isRep) {") > 0 && coachingList.indexOf("if (data.viewer.isRep) {") < coachingList.indexOf("<RepDevelopmentWorkspace"));
  // A district manager's own Place checks page says nothing of who decides, so that chart stays on the two admin pages.
  assert.deepEqual(
    [...(used.get("place_checks") ?? [])].sort(),
    ["app/(admin)/admin/field-crm/sfe-recommendations/page.tsx", "app/(admin)/admin/field-crm/validation-reviews/page.tsx"],
  );

  // ── 4. Held to the code that decides ──────────────────────────────────────────────────────────
  const steps = (id: ApprovalChartId, route: string) => APPROVAL_CHARTS[id].routes.find((entry) => entry.id === route)?.steps ?? [];
  assert.equal(steps("hiring", "pedia").length, MR_STEPS.length, "the Pedia route draws every hiring step");
  assert.equal(steps("hiring", "other_lines").length, MR_STEPS.length - 1, "every other line has no regional interview");
  const run = steps("payroll", "run").flatMap((step) => step.outcomes).join(" | ");
  for (const { action } of AUTOMATED_PAYROLL_RUN_TRANSITIONS) {
    const words = { cancel: "Cancelled", confirm_part1: "Part 1 confirmed", confirm_part2: "Ready to publish", publish: "Published", reopen_part1: "Part 1 opened again", reopen_part2: "Part 2 opened again" }[action];
    assert.ok(run.includes(words), `the payroll chart shows ${action}`);
  }

  // ── 5. Readable under the portal's Dark switch ────────────────────────────────────────────────
  // --phx-ink turns white there and a plain white does not turn over, so the two together are white on white.
  const drawnBy = ["src/components/workflow-control/workflow-chart.tsx", "src/components/approval-charts/approval-routes-panel.tsx", "src/components/approval-charts/approval-tabs.tsx"];
  for (const path of drawnBy) {
    const code = stripComments(readFileSync(path, "utf8"));
    assert.doesNotMatch(code, /\bfill-white\b/, `${path}: a drawn white stays white in Dark, under words that turn white too`);
    assert.doesNotMatch(code, /bg-phx-ink[^"`]*\btext-white\b/, `${path}: white words on --phx-ink cannot be read in Dark`);
  }
  // The red box and the words beside an arrow are recoloured by the dark theme's own rules for drawings, which read a colour written as an attribute.
  const dark = readFileSync("src/styles/portal-dark.css", "utf8").toLowerCase();
  const chartCode = readFileSync(drawnBy[0], "utf8");
  for (const [name, hex] of [["fill", "#FEF2F2"], ["stroke", "#B91C1C"], ["fill", "#991B1B"], ["fill", "#C2410C"]]) {
    assert.ok(chartCode.includes(`${name}: "${hex}"`), `the chart carries ${name} ${hex} as an attribute`);
    assert.ok(dark.includes(`[${name}="${hex.toLowerCase()}" i]`), `and the dark theme recolours ${name} ${hex}`);
  }
}
