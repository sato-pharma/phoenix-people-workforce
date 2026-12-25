import { humanizeCode } from "@/lib/format/code-label";
import type { WorkflowControlStep } from "@/lib/workflow-control/definitions";

/**
 * One workflow, worked out as a chart: its steps down the middle, and at every decision the ways a request can
 * leave the path to the right. Written as standard BPMN 2.0, which `workflow-chart.tsx` hands to bpmn-js to draw.
 *
 * TWO CALLERS: Workflow Control's map (`mapChartSteps` turns its status codes into words) and the approvals tabs
 * (`src/lib/approval-charts/`, already written in words).
 *
 * IT DRAWS WHAT THE STEPS SAY AND ADDS NOTHING. A step's outcomes become its branches: the first carries on, and
 * each of the others leaves. No arrow is drawn back: the box says "Returned" and stops there.
 *
 * PURE: positions, wrapped lines and XML, with no browser and no drawing library.
 */

/** One step in words: who does it, and how it can end. The first outcome carries on; every other one leaves. */
export type ChartStep = { actor: string; name: string; outcomes: readonly string[] };

export type ChartNodeKind = "decision" | "done" | "leaves" | "refused" | "start" | "step";

export type ChartLine = { strong: boolean; text: string };

export type ChartNode = {
  height: number;
  id: string;
  kind: ChartNodeKind;
  lines: ChartLine[];
  /** The whole wording in one string, for the file and for a screen reader. */
  name: string;
  width: number;
  x: number;
  y: number;
};

export type ChartEdge = {
  from: string;
  id: string;
  /** What the request becomes on this arrow, wrapped; empty when the step changes nothing. */
  label: string[];
  labelAt: { x: number; y: number } | null;
  points: Array<{ x: number; y: number }>;
  to: string;
};

export type WorkflowChart = { edges: ChartEdge[]; height: number; nodes: ChartNode[]; width: number };

const MARGIN = 10;
const STEP_WIDTH = 216;
const SIDE_GAP = 34;
const SIDE_WIDTH = 132;
const CENTRE = MARGIN + STEP_WIDTH / 2;
const DIAMOND = 40;
const PAD = 11;
const GAP = 30;
/** Room kept clear at the foot for the bpmn.io mark, which its licence says nothing may cover. */
const FOOT = 34;

export const CHART_STRONG_LINE = 17;
export const CHART_PLAIN_LINE = 15;

/** Letters that fit on one line of a box, worked out for the widest common letters so a line never runs out of it. */
const STRONG_PER_LINE = 28;
const PLAIN_PER_LINE = 33;
const END_PER_LINE = 23;
const SIDE_PER_LINE = 17;
const LABEL_PER_LINE = 26;
/** Below a decision the words share the width with the lines going out to the side. */
const NARROW_LABEL_PER_LINE = 16;

export function wrapWords(text: string, perLine: number): string[] {
  const lines: string[] = [];
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= perLine) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** `pending_ceo (when all approved)` → "Pending CEO (when all approved)"; "(no status change)" is no outcome at all. */
export function outcomeWords(raw: string): string {
  const text = raw.trim();
  if (/^\((no status change|not used)\)$/i.test(text)) return "";
  const bare = /^\((.*)\)$/.exec(text)?.[1] ?? text;
  return bare
    .split("→")
    .map((part) => humanizeCode(part))
    .filter(Boolean)
    .map((part, index) => (index > 0 && /^[A-Z][a-z]/.test(part) ? part.charAt(0).toLowerCase() + part.slice(1) : part))
    .join(", then ");
}

export function stepOutcomes(step: Pick<WorkflowControlStep, "statusProduced">): string[] {
  return step.statusProduced.split("|").map(outcomeWords).filter(Boolean);
}

/** Workflow Control's map as chart steps: its status codes become words here, and nowhere else. */
export function mapChartSteps(steps: readonly WorkflowControlStep[]): ChartStep[] {
  return steps.map((step) => ({ actor: step.actor, name: step.name, outcomes: stepOutcomes(step) }));
}

const REFUSED = /refus|reject|declin|expire|cancel|terminate|not renewed|not eligible|\bended\b/i;

function sideKind(outcome: string): ChartNodeKind {
  return REFUSED.test(outcome) ? "refused" : "leaves";
}

function boxHeight(lines: readonly ChartLine[]): number {
  return PAD * 2 + lines.reduce((sum, line) => sum + (line.strong ? CHART_STRONG_LINE : CHART_PLAIN_LINE), 0);
}

