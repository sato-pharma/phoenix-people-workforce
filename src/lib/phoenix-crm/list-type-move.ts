/**
 * Phoenix CRM — the words and the one rule of the Super Admin's AM ⇄ PM move (owner, 5 Dec 2026). Shared by the
 * screen control and its test; the move itself is `server/customer-list-type.ts`.
 */

export type MovedListType = {
  customerName: string;
  listType: "AM" | "PM";
  customerType: string | null;
  changed: boolean;
  planItems: number;
  visits: number;
  requests: number;
  overCapDays: Array<{ planDate: string; count: number }>;
};

/** The list a customer can move to: AM ⇄ PM. A pharmacy (or anything else) moves nowhere. */
export function otherListType(listType: string | null | undefined): "AM" | "PM" | null {
  const value = (listType ?? "").trim().toUpperCase();
  if (value === "AM") return "PM";
  if (value === "PM") return "AM";
  return null;
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** What the screen says after a move: where he is now, what moved with him, and any day now over its cap. */
export function listTypeMoveText(moved: MovedListType): string {
  const head = `Moved to ${moved.listType}${moved.customerType ? ` · ${moved.customerType}` : ""}.`;
  const carried = [
    moved.planItems ? count(moved.planItems, "plan day", "plan days") : null,
    moved.visits ? count(moved.visits, "visit", "visits") : null,
    moved.requests ? count(moved.requests, "request", "requests") : null,
  ].filter(Boolean);
  const withHim = carried.length ? ` ${carried.join(", ")} moved with the customer.` : "";
  const over = moved.overCapDays.length
    ? ` Over the ${moved.listType} daily cap now: ${moved.overCapDays.map((day) => `${day.planDate} (${day.count})`).join(", ")}.`
    : "";
  return `${head}${withHim}${over}`;
}
