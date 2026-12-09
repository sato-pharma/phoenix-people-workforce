import { redirect } from "next/navigation";

import { EmployeePortalPageShell } from "@/components/employee-portal/enterprise-shell";
import { PhoenixSupportPortalPage } from "@/components/employee-portal/phoenix-support-page";
import { assertPermission, resolveNavigationMode } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { supportLinkCaller } from "@/lib/support-bot/rules";
import { supportBotToken } from "@/lib/support-bot/telegram-api";

export const dynamic = "force-dynamic";

/**
 * Phoenix Support, from the portal menu (owner, 9 Dec 2026: "Phoenix Support in the menu"). Gated exactly
 * as the link it asks for (`/api/support-bot/help-link`): `internal_messages` read, which every active role
 * holds. A session that could not use a link — no key yet, a test account, a seat view — is told why
 * before it presses anything, in the route's own words.
 */
export default async function EmployeePortalPhoenixSupportPage() {
  const access = await resolveAccessContextFromPage();
  if (!access.loginId && !access.hrId) {
    redirect("/login");
  }
  if (resolveNavigationMode(access) !== "employee-portal") {
    redirect("/overview");
  }
  await assertPermission(access, "internal_messages", "read");

  const caller = supportLinkCaller(access);
  const refusal = !supportBotToken() ? "Phoenix Support is not available just now. Please try again later." : caller.ok ? null : caller.refusal;

  return (
    <EmployeePortalPageShell
      badge="Other"
      description="Ask Phoenix Support on Telegram, in Arabic or English, at any time."
      errorBoundaryTitle="Phoenix Support unavailable"
      title="Phoenix Support"
    >
      <PhoenixSupportPortalPage refusal={refusal} />
    </EmployeePortalPageShell>
  );
}
