# How our medicines are written, source by source

Read on 27 December 2026, for Market Watch and Clinical Trials. The owner's request: "do a deep audit of how the name
may be written in the clinical trials and in Market Watch", and "I should not have to write it exactly for Phoenix to
read it". Every figure below was counted on what the sources really hold, never on a list made from memory.

Two files carry the result:

- `src/lib/market-watch/written-names.ts`: a DIFFERENT name of the same ingredient (Topamax, VI-0521, Prospan).
- `src/lib/market-watch/spelling.ts`: the SAME name in another spelling or alphabet (كونفيبان, topirmate).

## The trial registry

6,240 trials were read: every trial ClinicalTrials.gov holds on our thirteen ingredients, at any date. "By our word" is
how many carry the ingredient as our own list has it; "by any name" adds the names and spellings below. The number after
a name is how many trials carry it.

| Ingredient | By our word | By any name | Written as |
| --- | --- | --- | --- |
| Topiramate | 291 | 311 | Topamax 88, Qsymia 23, VI-0521 18, PHEN/TPM 4, Qudexy 3, Trokendi 3, Qnexa 3, USL255 2, SPN-538 2, Eprontia, TPM XR |
| Moxifloxacin | 571 | 581 | Avelox 120, BAY 12-8039 35, Avalox 12, Mfx 6, Izilox 2, Actira |
| Rasagiline | 60 | 69 | Azilect 37, TVP-1012 9, P2B001 2 |
| Guaifenesin | 37 | 37 | Mucinex 18, glyceryl guaiacolate |
| Ivy leaf | 1 | 11 | ivy leaves 6, Prospan 4, Bronchipret 2, ivy extract, AG NPP709 |
| Infant formula | 363 | 436 | hydrolyzed formula 30, formula milk 22, milk formula 22, follow-on formula 11, preterm formula 9, starter formula 7, growing-up milk 6, toddler milk 5 |
| Vitamin K2 | 76 | 84 | menaquinone-7 24, MK-7 19, K2-MK7 7, MenaQ7 6, menatetrenone 6, MK-4 2 |
| Risperidone | 495 | 515 | Risperdal 149, Consta 35, RBP-7000 6, LY03004 3, LYN-005 3, TV-46000 2, Perseris, Okedi |
| Levofloxacin | 332 | 342 | Levaquin 35, Cravit 23, Tavanic 12, MP-376 7, Aeroquin 4 |
| Lornoxicam | 16 | 16 | Xefo 6, Xefocam |
| Ginkgo | 90 | 122 | EGb 22, EGb 761 21, Tanakan 6, Ginaton 6, Ginexin 3, Renexin 3, Tebonin 2, SID142 2 |
| Garcinia | 4 | 4 | garcinia cambogia 2, garcinia gummi-gutta, Super CitriMax |
| Omega-3, DHA | 1,354 | 1,510 | omega 3 990, DHA 367, n-3 PUFA 52, n-3 fatty acids 30, LCPUFA 15, cod liver oil 6 |

Left out on purpose, because the same letters mean something else there:

- "Ivy" alone is a vaccination project. "LFX" is also lofexidine, and "TPM" a counting method.
- "DHA" is also dihydroartemisinin, a malaria medicine, and a digital health assistant: such a trial is not kept.
- "Garcinia" alone is also mangosteen. Vigamox, Moxeza, Quixin, Iquix and Oftaquix are eye drops; ours are for the chest.
- Omacor and Vascepa treat adults' blood fats, which our children's drops do not.

## Egypt's packs

egyptdwa.com files each pack under what is in it, in either alphabet ("Rasagiline 1 مجم", "موكسيفلوكساسين 400 مجم"). So a
competitor is found by its contents, whether anybody typed its name or not: Targo, Uniloxam and Kafinol were on no list.
Their names are then looked for in the news and the notices too, but only when they are said the same way, because nobody
of ours chose them. `brandsFromPacks` leaves out words that stand in any story ("Brain", "Active", "Growth").

## Spelling

A name is compared by its sound, in one alphabet for both languages: p and b, v and f, c, k and q, and every long or short
vowel of a kind are one letter. A short name must be said exactly; a middling one may lose or change a vowel; only a
long one may have a consonant wrong. The nearest known name wins, so Tavacin is never Tavanic. A name with a number in it
(S-26, K2) is matched only as written.

| Read | Words | Other spellings heard | Wrong |
| --- | --- | --- | --- |
| The 6,240 trials | 130,721 | 45 | 0 |
| The words Phoenix learned from reps' comments | 13,458 | 248 | 0, and one that could be either of two names |
| 64 kept news stories | 751 | 0 | 0 |
| 42 notices from abroad | 645 | 0 | 0 |
| 1,172 pack names | 4,279 | 4 | 0 |

- In the trials: gingko 17, risperidal 9, levofloxacine 6, topomax 2, rasagilina 2, topirmate, rasigiline, guafenesin.
- In the comments: ساجنكو, جوامسين, دولابكتين, كونفبان, تيبوفرتين, respadex, dolapactin, conveban. "الايفيبرونك" is as near
  to Ivyronc as to Ivybront, and is read as Ivybront.
- Words that sounded like a name in the first measure and no longer do: used (Uzedy), zinc (Sinuc), cancer (Quinsair),
  resolvin (Trisolvin), allergic (لورجيك), soy milk, الكسبان. The first six are in `tests/market-watch-by-product.test.ts`.

The comments are a test here and nothing more: the owner's word is that their spellings are not those of the trials or
the news, so no name was added from them.

## When a name is missing

1. A misspelling: add it to the spelling test first. Loosen `apart` only with both tables above measured again.
2. Another name of one of our ingredients: one line in `written-names.ts`, after looking for what else is called that.
3. A competitor's name for one product: on the Market Watch screen, Names, never in the code.
