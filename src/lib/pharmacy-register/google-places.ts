/**
 * The pharmacy register: what Google makes of the two addresses of a pair (owner, 26 Dec 2026).
 *
 * Each address is asked by itself, with its brick and without the pharmacy's name: asked with the name, two namesakes of
 * one town are given one place almost as often as one pharmacy is. Of the read pairs with one first place 79% are one
 * pharmacy; of those with none in common, 38%.
 *
 * Pure: no read and no server, React or Next import.
 */

import { sideAddresses, type CheckerSide, type GoogleSays } from "@/lib/pharmacy-register/pair-checker";

/** What Google is asked for a side; empty when no list writes an address for it. */
export function googleWords(side: Pick<CheckerSide, "address" | "otherAddresses">, brickName: string): string {
  const address = sideAddresses(side).find((written) => written.trim().length >= 4);
  return address ? `${address} ${brickName}`.replace(/\s+/g, " ").trim().slice(0, 180) : "";
}

/** Null when an address is missing, was not asked yet, or is one Google does not know. */
export function googleSays(left: readonly string[] | undefined, right: readonly string[] | undefined): GoogleSays | null {
  if (!left?.length || !right?.length) return null;
  if (left[0] === right[0]) return "same";
  return left.some((id) => right.includes(id)) ? "near" : "apart";
}
