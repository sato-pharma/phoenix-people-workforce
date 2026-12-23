---
name: satoslim-tiktok-ad-cost-waits-for-the-report
description: "Satoslim TikTok ad cost (PR 1453, 23 Dec 2026) is built but holds no spend; it waits for a TikTok report file or access to the TikTok ad account, which only the owner or the ads team can give"
metadata:
  node_type: memory
  type: project
  originSessionId: 9398fe41-bc47-4725-b7cd-b347b05dd9d8
  modified: 2026-12-23T03:57:28.601Z
---

The owner asked on 23 Dec 2026, 04:48 Cairo: "Build TikTok ad cost". PR 1453 builds it. As of 23 Dec Phoenix holds no
TikTok spend at all: nobody has given a report file or access to the ad account.

- 🔴 **The AGENCY that quit holds the TikTok ad account** (his answer, 23 Dec 2026, 11:01). It still brings about half the orders: 129 of 263 in the 7 days to 23 Dec, campaigns "menna", "dark ad ola", "fatma". A short Arabic message asking them for access was written for him to send; whether it was sent is not known. 🔴 Ask for ADMIN ACCESS for his email first, never an ownership transfer: TikTok's help page (Sept 2026) says a transfer pauses every running campaign, one built on linked assets can never be resumed, and the pixel does not move by itself.
- Quickest: the ads team exports a report from TikTok Ads Manager with By Day, Campaign name and Cost, from 1 Oct 2026.
  When he sends the file, load it from the code (recipe: `docs/owner-operations-recipes.md`, "What each Satoslim order
  costs in TikTok ads"); never send him to the page.
- Hourly reading: an app on TikTok's Business API, a few working days of review, then the ad account's owner approves it.

**Why:** the hourly read was written from TikTok's documentation and has never met a real account, and the report's
headings came from published guides, not from his file.
**How to apply:** treat the first real file or first real read as a test: compare its total with Ads Manager before
quoting any figure. No session ever types, reads or prints the TikTok key. Related: [[satoslim-ad-advice-judged-on-lifetime]].
