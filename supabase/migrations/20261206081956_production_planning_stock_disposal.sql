-- ════════════════════════════════════════════════════════════════════════════════════════════════
-- Production Planner — DISPOSAL (إعدام): stock that was destroyed leaves the books as its own entry.
--
-- WHAT:
--   · prodplan_stock_entries gains a seventh source, 'disposal': the row written when a quantity of
--     one lot is destroyed. Like every stock row it is appended, never an update — `qty` is what the
--     lot holds AFTER, `moved_qty` is what was destroyed.
--   · `disposal_reason` says why: 'expired' (the expiry date has come), 'non_conforming' (what was
--     delivered does not match), 'superseded' (an update made the old version unusable). A disposal
--     always carries a reason and a destroyed amount above zero; no other row may carry a reason.
--   · `reverses_entry_id` names the entry a reversal row undoes. Until now a reversal was only an
--     'adjustment' with a note, so nothing could tell a disposal that still stands from one that was
--     taken back — and a disposal taken back must stop being counted as destroyed.
--
-- WHY: owner, 2026-12-06, passing on the planner's request — "عندي خامة فعالة وخلاص هتبقى expired …
-- هعدمها خلاص، مش عايزاها، هتبقى deleted، مش موجودة عندي في الستوكات خالص، فعايزاك تعملي الخانة دي
-- … نفس الكلام برضو بالنسبة للباكج ماتيريال، الحاجات اللي بتتورد للمصنع أحيانا بتبقى غير مطابقة …
-- فالقديم بيبقى مش نافع، فبرضو بحتاج إن أنا أعمله ريجكت، أعمله ديليت أو إعدام كامل." Until now the
-- only way to take destroyed stock off the books was a count of zero typed as an "adjustment", which
-- reads exactly like a recount and leaves no record that anything was destroyed, how much, or why.
--
-- ROLLBACK (by hand, only while no row has source = 'disposal'):
--   drop index if exists public.prodplan_stock_entries_reverses_idx;
--   alter table public.prodplan_stock_entries drop constraint prodplan_stock_entries_disposal_check;
--   alter table public.prodplan_stock_entries drop constraint prodplan_stock_entries_source_check;
--   alter table public.prodplan_stock_entries add constraint prodplan_stock_entries_source_check
--     check (source = any (array['factory_report','own_count','delivery','adjustment','production']));
--   alter table public.prodplan_stock_entries drop column disposal_reason, drop column reverses_entry_id;
--
-- Neither destructive nor bulk: two nullable columns added, one CHECK widened, one CHECK added that
-- every existing row already satisfies (none is a disposal, none carries a reason). No row rewritten.
-- ════════════════════════════════════════════════════════════════════════════════════════════════

begin;

-- ── 1. The two columns ───────────────────────────────────────────────────────────────────────────
alter table public.prodplan_stock_entries
  add column if not exists disposal_reason text,
  add column if not exists reverses_entry_id uuid;

alter table public.prodplan_stock_entries drop constraint if exists prodplan_stock_entries_reverses_entry_id_fkey;
alter table public.prodplan_stock_entries add constraint prodplan_stock_entries_reverses_entry_id_fkey
  foreign key (reverses_entry_id) references public.prodplan_stock_entries(id) on delete restrict;

-- ── 2. 'disposal' is a source ────────────────────────────────────────────────────────────────────
alter table public.prodplan_stock_entries drop constraint if exists prodplan_stock_entries_source_check;
alter table public.prodplan_stock_entries add constraint prodplan_stock_entries_source_check
  check (source = any (array[
    'factory_report'::text, 'own_count'::text, 'delivery'::text, 'adjustment'::text, 'production'::text,
    'disposal'::text
  ]));

-- A disposal says why and how much; nothing else carries a reason. Written as two exclusive halves
-- so a row is refused both ways: a disposal with no reason, and a reason on a row that is not one.
alter table public.prodplan_stock_entries drop constraint if exists prodplan_stock_entries_disposal_check;
alter table public.prodplan_stock_entries add constraint prodplan_stock_entries_disposal_check
  check (
    (
      source = 'disposal'
      and disposal_reason = any (array['expired'::text, 'non_conforming'::text, 'superseded'::text])
      and moved_qty is not null
      and moved_qty > 0
    )
    or (source <> 'disposal' and disposal_reason is null)
  );

-- ── 3. Finding what reverses what ────────────────────────────────────────────────────────────────
create index if not exists prodplan_stock_entries_reverses_idx
  on public.prodplan_stock_entries (reverses_entry_id)
  where reverses_entry_id is not null;

comment on column public.prodplan_stock_entries.disposal_reason is
  'Why a disposal row destroyed stock: expired, non_conforming or superseded. NULL on every other row. The destroyed amount is moved_qty; qty is what the lot holds after.';
comment on column public.prodplan_stock_entries.reverses_entry_id is
  'The entry this reversal row undoes. A disposal named here no longer counts as destroyed — unless the reversal was itself reversed.';

commit;
