---
name: satoslim-order-form-governorate-then-area-runs-from-tag-manager
description: "The Satoslim store's order form shows المحافظة then المنطقة because a Google Tag Manager script (GTM-WVTTK3G5) splits Easy Orders' one 317-entry list; where it lives, how to change or undo it, and what must never be renamed"
metadata:
  node_type: memory
  type: project
  originSessionId: abdc9ea3-cf85-4762-9538-3f1d1fcea0cc
  modified: 2026-12-08T02:12:44.598Z
---

Since 8 Dec 2026 (~04:20 Cairo, his pick "Tag Manager script (Recommended)"), the Satoslim store's order form (satoslim.myeasyorders.com, every product page) asks المحافظة first and then المنطقة.

- **Why a script:** Easy Orders has NO built-in cascade. Its shipping list ("الشحن المستقل", app.easy-orders.net/#/shipping) is one flat list of 317 entries named "المحافظة (المنطقة)", each 75 EGP. The newer "إعدادات الشحن / مدن الشحن" mode is OFF and would replace that list. The landing builder's HTML block cannot run scripts.
- **Where it lives:** the Google Tag Manager container GTM-WVTTK3G5 (account "Satoslim", container "satoslim.myeasyorders.com", under the Google login "Phoenix HR" in his Chrome). It has one Custom HTML tag, "Order form - governorate then area", on All Pages, and was published as version 3. Easy Orders loads it through ادوات التتبع → الربط مع جوجل تاج (#/ga), where the field holds `GTM-WVTTK3G5`. A copy of the tag is in `~/.claude/docs/satoslim-store-2026-12-08/gtm-order-form-governorate-then-area.html`.
- **How it works:** it hides the store's own `select[name=government]` and draws two lists in the same style. It sets the store's list to the chosen entry and fires a change event, so prices, the order record and Phoenix's sync are unchanged. Proof: React's own value equals the chosen id, and shipping changes from "يرجى اختيار المدينة" to 75.
- **Governorates:** 28. The script also merges "الاسماعيلية" into "الإسماعيلية" (kept as a guard). Since 8 Dec ~04:35 the shipping list spells all 9 Ismailia entries "الإسماعيلية", brackets too. Phoenix's `satoslim_online_orders`: the 282 older rows were rewritten on 8 Dec (all 292 now one Ismailia; old values + undo in `~/.claude/docs/satoslim-store-2026-12-08/ismailia-orders-before-merge.txt`), and PR 1010 makes `splitGovernorate` merge it on every re-read, since Easy Orders keeps the old spelling on those orders.
- **Moharram Bey entry fixed** (8 Dec ~08:40 Cairo): "الإسكندرية (قسم محرم). بيك)" renamed to "الإسكندرية (قسم محرم بك)", like its "قسم …" siblings; price 75 unchanged. Undo = type the old name back in الشحن المستقل and save.
- 🔴 **Never rename the shipping entries away from the "المحافظة (المنطقة)" pattern.** The split reads the brackets.
- **New area:** add it in الشحن المستقل as "المحافظة (المنطقة)"; the script picks it up with no change.
- **Undo:** empty the #/ga field and save. The store's single list comes back at once.
- **Browser cache:** gtm.js stays in a browser's cache for ~15 min after a publish. A hard reload shows the new version. GTM strips comments, so search the served gtm.js for code, never for a comment.
- **The two phone labels ask for WhatsApp since 23 Dec 2026, about 22:35 Cairo** (his "Change both labels"; 13 of 134 confirmations since 20 Dec went to numbers that cannot take WhatsApp): `phone` = "موبايل عليه واتساب" (first "رقم الموبايل (عليه واتساب)", shortened on his "shorten the first label too"), `phone_alt` = "واتساب تاني (لو موجود)" (shortened the same night on his "Shorten second label": the first wording was cut off at 375 and 360 px). Read back live on both product pages. On the main page a label is drawn in Cairo at 18 px and has 216 px of room on a 360 px phone, 176 px on a 320 px one: measure a new label before saving it. Undo: app.easy-orders.net/#/checkout-fields (نموذج الشراء), type "رقم الموبايل" and "رقم هاتف بديل" back, حفظ. The helper text stays empty: the label shows inside the box.
- **That dashboard can stay blank for minutes:** its one 2.3 MB script comes at 4 KB a second on some connections and in 2 seconds on others. Open a plain file of the same site in the tab (`/assets/index-*.css`), fetch the script there until it completes (Chrome then has it cached), and open the page in a clean tab.
