import { humanizeCode } from "@/lib/format/code-label";
import { cairoDateTime12h } from "@/lib/format/cairo-datetime";

// A resignation keeps its history as text, one line per step, in the shape the service writes:
//   [2026-10-16T13:02:20.114Z] B-10: mark_review - called the employee
// The stored line stays as it is. This is how a screen says it: the time in Cairo, the person, the
// step in words. A line in any other shape is somebody's own note and is returned untouched.
const STORED_STEP = /^\[(\d{4}-\d{2}-\d{2}T[^\]]+)\]\s+([^:]+):\s*([a-z][a-z_]*)(?:\s+-\s+(.*))?$/;

export function workflowNoteInWords(
  stored: string | null | undefined,
  nameOf: (actor: string) => string | null | undefined = () => null,
): string {
  return (stored ?? "")
    .split("\n")
    .map((line) => {
      const step = STORED_STEP.exec(line.trim());
      if (!step) return line;
      const [, at, actor, action, note] = step;
      const when = cairoDateTime12h(at);
      const who = nameOf(actor.trim()) || actor.trim();
      return `${when} · ${who} · ${humanizeCode(action)}${note ? `: ${note}` : ""}`;
    })
    .join("\n");
}
