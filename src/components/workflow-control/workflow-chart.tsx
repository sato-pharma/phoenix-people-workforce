"use client";

import "bpmn-js/dist/assets/diagram-js.css";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  CHART_PLAIN_LINE,
  CHART_STRONG_LINE,
  workflowChart,
  workflowChartXml,
  type ChartEdge,
  type ChartNode,
  type ChartNodeKind,
  type ChartStep,
  type WorkflowChart as Chart,
} from "@/lib/workflow-control/chart";
import { cn } from "@/lib/utils";

/**
 * A workflow drawn as a chart, by bpmn-js (free; its licence asks that the small bpmn.io mark at the foot stays
 * visible and uncovered, so the chart keeps room for it and nothing here may hide it).
 *
 * THE LIBRARY LOADS ONLY WHEN SOMEONE OPENS THE CHART, and a failed load says so and lists the steps in words.
 *
 * SQUARE, IN PHOENIX'S OWN COLOURS. bpmn-js draws round boxes and circles; `drawNode` draws every box itself.
 *
 * LIGHT AND DARK. The employee portal has a Dark switch, so every fill is a --phx- colour that turns over with it and
 * never `fill-white`, which does not. The red box and the words beside an arrow carry theirs as attributes: that
 * is what the dark theme recolours in a drawing (scripts/lib/portal-dark-palette.mjs).
 *
 * NO SIDEWAYS SCROLL AND NO CAPTURED WHEEL: the plain viewer is used, never the navigated one, and the chart is
 * scaled to the width it is given.
 */

const SVG = "http://www.w3.org/2000/svg";

const BOX_LOOK: Readonly<Record<ChartNodeKind, string>> = {
  decision: "fill-phx-accent stroke-phx-accent",
  done: "fill-phx-ink stroke-phx-ink",
  leaves: "fill-phx-surface stroke-phx-ink-soft",
  refused: "",
  start: "fill-phx-ink stroke-phx-ink",
  step: "fill-phx-surface stroke-phx-line-strong",
};

const REFUSED_BOX = { fill: "#FEF2F2", stroke: "#B91C1C" } as const;
const REFUSED_WORDS = { fill: "#991B1B" } as const;
/** --phx-accent-press in Light; the dark theme lifts it, where the token itself stays a shade too deep to read. */
const ARROW_WORDS = { fill: "#C2410C" } as const;

const TEXT_LOOK: Readonly<Record<ChartNodeKind, string>> = {
  decision: "fill-phx-accent-ink",
  done: "fill-phx-surface",
  leaves: "fill-phx-ink-2",
  refused: "",
  start: "fill-phx-surface",
  step: "fill-phx-ink",
};

function part(name: string, attributes: Readonly<Record<string, number | string>>, words?: string): SVGElement {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  if (words !== undefined) element.textContent = words;
  return element;
}

/** A box is drawn at 0,0: the library has already moved its group to the place the file gives it. */
function drawNode(into: SVGElement, node: ChartNode): SVGElement {
  const box =
    node.kind === "decision"
      ? part("polygon", {
          class: BOX_LOOK[node.kind],
          points: `${node.width / 2},0 ${node.width},${node.height / 2} ${node.width / 2},${node.height} 0,${node.height / 2}`,
        })
      : part("rect", {
          class: BOX_LOOK[node.kind],
          height: node.height,
          "stroke-dasharray": node.kind === "leaves" ? "5 4" : "none",
          "stroke-width": 1.5,
          width: node.width,
          x: 0,
          y: 0,
          ...(node.kind === "refused" ? REFUSED_BOX : {}),
        });
  into.appendChild(box);
  const total = node.lines.reduce((sum, line) => sum + (line.strong ? CHART_STRONG_LINE : CHART_PLAIN_LINE), 0);
  let y = (node.height - total) / 2;
  for (const line of node.lines) {
    const height = line.strong ? CHART_STRONG_LINE : CHART_PLAIN_LINE;
    y += height;
    into.appendChild(
      part(
        "text",
        {
          class: cn(TEXT_LOOK[node.kind], node.kind === "step" && !line.strong && "fill-phx-ink-soft"),
          "font-size": line.strong ? 13 : 12,
          "font-weight": line.strong ? 700 : 500,
          "text-anchor": "middle",
          x: node.width / 2,
          y: y - 4,
          ...(node.kind === "refused" ? REFUSED_WORDS : {}),
        },
        line.text,
      ),
    );
  }
  return box;
}

