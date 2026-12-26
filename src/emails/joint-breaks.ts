/** The longest unbroken piece that fits a phone on its own line, in the details table's bold 15px. */
const longestWholePiece = 18;

/**
 * Escape a table value, and let its long codes wrap at their own joints and nowhere else.
 *
 * An email address, a request ID or a reference has no space in it, so a phone could not wrap it and
 * the whole email grew wider than the screen (measured 2026-12-26: up to 396 px too wide at 360 px).
 * A `<wbr>` offers a break after a joint, the same joints as `BreakableCode`, and copies as nothing, so
 * an address copied out of the email is still the address. A plain word is never given a break.
 *
 * In its own .ts module (not the .tsx layout) so it can be unit-tested directly.
 */
export function escapeWithJointBreaks(
  value: string | number | null | undefined,
  escape: (piece: string) => string,
) {
  return String(value ?? "")
    .split(/(\s+)/)
    .map((piece) =>
      piece.length <= longestWholePiece
        ? escape(piece)
        : piece.split(/(?<=[-_/.@?&=])(?=.)/).map(escape).join("<wbr />"),
    )
    .join("");
}
