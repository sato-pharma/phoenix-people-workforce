"use client";

import { useRouter } from "next/navigation";

import { PaginationControls } from "@/components/ui/pagination-controls";
import { registerHref, type RegisterQuery } from "@/lib/pharmacy-register/register-view";

/** The pager, moving the page's own address. */
export function PharmacyRegisterPages({ query, pageSize, total }: { query: RegisterQuery; pageSize: number; total: number }) {
  const router = useRouter();
  return <PaginationControls page={query.page} pageSize={pageSize} total={total} onPageChange={(page) => router.push(registerHref(query, { page }))} />;
}
