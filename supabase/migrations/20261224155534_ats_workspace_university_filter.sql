-- ats_workspace_university_filter
--
-- WHAT THIS CHANGES: the recruitment workspace can be filtered by university.
--   * public.ats_university_keys(text), new: which of 82 Egyptian universities and academies a CV's words name,
--     whatever the spelling.
--   * public.ats_candidate_university_keys(text, jsonb), new: the same for a candidate, from the university on the
--     record, or from the education history when the record has none.
--   * public.ats_candidates.university_keys, new: that answer, computed by the database whenever a row is written. The
--     matching takes half a millisecond, too slow to repeat for every CV on every count.
--   * public.ats_workspace_filter reads p->'universities'; public.ats_workspace_counts also returns by_university, which
--     ignores that filter so its numbers hold still, as by_status does. Nothing else in the two functions changes.
-- WHY: owner, 24 Dec 2026, "Build item 114". 547 CVs name a university in 134 spellings, so no search finds one
--   university's people. The names are the Research Organization Registry's (ror.org, CC0). Helwan became Capital
--   University and South Valley became Qena University in November 2025 (Prime Minister's decree 4329 of 2025), so the
--   old name and the new one are one key.
-- ROLLBACK: re-apply ats_workspace_filter from 20261222233832_ats_facebook_lead_forms.sql and ats_workspace_counts from
--   20261117190000_ats_workspace_inline_placement_completeness.sql, remove the column university_keys, then the two new functions.
--
-- Adding a computed column rewrites ats_candidates (about 730 rows, under a second); no stored value changes.

begin;

create or replace function public.ats_university_keys(p_text text)
 returns text[]
 language plpgsql
 immutable parallel safe
 set search_path to ''
as $function$
declare
  -- [spelling, university key], letters and digits only, the LONGEST FIRST: a spelling that was found is taken out of
  -- the text, so "New Mansoura University" is never Mansoura University too. An empty key is somebody else's name.
  c_anywhere constant text[] := array[
    ['الاكاديميهالعربيهللعلوموالتكنولوجيا','arab_academy'],
    ['6thofoctoberuniversityoftechno','october_technological'], ['modernuniversityforinformation','mti'],
    ['الجامعهالمصريهللتعلمالالكتروني','egyptian_elearning'], ['modernuniversityfortechnology','mti'],
    ['6thofoctobertechnologicaluni','october_technological'], ['canadianinternationalcollege','canadian_college'],
    ['highertechnologicalinstitute','higher_technological'], ['modernuniversityoftechnology','mti'],
    ['capitaluniversityofscience',''], ['kingsalmaninternationaluni','king_salman'],
    ['americanuniversityincairo','american_cairo'], ['americanuniversityofcairo','american_cairo'],
    ['arabacademygraduateschool','arab_academy'], ['الجامعهالحديثهللتكنولوجيا','mti'],
    ['6octobertechnologicaluni','october_technological'], ['administrativecapitaluni',''],
    ['britishuniversityinegypt','british'], ['britishuniversityofegypt','british'],
    ['misruniversityforscience','misr_science'], ['universityofkafrelsheikh','kafrelsheikh'],
    ['الجامعهالالمانيهبالقاهره','german'], ['alameininternationaluni','alamein'],
    ['americanuniversitycairo','american_cairo'], ['frenchuniversityinegypt','french'],
    ['frenchuniversityofegypt','french'], ['germanuniversityincairo','german'], ['germanuniversityofcairo','german'],
    ['misruniversityofscience','misr_science'], ['octobertechnologicaluni','october_technological'],
    ['universityofsouthvalley','qena'], ['الجامعهالالمانيهالدوليه','german_international'],
    ['الجامعهالمصريهاليابانيه','egypt_japan'], ['arabacademyformaritime','arab_academy'],
    ['badruniversityinassiut','badr_assiut'], ['britishuniversityegypt','british'],
    ['germaninternationaluni','german_international'], ['hayahuniversityincairo','al_hayah'],
    ['southvalleynationaluni','qena_national'], ['universityofalexandria','alexandria'],
    ['اكاديميهالقاهرهالجديده','new_cairo_academy'], ['الجامعهالعربيهالمفتوحه','arab_open'],
    ['المعهدالتكنولوجيالعالي','higher_technological'], ['جامعهالاسكندريهالاهليه','alexandria_national'],
    ['جامعهجنوبالواديالاهليه','qena_national'], ['alexandrianationaluni','alexandria_national'],
    ['arabacademyforscience','arab_academy'], ['germanuniversitycairo','german'], ['modernsciencesandarts','msa'],
    ['universityofdamanhour','damanhour'], ['universityofsuezcanal','suez_canal'],
    ['الجامعهالمصريهالروسيه','egyptian_russian'], ['الجامعهالمصريهالصينيه','egyptian_chinese'],
    ['arabacademyofscience','arab_academy'], ['badruniversityassiut','badr_assiut'],
    ['egyptianelearninguni','egyptian_elearning'], ['misrinternationaluni','misr_international'],
    ['modernscienceandarts','msa'], ['obourhigherinstitute','obour'], ['universityofainshams','ain_shams'],
    ['universityofbenisuef','beni_suef'], ['universityofdamietta','damietta'], ['universityofmansoura','mansoura'],
    ['universityofmenoufia','menoufia'], ['universityofportsaid','port_said'],
    ['الكليهالكنديهالدوليه','canadian_college'], ['جامعهالمنصورهالاهليه','mansoura_national'],
    ['جامعهالمنصورهالجديده','mansoura_new'], ['benisuefnationaluni','beni_suef_national'],
    ['mansouranationaluni','mansoura_national'], ['universityofalazhar','al_azhar'],
    ['universityofzagazig','zagazig'], ['اكتوبرللعلومالحديثه','msa'], ['جامعهالسادسمناكتوبر','october_6'],
    ['جامعهبنيسويفالاهليه','beni_suef_national'], ['egyptianchineseuni','egyptian_chinese'],
    ['egyptianrussianuni','egyptian_russian'], ['modernsciencesarts','msa'], ['obourhighinstitute','obour'],
    ['russianegyptianuni','egyptian_russian'], ['universityofassiut','assiut'], ['universityoffayoum','fayoum'],
    ['universityofhelwan','capital'], ['اكاديميهاخباراليوم','akhbar_el_yom'], ['جامعهالجيزهالجديده','new_giza'],
    ['modernsciencearts','msa'], ['sixthofoctoberuni','october_6'], ['universityofarish','arish'],
    ['universityofaswan','aswan'], ['universityofbanha','benha'], ['universityofbenha','benha'],
    ['universityofcairo','cairo'], ['universityofminia','minia'], ['universityofminya','minia'],
    ['universityofsadat','sadat_city'], ['universityofsohag','sohag'], ['universityoftanta','tanta'],
    ['الاكاديميهالحديثه','modern_academy'], ['الجامعهالبريطانيه','british'], ['جامعهالواديالجديد','new_valley'],
    ['جامعهمدينهالسادات','sadat_city'], ['ahramcanadianuni','ahram_canadian'], ['banhanationaluni','benha_national'],
    ['benhanationaluni','benha_national'], ['kaferelsheikhuni','kafrelsheikh'], ['الجامعهالامريكيه','american_cairo'],
    ['جامعهبنهاالاهليه','benha_national'], ['6thofoctoberuni','october_6'], ['kafralsheikhuni','kafrelsheikh'],
    ['kafrelshaikhuni','kafrelsheikh'], ['kafrelsheihkuni','kafrelsheikh'], ['kafrelsheikhuni','kafrelsheikh'],
    ['kafrelshiekhuni','kafrelsheikh'], ['knowledgehubuni','knowledge_hub'], ['newcairoacademy','new_cairo_academy'],
    ['qenanationaluni','qena_national'], ['shebinelkoumuni','menoufia'], ['sixofoctoberuni','october_6'],
    ['اكاديميهالسادات','sadat_academy'], ['الجامعهالفرنسيه','french'], ['جامعهالاسكندريه','alexandria'],
    ['جامعهالملكسلمان','king_salman'], ['جامعهجنوبالوادي','qena'], ['جامعهقناالاهليه','qena_national'],
    ['جامعهقناهالسويس','suez_canal'], ['جامعهمصرالدوليه','misr_international'], ['azharassiutuni','al_azhar'],
    ['azharassuituni','al_azhar'], ['kafrelsheikuni','kafrelsheikh'], ['kafrelshikhuni','kafrelsheikh'],
    ['newmansourauni','mansoura_new'], ['obourinstitute','obour'], ['shebinelkomuni','menoufia'],
    ['shibinelkomuni','menoufia'], ['shoroukacademy','shorouk'], ['shorouqacademy','shorouk'],
    ['southvalleyuni','qena'], ['اكاديميهالشروق','shorouk'], ['الاهرامالكنديه','ahram_canadian'],
    ['الجامعهالروسيه','egyptian_russian'], ['جامعهبدرباسيوط','badr_assiut'], ['جامعهمصرللعلوم','misr_science'],
    ['جامعههليوبوليس','heliopolis'], ['6thoctoberuni','october_6'], ['alexandreauni','alexandria'],
    ['alexandriauni','alexandria'], ['azharasyutuni','al_azhar'], ['egyptjapanuni','egypt_japan'],
    ['heliopolisuni','heliopolis'], ['kafrsheikhuni','kafrelsheikh'], ['kingsalmanuni','king_salman'],
    ['modernacademy','modern_academy'], ['newmansorauni','mansoura_new'], ['newmansurauni','mansoura_new'],
    ['october6thuni','october_6'], ['shroukacademy','shorouk'], ['thebesacademy','thebes'],
    ['جامعاتالمعرفه','knowledge_hub'], ['جامعهاسكندريه','alexandria'], ['جامعهالزقازيق','zagazig'],
    ['جامعهالمستقبل','future'], ['جامعهالمنصوره','mansoura'], ['جامعهالمنوفيه','menoufia'],
    ['جامعهكفرالشيخ','kafrelsheikh'], ['akhbaralyoum','akhbar_el_yom'], ['akhbarelyoum','akhbar_el_yom'],
    ['banisweifuni','beni_suef'], ['benisouefuni','beni_suef'], ['benisweefuni','beni_suef'],
    ['benisweifuni','beni_suef'], ['damanhouruni','damanhour'], ['menoufiyauni','menoufia'],
    ['newvalleyuni','new_valley'], ['portsaeeduni','port_said'], ['sadatacademy','sadat_academy'],
    ['sadatcityuni','sadat_city'], ['suezcanaluni','suez_canal'], ['whitenileuni',''], ['اكاديميهطيبه','thebes'],
    ['جامعه6اكتوبر','october_6'], ['جامعهالجلاله','galala'], ['جامعهالسادات','sadat_city'],
    ['جامعهالسويدي','elsewedy'], ['جامعهالعاصمه','capital'], ['جامعهالعلمين','alamein'], ['جامعهالقاهره','cairo'],
    ['جامعهبنيسويف','beni_suef'], ['جامعهبورسعيد','port_said'], ['جامعهنيوجيزه','new_giza'],
    ['6octoberuni','october_6'], ['ainchamsuni','ain_shams'], ['ainshamsuni','ain_shams'],
    ['akhbarelyom','akhbar_el_yom'], ['arabopenuni','arab_open'], ['aynshamsuni','ain_shams'],
    ['banisuefuni','beni_suef'], ['baniswefuni','beni_suef'], ['beniseufuni','beni_suef'],
    ['benisuefuni','beni_suef'], ['beniswefuni','beni_suef'], ['bluenileuni',''], ['damanhoruni','damanhour'],
    ['damanhuruni','damanhour'], ['damiettauni','damietta'], ['damnhouruni','damanhour'], ['dmanhouruni','damanhour'],
    ['einshamsuni','ain_shams'], ['elsewedyuni','elsewedy'], ['mansourauni','mansoura'], ['menoufiauni','menoufia'],
    ['menoufyauni','menoufia'], ['minoufiauni','menoufia'], ['minufiyauni','menoufia'], ['october6uni','october_6'],
    ['portsaeduni','port_said'], ['portsaiduni','port_said'], ['zagzaziguni','zagazig'], ['جامعهاكتوبر','october_6'],
    ['جامعهالازهر','al_azhar'], ['جامعهالاقصر','luxor'], ['جامعهالحياه','al_hayah'], ['جامعهالدلتا','delta'],
    ['جامعهالسلام','al_salam'], ['جامعهالسويس','suez'], ['جامعهالعريش','arish'], ['جامعهالفيوم','fayoum'],
    ['جامعهالمنيا','minia'], ['جامعهالنهضه','nahda'], ['جامعهدمنهور','damanhour'], ['جامعهعينشمس','ain_shams'],
    ['معاهدالعبور','obour'], ['ainshamuni','ain_shams'], ['ainshmsuni','ain_shams'], ['alameinuni','alamein'],
    ['alhayahuni','al_hayah'], ['alsalamuni','al_salam'], ['capitaluni','capital'], ['damittauni','damietta'],
    ['damnhuruni','damanhour'], ['elsalamuni','al_salam'], ['elswedyuni','elsewedy'], ['fayyoumuni','fayoum'],
    ['mansorauni','mansoura'], ['mansurauni','mansoura'], ['matrouhuni','matrouh'], ['menofiauni','menoufia'],
    ['menofyauni','menoufia'], ['mnoufiauni','menoufia'], ['monofiauni','menoufia'], ['monufiauni','menoufia'],
    ['munofiauni','menoufia'], ['newgizauni','new_giza'], ['zagaziguni','zagazig'], ['zakazikuni','zagazig'],
    ['zaqaziguni','zagazig'], ['zaqaziquni','zagazig'], ['zewailcity','zewail'], ['جامعهاسوان','aswan'],
    ['جامعهاسيوط','assiut'], ['جامعهالنيل','nile'], ['جامعهحلوان','capital'], ['جامعهدرايه','deraya'],
    ['جامعهدمياط','damietta'], ['جامعهسفنكس','sphinx'], ['جامعهسوهاج','sohag'], ['جامعهسيناء','sinai'],
    ['جامعهفاروس','pharos'], ['جامعهمطروح','matrouh'], ['assiotuni','assiut'], ['assiutuni','assiut'],
    ['assuituni','assiut'], ['assyutuni','assiut'], ['derayauni','deraya'], ['dirayauni','deraya'],
    ['dumyatuni','damietta'], ['faiyumuni','fayoum'], ['fayoumuni','fayoum'], ['futureuni','future'],
    ['galalauni','galala'], ['halwanuni','capital'], ['helwanuni','capital'], ['hilwanuni','capital'],
    ['matruhuni','matrouh'], ['nahdahuni','nahda'], ['pharosuni','pharos'], ['sohageuni','sohag'],
    ['souhaguni','sohag'], ['sphinxuni','sphinx'], ['zagziguni','zagazig'], ['zewailuni','zewail'],
    ['جامعهبنها','benha'], ['جامعهحورس','horus'], ['جامعهطنطا','tanta'], ['مدينهزويل','zewail'], ['arishuni','arish'],
    ['asiutuni','assiut'], ['asuituni','assiut'], ['aswanuni','aswan'], ['asyutuni','assiut'],
    ['azharuni','al_azhar'], ['banhauni','benha'], ['benhauni','benha'], ['cairouni','cairo'], ['deltauni','delta'],
    ['fayomuni','fayoum'], ['fayumuni','fayoum'], ['helwnuni','capital'], ['horusuni','horus'], ['luxoruni','luxor'],
    ['meniauni','minia'], ['menyauni','minia'], ['miniauni','minia'], ['minyauni','minia'], ['nahdauni','nahda'],
    ['sadatuni','sadat_city'], ['sinaiuni','sinai'], ['sohaguni','sohag'], ['suhaguni','sohag'], ['tantauni','tanta'],
    ['جامعهبدر','badr_cairo'], ['جامعهقنا','qena'], ['alexuni','alexandria'], ['badruni','badr_cairo'],
    ['nileuni','nile'], ['qenauni','qena'], ['suezuni','suez']
  ];
  -- initials, matched only as a word of their own
  c_initials constant text[] := array[
    ['aast','arab_academy'], ['aastmt','arab_academy'], ['acu','ahram_canadian'], ['aou','arab_open'],
    ['auc','american_cairo'], ['bua','badr_assiut'], ['buc','badr_cairo'], ['bue','british'],
    ['cic','canadian_college'], ['ecu','egyptian_chinese'], ['eelu','egyptian_elearning'], ['ejust','egypt_japan'],
    ['eru','egyptian_russian'], ['fue','future'], ['giu','german_international'], ['guc','german'],
    ['hti','higher_technological'], ['hue','horus'], ['ksiu','king_salman'], ['miu','misr_international'],
    ['msa','msa'], ['mti','mti'], ['must','misr_science'], ['ngu','new_giza'], ['nmu','mansoura_new'],
    ['nub','nahda'], ['o6u','october_6'], ['pua','pharos'], ['svu','qena'], ['tkh','knowledge_hub'], ['ufe','french']
  ];
  -- a city, only when the CV writes nothing else as the university
  c_alone constant text[] := array[
    ['ainshams','ain_shams'], ['alazhar','al_azhar'], ['alexandria','alexandria'], ['assiut','assiut'],
    ['assuit','assiut'], ['aswan','aswan'], ['asyut','assiut'], ['azhar','al_azhar'], ['banha','benha'],
    ['benha','benha'], ['benisuef','beni_suef'], ['damanhour','damanhour'], ['damanhur','damanhour'],
    ['damietta','damietta'], ['damnhour','damanhour'], ['ejust','egypt_japan'], ['elazhar','al_azhar'],
    ['elminia','minia'], ['elminya','minia'], ['fayoum','fayoum'], ['helwan','capital'],
    ['kafrelsheikh','kafrelsheikh'], ['kafrelshiekh','kafrelsheikh'], ['mansoura','mansoura'], ['menofia','menoufia'],
    ['menoufia','menoufia'], ['minia','minia'], ['minya','minia'], ['monufia','menoufia'], ['portsaid','port_said'],
    ['sohag','sohag'], ['tanta','tanta'], ['zagazig','zagazig']
  ];
  v_parts text := regexp_replace(regexp_replace(public.phx_arabic_fold(p_text), '[;,،/()•]+', '|', 'g'), ' [-–—]+ ', '|', 'g');
  v_tight text := btrim(regexp_replace(regexp_replace(v_parts, '[^a-z0-9ء-ي|]+', '', 'g'), '[|]+', '|', 'g'), '|');
  v_words text;
  v_whole text;
  v_pair text[];
  v_keys text[] := '{}';
begin
  if v_tight = '' then
    return array['__missing__'];
  end if;
  v_whole := regexp_replace(regexp_replace(v_tight, '^(facultyof|collegeof)[^|]*[|]', ''), '[|]egypt$', '');
  foreach v_pair slice 1 in array c_anywhere loop
    if strpos(v_tight, v_pair[1]) > 0 then
      if v_pair[2] <> '' and v_pair[2] <> all (v_keys) then
        v_keys := v_keys || v_pair[2];
      end if;
      v_tight := replace(v_tight, v_pair[1], '|');
    end if;
  end loop;
  if cardinality(v_keys) = 0 then
    v_words := ' ' || btrim(regexp_replace(v_parts, '[^a-z0-9ء-ي]+', ' ', 'g')) || ' ';
    foreach v_pair slice 1 in array c_initials loop
      if strpos(v_words, ' ' || v_pair[1] || ' ') > 0 and v_pair[2] <> all (v_keys) then
        v_keys := v_keys || v_pair[2];
      end if;
    end loop;
  end if;
  if cardinality(v_keys) = 0 then
    foreach v_pair slice 1 in array c_alone loop
      if v_whole = v_pair[1] then
        v_keys := v_keys || v_pair[2];
      end if;
    end loop;
  end if;
  return case when cardinality(v_keys) = 0 then array['other'] else v_keys end;
end;
$function$;

comment on function public.ats_university_keys(text) is
  'The universities a CV''s own words name, as the keys of src/lib/recruitment/workspace/universities.ts. ''other'' when it names a place not on that list, ''__missing__'' when it names none. ats_candidates.university_keys is computed from it when a row is written, so a new spelling needs this function replaced AND that column recomputed with alter column ... set expression.';

create or replace function public.ats_candidate_university_keys(p_university text, p_fields jsonb)
 returns text[]
 language sql
 immutable parallel safe
 set search_path to ''
as $function$
  -- The university the reading put on the record; when it put none, the ones its education history names. A course or
  -- a secondary school in that history is not where somebody graduated.
  select public.ats_university_keys(coalesce(
    nullif(btrim(p_university), ''),
    (select string_agg(e.item->>'institution', ' ; ')
       from jsonb_array_elements(case when jsonb_typeof(p_fields->'educationHistory') = 'array'
                                      then p_fields->'educationHistory' else '[]'::jsonb end) as e(item)
      where nullif(btrim(coalesce(e.item->>'institution', '')), '') is not null
        and e.item->>'institution' !~* '(track|course|training|certificat|secondary|high school|language school|experimental)')
  ))
$function$;

comment on function public.ats_candidate_university_keys(text, jsonb) is
  'ats_university_keys for one candidate: the university on the record, or the education history when the record has none. The column ats_candidates.university_keys is this.';

revoke execute on function public.ats_university_keys(text) from public, anon, authenticated;
grant execute on function public.ats_university_keys(text) to service_role;
revoke execute on function public.ats_candidate_university_keys(text, jsonb) from public, anon, authenticated;
grant execute on function public.ats_candidate_university_keys(text, jsonb) to service_role;

alter table public.ats_candidates
  add column if not exists university_keys text[]
  generated always as (public.ats_candidate_university_keys(university, position_specific_fields)) stored;

comment on column public.ats_candidates.university_keys is
  'Computed, never written: the universities the CV names, whatever the spelling (src/lib/recruitment/workspace/universities.ts holds their names). Read by ats_workspace_filter and ats_workspace_counts.';

create or replace function public.ats_workspace_filter(p jsonb)
 returns setof uuid
 language sql
 stable
 set search_path to ''
as $function$
  with pr as (
    select
      coalesce(array(select jsonb_array_elements_text(coalesce(p->'allowed_tabs', '[]'::jsonb))), '{}'::text[]) as allowed_tabs,
      coalesce((p->>'hide_hr_people')::boolean, false) as hide_hr_people,
      nullif(p->>'tab', '') as tab,
      nullif(p->>'region', '') as region,
      nullif(p->>'area', '') as area,
      case when jsonb_typeof(p->'statuses') = 'array' and jsonb_array_length(p->'statuses') > 0 then array(select jsonb_array_elements_text(p->'statuses')) end as statuses,
      case when jsonb_typeof(p->'exclude_statuses') = 'array' and jsonb_array_length(p->'exclude_statuses') > 0 then array(select jsonb_array_elements_text(p->'exclude_statuses')) end as exclude_statuses,
      case when jsonb_typeof(p->'sources') = 'array' and jsonb_array_length(p->'sources') > 0 then array(select jsonb_array_elements_text(p->'sources')) end as sources,
      case when jsonb_typeof(p->'exclude_sources') = 'array' and jsonb_array_length(p->'exclude_sources') > 0 then array(select jsonb_array_elements_text(p->'exclude_sources')) end as exclude_sources,
      case when jsonb_typeof(p->'universities') = 'array' and jsonb_array_length(p->'universities') > 0 then array(select jsonb_array_elements_text(p->'universities')) end as universities,
      nullif(p->>'from', '')::timestamptz as from_at,
      nullif(p->>'to', '')::timestamptz as to_at,
      case when p ? 'answers' and jsonb_typeof(p->'answers') = 'object' then p->'answers' end as answers,
      nullif(p->>'missing', '')::boolean as missing,
      case when jsonb_typeof(p->'call_results') = 'array' and jsonb_array_length(p->'call_results') > 0 then array(select jsonb_array_elements_text(p->'call_results')) end as call_results,
      case when jsonb_typeof(p->'exclude_call_results') = 'array' and jsonb_array_length(p->'exclude_call_results') > 0 then array(select jsonb_array_elements_text(p->'exclude_call_results')) end as exclude_call_results,
      nullif(p->>'returned', '')::boolean as returned,
      nullif(p->>'overdue', '')::boolean as overdue,
      coalesce(nullif(p->>'overdue_shortlist_days', '')::int, 14) as overdue_shortlist_days,
      coalesce(nullif(p->>'overdue_sent_days', '')::int, 7) as overdue_sent_days,
      case when jsonb_typeof(p->'folder_ids') = 'array' and jsonb_array_length(p->'folder_ids') > 0 then array(select jsonb_array_elements_text(p->'folder_ids'))::uuid[] end as folder_ids,
      coalesce(nullif(p->>'archived', ''), 'exclude') as archived,
      nullif(btrim(coalesce(p->>'search', '')), '') as search,
      case when jsonb_typeof(p->'search_ids') = 'array' and jsonb_array_length(p->'search_ids') > 0 then array(select jsonb_array_elements_text(p->'search_ids'))::uuid[] end as search_ids,
      case when p ? 'candidate_ids' then array(select jsonb_array_elements_text(p->'candidate_ids'))::uuid[] end as candidate_ids
  )
  select c.id
  from public.ats_candidates c
  cross join pr
  where
    -- the Talent Acquisition fence, by person
    (not pr.hide_hr_people or (
      coalesce(c.declared_role_family, '') not in ('hr_section_head', 'talent_acquisition', 'personnel', 'human_resources')
      and not exists (
        select 1 from public.ats_candidate_placements hp
        where hp.candidate_id = c.id and hp.role_tab in ('hr_section_head', 'talent_acquisition', 'personnel')
      )
    ))
    -- the tab: only a WHOLE placement files a CV (owner, 2026-11-15); without one it is Needs placing
    and (
      case
        when pr.tab is null then (
          exists (select 1 from public.ats_candidate_placements ap
                  where ap.candidate_id = c.id and ap.role_tab = any(pr.allowed_tabs)
                    and (case ap.role_tab when 'medical_rep' then nullif(btrim(coalesce(ap.region_code, '')), '') is not null and nullif(btrim(coalesce(ap.area_code, '')), '') is not null when 'district_manager' then nullif(btrim(coalesce(ap.region_code, '')), '') is not null else true end))
          or ('needs_placing' = any(pr.allowed_tabs)
              and not exists (select 1 from public.ats_candidate_placements np
                              where np.candidate_id = c.id
                                and (case np.role_tab when 'medical_rep' then nullif(btrim(coalesce(np.region_code, '')), '') is not null and nullif(btrim(coalesce(np.area_code, '')), '') is not null when 'district_manager' then nullif(btrim(coalesce(np.region_code, '')), '') is not null else true end)))
        )
        when pr.tab = 'needs_placing' then (
          'needs_placing' = any(pr.allowed_tabs)
          and not exists (select 1 from public.ats_candidate_placements np
                          where np.candidate_id = c.id
                            and (case np.role_tab when 'medical_rep' then nullif(btrim(coalesce(np.region_code, '')), '') is not null and nullif(btrim(coalesce(np.area_code, '')), '') is not null when 'district_manager' then nullif(btrim(coalesce(np.region_code, '')), '') is not null else true end))
        )
        else (
          pr.tab = any(pr.allowed_tabs)
          and exists (
            select 1 from public.ats_candidate_placements tp
            where tp.candidate_id = c.id
              and tp.role_tab = pr.tab
              and (case tp.role_tab when 'medical_rep' then nullif(btrim(coalesce(tp.region_code, '')), '') is not null and nullif(btrim(coalesce(tp.area_code, '')), '') is not null when 'district_manager' then nullif(btrim(coalesce(tp.region_code, '')), '') is not null else true end)
              and (
                pr.region is null
                or (pr.region = 'unspecified' and (
                      (tp.role_tab = 'medical_rep' and tp.area_code is null)
                      or (tp.role_tab <> 'medical_rep' and tp.region_code is null)))
                or (pr.region <> 'unspecified' and tp.region_code = pr.region
                    and (tp.role_tab <> 'medical_rep' or tp.area_code is not null))
              )
              and (pr.area is null or tp.area_code = pr.area)
          )
        )
      end
    )
    and (case pr.archived
           when 'only' then c.archived_at is not null
           when 'include' then true
           else c.archived_at is null
         end)
    and (pr.statuses is null or c.status = any(pr.statuses))
    -- hide: a candidate with no status reads as 'new', the same key ats_workspace_counts uses
    and (pr.exclude_statuses is null or coalesce(c.status, 'new') <> all(pr.exclude_statuses))
    and (pr.sources is null or (
      case
        when lower(coalesce(c.source, '')) in ('whatsapp', 'email', 'website', 'facebook', 'interview_calendar') then lower(c.source)
        else 'other'
      end
    ) = any(pr.sources))
    and (pr.exclude_sources is null or (
      case
        when lower(coalesce(c.source, '')) in ('whatsapp', 'email', 'website', 'facebook', 'interview_calendar') then lower(c.source)
        else 'other'
      end
    ) <> all(pr.exclude_sources))
    -- the university the CV names, whatever its spelling (24 Dec 2026)
    and (pr.universities is null or c.university_keys && pr.universities)
    and (pr.from_at is null or c.created_at >= pr.from_at)
    and (pr.to_at is null or c.created_at < pr.to_at)
    -- an answer matches a ticked value however it was capitalised, spaced or quoted, and a salary
    -- matches its band ("band:15000_19999"), read by ats_salary_band (19 Dec 2026 walk-through)
    and (pr.answers is null or not exists (
      select 1 from jsonb_each(pr.answers) a
      cross join lateral (select public.ats_candidate_answer_value(c, a.key) as v) av
      where jsonb_typeof(a.value) = 'array'
        and jsonb_array_length(a.value) > 0
        and not (
          (av.v is null and a.value ? '__missing__')
          or (av.v is not null and exists (
            select 1 from jsonb_array_elements_text(a.value) w(x)
            where public.ats_answer_norm(w.x) = public.ats_answer_norm(av.v)
               or (w.x like 'band:%' and w.x = 'band:' || public.ats_salary_band(av.v))
          ))
        )
    ))
    and (pr.missing is null
         or (pr.missing and coalesce(cardinality(c.missing_answer_keys), 0) > 0)
         or (not pr.missing and c.missing_answer_keys is not null and cardinality(c.missing_answer_keys) = 0))
    and (pr.call_results is null or exists (
      select 1 from (
        select r.result from public.ats_candidate_call_results r
        where r.candidate_id = c.id
        order by r.created_at desc, r.id desc
        limit 1
      ) latest
      where latest.result = any(pr.call_results)
    ))
    -- hide: only the LATEST call result counts; a candidate never called stays in
    and (pr.exclude_call_results is null or not exists (
      select 1 from (
        select r.result from public.ats_candidate_call_results r
        where r.candidate_id = c.id
        order by r.created_at desc, r.id desc
        limit 1
      ) latest
      where latest.result = any(pr.exclude_call_results)
    ))
    and (pr.returned is null
         or (pr.returned = exists (select 1 from public.ats_v_candidate_returns rv where rv.candidate_id = c.id)))
    and (pr.overdue is null or pr.overdue = (
      (c.status = 'shortlisted'
        and coalesce(c.status_changed_at, c.created_at) < now() - make_interval(days => pr.overdue_shortlist_days))
      or (c.status = 'sent_to_manager'
        and coalesce(
              (select max(s.sent_at) from public.ats_candidate_manager_sends s where s.candidate_id = c.id),
              c.status_changed_at, c.created_at
            ) < now() - make_interval(days => pr.overdue_sent_days))
    ))
    and (pr.folder_ids is null or exists (
      select 1 from public.ats_cv_folder_items fi
      where fi.candidate_id = c.id and fi.folder_id = any(pr.folder_ids)
    ))
    and (pr.candidate_ids is null or c.id = any(pr.candidate_ids))
    and (pr.search is null and pr.search_ids is null
      or (pr.search is not null and (
            c.full_name ilike '%' || pr.search || '%'
            -- Arabic spelled either way: احمد finds أحمد, ى/ي and ة/ه alike (19 Dec 2026 walk-through)
            or public.phx_arabic_fold(c.full_name) like '%' || public.phx_arabic_fold(pr.search) || '%'
            or c.email_norm ilike '%' || lower(pr.search) || '%'
            or (length(regexp_replace(pr.search, '\D', '', 'g')) >= 4
                and c.phone_norm like '%' || regexp_replace(pr.search, '\D', '', 'g') || '%')
          ))
      or (pr.search_ids is not null and c.id = any(pr.search_ids)))
$function$;

create or replace function public.ats_workspace_counts(p jsonb)
 returns jsonb
 language sql
 stable
 set search_path to ''
as $function$
  with
  base_tabs as (select id from public.ats_workspace_filter(p - 'tab' - 'region' - 'area') as f(id)),
  tab_rows as (
    select pl.role_tab as k, count(distinct pl.candidate_id) as n
    from public.ats_candidate_placements pl
    join base_tabs b on b.id = pl.candidate_id
    where pl.role_tab = any(coalesce(array(select jsonb_array_elements_text(coalesce(p->'allowed_tabs', '[]'::jsonb))), '{}'::text[]))
      and (case pl.role_tab when 'medical_rep' then nullif(btrim(coalesce(pl.region_code, '')), '') is not null and nullif(btrim(coalesce(pl.area_code, '')), '') is not null when 'district_manager' then nullif(btrim(coalesce(pl.region_code, '')), '') is not null else true end)
    group by pl.role_tab
    union all
    select 'needs_placing', count(*)
    from base_tabs b
    where 'needs_placing' = any(coalesce(array(select jsonb_array_elements_text(coalesce(p->'allowed_tabs', '[]'::jsonb))), '{}'::text[]))
      and not exists (select 1 from public.ats_candidate_placements np
                      where np.candidate_id = b.id
                        and (case np.role_tab when 'medical_rep' then nullif(btrim(coalesce(np.region_code, '')), '') is not null and nullif(btrim(coalesce(np.area_code, '')), '') is not null when 'district_manager' then nullif(btrim(coalesce(np.region_code, '')), '') is not null else true end))
  ),
  base_place as (select id from public.ats_workspace_filter(p - 'region' - 'area') as f(id)),
  place_rows as (
    select
      case
        when pl.role_tab = 'medical_rep' and pl.area_code is null then 'unspecified'
        when pl.region_code is null then 'unspecified'
        else pl.region_code
      end as region_key,
      case when pl.role_tab = 'medical_rep' then pl.area_code end as area_key,
      count(distinct pl.candidate_id) as n
    from public.ats_candidate_placements pl
    join base_place b on b.id = pl.candidate_id
    where pl.role_tab = nullif(p->>'tab', '')
      and (case pl.role_tab when 'medical_rep' then nullif(btrim(coalesce(pl.region_code, '')), '') is not null and nullif(btrim(coalesce(pl.area_code, '')), '') is not null when 'district_manager' then nullif(btrim(coalesce(pl.region_code, '')), '') is not null else true end)
    group by 1, 2
  ),
  base_status as (select id from public.ats_workspace_filter(p - 'statuses' - 'exclude_statuses') as f(id)),
  status_rows as (
    select coalesce(c.status, 'new') as k, count(*) as n
    from public.ats_candidates c join base_status b on b.id = c.id
    group by 1
  ),
  base_university as (select id from public.ats_workspace_filter(p - 'universities') as f(id)),
  university_rows as (
    select u.k, count(*) as n
    from public.ats_candidates c join base_university b on b.id = c.id
    cross join lateral unnest(c.university_keys) as u(k)
    group by u.k
  ),
  funnel as (
    select
      count(*) as received,
      count(*) filter (where c.status in ('shortlisted', 'sent_to_manager', 'hired')
        or exists (select 1 from public.ats_candidate_status_events e where e.candidate_id = c.id and e.to_status = 'shortlisted')) as shortlisted,
      count(*) filter (where exists (select 1 from public.ats_candidate_manager_sends s where s.candidate_id = c.id)
        or c.status = 'sent_to_manager') as sent_to_manager,
      count(*) filter (where exists (select 1 from public.ats_interview_bookings ib where ib.candidate_id = c.id and ib.starts_at < now())) as interviewed,
      count(*) filter (where c.offer_id is not null) as offered,
      count(*) filter (where c.status = 'hired') as hired
    from public.ats_candidates c join base_status b on b.id = c.id
  )
  select jsonb_build_object(
    'total', (select count(*) from public.ats_workspace_filter(p)),
    'by_tab', coalesce((select jsonb_object_agg(k, n) from tab_rows), '{}'::jsonb),
    'by_place', coalesce((select jsonb_agg(jsonb_build_object('region', region_key, 'area', area_key, 'n', n)) from place_rows), '[]'::jsonb),
    'by_status', coalesce((select jsonb_object_agg(k, n) from status_rows), '{}'::jsonb),
    'by_university', coalesce((select jsonb_object_agg(k, n) from university_rows), '{}'::jsonb),
    'funnel', (select to_jsonb(funnel) from funnel)
  )
$function$;

commit;
