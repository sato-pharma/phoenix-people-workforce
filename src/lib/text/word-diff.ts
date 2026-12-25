/**
 * Which words of a value changed, for a before and after shown side by side.
 *
 * Words, never letters: "Alex West" to "Alex East" marks "West" and "East", not three letters inside a word. When the
 * two share no word at all there is nothing to point at, so neither side is marked and the pair is simply read.
 */

export type DiffPart = { changed: boolean; text: string };

/** Past this many words on a side the whole value is shown unmarked: a long note is read, not compared word by word. */
const MOST_WORDS = 200;

function wordsOf(value: string): string[] {
  return value.split(/\s+/).filter(Boolean);
}

/** Neighbouring words of the same kind become one run, so a changed phrase is one mark and not five. */
function runs(words: readonly string[], kept: ReadonlySet<number>): DiffPart[] {
  const parts: DiffPart[] = [];
  words.forEach((word, index) => {
    const changed = !kept.has(index);
    const last = parts.at(-1);
    if (last && last.changed === changed) last.text += ` ${word}`;
    else parts.push({ changed, text: word });
  });
  return parts;
}

/** Both sides with their changed words marked, or null when there is nothing worth marking. */
export function markChangedWords(before: string, after: string): { after: DiffPart[]; before: DiffPart[] } | null {
  const a = wordsOf(before);
  const b = wordsOf(after);
  if (a.length === 0 || b.length === 0 || a.length > MOST_WORDS || b.length > MOST_WORDS) return null;

  // Longest run of words both sides keep in the same order.
  const longest: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      longest[i][j] = a[i] === b[j] ? longest[i + 1][j + 1] + 1 : Math.max(longest[i + 1][j], longest[i][j + 1]);
    }
  }
  if (longest[0][0] === 0) return null;

  const keptBefore = new Set<number>();
  const keptAfter = new Set<number>();
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      keptBefore.add(i);
      keptAfter.add(j);
      i += 1;
      j += 1;
    } else if (longest[i + 1][j] >= longest[i][j + 1]) i += 1;
    else j += 1;
  }
  return { after: runs(b, keptAfter), before: runs(a, keptBefore) };
}
