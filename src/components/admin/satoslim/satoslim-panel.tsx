"use client";

import type { ReactNode } from "react";

import { AdminSectionHeader } from "@/components/admin/admin-design-system";
import { Card } from "@/components/ui/card";

/**
 * A titled white panel for the Satoslim WhatsApp page's forms — the same card and header the admin tables wear,
 * without claiming to be a table (these panels hold settings and editors, not rows).
 */
export function SatoslimPanel({
  children,
  title,
  description,
  action,
}: {
  action?: ReactNode;
  children: ReactNode;
  description: string;
  title: string;
}) {
  return (
    <Card className="overflow-hidden border border-slate-200/90 bg-white p-0">
      <AdminSectionHeader action={action} description={description} title={title} />
      {children}
    </Card>
  );
}
