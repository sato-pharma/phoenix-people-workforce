-- distributor_shop_placed_by_a_person
--
-- WHAT THIS CHANGES:
--   1. distributor_shop_locations accepts one more verdict, 'placed_by_a_person': a person already stood at the
--      shop (a verified Direct Orders venue, a validated Marketing pharmacy or a rep's Phoenix CRM pharmacy carries
--      its code), so his pin is the one Phoenix keeps for good, Google is not asked about the shop again, and
--      Google's point is deleted. The point check already requires no point and no place id for any verdict but
--      'located', so it is unchanged.
-- WHY: owner, 17 Dec 2026: "save the pin the pharmacy will not change its location", then "Rep's GPS becomes the
--   pin". Google lets an app keep its point 30 days only; a person's own pin is Phoenix's to keep. The rule:
--   src/lib/venues/distributor-shop-location-service.ts, refreshDistributorShopLocations.
-- ROLLBACK: update the placed_by_a_person rows to any other verdict (or delete them: the hourly job asks again),
--   then put back the constraint of 20261217061500_distributor_shop_candidates.sql.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- This migration widens one check constraint and writes no row.

begin;
set local lock_timeout = '5s';

alter table public.distributor_shop_locations drop constraint if exists distributor_shop_locations_verdict_check;
alter table public.distributor_shop_locations add constraint distributor_shop_locations_verdict_check
  check (verdict in ('located', 'not_one_shop', 'closed', 'address_not_found', 'not_a_shop', 'another_name', 'two_of_that_name', 'far_from_brick', 'placed_by_a_person'));

commit;
