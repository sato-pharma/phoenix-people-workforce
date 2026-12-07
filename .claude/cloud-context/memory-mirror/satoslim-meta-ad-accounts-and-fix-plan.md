---
name: satoslim-meta-ad-accounts-and-fix-plan
description: "Satoslim's Meta assets (business account, three ad accounts, what is restricted or rejected), the six-stage fix plan he approved on 7 Dec 2026, what is done and what is left, the Easy Orders store-editing recipe and backups, and the Ads Manager reading traps — read before any Satoslim ads, store or Meta work"
metadata:
  node_type: memory
  type: project
  originSessionId: bfe24421-7113-4cf0-a89a-20cb1c3d4a74
  modified: 2026-12-07T21:52:12.375Z
---

**The plan he approved (7 Dec 2026, ~20:40 Cairo):** `C:\Users\satoh\.claude\plans\agile-floating-wadler.md`, six stages: 1 freeze the agency and list every ad (DONE 7 Dec) · 2 fix the store in Easy Orders admin (DONE 7 Dec ~23:25, see below) · 3 Arabic rulebook (DONE, file below) + verdict on each running ad (DONE, below) · 4 business details, two-factor, people, business verification (NOT STARTED, needs him) · 5 review or delete rejected ads (after 2–4) · 6 Phoenix "Meta account health" (one PR, env `META_MARKETING_ACCESS_TOKEN`; unblocked since PR 989 merged 7 Dec 22:17; handed to its own session on 7 Dec ~23:33, title "Meta account health for Satoslim in Phoenix", own worktree — find its PR before starting this stage again).

**His answers:** an outside agency makes and launches the ads; he signs in to the Easy Orders admin himself in the Omar Gawish Chrome; doctors' opinions and customer reviews come down and return only with proof.

**Assets (read in his Chrome, Omar Gawish login):**
- Business account "Satoslim" `1042841721095801` — unverified, no legal details, two-factor required from no one.
- Page `566743586531810`; Instagram `satoslim.eg`.
- Ad account "Satoslim" `2588071191546915` (owned by partner "Sato pharma" `543289488501679`) — restricted 24 Nov 2026, review refused 27 Nov, final. Never reuse.
- Ad account "Satoslim new" `1374579301100593` — THE ONE TO KEEP. 20 ads, 17 campaigns, about 39,700 EGP spent since Aug 2026. On 7 Dec: 6 ads running (campaigns "Ola", "features design", "7-12 - noor", "Design on & off", "Mix creatives" ×2), 2,900 EGP a day. One ad rejected 4 Dec (campaign "4-12", ad id `120252834387900541`): Meta's words "falsely uses a public figure or brand's name, likeness or imagery" — the video with a bearded man; automatic decision; review still open. The old "Basant" ad is rejected too.
- Ad account "Satoslim3" `2250779439208036` — one ad, rejected 5 Dec (Health and Wellness; its video shows an anatomical belly-fat animation), never spent. Not to be used.
- Every ad opens `https://satoslim.myeasyorders.com/products/SatoSlim` (capital S both times). Every ad set is Egypt, 18–65 (one 25–50).
- Old ad texts that break Meta's rule (off since Aug–Oct): "د. بسنت قدرت تنزل ١٠ كيلو في شهر", "رحلة د. فاطمة أنور لخسارة ١٠ كيلو", "الوزن المثالي بقا اسرع ٣ مرات".

**Correction worth keeping:** the ad library's two names "Satoslim" / "SatoSlim" are the link caption inside the ad, NOT two accounts. All running ads come from "Satoslim new".

**How to apply — Ads Manager traps:**
- The table does not scroll with the wheel: click the Delivery header to reverse the sort and read the other half with `get_page_text`.
- Columns go in the URL: `columns=name,delivery,ad_id,body,created_time,spend,results`. Audience age/location/gender and "Link (ad settings)" and "Campaign name" exist only through Columns → Customise columns; Save there creates a preset "Copy of your preset" — switch back to "Performance" afterwards (two such copies were left on 7 Dec).
- Meta keeps raising a "Non-discrimination Policy" box with "I Accept": close it with the X; accepting is HIS click.
- Typed `business.facebook.com` addresses show "Redirect Confirmation": click Continue. The rejected-ads page loads only after a tab is clicked.
- Budgets and switching ads on or off are his, on the Ads Manager screen — never in chat.
- Business settings pages (`business.facebook.com/latest/settings/…`) can sit at loading with an empty page while his Chrome is in the background; the ad library still loads.