/** An arrow is drawn in the chart's own coordinates, with its head at the last point and its words beside it. */
function drawEdge(into: SVGElement, edge: ChartEdge): SVGElement {
  const line = part("path", {
    class: "fill-none stroke-phx-ink-soft",
    d: edge.points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`).join(" "),
    "stroke-width": 1.5,
  });
  into.appendChild(line);
  const end = edge.points[edge.points.length - 1];
  const before = edge.points[edge.points.length - 2];
  const across = end.x !== before.x && end.y === before.y;
  into.appendChild(
    part("polygon", {
      class: "fill-phx-ink-soft",
      points: across
        ? `${end.x},${end.y} ${end.x - 8},${end.y - 4.5} ${end.x - 8},${end.y + 4.5}`
        : `${end.x},${end.y} ${end.x - 4.5},${end.y - 8} ${end.x + 4.5},${end.y - 8}`,
    }),
  );
  edge.label.forEach((text, index) => {
    if (!edge.labelAt) return;
    into.appendChild(
      part(
        "text",
        { ...ARROW_WORDS, "font-size": 12, "font-weight": 600, x: edge.labelAt.x, y: edge.labelAt.y + (index + 1) * CHART_PLAIN_LINE - 4 },
        text,
      ),
    );
  });
  return line;
}

type RenderContext = { element: { id: string; labelTarget?: unknown }; gfx: SVGElement };
type EventBus = { on(event: string, priority: number, handler: (event: unknown, context: RenderContext) => SVGElement | undefined): void };

/** The drawing half of the library, replaced: every box, arrow and word comes from the chart this screen worked out. */
function drawingModule(chart: Chart) {
  const nodes = new Map(chart.nodes.map((node) => [node.id, node]));
  const edges = new Map(chart.edges.map((edge) => [edge.id, edge]));
  function PhoenixDrawing(eventBus: EventBus) {
    eventBus.on("render.shape", 2000, (_event, { element, gfx }) => {
      const node = element.labelTarget ? undefined : nodes.get(element.id);
      // The library's own outside label for a box: the words are already in the box, so it is drawn empty.
      if (!node) return gfx.appendChild(part("g", {}));
      return drawNode(gfx, node);
    });
    eventBus.on("render.connection", 2000, (_event, { element, gfx }) => {
      const edge = edges.get(element.id);
      return edge ? drawEdge(gfx, edge) : undefined;
    });
  }
  PhoenixDrawing.$inject = ["eventBus"];
  return { __init__: ["phoenixDrawing"], phoenixDrawing: ["type", PhoenixDrawing] };
}

type ChartCanvas = { resized(): void; viewbox(box: { height: number; width: number; x: number; y: number }): unknown };

function Swatch({ className, words }: { className: string; words: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span aria-hidden="true" className={cn("h-3 w-3 shrink-0 border", className)} />
      {words}
    </li>
  );
}

export function WorkflowChart({ name, steps }: { name: string; steps: readonly ChartStep[] }) {
  const holder = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const chart = useMemo(() => workflowChart(steps), [steps]);

  useEffect(() => {
    const element = holder.current;
    if (!element || chart.nodes.length === 0) return;
    let closed = false;
    let close = () => {};
    void (async () => {
      try {
        const { default: Viewer } = await import("bpmn-js/lib/Viewer");
        if (closed) return;
        const viewer = new Viewer({ additionalModules: [drawingModule(chart)] as never, container: element });
        const canvas = (viewer as unknown as { get(name: string): ChartCanvas }).get("canvas");
        const fit = () => {
          canvas.resized();
          canvas.viewbox({ height: chart.height, width: chart.width, x: 0, y: 0 });
        };
        const watch = new ResizeObserver(fit);
        close = () => {
          watch.disconnect();
          viewer.destroy();
        };
        await viewer.importXML(workflowChartXml(chart));
        if (closed) return;
        fit();
        watch.observe(element);
      } catch {
        if (!closed) setFailed(true);
      }
    })();
    return () => {
      closed = true;
      close();
    };
  }, [chart]);

  if (failed) {
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium text-[#B45309]">The chart could not be drawn. These are its steps.</p>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-phx-ink-2">
          {steps.map((step) => (
            <li key={step.name}>
              <span className="font-bold text-phx-ink">{step.name}</span>, {step.actor}
              {step.outcomes.length > 0 ? `: ${step.outcomes.join(", ")}` : null}
            </li>
          ))}
        </ol>
      </div>
    );
  }
  if (chart.nodes.length === 0) return <p className="text-sm text-phx-ink-soft">No steps mapped for this subflow.</p>;

  const kinds = new Set(chart.nodes.map((node) => node.kind));
  return (
    <figure className="border border-phx-line bg-white p-3">
      <div
        aria-label={`${name}, drawn as a chart: ${chart.nodes.map((node) => node.name).join("; ")}`}
        className="mx-auto w-full"
        ref={holder}
        role="img"
        style={{ aspectRatio: `${chart.width} / ${chart.height}`, maxWidth: Math.round(chart.width * 1.2) }}
      />
      {kinds.has("decision") ? (
        <figcaption className="mt-3 border-t border-phx-line pt-2">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-phx-xs font-semibold text-phx-ink-2">
            <Swatch className="border-phx-accent bg-phx-accent" words="A decision" />
            {kinds.has("leaves") ? <Swatch className="border-dashed border-phx-ink-soft bg-white" words="Leaves the path here" /> : null}
            {kinds.has("refused") ? <Swatch className="border-[#B91C1C] bg-[#FEF2F2]" words="Ends here" /> : null}
          </ul>
        </figcaption>
      ) : null}
    </figure>
  );
}
