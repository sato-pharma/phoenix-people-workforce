// Which of the six phoenix pictures an empty screen shows (the owner's own pictures, 25 Dec 2026): the phoenix of the sign-in
// page on the same stone, put together by quiet.py, which is kept beside them. Each says the same
// thing as the words beside it, so the words choose it: a screen passes nothing, and a new empty screen gets a
// picture that is right. PURE; pinned by tests/empty-picture.test.ts.

/**
 * `done` the bird asleep, its work finished · `nothing` an egg in a nest on the stone, not here yet · `match` the bird
 * looking the wrong way, the feather behind it · `choose` two torches and the bird between them, waiting · `closed` a shut
 * door · `signal` a sealed letter kept at its feet: nothing is lost, it has only not arrived.
 */
export type EmptyPictureName = "choose" | "closed" | "done" | "match" | "nothing" | "signal";

/** The first line whose words are in the title, or for the last two in the title or its message. */
const BY_TITLE: readonly (readonly [EmptyPictureName, RegExp])[] = [
  ["choose", /^(choose|pick|select)\b|nothing selected|^answer several|اختر/i],
  ["match", /match|not found|\bfound\b|لا (توجد|يوجد) نتائج|مطابق/i],
  ["done", /waiting|caught up|clear\b|needs you|to (answer|approve|decide|review)|blocked|missing|objected|neglected|exception|held back|dead-lettered|on probation|in probation|في الانتظار/i],
  ["nothing", /\byet\b|بعد$/i],
];
const CLOSED = /not (open|yours|shared|available|linked|in your)|unlinked|outside your|your role|this role|your account|permission|no access|not allowed|access unavailable/i;
const SIGNAL = /could ?n[o']t|not be (read|loaded)|unavailable|not ready|went wrong|try again|تعذر/i;

export function emptyPictureFor(title: unknown, message?: unknown): EmptyPictureName {
  const heading = typeof title === "string" ? title : "";
  const words = `${heading} ${typeof message === "string" ? message : ""}`;
  // A read that failed is never dressed as finished work or as an empty list.
  if (SIGNAL.test(heading) || CLOSED.test(heading)) return CLOSED.test(words) ? "closed" : "signal";
  return BY_TITLE.find(([, pattern]) => pattern.test(heading))?.[0] ?? "nothing";
}

/** Each picture's own size, saved for a sharp screen. */
export const EMPTY_PICTURES: Record<EmptyPictureName, { height: number; src: string; width: number }> = {
  choose: { height: 336, src: "/brand/phoenix-bird/empty-choose.webp", width: 314 },
  closed: { height: 336, src: "/brand/phoenix-bird/empty-closed.webp", width: 266 },
  done: { height: 336, src: "/brand/phoenix-bird/empty-done.webp", width: 237 },
  match: { height: 336, src: "/brand/phoenix-bird/empty-match.webp", width: 367 },
  nothing: { height: 336, src: "/brand/phoenix-bird/empty-nothing.webp", width: 256 },
  signal: { height: 336, src: "/brand/phoenix-bird/empty-signal.webp", width: 252 },
};
