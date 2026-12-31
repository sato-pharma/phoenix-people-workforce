-- market_watch
--
-- WHAT THIS CHANGES: four new tables for Market Watch (src/lib/market-watch/), the Marketing screen with the
-- Drug Authority's recall and fake-product notices and the week's medicine news.
--   * public.drug_authority_notices: one row per notice on the Authority's own yearly page, with what its letter says.
--   * public.market_news: one row per headline about medicine prices, shortages, recalls and companies in Egypt.
--   * public.market_watch_names: per product on the Clinical Trials list, other spellings of its name and the
--     competitor names to look for. Seeded below; edited on the screen.
--   * public.market_watch_reads: how far each of the two sources was read, and what stopped it.
-- WHY: owner, 2026-12-24: "GDELT news watch: a weekly digest of Arabic and English news on competitors, shortages
--   and price decisions" and "Drug Authority recall notices: a notice the day a recall names our product or a
--   competitor's".
-- ROLLBACK: drop table public.market_watch_reads; drop table public.market_watch_names; drop table public.market_news;
--   drop table public.drug_authority_notices; — all four are new and only src/lib/market-watch/ reads them.
--
-- Production has NO point-in-time recovery — 7 daily backups are the whole recovery story.
-- Nothing here is destructive or bulk: four new tables and fourteen seed rows.

begin;

create table if not exists public.drug_authority_notices (
  -- "2026-117": the Authority numbers its notices from 1 each year.
  id              text primary key,
  year            smallint not null,
  number          integer not null,
  kind            text not null,
  recall_class    text,
  product         text not null,
  letter_url      text not null,
  -- The day the letter was put up. Null when the file gives no date.
  published_on    date,
  -- Read from the letter, a scanned page in Arabic.
  maker           text,
  batches         text,
  expiry          text,
  ingredients     text[] not null default '{}',
  reason          text,
  letter_read_at  timestamptz,
  letter_tries    smallint not null default 0,
  first_seen_at   timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint drug_authority_notices_kind_check check (kind in ('recall', 'fake', 'alert')),
  constraint drug_authority_notices_class_check check (recall_class is null or recall_class in ('I', 'II', 'III')),
  constraint drug_authority_notices_number_key unique (year, number)
);

create table if not exists public.market_news (
  url            text primary key,
  title          text not null,
  -- The page's own summary: it tells the country and the product, and is never shown.
  about          text not null default '',
  source         text not null,
  language       text not null,
  topic          text not null,
  published_at   timestamptz not null,
  first_seen_at  timestamptz not null default now(),
  constraint market_news_topic_check check (topic in ('price', 'shortage', 'recall', 'competitor')),
  constraint market_news_language_check check (language in ('ar', 'en'))
);

create index if not exists market_news_published_at_idx on public.market_news (published_at desc);

create table if not exists public.market_watch_names (
  watch_id          uuid primary key references public.clinical_trial_watches (id) on delete cascade,
  own_names         text[] not null default '{}',
  competitor_names  text[] not null default '{}',
  updated_by_hr_id  text,
  updated_at        timestamptz not null default now()
);

create table if not exists public.market_watch_reads (
  source        text primary key,
  read_until    timestamptz,
  last_read_at  timestamptz,
  last_error    text,
  constraint market_watch_reads_source_check check (source in ('notices', 'news'))
);

alter table public.drug_authority_notices enable row level security;
alter table public.market_news enable row level security;
alter table public.market_watch_names enable row level security;
alter table public.market_watch_reads enable row level security;

-- Service role only: every read and write goes through the app's server code, which checks the seat.
drop policy if exists phx_drug_authority_notices_service_role on public.drug_authority_notices;
create policy phx_drug_authority_notices_service_role
  on public.drug_authority_notices for all to service_role using (true) with check (true);
drop policy if exists phx_market_news_service_role on public.market_news;
create policy phx_market_news_service_role
  on public.market_news for all to service_role using (true) with check (true);
drop policy if exists phx_market_watch_names_service_role on public.market_watch_names;
create policy phx_market_watch_names_service_role
  on public.market_watch_names for all to service_role using (true) with check (true);
drop policy if exists phx_market_watch_reads_service_role on public.market_watch_reads;
create policy phx_market_watch_reads_service_role
  on public.market_watch_reads for all to service_role using (true) with check (true);

revoke all on public.drug_authority_notices from public, anon, authenticated;
revoke all on public.market_news from public, anon, authenticated;
revoke all on public.market_watch_names from public, anon, authenticated;
revoke all on public.market_watch_reads from public, anon, authenticated;
grant select, insert, update, delete on public.drug_authority_notices to service_role;
grant select, insert, update, delete on public.market_news to service_role;
grant select, insert, update, delete on public.market_watch_names to service_role;
grant select, insert, update, delete on public.market_watch_reads to service_role;

comment on table public.drug_authority_notices is
  'Market Watch (src/lib/market-watch/): the Egyptian Drug Authority''s recall and fake-product notices, from its own yearly page.';
comment on table public.market_news is
  'Market Watch: headlines on medicine prices, shortages, recalls and companies in Egypt, from GDELT''s open article files.';
comment on table public.market_watch_names is
  'Market Watch: per product, other spellings of its own name and the competitor names to look for.';
comment on table public.market_watch_reads is
  'Market Watch: how far each source was read, when, and what stopped it.';