export function workflowChart(steps: readonly ChartStep[]): WorkflowChart {
  const nodes: ChartNode[] = [];
  const edges: ChartEdge[] = [];
  if (steps.length === 0) return { edges, height: 0, nodes, width: 0 };

  const width = MARGIN + STEP_WIDTH + SIDE_GAP + SIDE_WIDTH + MARGIN;
  const sideX = MARGIN + STEP_WIDTH + SIDE_GAP;
  let y = MARGIN;

  const middle = (id: string, kind: ChartNodeKind, name: string, lines: ChartLine[], boxWidth = STEP_WIDTH): ChartNode => {
    const node: ChartNode = { height: boxHeight(lines), id, kind, lines, name, width: boxWidth, x: CENTRE - boxWidth / 2, y };
    nodes.push(node);
    y += node.height;
    return node;
  };
  const labelLines = (from: ChartNode, label: string) => wrapWords(label, from.kind === "decision" ? NARROW_LABEL_PER_LINE : LABEL_PER_LINE);
  const down = (from: ChartNode, to: ChartNode, label: string) => {
    const lines = labelLines(from, label);
    edges.push({
      from: from.id,
      id: `to_${to.id}`,
      label: lines,
      labelAt: lines.length ? { x: CENTRE + 9, y: from.y + from.height + 7 } : null,
      points: [
        { x: CENTRE, y: from.y + from.height },
        { x: CENTRE, y: to.y },
      ],
      to: to.id,
    });
  };
  /** The space an arrow needs: enough for its own words, never less than the plain gap. */
  const gapFor = (from: ChartNode, label: string) => Math.max(GAP, labelLines(from, label).length * CHART_PLAIN_LINE + 14);

  let previous = middle("start", "start", "Start", [{ strong: true, text: "Start" }], 96);
  let carried = "";

  steps.forEach((step, index) => {
    const last = index === steps.length - 1;
    y += gapFor(previous, carried);
    const box = middle(`step_${index + 1}`, "step", `${index + 1}. ${step.name}`, [
      ...wrapWords(`${index + 1}. ${step.name}`, STRONG_PER_LINE).map((text) => ({ strong: true, text })),
      ...wrapWords(step.actor, PLAIN_PER_LINE).map((text) => ({ strong: false, text })),
    ]);
    down(previous, box, carried);

    const [onward = "", ...others] = step.outcomes;
    previous = box;
    carried = onward;

    if (others.length > 0) {
      y += GAP;
      const top = y;
      const diamond: ChartNode = {
        height: DIAMOND,
        id: `decision_${index + 1}`,
        kind: "decision",
        lines: [],
        name: `${step.name}: ${[onward, ...others].join(", ")}`,
        width: DIAMOND,
        x: CENTRE - DIAMOND / 2,
        y: top,
      };
      nodes.push(diamond);
      y += DIAMOND;
      down(box, diamond, "");

      let sideY = 0;
      others.forEach((outcome, at) => {
        const lines = wrapWords(outcome, SIDE_PER_LINE).map((text) => ({ strong: false, text }));
        // The first one stands level with the decision, so its arrow is a straight line.
        if (at === 0) sideY = top + DIAMOND / 2 - (boxHeight(lines) - 6) / 2;
        const side: ChartNode = {
          height: boxHeight(lines) - 6,
          id: `side_${index + 1}_${at + 1}`,
          kind: sideKind(outcome),
          lines,
          name: outcome,
          width: SIDE_WIDTH,
          x: sideX,
          y: sideY,
        };
        nodes.push(side);
        const from = { x: diamond.x + DIAMOND, y: top + DIAMOND / 2 };
        const to = { x: side.x, y: side.y + side.height / 2 };
        const turn = side.x - SIDE_GAP / 2;
        edges.push({
          from: diamond.id,
          id: `to_${side.id}`,
          label: [],
          labelAt: null,
          points: from.y === to.y ? [from, to] : [from, { x: turn, y: from.y }, { x: turn, y: to.y }, to],
          to: side.id,
        });
        sideY += side.height + 9;
      });
      previous = diamond;
      // The next step waits until the side boxes are clear, so two decisions close together never overlap.
      y = Math.max(y, sideY - GAP);
    }

    if (last) {
      const words = carried || "Done";
      y += GAP;
      const done = middle("done", sideKind(words) === "refused" ? "refused" : "done", words, wrapWords(words, END_PER_LINE).map((text) => ({ strong: true, text })), 184);
      down(previous, done, "");
    }
  });

  return { edges, height: y + FOOT, nodes, width };
}

function xml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const TAG: Readonly<Record<ChartNodeKind, string>> = {
  decision: "exclusiveGateway",
  done: "endEvent",
  leaves: "intermediateThrowEvent",
  refused: "endEvent",
  start: "startEvent",
  step: "task",
};

/** The chart as BPMN 2.0, positions included. */
export function workflowChartXml(chart: WorkflowChart): string {
  const parts = chart.nodes.map((node) => `<bpmn:${TAG[node.kind]} id="${node.id}" name="${xml(node.name)}"/>`);
  const flows = chart.edges.map(
    (edge) => `<bpmn:sequenceFlow id="${edge.id}" sourceRef="${edge.from}" targetRef="${edge.to}"/>`,
  );
  const shapes = chart.nodes.map(
    (node) =>
      `<bpmndi:BPMNShape id="${node.id}_di" bpmnElement="${node.id}"><dc:Bounds x="${node.x}" y="${node.y}" width="${node.width}" height="${node.height}"/></bpmndi:BPMNShape>`,
  );
  const lines = chart.edges.map(
    (edge) =>
      `<bpmndi:BPMNEdge id="${edge.id}_di" bpmnElement="${edge.id}">${edge.points.map((point) => `<di:waypoint x="${point.x}" y="${point.y}"/>`).join("")}</bpmndi:BPMNEdge>`,
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="phoenix" targetNamespace="phoenix">',
    '<bpmn:process id="workflow" isExecutable="false">',
    ...parts,
    ...flows,
    "</bpmn:process>",
    '<bpmndi:BPMNDiagram id="drawing"><bpmndi:BPMNPlane id="plane" bpmnElement="workflow">',
    ...shapes,
    ...lines,
    "</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>",
    "</bpmn:definitions>",
  ].join("\n");
}
