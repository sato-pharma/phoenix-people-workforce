"use client";

import { useCallback, useRef, useState, type CSSProperties, type SyntheticEvent } from "react";

import { useRepositionOnViewportChange } from "@/hooks/use-reposition-on-viewport-change";
import type { PanelPlacement } from "@/lib/navigation/panel-position";
import { measureDropdownPanel, type DropdownPanelOptions } from "@/lib/ui/dropdown-panel-placement";

/**
 * Keeps a `<details>` dropdown's panel inside the screen and inside `main`. The account, and the
 * arithmetic, are in src/lib/ui/dropdown-panel-placement.ts.
 *
 * Wire all four: `detailsRef` and `onToggle` on the `<details>`, `onSummaryClick` on its `<summary>`,
 * and `panelStyle` on the panel, which must be `absolute left-0`.
 *
 * Destructure the result; never keep it as `panel` and read `panel.x`. The react-hooks/refs lint folds
 * every property read into the object it came from, and `ref={panel.detailsRef}` makes that object a
 * ref, so `panel.panelStyle` and the handlers each fail as a ref read during render.
 *
 * The placement is measured in the summary's click handler, BEFORE the click opens the details, so
 * the panel is never painted in the wrong place first. `toggle` fires only after the details has
 * opened, and a frame can paint in between. `onToggle` measures again however the details was opened,
 * and a viewport change measures again while it stays open.
 *
 * Until the first measurement `panelStyle` is undefined, and the panel keeps its CSS fallback. Keep
 * that fallback `max-w-full`: no wider than the trigger, which is already on the screen.
 *
 * `preferredWidth` is the panel's full width in CSS pixels, taken whenever the room allows it.
 * `keepLeft` leaves a panel that already fits under its button's left edge, and moves only one that does not.
 */
export function useDropdownPanelPlacement({ keepLeft, preferredWidth }: DropdownPanelOptions = {}) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<PanelPlacement | null>(null);

  const reposition = useCallback(() => {
    const details = detailsRef.current;
    if (!details) return;
    const next = measureDropdownPanel(
      details,
      document.documentElement.clientWidth,
      (box) => window.getComputedStyle(box as HTMLElement).overflowX,
      { keepLeft, preferredWidth },
    );
    setPlacement((current) =>
      current && next && current.offsetLeft === next.offsetLeft && current.width === next.width ? current : next,
    );
  }, [keepLeft, preferredWidth]);

  useRepositionOnViewportChange(open, reposition);

  const onSummaryClick = useCallback(() => {
    if (detailsRef.current && !detailsRef.current.open) reposition();
  }, [reposition]);

  const onToggle = useCallback(
    (event: SyntheticEvent<HTMLDetailsElement>) => {
      const isOpen = event.currentTarget.open;
      setOpen(isOpen);
      if (isOpen) reposition();
    },
    [reposition],
  );

  const panelStyle: CSSProperties | undefined = placement
    ? { marginLeft: placement.offsetLeft, maxWidth: "none", width: placement.width }
    : undefined;

  return { detailsRef, onSummaryClick, onToggle, panelStyle };
}
