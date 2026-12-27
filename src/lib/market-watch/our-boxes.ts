// Market Watch — what is in one box of ours. Our price list (source_of_sales_products) holds the price of a box and not
// how many tablets are in it, and the price site leaves five of our products out. Pure.
//
// Read 2026-12-27: the boxes of Royafloxacin, Saginko, Guamusin, Ivyronc and Royanoxicam from the Production Planner,
// Satoslim's from the printed box, Lacto Advanced's from the distributors' files, the CNS packs from the price site where
// its price is our own list's. A new pack of ours gets a line here; without one it is still shown, as the site prints it.

export type BoxOfOurs = {
  code: string;
  /** Written the way the price site writes a pack, so both are read by the same rules. */
  name: string;
  contents: string;
};

export const BOXES_OF_OURS: readonly BoxOfOurs[] = [
  { code: "RO001", contents: "Levofloxacin 500 mg", name: "royafloxacin 500 mg 10 f.c. tabs" },
  { code: "SA001", contents: "Ginkgo biloba 120 mg", name: "saginko 120 mg 30 caps" },
  { code: "GU001", contents: "Guaifenesin", name: "guamusin 12 sachets" },
  { code: "IV001", contents: "Ivy leaves", name: "ivyronc syrup 100 ml" },
  { code: "SS001", contents: "Garcinia cambogia", name: "satoslim 30 f.c. tabs" },
  { code: "LA001", contents: "Milk Formula Stage 1", name: "Lacto Advanced 1 milk 400 gm" },
  { code: "LA002", contents: "Milk Formula Stage 2", name: "Lacto Advanced 2 milk 400 gm" },
  { code: "RY001", contents: "Lornoxicam 8 mg", name: "royanoxicam 8 mg 20 f.c. tabs" },
  { code: "CO003", contents: "Topiramate 25 mg", name: "conviban 25 mg 30 f.c. tabs" },
  { code: "CO001", contents: "Topiramate 50 mg", name: "conviban 50 mg 30 f.c. tabs" },
  { code: "CO004", contents: "Topiramate 100 mg", name: "conviban 100 mg 20 f.c. tabs" },
  { code: "DO002", contents: "Rasagiline 1 mg", name: "dopaminect 1 mg 20 tabs" },
  { code: "DO003", contents: "Moxifloxacin 400 mg", name: "dolabactin 400 mg 5 f.c. tabs" },
  { code: "RI002", contents: "Risperidone 3 mg", name: "rispadex 3 mg 30 f.c. tabs" },
  { code: "RI003", contents: "Risperidone 1 mg/ml", name: "rispadex 1mg/ml syrup 100 ml" },
  { code: "TE001", contents: "Ginkgo biloba 40 mg/ml", name: "tebofortin 40mg/ml oral soln. 30 ml" },
  { code: "TE003", contents: "Ginkgo biloba 40 mg", name: "tebofortin 40 mg 30 f.c. tabs" },
  { code: "TE002", contents: "Ginkgo biloba 80 mg", name: "tebofortin 80 mg 30 f.c. tabs" },
];

/** `publicPrice`: what a patient pays, from our own list. `factoryPrice`: used only to see that a listed price is old. */
export type PricedBox = BoxOfOurs & { publicPrice: number | null; factoryPrice: number | null };
