export type NamedOption = { code: string; name: string };

/**
 * What text typed into a brick or product box stands for: the code of the one option it names in full,
 * by its code or by a name no other option has. Part of a name stands for nothing, so half a word is
 * never offered for saving (owner, 2026-12-24: "Only real bricks").
 */
export function typedOptionCode(typed: string, options: readonly NamedOption[]): string | null {
  const text = typed.trim().toLowerCase();
  if (!text) return null;
  const byCode = options.find((option) => option.code.toLowerCase() === text);
  if (byCode) return byCode.code;
  const byName = options.filter((option) => option.name.trim().toLowerCase() === text);
  return byName.length === 1 ? byName[0].code : null;
}

/**
 * The box's value after a keystroke. `held` is what it held when it was opened: text that names nothing
 * leaves that choice alone, and emptying the box clears it.
 */
export function valueAfterTyping(typed: string, held: string, options: readonly NamedOption[]): string {
  return typed.trim() ? typedOptionCode(typed, options) ?? held : "";
}
