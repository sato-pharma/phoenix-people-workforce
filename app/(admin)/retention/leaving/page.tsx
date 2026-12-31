import { redirect } from "next/navigation";

import { LeavingBoard } from "@/components/retention/leaving-board";
import { canAccess } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { getLeavingData } from "@/lib/retention/leaving-page";

export const dynamic = "force-dynamic";

// When People Leave — how long people stay before they go, by line and by manager (owner, 26 Dec 2026).
// The Retention Register's own readers: the Super Admin and the CEO.
export default async function WhenPeopleLeavePage() {
  const access = await resolveAccessContextFromPage();
  if (!(await canAccess(access, "retention", "read"))) {
    redirect("/employee-portals");
  }
  return <LeavingBoard data={await getLeavingData(access)} />;
}
