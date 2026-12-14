---
name: sato-qms-after-the-eda-pv-inspection
description: "Sato Pharma is setting up a quality management system (QMS) after an EDA pharmacovigilance inspection; the owner asked for research only on 14 Dec 2026, with the EDA guidelines that govern it."
metadata:
  node_type: memory
  type: project
  originSessionId: cc3457ea-3e24-4b18-8392-5b089cc8adfc
  modified: 2026-12-14T03:30:59.035Z
---

After the routine EDA pharmacovigilance inspection (late 2026), Sato hired a quality person to set up a QMS. On 14 Dec 2026 the owner asked for research ONLY ("don't build anything", "مبدئيا"), so building may follow later, maybe in Phoenix.

Sato is a licence holder that uses toll manufacturing: in the Production Planner, products are made at EGPI and DBK, and Sato supplies materials from its own store. So its QMS is a **licence-holder QMS** (it oversees factories, suppliers, distributors and its own store, plus complaints, recalls, PV, promotion, CAPA, change control, audits and management review). It is not a factory QMS.

The EDA texts read that day, with the latest version found:
- GVP in Egypt v3, EDREX:GL.CAP.Care.015, effective 09/07/2026. It says: the QPPV is full time and reports to the CEO/GM; the PSMF goes to EDA within 14 days of a request; serious ICSRs are due in 15 calendar days and non-serious in 90; the clock starts when any employee, medical reps included, hears of a case; a finding of fraud or falsified data is graded critical; routine inspection at least every 4 years. https://edaegypt.gov.eg/media/tf1mrut0/guidelinegvp-v3-2026-en.pdf
- GSDP v5 2025, EDREX:GL.CIP.005. It covers stores of medicines and raw materials, and says an ISO certificate is no substitute. https://www.edaegypt.gov.eg/media/ziepfko3/regulatory-guide-for-good-storage-and-distribution-practices-gsdp-_en-vr5.pdf
- Recall & Rapid Alert v5 2025, EDREX:GL.CIP.001. Distributors must be told within 24 h of a recall decision; a recall must be done within 14/21/30 days for Class I/II/III. https://www.edaegypt.gov.eg/media/4ardmfz4/guideline-on-recall-rapid-alert-version-5-2025.pdf
- The toll-company register guide is the 3rd edition, Dec 2023, under Decree 505/2021. Its PDF was not found online.

