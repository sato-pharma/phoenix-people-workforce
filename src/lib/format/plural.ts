/**
 * The noun for a count: "1 row", "3 rows", never "3 row(s)".
 *
 *   `${rows.length} ${plural(rows.length, "row")} saved`
 *
 * About 200 messages used to print "row(s)", which leaves the reader to finish the sentence. Takes
 * what the message printed as it came, so a count held as text or not read yet does not need its own
 * check. Pure and import-free: a client component and a server route share it.
 */
export function plural(count: number | bigint | string | null | undefined, one: string, many = `${one}s`): string {
  return Number(count) === 1 ? one : many;
}
