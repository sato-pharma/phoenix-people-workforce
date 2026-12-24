/**
 * `items` rotated so a run starts `windowSize` places further on each Cairo day.
 *
 * Both mailbox robots work a queue through a per-run cap, and nothing remembers an entry the console
 * refused. Without this, the same first few would be tried every morning and everyone behind them
 * would wait for ever (the new-hire robot, 5 Dec 2026).
 *
 * Day N starts at (N × windowSize) mod length, so consecutive days' windows sit end to end around the
 * queue and none is skipped. A queue that fits in one window, or a date that does not parse, is
 * returned in its own order.
 */
export function rotateForToday<T>(items: readonly T[], windowSize: number, today: string): T[] {
  if (items.length <= windowSize || windowSize <= 0) return [...items];
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(today ?? "").trim());
  if (!match) return [...items];
  const day = Math.floor(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000);
  if (!Number.isFinite(day)) return [...items];
  const start = (((day * windowSize) % items.length) + items.length) % items.length;
  return [...items.slice(start), ...items.slice(0, start)];
}
