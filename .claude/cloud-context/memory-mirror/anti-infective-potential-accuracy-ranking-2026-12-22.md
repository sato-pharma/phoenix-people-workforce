---
name: anti-infective-potential-accuracy-ranking-2026-12-22
description: "How the Anti-Infective reps were ranked on 22 Dec 2026 by the accuracy of their customer potential against the July–November closing, weighed by list size; the method and the headline figures."
metadata:
  node_type: memory
  type: project
  originSessionId: b828e05a-5281-499a-b926-1101f034fa7b
  modified: 2026-12-22T18:20:33.770Z
---

On 22 Dec 2026 (about 20:15 Cairo) he asked for every Anti-Infective rep ranked by the number of validated doctors and the accuracy of the potential they entered, against the sales history July to the November closing. A small list must not win on luck: "the one who validated 40 has an easier chance than the one who validated 100".

**Method used (my choice, told to him):** Potential vs sales' own engine (`buildPotentialSales` through `figuresOf`, Office off), months 2026-07 to 2026-11. Per doctor and product: entered Rx a month against the average boxes a month his linked pharmacies bought (his split share); accuracy = smaller ÷ larger. A doctor's accuracy = the mean of his products; a rep's = the mean of his doctors. Score = accuracy × √(doctors judged ÷ the largest list, 117). A doctor saved at zero for every product has no target in the engine, so he is not judged and is counted apart (324 of 2,587; Mai Abdelsamea 59, Nadeen Muhammad 54, Salma Sabry 44). Boxes were never added across products.

**His correction, the same evening (the rule that stands):** "if the customer bought more than the rep put, then consider it as accurate … the inaccurate is what is below what the rep did." So accuracy = sold ÷ entered, capped at 100%; selling above the entry is never a fault. It moved little: only 18 of 3,301 entries were met or passed. New order: Nourhan Fawzy 15.3%, Aya Ibrahim 9.3%, Mohamed Hamed 7.9%, Hanan Safwat 7.5%, Merna Elnezamy 7.0%; last Mai Abdelsamea 0.5%. The figures below are from the first, two-sided measure.

**His second ruling, the same evening:** a doctor's pharmacies are added together (no pharmacy has to reach the entry alone), and a pharmacy shared by several doctors stays SPLIT by prescriptions — his answer "Keep the split" when shown that counting each shared pharmacy in full would reach 238 entries instead of 18 and put Mohamed Hamed first. Never count a shared pharmacy in full for this ranking.

**Headline:** every rep's entries are far above the linked pharmacies' sales. Royafloxacin: 10,401 Rx a month entered against 328 boxes a month sold; Saginko: 7,342 against 330. 1,195 of 1,826 Royafloxacin entries and 799 of 1,475 Saginko entries stand on pharmacies that bought none in five months. Best accuracy 14.0% (Nourhan Fawzy), then Aya Ibrahim 9.3%, Hanan Safwat 7.0%, Mohamed Hamed 6.9%, Merna Elnezamy 6.6%; last Mai Abdelsamea 0.5%.

**How to apply:** if he asks for the same ranking again or for another line, reuse this method and say so; `figuresOf`, `companyBasis`, `readFamilies` and `readPublished` are private in `src/lib/phoenix-crm/server/potential-sales.ts`, so the read ran from a copy of that file with those four exported (sed), on the spare laptop, with a Super Admin viewer and `loadPotentialBoard` for the validated counts. Write the result to a file before `process.exit`: stdout through ssh is cut at 64 KB. Related: [[sos-monthly-closing-is-the-only-sales-truth]], [[units-of-different-products-are-never-added]].

**CNS, the same rules, the same evening** ("do the same for the cns", read 20:22 Cairo): 30 reps, 2,687 doctors judged, 69 of 5,308 entries met. The Office switch was left OFF (his page default); with it ON 262 entries are met and the top three stay. Top: Marian Samir 23.7%, Snagik Ayman 16.0%, Sara Mohy Eldeen 15.5%, Sandy Mosheer 17.9%, Esraa Ibrahim 14.8%; last Amr Mohamed 1.3%. The largest judged list is 109.