The quality person is **Dr Nour El-Din** (the owner's own words). Meeting points sent by Dr Sama and Dr Sahar on 14 Dec 2026:
- every department writes its own SOPs, and Quality approves them;
- some SOPs apply company-wide: PV interaction, archiving, business continuity, data integrity;
- the "backup procedure" moves into Phoenix: every SOP is held there and opened to each person it concerns, instead of stamped controlled copies;
- Dr Nour El-Din liked Phoenix's audit trail and will write it into the Data Integrity SOP;
- the HR SOPs will be written from how Phoenix actually works.

Caveats Claude raised:
- Supabase backups do NOT include Storage files, so SOP PDFs uploaded to Phoenix need their own copy outside it.
- audit_logs are kept for 12 months (the owner's 2026-10-04 decision), while a data-integrity SOP usually keeps the audit trail as long as the record it covers.
- Phoenix changes daily, so the SOPs should describe roles and steps rather than screens, and a Phoenix process change should go through Quality's change control.

Audit of the group's files, 14 Dec 2026. Dr Nour El-Din wrote QAS001 (SOP of SOPs), QAS002 (training), QAS003 (data integrity) and QAS004 (backup). The main gaps:
- These Phoenix facts bear on the EDA finding that HR doesn't notify PV:
  - The new-joiner email already reaches the QPPV, but only when a joining form is submitted.
  - Nothing notifies PV of transfers, promotions or leavers, and nothing records that PV acknowledged a notice.
  - Phoenix's PV Training Evidence page holds the 32 scanned PV-FM-008 sheets, and only the QPPV can open it.
- GVP v3 says the QPPV reports directly to the CEO, GM or medical director. The Phoenix master shows Dr Sama's manager as Dr Sahar, the Toll Manufacturing Manager.
- PV already has 25 SOPs, coded PV-SOP-001 to 025. They include its own QMS, archiving, training, deviation, audit and BCP SOPs.
  - QAS001's code format is department + S + number, and it has no rule for existing SOPs. Re-coding the PV SOPs would also mean updating the PSMF.
  - Dr Sama's Word list and Excel list disagree on PV-SOP-020.
- The FDA Part 11 link was posted by Dr Nour El-Din himself, on 9 Dec. My advice: keep a paper master with wet-ink signatures, and use Phoenix as the controlled distribution copy. Making Phoenix the e-record comes later.

AEGIS, 14 Dec 2026. The owner named the QMS "AEGIS - Sato QMS": a separate system from Phoenix. He then asked for a FASTER plan that EDA will still accept. The meeting pack for Dr Nour El-Din is in `F:\Phoenix Workforce\Sato QMS\`: a 10-page PDF plus `aegis-pack-build.mjs`, which rebuilds it.
- **AEGIS identity v1 (petrol + bronze, the HR premium anatomy re-skinned) was REJECTED** at about 04:20. His words: it "ما فرقتش خالص" (no different at all) from HR premium. He wants AEGIS's OWN identity that borrows only a little from HR premium: a masterpiece, very professional, unlike any other company's.
- **AEGIS identity v2, "the controlled record"** (pack v3, 11 pages, `AEGIS - … - v3.pdf`; rebuild with `aegis-identity-build.mjs <hr-premium skill dir> <repo root> <out dir>`, then Chrome print). **APPROVED about 04:40, his words: "save this as the AEGIS identity".** It is now the skill `~/.claude/skills/aegis-identity/` (SKILL.md, assets, reference build, specimen); use it for every AEGIS / Sato QMS document.
  - Ink: graphite #15181B / #30353A / #61676D, hairline #C3C8CD, ONE signal colour (stamp vermilion #C23A1E); the cover is dark graphite #121518 with vermilion #E25A3C.
  - Type: Sitka Banner for headlines, the second phrase italic in vermilion; Bahnschrift (font-stretch 75–85%) for labels, numbers and the title block; Segoe UI for body text.
  - Page: a mm scale across the head whose vermilion marker shows page progress; a left rail with the chapter number and a vertical title; a spine hairline at x = 28 mm with a vermilion node for every section; a drawing-style title block at the foot (logo, document, reference, prepared by/for, page NN / 11).
  - Marks: a square double-border inspection stamp (SATO PHARMA · AEGIS · QUALITY MANAGEMENT SYSTEM · INSPECTION-READY) and a small framed serif "A" monogram.
  - Kept from HR premium: microtext (on the spine), the Arabic watermark, corner ticks, square corners.
  - Chrome embeds Sitka and Bahnschrift as Type 3 fonts: they look right, but a copied "·" comes out as "�".
- **Fast plan:**
  - stage 0, fix the paper: to 15 Jan 2027;
  - requirements, in parallel with stage 0: to 15 Jan;
  - build release 1 (document control + training + the Phoenix staff link): January, in daily use from Feb with paper still official;
  - risk-based validation: Feb to mid-Mar;
  - 2-month parallel run;
  - AEGIS becomes the official record in June 2027;
  - then one module group every 3 months, through Jun 2028.
- **What can't be compressed:**
  - an independent tester and a second admin;
  - Quality's signature;
  - EDA's reply on internal e-signatures.
- EDA certifies no software: it accepts a system through its letter reply and through what the inspection finds.

**Why:** a later "build the QMS" request should start from this map and these versions, not from scratch.
**How to apply:** re-check the version of each guideline before quoting it; EDA re-issues them often.

**Where AEGIS files live (from 14 Dec 2026, his pick):** `F:\AEGIS\QMS` holds every AEGIS / Sato QMS paper, including Dr Nour El-Din's originals in `QMS\Sources from Quality - Dr Nour El-Din`; the AEGIS release 1 app is `F:\AEGIS`. The old `F:\Phoenix Workforce\Sato QMS` is a frozen copy: write new papers to `F:\AEGIS\QMS`.
