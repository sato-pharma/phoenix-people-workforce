-- clinical_trials_watch_more_words
--
-- WHAT THIS CHANGES: data only. Adds the missing names to seven products on the Clinical Trials list, and asks
--   for every product to be read again from the start (last_checked_at becomes null, no trial is deleted here).
-- WHY: compared with the registry on 2026-12-23, real trials were missed because their sponsors write the disease
--   another way ("cognitive dysfunction", "knee arthritis"). The search itself changed the same day, so the
--   finished studies it no longer wants leave on that first read.
-- ROLLBACK: run the same updates with the two word lists swapped. A product whose words a person has changed since
--   the first migration is left alone in both directions.

begin;

update public.clinical_trial_watches as watch
set ingredient_terms = words.new_ingredients,
    disease_terms = words.new_diseases,
    updated_at = now()
from (values
  ('Rispadex', '{risperidone}'::text[], '{risperidone}'::text[],
    '{schizophrenia,bipolar disorder}'::text[], '{schizophrenia,bipolar disorder,bipolar depression}'::text[]),
  ('Tebofortin', '{ginkgo}', '{ginkgo}',
    '{dementia,alzheimer disease,cognitive impairment}', '{dementia,alzheimer disease,cognitive impairment,cognitive dysfunction,cognitive decline}'),
  ('Saginko', '{ginkgo}', '{ginkgo}',
    '{tinnitus,vertigo}', '{tinnitus,vertigo,meniere disease}'),
  ('Ivyronc', '{ivy leaf,hedera helix}', '{ivy leaf,hedera helix}',
    '{cough,bronchitis}', '{cough,coughing,bronchitis}'),
  ('Guamusin', '{guaifenesin}', '{guaifenesin,mucinex}',
    '{common cold}', '{common cold}'),
  ('Tigogrow', '{docosahexaenoic acid,omega-3}', '{docosahexaenoic acid,omega-3,dha supplementation,fish oil}',
    '{child malnutrition,growth failure,stunting}', '{child malnutrition,growth failure,stunting}'),
  ('Royanoxicam', '{lornoxicam}', '{lornoxicam}',
    '{osteoarthritis}', '{osteoarthritis,degenerative arthritis,knee arthritis}')
) as words (product_name, old_ingredients, new_ingredients, old_diseases, new_diseases)
where watch.product_name = words.product_name
  and watch.ingredient_terms = words.old_ingredients
  and watch.disease_terms = words.old_diseases;

update public.clinical_trial_watches set last_checked_at = null where last_checked_at is not null;

commit;
