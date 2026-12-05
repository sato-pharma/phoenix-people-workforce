import { awaitsValidation, type ListCustomerFacts } from "@/lib/phoenix-crm/list-request-rules";
import type { PhoenixCrmListType } from "@/lib/phoenix-crm/types";
import { alsoTodayParts, type TodayExtra, type TodayStop } from "@/lib/phoenix-crm/today-rules";

/**
 * Phoenix CRM — the List's "Today plan" part (owner, 2026-12-05: "in the list add a tab that shows the
 * rep's plan for today … what is validated and what is not, to facilitate on him").
 *
 * Today's APPROVED stops — the same ones his day screen reads (`server/today.ts`) — each said two ways:
 * validated or not yet, and visited today or not yet (his pick, the same day: "show visited"). Both are
 * HIS OWN WORK (golden rule #1), so the rep reads them; nothing here judges him.
 *
 * 🔴 THE WAITING ONES COME FIRST, INSIDE EACH LIST. The part exists so he validates the planned doctors
 * he has not validated yet while he is at their door, so those rows lead; after them the day keeps the
 * order he drives it in (`compareTodayStops`, already applied by the server). A row never moves when he
 * visits it — only validating it moves it down.
 *
 * 🔴 AM AND PM ARE TWO GROUPS WITH THEIR OWN COUNTS, NEVER ONE TOTAL — the AM · PM · Pharmacies golden
 * rule. A pharmacy is never on a plan, so it never appears here.
 */

/** The list facts a row needs about its customer — a `ListCustomer` from the List's own read. */
export type TodayPlanCustomer = ListCustomerFacts & { customerId: string };

export type TodayPlanRow<C extends TodayPlanCustomer = TodayPlanCustomer> = {
  stop: TodayStop;
  /** The customer on the List, when the List's read holds him; the row's one button (Validate or Open) acts on him. */
  customer: C | null;
  validated: boolean;
  visited: boolean;
  /** Cairo clock of today's visit, already formatted by the server. */
  visitedAt: string | null;
};

export type TodayPlanGroup<C extends TodayPlanCustomer = TodayPlanCustomer> = {
  listType: Extract<PhoenixCrmListType, "AM" | "PM">;
  rows: TodayPlanRow<C>[];
  planned: number;
  validated: number;
  visited: number;
};

/**
 * Whether a planned stop is validated. The List's own customer decides it (`awaitsValidation`, the same
 * rule that files him under To validate); a stop the List's read does not hold falls back to whether a
 * place is saved for him, which is what the day screen draws.
 */
export function stopIsValidated(stop: Pick<TodayStop, "hasPlace">, customer: Pick<ListCustomerFacts, "status" | "listType"> | null): boolean {
  if (customer) return !awaitsValidation(customer);
  return stop.hasPlace === true;
}

/** Today's stops as the List's "Today plan" part draws them: AM then PM, the waiting ones first in each. */
export function todayPlanGroups<C extends TodayPlanCustomer>(stops: readonly TodayStop[], customers: readonly C[]): TodayPlanGroup<C>[] {
  const byId = new Map(customers.map((customer) => [customer.customerId, customer]));
  const groups: TodayPlanGroup<C>[] = [];
  for (const listType of ["AM", "PM"] as const) {
    const rows: TodayPlanRow<C>[] = stops
      .filter((stop) => stop.listType === listType)
      .map((stop) => {
        const customer = byId.get(stop.customerId) ?? null;
        return {
          stop,
          customer,
          validated: stopIsValidated(stop, customer),
          visited: stop.done,
          visitedAt: stop.doneAt,
        };
      });
    if (rows.length === 0) continue;
    // A stable sort: inside "waiting" and inside "validated" the server's driving order stands.
    const ordered = [...rows.filter((row) => !row.validated), ...rows.filter((row) => row.validated)];
    groups.push({
      listType,
      rows: ordered,
      planned: ordered.length,
      validated: ordered.filter((row) => row.validated).length,
      visited: ordered.filter((row) => row.visited).length,
    });
  }
  return groups;
}

/** The group's one line of counts: "3 planned · 2 validated · 1 visited". */
export function todayPlanGroupNote(group: Pick<TodayPlanGroup, "planned" | "validated" | "visited">): string {
  return `${group.planned} planned · ${group.validated} validated · ${group.visited} visited`;
}

/** The rows of "Also visited today": the AM and PM visits off the plan, and only those. */
export function todayAlsoVisitedRows<E extends Pick<TodayExtra, "listType">>(extras: readonly E[]): E[] {
  // 🔴 The day's off-plan list also carries his pharmacy visits (a pharmacy is never on a plan), and
  // pharmacies are their own count — never beside AM and PM in this block. On 5 Dec 2026 Hadeer
  // Abdelnaser's block read "PM 2" over four rows, two of them pharmacies.
  return extras.filter((extra) => extra.listType === "AM" || extra.listType === "PM");
}

/**
 * The heading over the day's visits that were NOT on the plan (owner, 2026-12-05: "Add 'Also visited
 * today'", after Nadeen Muhammad's three out-of-list visits read as nothing on her Today plan). AM and PM
 * apart, each left out at zero, never one total (`alsoTodayParts`) — and never added into a group's
 * "visited", which counts the plan's own stops. Null when he went nowhere off the plan: no block at all.
 */
export function todayAlsoVisitedTitle(extras: readonly Pick<TodayExtra, "listType">[]): string | null {
  const parts = alsoTodayParts({
    extraAm: extras.filter((extra) => extra.listType === "AM").length,
    extraPm: extras.filter((extra) => extra.listType === "PM").length,
  });
  return parts.length > 0 ? `Also visited today · ${parts.join(" · ")}` : null;
}

/** The chooser's note under "Today plan": what is still to validate today, or that the day is ready. */
export function todayPlanChoiceNote(groups: readonly TodayPlanGroup[] | null): string {
  if (groups === null) return "Your day";
  if (groups.length === 0) return "Nothing planned";
  const waiting = groups.reduce((sum, group) => sum + (group.planned - group.validated), 0);
  return waiting > 0 ? `${waiting} to validate` : "All validated";
}
