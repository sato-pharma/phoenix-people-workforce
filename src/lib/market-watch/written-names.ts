// How each of our active ingredients is really written, place by place. Pure.
//
// Owner, 2026-12-27: "do a deep audit of how the name may be written in the clinical trials and in Market Watch". Read on
// that day: 6,240 trials (every trial ever registered on our ingredients), 600 Egyptian packs filed under them, the U.S.
// recalls, and Arabic pages. Sponsors register a medicine under a code (VI-0521), a foreign brand (Prospan) or a plural
// (ivy leaves); Phoenix asked for "ivy leaf" and kept one of eleven. The counts are in docs/market-watch-names.md.
//
// A spelling needs no line here: spelling.ts reads a name by its sound. A line is for a DIFFERENT name of the same thing.

import { foldText } from "./fold";

export type WrittenNames = {
  /** The ingredient words on our own list that lead here. */
  of: readonly string[];
  /** Other names of the same ingredient, safe to look for anywhere. */
  names: readonly string[];
  /** Codes and short forms: read in the trial registry only, where nothing else is called that. */
  inTrials: readonly string[];
  /** A trial with one of these words is about something else. */
  notWith?: readonly string[];
  /** What to ask the Egyptian price site for, and how it prints the ingredient on a pack. */
  onPacks: { ask: readonly string[]; printed: readonly string[] };
  /** Ours is itself a mixture, so a pack that mixes this ingredient with others competes with it. */
  mixed?: true;
};

