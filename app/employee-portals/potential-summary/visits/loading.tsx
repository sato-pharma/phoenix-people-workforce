import { PortalRouteSkeleton } from "@/components/employee-portal/skeleton-templates";

/** `table`: the customer, then a row per visit. */
export default function PotentialSummaryVisitsLoading() {
  return <PortalRouteSkeleton shape="table" />;
}