-- Competitor names: brands the Egyptian price lists (dwaprices.com, egyptdwa.com, rosheta.com, gardeniapharmacies.com,
-- eldawaelmasry.com, talabat.com) give for the same active ingredient, read 2026-12-24. Left out on purpose: Celia (also
-- the contact lenses in notice 84 of 2026), Kevork (a person's name), Hero and Nan (ordinary words).
insert into public.market_watch_names (watch_id, own_names, competitor_names)
select watch.id, seed.own_names, seed.competitor_names
from (values
  ('Conviban', '{كونفيبان}'::text[], '{Topamax,Topilept,توبيليبت,Delpiramate,ديلبيراميت,Epimate,Sprinkazen,Nancydal,نانسيدال,توبيراميت}'::text[]),
  ('Dopaminect', '{Dopaminict,دوبامينكت}', '{Parkintreat,باركنتريت,Rasanopark,راسانوبارك,Rasaglilab,راساجليلاب,راساجيلين}'),
  ('Rispadex', '{رسبادكس,ريسبادكس}', '{Risperdal,ريسبيردال,Apexidone,ابيكسيدون,Riscure,ريسكيور,Zesperone,زيسبيرون,Claviperdone,كلافيبيردون,Risdal,ريسدال,ريسبيريدون}'),
  ('Tebofortin', '{Tebofotin,تيبوفورتين}', '{Tanakan,تاناكان,Tebonina,تيبونينا,Gincofar,جنكوفار,Biloba Cell,بيلوبا سيل,Theraginko,ثيراجنكو,Ginkgodima,جينكوديما,Stamless,ستامليس,Ginkobonina,جينكوبونينا}'),
  ('Dolabactin', '{دولاباكتين}', '{Avalox,افالوكس,Moxiflox,موكسيفلوكس,Moflox,موفلوكس,Moxacin,موكساسين,Moxitrix,موكستريكس,Delmoxa,دلموكسا,Moxiboard,موكسيبورد,Idelox,ايدلوكس,Actimoxiflox,Advancrib,Advoxin,ادفوكسين,Moxavidex}'),
  ('Royafloxacin', '{رويافلوكساسين}', '{Tavanic,تافانيك,Tavacin,تافاسين,Levotavin,ليفوتافين,Levanic,ليفانيك,Levoxin,ليفوكسين,Levoflox,ليفوفلوكس,Floxabact,فلوكسابكت,Lee-Flox,Biovanic,بيوفانيك,Alfaspect,الفاسبكت,Larivex,لاريفكس}'),
  ('Saginko', '{Saginkgo,ساجينكو}', '{Tanakan,تاناكان,Tebonina,تيبونينا,Gincofar,جنكوفار,Biloba Cell,بيلوبا سيل,Theraginko,ثيراجنكو,Ginkgodima,جينكوديما,Stamless,ستامليس,Ginkobonina,جينكوبونينا}'),
  ('Osteosat', '{اوستيوسات}', '{Ossofortin,Sanso D3,K2 Spire,Egunaz,Medixir,DK Trudal,Vitacare Opti}'),
  ('Ivyronc', '{ايفيرونك}', '{Prospan,بروسبان,Advohelix,ادفوهيلكس,Ivypront,ايفيبرونت,Liblab Leaves,لبلاب ليفز,Pharobex,فاروبيكس,Rotahelex,روتاهيليكس,Helixopan,هيليكسوبان,Helixbrom,هليكسبروم,Ivynzo,ايفينزو}'),
  ('Guamusin', '{جواموسين}', '{G.C. Mol,Farcosolvin,Trisolvin,Ultrasolv,Mucosin}'),
  ('Lacto Advanced', '{لاكتو ادفانس,لاكتو ادفانسد}', '{Bebelac,بيبيلاك,Aptamil,ابتاميل,Hero Baby,هيرو بيبي,Nestogen,نيستوجين,France Lait,فرانس ليه,Liptomil,ليبتوميل,Similac,سيميلاك,S-26 Gold,Nactalia,نكتاليا,Blemil,بليميل,Pedia-Start,بيديا ستارت}'),
  ('Tigogrow', '{تيجوجرو}', '{Rotamind,Chicks Omega,Cattomega,Omega Zad,Umega Kids}'),
  ('Royanoxicam', '{رويانوكسيكام}', '{Xefo,زيفو,Lornicam,لورنيكام,Lornox,لورنوكس,Zeficam,زيفيكام,Eduropan,اديروبان,Loranovil,لورانوفيل,Lorgeque,لورجيك,Noxilorn,نوكسيلورن,Rheuxicam,روكسيكام,Toprano,توبرانو}'),
  ('Satoslim', '{ساتوسليم}', '{Gamps Agilita,Gubitak,Hoffslim,Rapido Slim,Organico Garcinia}')
) as seed (product_name, own_names, competitor_names)
join public.clinical_trial_watches watch on lower(watch.product_name) = lower(seed.product_name)
on conflict (watch_id) do nothing;

insert into public.market_watch_reads (source) values ('notices'), ('news') on conflict (source) do nothing;

do $$
begin
  if to_regclass('public.drug_authority_notices') is null
     or to_regclass('public.market_news') is null
     or to_regclass('public.market_watch_names') is null
     or to_regclass('public.market_watch_reads') is null then
    raise exception 'market watch tables were not created';
  end if;
end $$;

commit;
