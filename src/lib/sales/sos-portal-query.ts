import { MASKED_SOURCE_LABEL } from "@/lib/sales/masked-source-label";
import type { PortalSosFilterVisibility } from "@/lib/sales/portal-sos-dashboard";
import type { SosFilterOptions } from "@/lib/sales/sos-dashboard";

export type PortalSosFilterKey = "lines" | "regions" | "areas" | "products" | "distributors";

/**
 * The portal Source of Sales screen's filters, as the query its feed, its address and its workbook link all carry.
 * An empty selection sends nothing ("all"). An exclusion is sent as every option left over.
 *
 * 🔴 One distributor may be missing from this reader's options because its name is masked. Its money was never excluded,
 * so an exclusion of distributors asks for it by the label it shows under; the server drops the label for a reader whose
 * options are complete (`distributorFilterForEngine`).
 */
export function portalSosQuery(input: {
  period: string | null;
  selection: Record<PortalSosFilterKey, string[]>;
  modes: Record<PortalSosFilterKey, "include" | "exclude">;
  visibility: PortalSosFilterVisibility;
  options: Pick<SosFilterOptions, PortalSosFilterKey>;
}): string {
  const { modes, options, period, selection, visibility } = input;
  const params = new URLSearchParams();
  if (period) params.set("period", period);
  const add = (key: PortalSosFilterKey, allCodes: string[]) => {
    const picked = selection[key];
    if (picked.length === 0) return;
    const codes = modes[key] === "exclude" ? allCodes.filter((code) => !picked.includes(code)) : [...picked];
    if (key === "distributors" && modes[key] === "exclude") codes.push(MASKED_SOURCE_LABEL);
    if (codes.length > 0) params.set(key, codes.join(","));
  };
  if (visibility.line) add("lines", options.lines);
  if (visibility.region) add("regions", options.regions.map((option) => option.code));
  if (visibility.area) add("areas", options.areas.map((option) => option.code));
  if (visibility.product) add("products", options.products.map((option) => option.code));
  if (visibility.distributor) add("distributors", options.distributors.map((option) => option.code));
  return params.toString();
}
