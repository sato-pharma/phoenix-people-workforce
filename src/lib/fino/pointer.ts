type Bird = Pick<HTMLElement, "offsetLeft" | "offsetTop" | "offsetWidth" | "offsetHeight"> & {
  offsetParent: { getBoundingClientRect(): Pick<DOMRect, "left" | "top"> } | null;
};

/** Pointer relative to Fino's resting centre, before the animation moves his drawing. */
export function finoPointer(bird: Bird, clientX: number, clientY: number) {
  // Window events can outlive the bird's layout while it is hidden or detached.
  const parent = bird.offsetParent?.getBoundingClientRect();
  if (!parent) return null;
  return {
    x: clientX - parent.left - bird.offsetLeft - bird.offsetWidth / 2,
    y: clientY - parent.top - bird.offsetTop - bird.offsetHeight / 2,
  };
}
