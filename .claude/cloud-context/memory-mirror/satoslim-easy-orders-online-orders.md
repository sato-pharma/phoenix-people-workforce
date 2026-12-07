---
name: satoslim-easy-orders-online-orders
description: "Satoslim is also sold online through an agency's Easy Orders store; owner chose a Phoenix \"Satoslim orders page\" (6 Dec 2026); first key was rejected"
metadata:
  node_type: memory
  type: project
  originSessionId: abdc9ea3-cf85-4762-9538-3f1d1fcea0cc
  modified: 2026-12-06T14:39:11.488Z
---

Satoslim (a Head Office product) is also sold to consumers online through an agency's store on Easy Orders
(`app.easy-orders.net`). On 6 Dec 2026 the owner shared it with an API key and picked **"Satoslim orders page"**:
Phoenix pulls the orders into one screen — each order, status, governorate, quantity, revenue, monthly totals.

**Why:** a new sales channel for Satoslim he wants to see in Phoenix.

**How to apply:**
- 🔴 **The Api-Key is the UUID in the key's ID column** (Settings → Public API, the masked "ID" cell; also the key's
  page address `#/public-api/<uuid>`), NOT the `ek_…` strings he pasted — both `ek_` values answered "Api-Key not valid".
  The working key is the one described "Orders" (orders:read only), store "satoslim". Found 6 Dec via his Chrome.
- Shape (6 Dec): 25,411 orders since 1 Aug 2025; one product "SatoSlim", bundle prices per unit (330×1, 270×1,
  203×2, 180×3…); COD; ad source in `utm_source` (fb/facebook/ig) or `metadata.tracking.referrer` (tiktok.com);
  `government` = "Governorate (District)". 🔴 **~93% stay `pending` for ever** — the agency confirms/ships OUTSIDE
  Easy Orders (12 "EasyConfirm Integration" keys), so delivered/returned counts are NOT available from this API.
- Rate limit 40 requests/minute → a full backfill is ~11 h; webhook sends "order created" and
  `event_type: "order-status-update"` (order_id, old_status, new_status).
- API facts (docs `public-api-docs.easy-orders.net`): base `https://api.easy-orders.net/api/v1/external-apps/`,
  header `Api-Key: <key>`; permissions `orders:read`, `products:read` are ticked when the key is made (seller
  dashboard → Public API → Create New API Key). **There is NO list-orders endpoint** (`GET /orders` = 404): only
  `/orders/:uuid` and `/orders/short/:n`, plus a **webhook** (dashboard → Public API → Webhooks; Easy Orders POSTs
  each order with a `secret` header). So: backfill by walking `short_id` 1..N, then the webhook for new orders.
- Never commit the key — it goes in Railway env (e.g. `EASY_ORDERS_API_KEY`). Satoslim stays OUT of Monthly
  Closing (Head Office rule, [[head-office-products-are-not-tracked-weekly-golden-rule]]); this page is its own channel.

**Recipe — submit the bot's WhatsApp template to Meta from the code** (done 6 Dec 2026 18:37 Cairo, template id 1840970603623280, PENDING): mirror the POST in `app/api/admin/satoslim/whatsapp/template/route.ts` — `loadSatoslimSettings()`, `templateViolations(...)`, then `submitWhatsAppTemplate(recruitmentInboxLine().businessAccountId, templateSubmissionRequest(settings))` and a `writeAuditLog` (entityType `satoslim_whatsapp_bot`, actor B-10). Run with `railway run -p dc218ad3-99b7-4aff-be38-953a57524a71 -e production -s phoenix-people-workforce -- node --experimental-strip-types --experimental-specifier-resolution=node --import ./tests/register-alias-loader.mjs <script>` from a checkout that has the code (a worktree is not railway-linked, hence the explicit flags). Read the status with `listAllTemplates` first; Meta keeps one template per name+language, so a reworded one needs a new name.

- **Changing a bot reply from the code (7 Dec 2026):** `saveSatoslimReply(key, body, defaultBody, "ar"|"en")` from `src/lib/satoslim-orders/whatsapp/store.ts` via `railway run ... -e production -s phoenix-people-workforce`, plus `writeAuditLog` (entityType `satoslim_whatsapp_bot`, actor B-10), then read back with `loadSatoslimReplyOverrides()`. English rows are `<key>.en`. Saved this way: faq_doctor (Facebook https://www.facebook.com/share/1GTaJyMMQ9/ + specialist 01050277042), faq_delivery and faq_offers (shipping a flat 75 EGP).
