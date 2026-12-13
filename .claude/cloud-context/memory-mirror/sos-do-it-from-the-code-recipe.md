---
name: sos-do-it-from-the-code-recipe
description: "How Claude saves a waiting sales file or places unmapped customers in the owner's real SOS from the code, without his sign-in"
metadata:
  node_type: memory
  type: reference
  originSessionId: c18de464-a7f7-450b-82bb-94aa08133b2c
  modified: 2026-12-12T07:52:43.960Z
---

🔴 Since 12 Dec 2026, 19:20 Cairo the real store is the LIVE one ([[sos-is-live-on-railway-its-store-is-the-real-one]]); the file below is the laptop's copy.

SOS's data on the laptop is one SQLite file, `F:\SOS\.data\sos.db` (the server on localhost:3100 holds it open; a second writer is fine with `PRAGMA busy_timeout`). Done twice on 12 Dec 2026, both on his word.

- Write a small `.ts` in the scratchpad importing `@/lib/...`, run from `F:\SOS`: `JITI_ALIAS='{"@/":"F:/SOS/src/"}' npx jiti <script.ts>`.
- First `copyDb(db, "F:/SOS/.data/backups/<name>.db")`, and rehearse on a copy opened with `openDb(copy)`.
- Save a waiting file: `getStagedFile` → `checkSourceMagic` → `setStagedMonth` → `runSourceMagicPausing`.
- Move a customer already counted (wrong city): `placeCustomersEach` (a `chosen` place beats the shared list) moves only waiting rows, so then re-save the month. Re-read his original file (the distributor setup sheet is NEVER a sales source: `sendSheetToSourceMagic` was removed on his word, 12 Dec 2026, branch `sos/setup-no-sales`): `readSalesFile` of his original file → `stageFile` → `setStagedLayout(getSavedLayout(...))` → check → run. Same month = no new free month; the old run shows "replaced". Find them by comparing the placed area with the file's own `Region` / `Sal. Dist. Desc.`. Cause: a brick name in two cities (`scripts/known-customers/build.ts` keeps the last one).
- Place customers: `listUnmapped(...)` for what waits, `placeCustomers(db, accountId, companyId, [{distributorId, by, text, name}], brickId)`.
- Finding a brick: the file's `Sal. Dist. Desc.` column, neighbours in the same `Sal. District`, then his mapped customer list (the workbook `scripts/known-customers/build.ts` was built from), then a web search of the street only, never the customer's name.
- A page look: build the worktree with `npx next build --webpack` (Turbopack refuses the linked node_modules) and open it at 127.0.0.1 on another port with `SOS_DB_PATH` on a copy.

- **On the LIVE store** (done 13 Dec 2026, 25 products of a distributor sheet added and mapped): write the `.ts` as above, bundle it with the repo's own esbuild (`node_modules/.pnpm/esbuild@*`, platform node, format esm, alias `@` to `F:/SOS/src`, a `createRequire` banner), then `gzip | base64 -w76 > x.b64` and `railway ssh "cat > /tmp/b.b64; base64 -d /tmp/b.b64 | gunzip > /tmp/x.mjs; cd /app && node /tmp/x.mjs; rm -f /tmp/b.b64 /tmp/x.mjs" < x.b64`. Never put the script in the command itself: Windows cuts it at 8,000 characters. `no_ssh_key` = retry, up to 5 times. In the script: `copyDb` a backup, run on a copy, compare the row counts of every other account, then run live. Products step: `createFamily` + `saveProductPlaces`.
- Read what the sheet names BEFORE mapping: the owner asked to map a sheet to two products that were not in it.

**Why:** [[when-he-says-do-it-claude-does-it-from-the-code]]. **How to apply:** any "save / place / fix X in SOS". See [[sos-the-source-of-sales-product-vision]].

**Placing a distributor's last customers (13 Dec 2026, Pos, 18 of 18):** run `runSuggestions(db, account, company, distributor, "2026-10")` on a copy for the first guesses, then read `src/lib/geography/place-words.json.gz` (his own list: a village or street word, its brick, its share), the same file's neighbours by address word, and the bricks' exact names (Agami has its own "النخيل 6 أكتوبر"). Addresses are cut at both ends ("بر شاطى النخيل" = "6 أكتوبر شاطئ النخيل"). Suggest sent two Agami "6 أكتوبر" addresses to Giza's October: check the territory's region first. Save with `placeCustomersEach`.

**Moving a customer whose sales are ALREADY counted (13 Dec 2026):** `placeCustomersEach` rechecks waiting rows only, so counted rows keep the old brick (the app's own way is uploading the month again). In one transaction, with the month open: `writePlaces`, then update that customer's `sales` rows (brick, area, region, `placed_by='chosen'`), copying area and region from a row of the same upload, line and brick; hash all other rows before and after. `railway ssh -i C:/Users/satoh/.ssh/railway_sos_ed25519` ends the `no_ssh_key` retries.
