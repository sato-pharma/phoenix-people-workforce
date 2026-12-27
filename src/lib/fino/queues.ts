/**
 * What waits for this person beside the leave on their own turn: each queue behind its own page's gate, counted by the
 * page's own count, on this person's own side of Phoenix. A queue that could not be read says so; it is never a zero.
 */
import { canAccess, type AccessContext } from "@/lib/auth/permissions";
import { isPageFencedForRole } from "@/lib/auth/seat-page-fences";
import { hrIdsMatch } from "@/lib/hr-id";

import { t, type FinoQueue } from "./answers.ts";
import { readCrmQueues } from "./field-sources.ts";
import { inPortal, unreadable } from "./people.ts";
import type { FinoText } from "./types.ts";

type Queue = { count: () => Promise<number>; href: string; may: () => boolean | Promise<boolean>; name: FinoText; page: string };

export async function readOtherQueues(access: AccessContext): Promise<FinoQueue[]> {
  const portal = inPortal(access);
  const [hub, excuses, actions, orders, finance, marketing, awareness, navigation] = await Promise.all([
    import("@/lib/approvals-hub/service"),
    import("@/lib/excuses/service"),
    import("@/lib/action-center/service"),
    import("@/lib/direct-orders/service"),
    import("@/lib/direct-orders/finance-authority"),
    import("@/lib/marketing-requests/service"),
    import("@/lib/market-awareness/service"),
    import("@/lib/employee-portal/navigation"),
  ]);
  const at = (admin: string, inThePortal: string) => (portal ? inThePortal : admin);
  // Choosing an order's sales month and the receipt books are one person's work, never a manager's title.
  const books = finance.ownsDirectOrderBookingQueue(access);
  const queues: Queue[] = [
    {
      // The page's own badge answers a failed read with a zero, so its list is asked instead.
      count: async () => (await excuses.getManagerPendingExcuses(access)).filter((row) => !hrIdsMatch(row.employeeHrId, access.hrId)).length,
      href: at("/admin/approvals/excuse", "/employee-portals/approvals/excuse"),
      may: async () => !excuses.isExcuseExcludedRole(access.role) && (await canAccess(access, "leave")),
      name: t("Excuses", "الأذونات"),
      page: "Excuse Approvals",
    },
    {
      count: async () => {
        const badge = await hub.getPlanAwaitingBadge(access);
        if (!badge.available) throw new Error("The queue could not be read.");
        return badge.count;
      },
      href: at("/admin/approvals/plan", "/employee-portals/approvals/plan"),
      may: () => canAccess(access, "weekly_plans"),
      name: t("Plans", "الخطط"),
      page: "Plan Approvals",
    },
    {
      count: () => orders.countDirectOrderAwaitingFast(access),
      href: at("/admin/direct-orders?view=needs-action", "/employee-portals/direct-orders?view=needs-action"),
      may: () => canAccess(access, "direct_orders"),
      name: t("Direct orders", "دايركت أوردرز"),
      page: at("D.Orders Approvals", "Direct Orders"),
    },
    {
      count: async () => (await orders.listDirectOrderAwaitingFinanceMonth(access)).length,
      href: "/admin/direct-orders?view=needs-action",
      may: () => books && canAccess(access, "direct_orders"),
      name: t("Direct orders with no sales month", "دايركت أوردرز من غير شهر مبيعات"),
      page: "D.Orders Approvals",
    },
    {
      count: async () => {
        const { countDirectOrderReceiptWork } = await import("@/lib/direct-orders/receipt-books");
        const work = await countDirectOrderReceiptWork(access);
        return work.handEntriesToReview + work.lateOriginals + work.awaitingExit;
      },
      href: "/admin/direct-orders/receipts",
      may: () => books && canAccess(access, "direct_orders"),
      name: t("Receipts", "الإيصالات"),
      page: "Receipt Books",
    },
    {
      count: async () => (await marketing.getMarketingApproverBadge(access)).count,
      href: at("/admin/marketing-requests/inbox", "/employee-portals/marketing-requests/inbox"),
      may: () => !portal || navigation.canUseEmployeePortalMarketingRequests(access.role),
      name: t("Marketing requests", "طلبات ماركتنج"),
      page: "Marketing Inbox",
    },
    {
      count: async () => (await awareness.getMarketAwarenessDecisionBadge(access)).count,
      href: at("/admin/market-awareness/inbox", "/employee-portals/market-awareness/inbox"),
      may: () => canAccess(access, "market_awareness"),
      name: t("Awareness activities", "أنشطة توعية"),
      page: "Awareness Inbox",
    },
    {
      count: () => actions.countAwaitingMyActionItems(access, portal ? "portal" : "admin", { strict: true }),
      href: at("/admin/approvals-hub", "/employee-portals/approvals-hub"),
      // For Finance this inbox lists every open resignation, and the decision on none of them is theirs.
      may: async () => access.role !== "Finance Manager" && (await canAccess(access, "leave")),
      name: t("Other approvals", "موافقات تانية"),
      page: "Other Approvals",
    },
  ];
  const [read, crm] = await Promise.all([
    Promise.all(
      queues.map(async ({ count, href, may, name, page }): Promise<FinoQueue | null> => {
        if (isPageFencedForRole(access.role, href) || !(await may())) return null;
        try {
          return { count: await count(), href, name, page };
        } catch (error) {
          unreadable(`queue ${page}`, error);
          return { count: null, href, name, page };
        }
      }),
    ),
    portal ? readCrmQueues(access, "/employee-portals/field-crm/team") : [],
  ]);
  return [...read.filter((queue): queue is FinoQueue => queue !== null), ...crm];
}
