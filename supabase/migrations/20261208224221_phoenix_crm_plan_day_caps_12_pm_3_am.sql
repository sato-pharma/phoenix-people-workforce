-- phoenix_crm_plan_day_caps_12_pm_3_am
--
-- WHAT THIS CHANGES: a rep's weekly plan day holds at most 12 PM and 3 AM (it held 15 and 5). The one
--   settings row (`phoenix_crm_settings`, id 1) is set to 12 and 3, and the two columns' defaults move
--   with it so a fresh database starts on the same numbers the code's own defaults carry
--   (`PHOENIX_CRM_DEFAULT_SETTINGS` in src/lib/phoenix-crm/types.ts).
-- WHY: owner, 8 Dec 2026: "make weekly plans only accept up to 3 am accounts and 12 pm". The cap was
--   always a SETTING read live by the save, the send, Suggest, the copies and the capacity board, so
--   no code path changes: the numbers do. Measured on production the same evening, the 5 Dec week:
--   181 of 472 approved plan days held more than 12 PM and 59 more than 3 AM (65 of 85 weeks).
--   NO stored plan is touched. A week already sent or approved keeps what it holds; the cap is asked
--   again only on a day a rep saves or a week he sends from now on, and the send may only name a day
--   he can still change (docs/phoenix-crm-plan-cap-on-send.md).
-- ROLLBACK: update public.phoenix_crm_settings set pm_daily_cap = 15, am_daily_cap = 5 where id = 1;
--   alter table public.phoenix_crm_settings alter column pm_daily_cap set default 15,
--   alter column am_daily_cap set default 5;  (the Super Admin's Settings tab moves the row too.)
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- One row, two numbers, pre-image written above (15 and 5, last touched 17 Sept 2026 13:33 Cairo).

begin;

alter table public.phoenix_crm_settings
  alter column pm_daily_cap set default 12,
  alter column am_daily_cap set default 3;

-- Safe to run twice: a row already on 12 and 3 is left alone, so its `updated_at` keeps the first run.
update public.phoenix_crm_settings
   set pm_daily_cap = 12,
       am_daily_cap = 3,
       updated_at = now(),
       updated_by_hr_id = 'B-10'
 where id = 1
   and (pm_daily_cap, am_daily_cap) is distinct from (12, 3);

commit;
