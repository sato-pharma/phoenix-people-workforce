/**
 * Production Planner — what ONE box and ONE batch use of a material, on their own.
 *
 * The owner, 2026-12-23, sending EGPI's Royafloxacin 750 paper: "عايزه يبقى باين استهلاك العلبه يطلع
 * لي في كولم لكل ايتم، واستهلاك الباتش قد ايه". Both figures belong to the PRODUCT, never to the order
 * on screen: one whole batch with no free samples, and one full saleable box out of it.
 *
 * Both are NET — no loss on top, like the execution phase ("وخليه ما يحسبش نسبة هادر"): the loss is
 * measured after production, from the factory's own balance, and the Needed column shows it apart.
 */
import { yieldForRuns, type RunGeometry } from "./geometry";
import { basisCountFor } from "./requirements";
import { ceilDiv, roundQtyUpForUnit, type CompositionBasis, type UnitKind } from "./rules";

export type ConsumptionInput = {
  readonly basis: CompositionBasis | null;
  /** Micro base units, off the formula line in force. */
  readonly qtyPerBasis: bigint | null;
  /** Micro base units one recorded batch really used. Read only when there is no formula line. */
  readonly measuredPerRunQty?: bigint | null;
  readonly unitKind: UnitKind;
};

export type Consumption = {
  /** Micro base units in one full saleable box. */
  readonly perBoxQty: bigint;
  /** Micro base units in one whole batch with no samples. */
  readonly perBatchQty: bigint;
};

/** How many of a basis one FULL saleable box holds. A free sample is never part of one. */
function basisCountPerBox(basis: CompositionBasis, geometry: RunGeometry): bigint {
  switch (basis) {
    case "per_dose":
      return (geometry.goodUnitMl / geometry.doseMl) * geometry.unitsPerBox;
    case "per_packaging_set":
    case "per_good_unit":
      return geometry.unitsPerBox;
    case "per_box":
    case "per_any_box":
      return BigInt(1);
    case "per_strip":
      return geometry.stripsPerBox ?? BigInt(0);
    case "per_sample_unit":
      return BigInt(0);
  }
}

/**
 * Null when there is nothing honest to say: no amount entered and none measured, or a material only
 * a free sample uses. The screen shows a dash there, never a zero.
 */
export function consumptionFor(geometry: RunGeometry, input: ConsumptionInput): Consumption | null {
  const batch = yieldForRuns(geometry, BigInt(1), BigInt(0));
  if (input.basis !== null && input.qtyPerBasis !== null && input.qtyPerBasis > BigInt(0)) {
    const perBoxCount = basisCountPerBox(input.basis, geometry);
    if (perBoxCount <= BigInt(0)) return null;
    return {
      perBoxQty: roundQtyUpForUnit(input.qtyPerBasis * perBoxCount, input.unitKind),
      perBatchQty: roundQtyUpForUnit(input.qtyPerBasis * basisCountFor(input.basis, batch), input.unitKind),
    };
  }
  const measured = input.measuredPerRunQty ?? null;
  if (measured === null || measured <= BigInt(0) || batch.totalBoxes <= BigInt(0)) return null;
  return {
    perBoxQty: roundQtyUpForUnit(ceilDiv(measured, batch.totalBoxes), input.unitKind),
    perBatchQty: measured,
  };
}
