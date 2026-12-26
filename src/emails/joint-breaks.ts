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

/** The longest run of a link's own key that stays in one piece: it fits beside a label on a phone. */
const longestKeyPiece = 16;

/** One letter as a reader sees it: an entity (`&amp;`) is one, and is never opened. */
const oneLetter = /&(?:#\d+|#x[0-9a-f]+|[a-z]+\d*);|./giu;

/** "abcDEF123": digits among letters, or a capital after a small letter. A word is never one of these. */
const looksLikeAKey = (piece: string) => /[a-z]\d|\d[a-z]/i.test(piece) || /[a-z][A-Z]/.test(piece);

/**
 * Let a long web address in finished email HTML wrap on a phone, at its joints and nowhere in a word.
 *
 * A pasted Zoom or map link is one unbroken string, so it held the whole email wider than the screen in
 * every mail app (2026-12-26: 26 to 133 px at 360 px). Only an address that starts with http or www is
 * touched, and only in the words a reader sees, never inside a tag. Its key ("abcDEF123…") has no joint
 * of its own and is no word, so a key alone may also wrap every sixteen letters. An address already
 * broken is left alone, so a second pass changes nothing. A `<wbr>` copies as nothing: the address
 * copied out of the email is still the address.
 */
export function breakLongLinks(html: string) {
  return html.replace(/(<[^>]*>)|([^<]+)/g, (_match, tag: string | undefined, words: string | undefined) => {
    if (tag) return tag;
    return (words ?? "").replace(/(?:https?:\/\/|www\.)[^\s<]+/gi, (address) => {
      if (address.length <= longestWholePiece) return address;
      return address
        .split(/(?<=[-_/.@?=]|&amp;)(?=.)/i)
        .flatMap((piece) => {
          const letters = piece.match(oneLetter) ?? [];
          if (letters.length <= longestKeyPiece || !looksLikeAKey(piece)) return [piece];
          const parts: string[] = [];
          for (let at = 0; at < letters.length; at += longestKeyPiece) parts.push(letters.slice(at, at + longestKeyPiece).join(""));
          return parts;
        })
        .join("<wbr />");
    });
  });
}
