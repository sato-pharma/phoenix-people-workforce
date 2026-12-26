/**
 * A month's or a day's name, whole, written up a column narrower than the word: 31 days across a sheet are about 18px
 * each, and laid flat "Wednesday" was cut to "Wed", then "We" (owner, 26 Dec 2026: "Write them in full"). Standing up
 * it takes one line of width at any size, so the row still fits with no sideways scroll. Where the column has the
 * room, the caller lays it flat again with `rotate-0` and `[writing-mode:horizontal-tb]`.
 */
export const UPRIGHT_NAME = "inline-block rotate-180 whitespace-nowrap normal-case tracking-normal [writing-mode:vertical-rl]";
