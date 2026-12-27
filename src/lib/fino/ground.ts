/**
 * How high the ground is: a page's own bar at the foot of the screen (Approve and Reject on a phone, the undo bar of a
 * desk) stays free, and Fino stands on top of it. Browser only.
 */
export function finoGround(own: Element, view: Window = window): number {
  const { innerHeight: height, innerWidth: width } = view;
  for (const hit of view.document.elementsFromPoint(width / 2, height - 5)) {
    if (own.contains(hit)) continue;
    for (let element: Element | null = hit; element && element !== view.document.body; element = element.parentElement) {
      const { position } = view.getComputedStyle(element);
      if (position !== "fixed" && position !== "sticky") continue;
      const bar = element.getBoundingClientRect();
      if (bar.width >= width * 0.6 && bar.height <= height * 0.4 && bar.bottom >= height - 40) return Math.max(0, Math.round(height - bar.top));
    }
    // Only what is on top there: a bar that something else covers is not in anybody's way.
    return 0;
  }
  return 0;
}
