import { isValidElement, type ReactNode } from "react";

function wordsOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) {
    let words = "";
    let afterElement = false;
    for (const child of node as ReactNode[]) {
      const next = wordsOf(child);
      if (!next) continue;
      const element = isValidElement(child);
      words += words && (element || afterElement) ? ` ${next}` : next;
      afterElement = element;
    }
    return words;
  }
  if (isValidElement(node)) return wordsOf((node.props as { children?: ReactNode }).children);
  return "";
}

/**
 * The words of an `<option>`, as a browser's own list would show them.
 *
 * `All {label}s` reaches a component as three pieces, "All ", the label and "s". They join as written:
 * a space put between them printed "All Department s" and "Cairo ( 12 )" in every searchable list. Only
 * a nested element is held apart from its neighbours.
 */
export function optionWords(node: ReactNode): string {
  return wordsOf(node).trim();
}
