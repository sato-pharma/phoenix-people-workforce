---
name: satoslim-shop-visitors-google-analytics
description: "Google Analytics counts the Satoslim shop's visitors since 23 Dec 2026 00:59 Cairo: account, tag, access, and the buyer-details setting that must stay off"
metadata:
  type: project
---

On his picks of 23 Dec 2026 ("Set up Google Analytics", then "Yes, both"), Google Analytics property "Satoslim shop" (571376733, account "Satoslim" 421804970, login phoenixx.oag@gmail.com) counts the shop's visitors through one tag in GTM-WVTTK3G5 (version 4; undo = republish version 3). The Phoenix robot account phoenix-amapi is a Viewer, and the Analytics Data API is on in phoenix-hr-2026.

**Why:** he wants to see where the shop's visitors leave before ordering; there is no figure from before 23 Dec 2026.

**How to apply:**
- Google switched on "user-provided data" by itself, which reads buyers' phones and addresses. It was turned off before publishing. Check it again after any change to that tag, and change the live shop's tags only on his yes.
- phoenix-hr-2026 is invisible to the phoenixx.oag login: use gcloud on this laptop.
- The order step ("purchase") is proven: the first store order after counting began (23 Dec 2026, 01:32 Cairo) reached Google as one purchase. That is one order, so compare Google's orders with the store's after some full days. Never place a test order.
- Since 23 Dec 2026, 02:49 Cairo (PR 1443, after he asked "IS THIS THE BEST U CAN DO?") the dashboard also shows "In the shop right now" (the last 30 minutes, every seat) and "Visitors by campaign" with the cost per visitor (Super Admin only, finished days only, so its first day shows from 25 Dec 2026).
- The dashboard section is explained in `docs/owner-operations-recipes.md`, "Satoslim shop visitors". Related: [[google-maps-keys-moved-to-phoenix-hr-2026]].
