"use client";

import dynamic from "next/dynamic";

/**
 * The chart of one approval, for the approvals tab of its page. The routes and the drawing library are read only when
 * somebody opens the tab, so a page pays for one short word on its tab bar.
 */
export const ApprovalRoutes = dynamic(() => import("./approval-routes-panel").then((panel) => panel.ApprovalRoutesPanel), {
  loading: () => <p className="border border-phx-line bg-white px-4 py-6 text-sm text-phx-ink-soft">Opening the chart</p>,
  ssr: false,
});
