"use client";

// Thin dynamic-import wrapper: keeps recharts out of the first bundle. The real dashboard is
// customer-count-dashboard-impl.tsx, fetched once this mounts.
import dynamic from "next/dynamic";

import { DashboardLoading } from "@/components/ui/dashboard-loading";

export const CustomerCountDashboard = dynamic(
  () => import("./customer-count-dashboard-impl").then((mod) => mod.CustomerCountDashboard),
  { loading: () => <DashboardLoading />, ssr: false },
);