**The three running videos, heard 7 Dec 2026 (~21:50 Cairo)** — full text is in this session's transcript (`bfe24421-7113-4cf0-a89a-20cb1c3d4a74.jsonl`, search "SPOKEN:"):
- "Ola" (1:28, the biggest spender): a woman in a white coat speaking as a doctor ("حالاتي في العيادة"); calls the product "دواء" twice; "هيضمن لنا إن إحنا ننزل من الدهون"; "بتقلل الشهية بنسبة 30 في المية"; blood-sugar and insulin-resistance lines; "تلت أضعاف التركيز الموجود في أي product تاني". My verdict: replace.
- "7-12 - noor" (1:01): "آمنة لمرضى الضغط العالي"; "بتنظم مستويات السكر في الدم"; "النزول في الوزن بشكل ملحوظ"; "أغلب الأنواع … أقل من 400 مللي جرام"; it does end on a diet qualifier. My verdict: re-cut.
- "Design on & off" (0:08): nobody speaks; an appetite switch going ON → OFF; the pack text is correct. My verdict: small edit.

**How to hear an ad video (it took his yes):** the ad library player has no save option, the Chrome script tool withholds the file's address, and a fetch from outside the browser was refused by Claude Code's safety check — never route around either. Ask him ONE multiple-choice question naming the file and its size; on his yes, a script in the ad library tab fetches each `<video>`'s own source and saves ONE file to his Downloads (several separate downloads raise Chrome's "multiple files" prompt), which is then split by the byte sizes and each MP4 sent inline to `gemini-3.5-flash` (his `GEMINI_API_KEY` is in the environment) asking for spoken words, on-screen text and what is shown. A rejected ad is not in the ad library — its file comes from the agency.

**Easy Orders admin:** `https://app.easy-orders.net/#/orders` (his own link, 6 Dec 2026). He signs in himself.

**Stage 2, what was saved on the store (7 Dec 2026, his yes on each: "Save all 5", "Same fixes there", "True lines only", "Replace it"):**
- Main product page `/products/SatoSlim`: "مثل أي دواء تخسيس" → "ساتوسليم مكمل غذائي وليس دواء"; fake visitor counter off; the 4 customer reviews out; the 4 doctors' videos out; blood-sugar and insulin lines out ("يحتوي على الكروميوم" stays).
- Second product "SatoSlim", slug `SatoSlimmT`, id `6116b4c6-a730-4904-a584-3eca1b2b30d6`: reviews section out; fake counter off; its two answers "+ 60 جنيه مصاريف الشحن" corrected to 75 (the order box charges 75 everywhere, Cairo and Aswan both read).
- Home page "مميزات المتجر": six template cards (Apple Pay, PayPal, 24-hour support, free shipping…) → four true ones: الدفع عند الاستلام · مصاريف شحن ثابتة 75 جنيه لأي مكان في مصر · التوصيل خلال ثلاثة أيام عمل (من تأكيد الطلب) · مرخص من هيئة سلامة الغذاء المصرية برقم 2025/12088.
- Shipping policy `/pages/shipping-policy`: the "أمانة إكسبريس" template → "نشحن لجميع محافظات مصر بمصاريف شحن ثابتة 75 جنيهًا. يصل الطلب خلال ثلاثة أيام عمل من تأكيده. الدفع نقدًا عند الاستلام."
- Home page "منتجاتنا" list, FILLED 7 Dec 23:45 (his words: "only 1 product until now called satoslim", then "Use it for both"): a hidden category "ساتوسليم" (slug `satoslim`, page `/collections/satoslim`) holds the ONE entry the ads open (id `5ecea4f3-802d-41a3-8398-044b5d1cffce`, slug `SatoSlim`); the home section "Features Products" points at that category. The store's own pack picture (`1783455412780981881.png`, saved as `C:\Users\satoh\Downloads\satoslim-pack-picture.png`, 875,702 bytes) is the category picture and the entry's MAIN picture — its first media item used to be a video, which drew a grey box on every card. Read live: the card shows the picture, "SatoSlim", "330 ج.م" and opens `/products/SatoSlim`. Known rough edge: the category tile beside the card crops the picture, so the picture's own words are cut at the tile's edges — a pack-only picture from the agency fixes it.
- The store holds TWO entries both named "SatoSlim" at 330 EGP: the one the ads open (created 8/1/2025, slug `SatoSlim`) and a newer one (7/16/2026, slug `SatoSlimmT`). He says there is one product. The newer one is in no category, so the home page does not list it; it is still live at its own address. Not deleted, not asked.

