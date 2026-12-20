---
name: a-certificate-filed-as-a-cv-is-unmarked-by-its-file-kind
description: "To unmark a non-CV attachment (certificate photo) set ats_files.kind='certificate'; never flip the extraction is_cv, which is a per-CANDIDATE verdict"
metadata:
  node_type: memory
  type: project
  originSessionId: cf1052a3-ef75-47df-8a32-2bfa1fd1d1e7
  modified: 2026-12-20T10:10:31.502Z
---

20 Dec 2026, owner: "Unmark the certificates" — two WhatsApp photos filed as CVs (files 77b53acb = Hussein Kamal, de1dc7fe = محمد احمد سعيد ابراهيم عجلان).

Recipe: `update ats_files set kind='certificate', updated_at=now() where id in (...) and kind='cv'`. No app screen or src/lib function changes a file's kind (checked 20 Dec), so this direct two-row update is the route. `primaryCvFile` (cv-file-choice.ts) then skips it; a candidate left with no `kind='cv'` file shows "no readable CV attached".

**Why:** `ats_candidate_cv_extractions.is_cv` is read newest-row-per-CANDIDATE (`notACvCandidateIds`, `latestCvVerdict`), so setting it false flags the whole person "not a CV" — wrong for Hussein, who has four real PDF CVs.

**How to apply:** unmark the FILE by its kind; touch `is_cv` only when the candidate truly sent no CV and the owner asks for the person to be flagged.