export const WRITTEN_NAMES: readonly WrittenNames[] = [
  {
    inTrials: ["VI-0521", "Qnexa", "TPM XR", "PHEN/TPM", "USL255", "SPN-538", "RWJ-17021", "Topimax"],
    names: ["Topamax", "Qsymia", "Qudexy", "Trokendi", "Eprontia", "Epitomax", "توبيراميت", "توبيرامات", "توباماكس"],
    of: ["topiramate"],
    onPacks: { ask: ["topiramate"], printed: ["topiramate"] },
  },
  {
    // Vigamox and Moxeza are eye drops, which ours is not.
    inTrials: ["BAY 12-8039", "Mfx"],
    names: ["Avelox", "Avalox", "Izilox", "Actira", "موكسيفلوكساسين"],
    of: ["moxifloxacin"],
    onPacks: { ask: ["moxifloxacin"], printed: ["moxifloxacin", "موكسيفلوكساسين"] },
  },
  {
    inTrials: ["TVP-1012", "P2B001"],
    names: ["Azilect", "راساجيلين"],
    of: ["rasagiline"],
    onPacks: { ask: ["rasagiline"], printed: ["rasagiline"] },
  },
  {
    inTrials: [],
    mixed: true,
    names: ["guaiphenesin", "glyceryl guaiacolate", "Mucinex", "جوايفينيزين", "غوافينيسين"],
    of: ["guaifenesin", "mucinex"],
    onPacks: { ask: ["guaifenesin"], printed: ["guaifenesin", "جوايفينيزين"] },
  },
  {
    // "Ivy" alone is also the name of a vaccination project.
    inTrials: ["AG NPP709"],
    mixed: true,
    names: ["ivy leaves", "ivy extract", "Prospan", "EA 575", "Bronchipret", "Hedelix", "لبلاب"],
    of: ["ivy leaf", "hedera helix"],
    onPacks: { ask: ["ivy"], printed: ["ivy leaves", "ivy"] },
  },
  {
    inTrials: ["cow's milk based formula", "amino acid based formula", "toddler milk"],
    names: [
      "infant milk", "baby formula", "baby milk", "formula milk", "milk formula", "follow-on formula", "follow-up formula", "starter formula", "young child formula", "growing-up milk", "hydrolyzed formula", "hydrolysed formula", "preterm formula",
      "لبن الاطفال", "لبن اطفال", "البان الاطفال", "حليب الاطفال", "لبن الرضع", "حليب الرضع", "البان الرضع", "اللبن الصناعي", "لبن صناعي", "حليب صناعي", "بدائل لبن الام",
    ],
    of: ["infant formula"],
    onPacks: { ask: ["milk formula"], printed: ["milk formula"] },
  },
  {
    inTrials: ["MK-4", "K2 vitamin", "K2-MK7"],
    mixed: true,
    names: ["MK-7", "menaquinone-7", "MenaQ7", "menatetrenone", "فيتامين ك2", "فيتامين K2", "ميناكينون"],
    of: ["vitamin k2", "menaquinone"],
    onPacks: { ask: ["vitamin k2", "menaquinone"], printed: ["vitamin k2", "فيتامين ك2", "menaquinone"] },
  },
  {
    inTrials: ["LY03004", "RBP-7000", "TV-46000", "R064766", "LYN-005", "Consta"],
    names: ["Risperdal", "Perseris", "Uzedy", "Rykindo", "Okedi", "Rispolept", "ريسبيريدون"],
    of: ["risperidone"],
    onPacks: { ask: ["risperidone"], printed: ["risperidone"] },
  },
  {
    // Quixin, Iquix and Oftaquix are eye drops, and "LFX" is also lofexidine.
    inTrials: ["MP-376", "Aeroquin", "L-ofloxacin"],
    names: ["Levaquin", "Tavanic", "Cravit", "Quinsair", "ليفوفلوكساسين"],
    of: ["levofloxacin"],
    onPacks: { ask: ["levofloxacin"], printed: ["levofloxacin", "ليفوفلوكساسين"] },
  },
  {
    inTrials: [],
    names: ["Xefo", "Xefocam", "Lorcam", "chlortenoxicam", "لورنوكسيكام"],
    of: ["lornoxicam"],
    onPacks: { ask: ["lornoxicam"], printed: ["lornoxicam", "لورنوكسيكام"] },
  },
  {
    inTrials: ["EGb", "ginkgolide", "ginkgolides", "Renexin", "SID142", "Circulan", "ginkgobiloba"],
    names: ["EGb 761", "Tebonin", "Tebofortan", "Tanakan", "Ginaton", "Ginexin", "الجنكة", "جنكة بيلوبا"],
    of: ["ginkgo"],
    onPacks: { ask: ["ginkgo", "ginko"], printed: ["ginkgo", "ginko", "جنكو بيلوبا", "الجنكة بيلوبا"] },
  },
  {
    // Garcinia alone is also mangosteen, another fruit.
    inTrials: ["garcinia gummi-gutta", "Super CitriMax"],
    mixed: true,
    names: ["garcinia cambogia", "جارسينيا", "غارسينيا"],
    of: ["garcinia cambogia", "hydroxycitric acid", "hydroxycitrate"],
    onPacks: { ask: ["garcinia"], printed: ["garcinia"] },
  },
  {
    // Omacor and Vascepa treat adults' blood fats, which ours does not.
    inTrials: ["DHA", "n-3 LCPUFA", "LCPUFA", "LC-PUFA", "n-3 PUFA"],
    mixed: true,
    names: ["omega 3", "fish oils", "cod liver oil", "algal oil", "n-3 fatty acids", "زيت السمك", "زيت كبد الحوت", "اوميجا 3", "اوميغا 3"],
    // DHA is also dihydroartemisinin, for malaria, and a digital health assistant.
    notWith: ["artemisinin", "dihydroartemisinin", "piperaquine", "malaria", "digital health"],
    of: ["docosahexaenoic acid", "omega-3", "dha supplementation", "fish oil"],
    onPacks: { ask: ["omega 3", "fish oil", "dha"], printed: ["omega 3", "omega3", "أوميغا 3", "fish oil", "زيت السمك", "dha"] },
  },
];

const ENTRY_BY_WORD = new Map(WRITTEN_NAMES.flatMap((entry) => entry.of.map((word) => [foldText(word), entry] as const)));

/** The lists behind a product's own ingredient words. A product added with another ingredient has none, and works as typed. */
export function writtenNamesOf(ingredients: readonly string[]): WrittenNames[] {
  return [...new Set(ingredients.flatMap((word) => ENTRY_BY_WORD.get(foldText(word)) ?? []))];
}