**Still on the store, NOT changed (each needs his yes or the agency):**
- Claims inside PICTURES (text cannot be edited; the agency re-exports from its source files): main page banner "اكسري وزنك مع Satoslim #طبيعي_وآمن_وفعال"; "ساتو سليم هيقرب البعيد" with a body silhouette; "تركيبة تخسيس متكاملة" (تركيز 3 أضعاف, لزيادة حرق الدهون, لتقليل امتصاص الدهون); "يسد الشهية / يزيد الحرق / يقلل من تكوين الدهون #طبيعي_آمن_فعال"; second page's picture carries the blood-sugar and insulin lines.
- Privacy and terms pages are generic template; "تفعيل المراجعات؟" is on for the main product; offer prices "بدل من 660 / 990 / 1650" need the agency's proof; Facebook and Instagram bio ("حرق الدهون").

**Easy Orders recipe (how to edit the store without rediscovering it):**
- A product's landing page: admin → المنتجات → the product → the landing builder opens in its own tab (`satoslim.myeasyorders.com/landing-builder?...productId=<id>`). Its "⋯" menu (top left) has "تصدير Json" (the backup) and a real file input "Upload JSON file" (find it, then `file_upload`) — export, edit the JSON with a script that asserts what it expects, import, "حفظ". The rich-text block is JSON inside `advanced_text`.
- The fake counter is NOT in the landing JSON: product page → "اعدادات متقدمة" → "إدارة الإعدادات" → switch `is_fake_visitors`, close the dialog, then the product form's own "حفظ" (success reads "تم تعديل المنتج بنجاح"; while "لديك تغييرات غير محفوظة" shows it has NOT saved — click حفظ again). RELOAD the admin product page before saving it after a builder save, or its stale state overwrites the landing content.
- Home page: تصميم المتجر → تعديل الصفحة الرئيسية opens `…/home-builder` in a new tab; click a feature card for its popover (النص الاساسي, النص الفرعي, a trash icon); top "حفظ". No JSON export there — back up the text.
- Footer pages: تصميم المتجر → الصفحات → تعديل (a Quill editor; "حفظ" sits beside "حذف" — click by ref, never by a guessed coordinate).
- Home page product list: the section "Features Products" lists by CATEGORY only (click the section, the gear in its toolbar — the trash sits right beside it — then "الفئة", then top "حفظ"); a hidden category is offered there. A category (المنتجات → الاقسام → إنشاء, `#/categories/create`) is refused without a picture (400, toast "يجب وضع صورة للقسم"); switch "مخفية" keeps it out of the header. On a product, "الاقسام" reads "No options" until you TYPE the category's name; a new picture lands last — hover it and click "اجعل الصورة الرئيسية" to make it the card picture.
- `file_upload` reads only this session's folders: copy a file from Downloads into the scratchpad first. Saving a store picture to Downloads = a script in the picture's own tab that fetches `location.href` and clicks one download link.
- His Chrome reports 1920-wide page coordinates while screenshots are 1568 wide: multiply a script's coordinate by 0.8167 before clicking.
- The store refuses framing and his maximised Chrome does not narrow, so a phone-width look was not possible there.

**A redesign of the main product page was started by another session on 7 Dec ~23:50** (his request there; session "SATOSLIM (fork)"). Once it lands, the main-page backup below is the OLD page — importing it undoes the redesign; and the stage 2 removals (no "دواء", no counter, no reviews, no doctors' videos, no blood-sugar lines) must be re-read on the live page, not assumed.

**Backups (restore = import in the builder, then "حفظ"):** main page `C:\Users\satoh\Downloads\landingPageData.json` (26,817 bytes, before the edit); second page `C:\Users\satoh\Downloads\landingPageData (1).json` (10,866 bytes). The home block's six old cards and the shipping policy's old HTML: `C:\Users\satoh\Downloads\Satoslim-store-text-before-2026-12-07.txt` (retype the cards; paste the HTML through the editor's "</>" code view).

**Rulebook for the agency (stage 3):** `C:\Users\satoh\Downloads\Satoslim-Meta-Ad-Rules-AR.pdf` — one A4 page, Arabic, Sato Pharma identity, 12 "ممنوع" rules tied to Meta's standards, the "مسموح" list, the four steps before any upload, and what to do on a rejection. Sent to him 7 Dec. SENDING it to the agency is his.

**Still his (never done in chat):** send the agency the freeze message and the rulebook, plus the list of pictures to re-export (and one pack-only picture with no words, for the home page category tile); the three ads I read as "should be off" (Ola, 7-12 - noor, Mix creatives) on the Ads Manager screen; stage 4 details and documents.
