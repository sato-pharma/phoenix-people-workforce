const counted = (count: number, one: string, many: string) => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/** Where a filled Customer fix template goes back in. Sales Upload itself has no import for it. */
export const CUSTOMER_FIX_IMPORT = "SoS Mapping → Customers → Import filled .xlsx";

/**
 * What Sales Upload says when customers, or other names in the file, have no brick: the count of each
 * kind the file really has, and only the steps that work for it. The template line is said for customers
 * alone, because its button is shown for them alone (owner, 2026-12-24: "Fix the instructions").
 */
export function blockedFileWords(customers: number, names: number): { headline: string; steps: string[] } {
  const parts = [
    customers > 0 ? counted(customers, "customer", "customers") : "",
    names > 0 ? `${counted(names, "name", "names")} in this file` : "",
  ].filter(Boolean);
  const steps = ["Pick a brick beside each one below, then save. The file is checked again by itself."];
  if (customers > 0) {
    steps.push(`For a long list of customers: click “Customer fix template”, fill in the Brick ID column, import it at ${CUSTOMER_FIX_IMPORT}, then press Validate here again.`);
  }
  return { headline: `${parts.join(" and ")} ${customers + names === 1 ? "has" : "have"} no brick — upload is blocked.`, steps };
}

export type NotReady = { errorsInValidation: boolean; ignoredToReview: boolean; monthMissing: boolean; unmapped: number };

/** Why Confirm & Upload is not offered yet: the first thing that is really in the way. */
export function notReadyWords({ errorsInValidation, ignoredToReview, monthMissing, unmapped }: NotReady): string {
  if (unmapped > 0) return "Give every item above a brick first.";
  if (errorsInValidation) return "Resolve what Strict validation says above, then press Validate again.";
  if (ignoredToReview) return "Answer the ignored products above first.";
  if (monthMissing) return "Pick the month above first.";
  return "Press Validate again.";
}
