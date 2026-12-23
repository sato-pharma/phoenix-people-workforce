/** What the Targets screen says after a save or an upload: how many were stored, and why the rest were not. */
export function savedTargetsMessage(result: { upserted?: number; errors?: readonly { message: string }[] | null }): string {
  const saved = `Saved ${result.upserted ?? 0} target row(s).`;
  const errors = result.errors ?? [];
  if (errors.length === 0) return saved;
  const reasons = [...new Set(errors.map((issue) => issue.message))];
  const more = reasons.length - 3;
  return `${saved} ${errors.length} rejected: ${reasons.slice(0, 3).join(" ")}${more > 0 ? ` And ${more} more ${more === 1 ? "reason" : "reasons"}.` : ""}`;
}
