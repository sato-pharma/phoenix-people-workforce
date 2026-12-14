import { driveLine } from "@/lib/phoenix-crm/best-order-rules";

/**
 * Phoenix CRM — one list of the "Best order" suggestion (owner, 15 Dec 2026: "Both plans"), shared by the rep's own
 * day and the manager's day so the two read alike.
 *
 * Numbered in the suggested order, the drive time under it, then whatever the suggestion left out in the person's
 * own order. 🔴 It says only the order and the drive — nothing that compares him with anything (golden rule #1).
 * Square edges, every line wraps (no sideways scroll, no cut-off name), names in their own isolate.
 */
export function BestOrderList({
  done = [],
  doneLabel = "Already visited",
  km,
  label,
  minutes,
  nameOf,
  order,
  unplaced,
}: {
  done?: readonly string[];
  doneLabel?: string;
  km: number | null;
  label: string;
  minutes: number;
  nameOf: (id: string) => string | null;
  order: readonly string[];
  unplaced: readonly string[];
}) {
  const named = (ids: readonly string[]) => ids.flatMap((id) => {
    const name = nameOf(id);
    return name ? [{ id, name }] : [];
  });
  const route = named(order);
  const left = named(unplaced);
  const visited = named(done);
  if (route.length + left.length + visited.length === 0) return null;
  return (
    <div className="min-w-0 border-b border-slate-200 px-3 py-2 last:border-b-0">
      <p className="text-phx-sm font-bold uppercase tracking-[0.08em] text-slate-500">{label}</p>
      {route.length > 0 ? (
        <ol className="mt-1 grid min-w-0 gap-1">
          {route.map((stop, index) => (
            <li className="flex min-w-0 items-baseline gap-2" key={stop.id}>
              <span className="w-6 shrink-0 text-right text-phx-sm font-black tabular-nums text-orange-700">{index + 1}</span>
              <bdi className="min-w-0 flex-1 break-words text-phx-md font-semibold leading-snug text-slate-900" dir="auto">
                {stop.name}
              </bdi>
            </li>
          ))}
        </ol>
      ) : null}
      {route.length > 1 ? (
        <p className="mt-1 break-words text-phx-xs font-semibold text-slate-600">{driveLine(minutes, km)}</p>
      ) : null}
      {left.length > 0 ? (
        <div className="mt-2 min-w-0">
          <p className="break-words text-phx-xs font-semibold text-slate-500">Not on the suggested route, kept in your order:</p>
          <ul className="mt-0.5 grid min-w-0 gap-0.5">
            {left.map((stop) => (
              <li className="min-w-0 break-words text-phx-sm text-slate-700" dir="auto" key={stop.id}>
                <bdi>{stop.name}</bdi>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {visited.length > 0 ? (
        <div className="mt-2 min-w-0">
          <p className="break-words text-phx-xs font-semibold text-slate-500">{doneLabel}:</p>
          <ul className="mt-0.5 grid min-w-0 gap-0.5">
            {visited.map((stop) => (
              <li className="min-w-0 break-words text-phx-sm text-emerald-800" dir="auto" key={stop.id}>
                <bdi>{stop.name}</bdi>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
