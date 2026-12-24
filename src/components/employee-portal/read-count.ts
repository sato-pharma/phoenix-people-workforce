/**
 * What a screen says about a count it has not read.
 *
 * A zero drawn before the answer arrives, or after the read failed, tells the reader "there are none"
 * when nothing was read at all. So a count shows its number only once it was read; until then the box
 * holds a dash and the words beside it say which of the two it is.
 */
export function countOrDash(isRead: boolean, value: number): number | string {
  return isRead ? value : "—";
}

export function countNotReadLabel(isLoading: boolean): string {
  return isLoading ? "Loading…" : "Could not be counted";
}
