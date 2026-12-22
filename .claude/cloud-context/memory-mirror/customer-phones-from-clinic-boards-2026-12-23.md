---
name: customer-phones-from-clinic-boards-2026-12-23
description: "1,175 PM doctors got a phone read off their own clinic sign (owner, 23 Dec 2026, \"Clear boards only\"); the old iReports360 list's phones stay refused, with the measurement"
metadata:
  node_type: memory
  type: project
  originSessionId: 5e9d0905-060c-4683-b684-fcd54021537a
  modified: 2026-12-22T22:55:10.152Z
---

On 23 Dec 2026 the owner chose "Clear boards only" and 1,175 active PM customers with no phone were given the mobile
written on their own clinic sign, on production. The 30 Sep 2026 ruling ("only what the rep types", never the old
list's phones) otherwise stands: this was one fill, not a new automatic feed.

- **Which numbers:** the stored reading in `phoenix_crm_places.signboard_check.signs`; the sign is `clear`, names ONE
  person, shares two name words with the customer; an Egyptian mobile; no number held by customers of different first
  names; nothing after an advertiser's name. No new photo reading was paid for.
- **Accuracy measured before the fill**, clear signs against a phone the rep typed: 158 doctors, 105 the same number,
  43 another number, 10 within three digits (a likely misread).
- 🔴 **The old iReports360 phones (`crm_contacts`) were NOT used:** 48 of 368 agree with the board, and one number
  sits on 262 doctors.
- **Undo and trail:** `phoenix_crm_backup_20261223.customers_phone_from_board` (row before, number, sign text) and
  `.contacts_before_phone_fill`; one `customer_phone_filled_from_board` row each in `phoenix_crm_list_events`.

**Why:** he wanted IQVIA's doctor data without IQVIA; phones were the largest gap.
**How to apply:** never offer the old list's phones again. A phone a rep typed always wins. About 640 more sit on partly
readable signs, which he did not choose.
