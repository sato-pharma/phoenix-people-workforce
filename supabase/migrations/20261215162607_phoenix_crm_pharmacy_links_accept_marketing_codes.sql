-- phoenix_crm_pharmacy_links_accept_marketing_codes
--
-- WHAT THIS CHANGES: the check on public.phoenix_crm_customer_pharmacy_links.sato_code. It accepted only
--   DOP-######; it now also accepts the direct-order desk's two other codes, PHX-MP-<1 to 10 letters or
--   digits> and PHX-MT-<the same>, with the -2 to -9 ending the desk adds when a code is already taken.
--   No row is written and every code accepted before is still accepted.
--
-- WHY: a pharmacy validated in marketing crosses to the direct-order desk under a PHX-MP- code
--   (buildMarketingVenuePhoenixCode), or PHX-MT- when it was transferred by hand. It is a real, verified
--   direct-order pharmacy and that code is its own. On 15 Dec 2026 production held 166 live ones beside 197
--   DOP- ones, and a rep who linked one on Customer potential was refused with 23514, "Could not link the
--   pharmacies" (4 times in one minute, one rep).
--
--   The shape is SATO_CODE_SHAPE in src/lib/phoenix-crm/customer-potential-rules.ts, character for character;
--   tests/phoenix-crm-customer-potential.test.ts refuses a difference between the two.
--
-- ROLLBACK (only while no link carries a PHX- code, or the old check refuses to be added):
--   alter table public.phoenix_crm_customer_pharmacy_links
--     drop constraint phoenix_crm_customer_pharmacy_links_sato_code_check,
--     add constraint phoenix_crm_customer_pharmacy_links_sato_code_check
--       check (sato_code is null or sato_code ~ '^DOP-[0-9]{6}$');
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: one check is replaced by a wider one, on a table of 67 rows.

begin;
set local lock_timeout = '5s';

alter table public.phoenix_crm_customer_pharmacy_links
  drop constraint if exists phoenix_crm_customer_pharmacy_links_sato_code_check,
  add constraint phoenix_crm_customer_pharmacy_links_sato_code_check
    check (sato_code is null or sato_code ~ '^(DOP-[0-9]{6}|PHX-M[PT]-[A-Z0-9]{1,10}(-[2-9])?)$');

commit;
