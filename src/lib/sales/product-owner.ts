/**
 * Whose product it is: Sato's own, or another company's that Sato sells (owner, 24 Dec 2026: "separate in the
 * dashboard the outsource products and the Sato products"; before that, 23 Sep 2026 for the Pedia split and
 * 13 Oct 2026 for Ibn Sina's feeds).
 *
 * Read from the product master's own `source` column, never from the line (Pedia sells both) and never from a list
 * of codes here. The master spells Marcyrl "Marcyl". A source that is neither, such as a product not launched yet,
 * is nobody's: the caller names it instead of putting it on a side.
 */
export type ProductOwner = "sato" | "outsource";

const OWNER_BY_SOURCE: Readonly<Record<string, ProductOwner>> = {
  sato: "sato",
  marcyl: "outsource",
  marcyrl: "outsource",
  lacto: "outsource",
};

export function productOwnerOf(source: unknown): ProductOwner | null {
  return OWNER_BY_SOURCE[String(source ?? "").trim().toLowerCase()] ?? null;
}
