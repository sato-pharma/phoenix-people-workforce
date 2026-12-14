import { OPENROUTESERVICE_CREDIT } from "@/lib/routing/openrouteservice";

/**
 * The eligibility reason of an outstation claim whose road distance came from the free backup
 * router because Google Routes gave none (owner, 14 Dec 2026: "Free backup for Google").
 *
 * The claim is ALWAYS filed as needs review with this sentence — never eligible and never refused
 * on the backup's figure: on 18 real car claims it read a median 6.8% shorter than Google's, up to
 * 24% shorter, and the minimum-distance rule and the fuel price were both set against Google's.
 * The sentence states the facts and leaves the decision with the person reading it.
 */
export const BACKUP_ROUTE_REASON_PREFIX = "Google Maps gave no road distance";

export function backupRouteReason(input: { distanceKm: number; minimumDistanceKm: number | null }): string {
  const km = input.distanceKm.toFixed(1);
  const minimum =
    input.minimumDistanceKm != null && Number.isFinite(input.minimumDistanceKm) && input.minimumDistanceKm > 0
      ? ` The policy minimum is ${input.minimumDistanceKm} km.`
      : "";
  return (
    `${BACKUP_ROUTE_REASON_PREFIX}, so the ${km} km was measured on the free backup map (${OPENROUTESERVICE_CREDIT}).` +
    `${minimum} The backup usually reads a few percent shorter than Google, so HR checks the distance before the claim is decided.`
  );
}
