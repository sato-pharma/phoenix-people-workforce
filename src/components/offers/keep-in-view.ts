// Offers — bring one part of a page into view, and keep it there while the page is still filling in.
//
// Scrolling once is not enough on Job Offers (22 Dec 2026): the offers list is the last thing on the
// page, the letter preview above it arrives half a second later, and it pushed the opened offer off the
// screen. So the scroll is repeated each time the page changes height, until the page's reader touches
// it, or the time is up. From then on the page is theirs and never moves by itself.

const KEEP_IN_VIEW_MS = 10_000;

/** What the reader does when they take over the page. */
const READER_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

type Resizing = { disconnect: () => void; observe: (element: Element) => void };

/** Returns the stop function — call it when the component goes. */
export function keepInView(
  target: Pick<Element, "scrollIntoView">,
  growing: readonly Element[],
  view: Pick<Window, "addEventListener" | "removeEventListener" | "setTimeout" | "clearTimeout"> = window,
  watchSize: (onChange: () => void) => Resizing = (onChange) => new ResizeObserver(onChange),
): () => void {
  const show = () => target.scrollIntoView({ block: "start" });
  const sizes = watchSize(show);
  const stop = () => {
    sizes.disconnect();
    view.clearTimeout(timer);
    for (const name of READER_EVENTS) view.removeEventListener(name, stop);
  };
  const timer = view.setTimeout(stop, KEEP_IN_VIEW_MS);
  for (const name of READER_EVENTS) view.addEventListener(name, stop, { passive: true });
  for (const element of growing) sizes.observe(element);
  show();
  return stop;
}
