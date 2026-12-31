import { FuelPriceCard } from "@/components/outstation/fuel-price-card";
import { OutstationPolicyAdmin } from "@/components/outstation/outstation-policy-admin";
import { assertPermission } from "@/lib/auth/permissions";
import { resolveAuthenticatedPageAccess } from "@/lib/auth/page-access";
import { logError } from "@/lib/observability/log";
import { loadFuelPriceView } from "@/lib/outstation/fuel-price-watch";
import { getOutstationPolicies } from "@/lib/outstation/service";

export const dynamic = "force-dynamic";

export default async function AdminOutstationPolicyPage() {
  const access = await resolveAuthenticatedPageAccess();
  await assertPermission(access, "outstation", "update");
  const policies = await getOutstationPolicies();
  // The rates must open even when the petrol prices do not.
  const fuelPrice = await loadFuelPriceView(policies).catch((error: unknown) => {
    logError("Outstation Policy could not read the petrol prices", { error, labels: { event: "fuel_price_view_failed" } });
    return null;
  });

  return <OutstationPolicyAdmin fuelPrice={<FuelPriceCard view={fuelPrice} />} initialPolicies={policies} />;
}
