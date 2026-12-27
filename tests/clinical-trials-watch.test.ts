import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { JOBS } from "../scripts/cronjob-sync.mjs";
import { permissionMatrix, type AccessContext, type PhoenixRole } from "../src/lib/auth/permissions.ts";
import { tellClinicalTrialsNews, trialNoticesFor, type TrialNotice } from "../src/lib/clinical-trials/notify.ts";
import { carriesTerm, diseaseQuery, findTrialsForWatch, ingredientQuery, isYardstickStudy, namesIngredient, readStudy, readTrialsById, type RegistryReader } from "../src/lib/clinical-trials/registry-api.ts";
import { buildBoard, filterQuery, ownedWatchIds, groupTrials, phaseLabel, readFilters, readTerms, readWatchInput, trialBrief, trialDateLabel, trialDates, trialNews, trialWhen, TRIALS_PER_PAGE, whoRunsItHere } from "../src/lib/clinical-trials/rules.ts";
import { confirmTrialWatch, loadClinicalTrialsPage, refreshClinicalTrials, saveTrialWatch, trialUpsertRow } from "../src/lib/clinical-trials/service.ts";
import { ClinicalTrialsError, type RegistryTrial, type StoredTrial, type TrialWatch } from "../src/lib/clinical-trials/types.ts";
import { resolveEmployeePortalNavVisibility } from "../src/lib/employee-portal/navigation.ts";
import { INTEGRATIONS } from "../src/lib/integrations/registry.ts";
import { resolveNotificationPolicy } from "../src/lib/notifications/policy.ts";
import { findJobSchedule } from "../src/lib/observability/job-schedule.ts";
import { findAccessRegistryEntry } from "../src/lib/security/access-registry.ts";
import { stripComments } from "./support/comment-strip.ts";
import { withPostgrestStandIn, type StandIn } from "./support/postgrest-stand-in.ts";

// Clinical Trials (owner, 2026-12-22). Every registry answer here comes from a fake fetch: no network, no database.

const TODAY = "2026-12-22";

type Site = { country: string; facility?: string; city?: string };
type Official = { name: string; affiliation?: string; role?: string };

function study(input: {
  id: string;
  title?: string;
  status?: string;
  conditions?: string[];
  drugs?: string[];
  mesh?: string[];
  sponsorClass?: string;
  countries?: string[];
  sites?: Site[];
  officials?: Official[];
  responsibleParty?: { investigatorFullName?: string; investigatorAffiliation?: string };
}) {
  return {
    derivedSection: { conditionBrowseModule: { meshes: (input.mesh ?? []).map((term) => ({ term })) } },
    protocolSection: {
      armsInterventionsModule: { interventions: (input.drugs ?? ["Drug X"]).map((name) => ({ name })) },
      conditionsModule: { conditions: input.conditions ?? [] },
      contactsLocationsModule: { locations: input.sites ?? (input.countries ?? []).map((country) => ({ country })), overallOfficials: input.officials },
      designModule: { phases: ["PHASE2", "PHASE3"], studyType: "INTERVENTIONAL" },
      identificationModule: { briefTitle: input.title ?? "A trial", nctId: input.id },
      sponsorCollaboratorsModule: { leadSponsor: { class: input.sponsorClass ?? "INDUSTRY", name: "Sponsor" }, responsibleParty: input.responsibleParty },
      statusModule: { lastUpdatePostDateStruct: { date: "2026-12-01" }, overallStatus: input.status ?? "RECRUITING", startDateStruct: { date: "2026-05" }, studyFirstPostDateStruct: { date: "2026-12-10" } },
    },
  };
}

/** A registry that answers from memory, and is asked again at once instead of after its real waits. */
function answering(answer: (url: URL) => { status?: number; body: unknown }): { reader: RegistryReader; asked: URL[] } {
  const asked: URL[] = [];
  const fetchImpl = (async (input: unknown) => {
    const url = new URL(String(input));
    asked.push(url);
    const { body, status } = answer(url);
    return new Response(JSON.stringify(body), { status: status ?? 200 });
  }) as typeof fetch;
  return { asked, reader: { fetchImpl, waitsMs: [0, 0] } };
}

function trial(change: Partial<StoredTrial> = {}): StoredTrial {
  const base = readStudy(study({ id: "NCT00000001" }))!.trial;
  return { ...base, matches: [{ kind: "disease", watchId: "a" }], previousStatus: null, statusChangedAt: null, ...change };
}

function watch(id: string, change: Partial<TrialWatch> = {}): TrialWatch {
  const read = { confirmedAt: null, confirmedByHrId: null, lastCheckedAt: null, lastError: null };
  return { active: true, childrenOnly: false, diseaseTerms: ["epilepsy"], id, ingredientTerms: [], leaveOutTerms: [], line: null, productCodes: [], productName: id.toUpperCase(), ...read, ...change };
}

export async function runClinicalTrialsReaderTests() {
  // The registry reads "Parkinson disease" as "PD" and answers with PD-1 cancer trials: those are dropped here.
  const { asked, reader } = answering((url) => {
    if (url.searchParams.get("query.intr")) {
      const yardstick = study({ conditions: ["Healthy"], drugs: ["Drug X", "Rasagiline"], id: "NCT00000004", title: "Drug X in healthy adults" });
      return { body: { studies: [study({ conditions: ["Parkinson's Disease"], drugs: ["Rasagiline 1 mg"], id: "NCT00000003" }), yardstick] } };
    }
    if (!url.searchParams.get("pageToken")) {
      return { body: { nextPageToken: "two", studies: [study({ conditions: ["Lung Cancer"], id: "NCT00000001", mesh: ["Parkinson Disease"], title: "PD-1 antibody" }), study({ conditions: ["Parkinson's Disease"], id: "NCT00000002" })] } };
    }
    return { body: { studies: [study({ conditions: ["Parkinson Disease"], drugs: ["Rasagiline"], id: "NCT00000003" })] } };
  });
  const found = await findTrialsForWatch(watch("a", { diseaseTerms: ["parkinson disease"], ingredientTerms: ["rasagiline"] }), TODAY, reader);
  assert.deepEqual([...found.keys()].sort(), ["NCT00000002", "NCT00000003"], "a trial is kept only when its own disease or drug carries our words");
  assert.equal(found.get("NCT00000003")?.kind, "ingredient", "the same ingredient wins over the same disease");
  assert.equal(asked.filter((url) => url.searchParams.get("pageToken") === "two").length, 1, "the second page is read");
  for (const url of asked) assert.equal(url.origin + url.pathname, "https://clinicaltrials.gov/api/v2/studies");

  // Asked in the registry's own way, never word for word: the exact-word search lost 35 of 96 Parkinson's trials.
  const disease = asked.find((url) => url.searchParams.get("query.cond"))!;
  assert.equal(disease.searchParams.get("query.cond"), "(parkinson disease)");
  assert.ok(!disease.searchParams.get("query.term")!.includes("parkinson"), "the words go to the registry's own disease search");

  // Sold for the chest, not for tuberculosis: a leave-out word beats both the ingredient and the disease.
  const chest = answering(() => ({
    body: {
      studies: [
        study({ conditions: ["Pneumonia"], drugs: ["Moxifloxacin"], id: "NCT00000001" }),
        study({ conditions: ["Pneumonia", "Pulmonary Tuberculosis"], drugs: ["Moxifloxacin"], id: "NCT00000002" }),
        study({ conditions: ["Pneumonia"], drugs: ["Moxifloxacin eye drops"], id: "NCT00000003" }),
      ],
    },
  }));
  const chestWords = watch("a", { diseaseTerms: ["pneumonia"], ingredientTerms: ["moxifloxacin"] });
  assert.equal((await findTrialsForWatch(chestWords, TODAY, chest.reader)).size, 3);
  assert.deepEqual([...(await findTrialsForWatch({ ...chestWords, leaveOutTerms: ["tuberculosis", "eye"] }, TODAY, chest.reader)).keys()], ["NCT00000001"]);
  assert.ok(chest.asked.every((url) => !/tuberculosis|eye/i.test(decodeURIComponent(url.search))), "the words to leave out are ours, never sent to the registry");

  const broken = answering(() => ({ body: { error: "changed" } }));
  await assert.rejects(findTrialsForWatch(watch("a"), TODAY, broken.reader), /no list of trials/, "a changed answer is never read as no trials");
  const down = answering(() => ({ body: {}, status: 503 }));
  await assert.rejects(findTrialsForWatch(watch("a"), TODAY, down.reader), /503/);
  assert.equal(down.asked.length, 3, "a busy registry is asked three times in all");
  const refused = answering(() => ({ body: {}, status: 400 }));
  await assert.rejects(findTrialsForWatch(watch("a"), TODAY, refused.reader), /400/);
  assert.equal(refused.asked.length, 1, "a question it refuses is not repeated");
  let calls = 0;
  const blinking = answering(() => ((calls += 1) === 1 ? { body: {}, status: 502 } : { body: { studies: [study({ conditions: ["Epilepsy"], id: "NCT00000001" })] } }));
  assert.equal((await findTrialsForWatch(watch("a"), TODAY, blinking.reader)).size, 1, "one bad answer does not cost the read");
  const endless = answering(() => ({ body: { nextPageToken: "again", studies: [] } }));
  await assert.rejects(findTrialsForWatch(watch("a"), TODAY, endless.reader), (error) => error instanceof ClinicalTrialsError && /1,000 trials.*narrower/.test(error.message), "words that are too broad are refused, never cut short");

  const byId = answering(() => ({ body: { studies: [study({ id: "NCT00000009", status: "TERMINATED" })] } }));
  const named = await readTrialsById(["NCT00000009", "NCT00000008"], byId.reader);
  assert.deepEqual([named.trials.map((item) => item.status), named.missing], [["TERMINATED"], ["NCT00000008"]], "a trial taken down is told apart");
  assert.equal(byId.asked[0]?.searchParams.get("filter.ids"), "NCT00000009,NCT00000008");
  await assert.rejects(readTrialsById(["1", "2", "3", "4"].map((last) => `NCT0000000${last}`), answering(() => ({ body: { studies: [] } })).reader), /0 of 4/, "an empty answer is never four trials taken down");

  for (const text of ["Parkinson's Disease", "Parkinson’s Disease", "Parkinson´s disease", "Parkinsons Disease", "Disease, Parkinson"]) {
    assert.ok(carriesTerm([text], ["parkinson disease"]), text);
  }
  assert.ok(carriesTerm(["Ménière's Disease"], ["meniere disease"]) && carriesTerm(["Bipolar I Disorder"], ["bipolar disorder"]));
  // Moxifloxacin is the yardstick of heart-rhythm studies on healthy people: those say nothing about ours.
  const yardstick = (title: string, conditions: string[] = [], interventions = ["Drug X", "Moxifloxacin", "Placebo"]) => isYardstickStudy({ conditions, interventions, title }, ["moxifloxacin"]);
  assert.deepEqual(
    [yardstick("A Study of Drug X on Cardiac Repolarization"), yardstick("Drug X in Adults", ["Healthy Volunteers"]), yardstick("Moxifloxacin in Healthy Adults"), yardstick("Shorter Treatment of Tuberculosis", ["Tuberculosis"])],
    [true, true, false, false],
  );
  assert.equal(yardstick("One Dose in Healthy Adults", [], ["Moxifloxacin 400 mg", "Placebo"]), false, "a study that gives nothing but our ingredient is about it");
  assert.ok(carriesTerm(["Impairment, Cognitive"], ["cognitive impairment"]));
  assert.ok(carriesTerm(["Seizures"], ["seizure"]) && carriesTerm(["Partial Seizure"], ["seizures"]));
  assert.ok(!carriesTerm(["Urinary retention", "Tract infection"], ["urinary tract infection"]), "the words must sit in one text");
  assert.equal(ingredientQuery(watch("a"), TODAY), null);
  assert.match(ingredientQuery(watch("a", { ingredientTerms: ["topiramate"] }), TODAY)!["query.term"], /RANGE\[2025-12-22,MAX\]/);
  assert.match(diseaseQuery(watch("a", { childrenOnly: true }))!["query.term"], /AREA\[LocationCountry\]Egypt.*AREA\[StdAge\]CHILD/);
  // A sponsor registers our ingredient under a code, a foreign brand, a plural or a slip of the pen (6,240 trials read, 27 Dec 2026).
  for (const [written, ingredient, ours] of [
    ["Prospan Cough Liquid", "ivy leaf", true],
    ["Dried ivy leaves extract", "ivy leaf", true],
    ["VI-0521", "topiramate", true],
    ["Topirmate 50 mg", "topiramate", true],
    ["TVP-1012 1 mg", "rasagiline", true],
    ["EGb 761®", "ginkgo", true],
    ["Gingko biloba", "ginkgo", true],
    ["Project IVY", "ivy leaf", false],
    ["Phentermine", "topiramate", false],
    ["Selegiline", "rasagiline", false],
    ["Soy milk", "infant formula", false],
  ] as const) assert.equal(namesIngredient([written], [ingredient]), ours, `${written} and ${ingredient}`);
  assert.ok(namesIngredient(["DHA 200 mg"], ["dha supplementation"]) && !namesIngredient(["DHA-piperaquine for malaria"], ["dha supplementation"]), "DHA is also a malaria medicine");
  const asksAll = ingredientQuery(watch("a", { ingredientTerms: ["ivy leaf"] }), TODAY)!["query.intr"]!;
  assert.match(asksAll, /\(ivy leaf\).*\(ivy leaves\).*\(Prospan\)/, "the registry is asked for every name");
  assert.doesNotMatch(asksAll, /[^\x20-\x7e]/, "in English letters only");

  assert.equal(readStudy(study({ id: "NCT1" })), null);
  const read = readStudy(study({ countries: ["Egypt", "Egypt", "Canada"], id: "NCT00000001", title: "A &amp; B" }))!.trial;
  assert.deepEqual([read.title, read.countries, read.startDate], ["A & B", ["Canada", "Egypt"], "2026-05"]);

  // Who runs it here: the Egyptian hospitals with their city written once, and the lead researcher.
  const here = readStudy(
    study({
      id: "NCT00000001",
      officials: [{ name: "The Chair", role: "STUDY_CHAIR" }, { affiliation: "Assiut University", name: "Mona Ali, MD", role: "PRINCIPAL_INVESTIGATOR" }],
      sites: [
        { city: "Cairo", country: "Egypt", facility: "Cairo University Hospitals" },
        { city: "Asyut", country: "Egypt", facility: "Assiut University hospital" },
        { city: "Asyut", country: "Egypt", facility: "Assiut University hospital" },
        { city: "Tanta", country: "Egypt" },
        { city: "Lyon", country: "France", facility: "Hospices Civils" },
      ],
    }),
  )!.trial;
  assert.deepEqual(here.egyptSites, ["Cairo University Hospitals", "Assiut University hospital, Asyut", "Tanta"]);
  assert.deepEqual([here.leadResearcher, here.leadAffiliation], ["Mona Ali, MD", "Assiut University"], "the principal investigator before any other official");
  const party = { investigatorAffiliation: "Tanta University", investigatorFullName: "Mona Ali" };
  const lead = (officials: Official[]) => readStudy(study({ id: "NCT00000001", officials, responsibleParty: party }))!.trial.leadResearcher;
  assert.deepEqual([lead([]), lead([{ name: "mona ali" }]), lead([{ name: "Omar Said" }])], ["Mona Ali", "Mona Ali", "Omar Said"], "a name typed in small letters is taken from where it is written properly");
}

export function runClinicalTrialsBoardTests() {
  const products = [
    { id: "ivyronc", line: "Pedia", productCodes: ["IV001"] },
    { id: "saginko", line: "Anti Infective", productCodes: ["SA001"] },
    { id: "osteosat", line: "Anti Infective", productCodes: ["OS001"] },
  ];
  const owned = (codes: string[] | null, lines: string[]) =>
    [...ownedWatchIds(products, { allowedLineNames: new Set(lines), allowedProductCodes: codes && new Set(codes) })];
  assert.deepEqual(owned(["IV001", "OS001"], ["Pedia", "Anti infective"]), ["ivyronc", "osteosat"], "the products on the login win over its lines");
  assert.deepEqual(owned(null, ["Anti infective"]), ["saginko", "osteosat"], "a login with no product list owns its line, however the line is spelt");
  assert.deepEqual(owned([], ["Pedia"]), []);
  const trials = [
    trial({ countries: ["Egypt"], nctId: "NCT00000001" }),
    trial({ firstPosted: "2020-01-01", matches: [{ kind: "ingredient", watchId: "b" }], nctId: "NCT00000002", sponsorClass: "OTHER" }),
    trial({ firstPosted: "2020-01-01", nctId: "NCT00000003", previousStatus: "RECRUITING", status: "TERMINATED", statusChangedAt: "2026-12-20T07:00:00Z" }),
    trial({ matches: [{ kind: "disease", watchId: "off" }], nctId: "NCT00000004" }),
  ];
  const watches = [watch("a"), watch("b"), watch("off", { active: false })];
  const board = (params: Record<string, string>, seen = watches) => buildBoard({ filters: readFilters(params, seen), todayIso: TODAY, trials, watches: seen });

  assert.deepEqual(board({}).figures, { changed: 1, egypt: 1, fresh: 1, live: 2, oursInEgypt: 0 }, "a product no longer followed is counted nowhere");
  assert.equal(board({}).total, 2, "the list opens on what is running");
  // Every figure's link lists exactly the number it shows.
  assert.equal(board({ egypt: "1" }).total, 1);
  assert.equal(board({ recent: "new", status: "all" }).total, 1);
  assert.equal(board({ recent: "changed", status: "all" }).total, 1);
  const onlyB = [watch("b")];
  assert.deepEqual([board({}, onlyB).rows.map((row) => row.nctId), board({}, onlyB).figures.live], [["NCT00000002"], 1], "a Product Manager's figures and list hold their own products alone");
  assert.equal(board({ product: "a" }, onlyB).rows[0]?.nctId, "NCT00000002", "a colleague's product in the address opens nothing of theirs");
  assert.equal(board({ sponsor: "company", status: "all" }).total, 2);
  assert.equal(board({ kind: "ingredient" }).total, 1);

  // Egypt with our ingredient first, then the rest of Egypt, then our ingredient abroad, then every other trial.
  const placed = (nctId: string, countries: string[], kind: "ingredient" | "disease", change: Partial<StoredTrial> = {}) => trial({ countries, matches: [{ kind, watchId: "a" }], nctId, ...change });
  const ordered = [
    placed("NCT00000011", ["France"], "disease", { lastUpdatePosted: "2026-12-21" }),
    placed("NCT00000012", ["France"], "ingredient", { lastUpdatePosted: "2026-12-20" }),
    placed("NCT00000013", ["Egypt"], "disease", { lastUpdatePosted: "2026-12-19" }),
    placed("NCT00000014", ["Egypt"], "ingredient", { egyptSites: ["Assiut University hospital, Asyut"], lastUpdatePosted: "2026-12-18", leadResearcher: "Mona Ali" }),
    placed("NCT00000015", ["Egypt"], "ingredient", { lastUpdatePosted: "2026-12-17", status: "COMPLETED" }),
  ];
  const list = (params: Record<string, string>) => buildBoard({ filters: readFilters(params, watches), todayIso: TODAY, trials: ordered, watches });
  assert.deepEqual(list({ status: "all" }).rows.map((row) => row.nctId.slice(-2)), ["14", "15", "13", "12", "11"], "Egypt, then our ingredient, then the latest update");
  assert.deepEqual(
    groupTrials(list({ status: "all" }).rows).map((group) => [group.label, group.rows.map((row) => row.nctId.slice(-2)).join()]),
    [["In Egypt, our ingredient", "14,15"], ["In Egypt, other treatments for the same diseases", "13"], ["Abroad, our ingredient", "12"], ["Abroad, other treatments for the same diseases", "11"]],
    "where it runs and whose medicine it tests are said once, above the rows",
  );
  assert.equal(list({}).figures.oursInEgypt, 2, "a finished trial of our ingredient in Egypt still has a researcher to meet");
  assert.equal(list({ egypt: "1", kind: "ingredient", status: "all" }).total, 2, "and its figure's link lists it");
  assert.deepEqual([list({ q: "assiut" }).total, list({ q: "mona ali" }).total], [1, 1], "a hospital or a researcher can be searched");

  // Owner, 2026-12-27: "I should not have to write it exactly for Phoenix to read it".
  const named = [watch("a", { ingredientTerms: ["topiramate"], productName: "Conviban" }), watch("b", { ingredientTerms: ["rasagiline"], productName: "Rasagil" })];
  const carried = [placed("NCT00000021", ["France"], "ingredient"), placed("NCT00000022", ["France"], "disease"), trial({ matches: [{ kind: "ingredient", watchId: "b" }], nctId: "NCT00000023" })];
  const search = (q: string) => buildBoard({ filters: readFilters({ q }, named), todayIso: TODAY, trials: carried, watches: named }).rows.map((row) => row.nctId.slice(-2)).sort();
  for (const typed of ["Conviban", "كونفيبان", "الكونفيبان", "konviban", "convipan"]) assert.deepEqual(search(typed), ["21", "22"], `${typed}: every trial of the product`);
  for (const typed of ["Topamax", "topirmate", "توباماكس"]) assert.deepEqual(search(typed), ["21"], `${typed}: the trials of its ingredient`);
  assert.deepEqual(search("aspirin"), []);

  // One line that says what a trial is, before its long title.
  const byId = new Map(named.map((item) => [item.id, item]));
  assert.equal(trialBrief(trial({ conditions: ["Migraine"], interventions: ["Topiramate 50 mg"], matches: [{ kind: "ingredient", watchId: "a" }], title: "A Study" }), byId), "Topiramate for Migraine");
  assert.equal(trialBrief(trial({ conditions: ["Epilepsy"], interventions: ["Placebo", "Drug X: 10 mg a day"], matches: [{ kind: "disease", watchId: "a" }], title: "A Study" }), byId), "Drug X for epilepsy");

  const here = (change: Partial<StoredTrial>) => whoRunsItHere(trial({ countries: ["Egypt"], egyptSites: ["Sohag university"], leadResearcher: "Mona Ali, MD, Department of Medicine", sponsor: "Sohag University", ...change }));
  assert.deepEqual(here({}), { lead: "Mona Ali", sites: [] }, "a university that sponsors and hosts is named once, and a person is a name");
  assert.deepEqual(here({ egyptSites: ["Sohag University hospital, Sohag", "Sohag Heart Center"] }).sites, ["Sohag Heart Center"]);
  assert.deepEqual(here({ countries: ["France"] }), { lead: null, sites: [] }, "a researcher abroad is nobody a Product Manager here can visit");

  const many = Array.from({ length: TRIALS_PER_PAGE + 1 }, (_, index) => trial({ nctId: `NCT1${String(index).padStart(7, "0")}` }));
  const last = buildBoard({ filters: readFilters({ page: "9" }, watches), todayIso: TODAY, trials: many, watches });
  assert.deepEqual([last.page, last.pages, last.rows.length], [2, 2, 1]);
  assert.equal(filterQuery(readFilters({ page: "3", q: "topiramate" }, watches), { egypt: true }), "product=all&egypt=1&q=topiramate");

  assert.equal(phaseLabel(trials[0]!), "Phase 2 and phase 3");
  const dates = (status: string, startDate: string | null, completionDate: string | null) => Object.values(trialDates({ completionDate, startDate, status }, TODAY)).sort();
  assert.deepEqual(dates("RECRUITING", "2026-05", "2027-01-10"), ["Ends 10 Jan 2027", "Started May 2026"]);
  assert.deepEqual(dates("COMPLETED", "2024-01", "2026-12-20"), ["Ended 20 Dec 2026", "Started Jan 2024"], "a finished trial does not still end");
  assert.deepEqual(dates("NOT_YET_RECRUITING", "2027-02", "2028"), ["Ends 2028", "Starts Feb 2027"], "a trial that has not begun has not started");
  assert.deepEqual(dates("NOT_YET_RECRUITING", "2026-10-01", null), ["End date not given", "Planned to start 1 Oct 2026"]);
  assert.deepEqual(dates("RECRUITING", null, "2026-11"), ["Planned to end Nov 2026", "Start date not given"]);
  const when = (status: string, startDate: string | null, completionDate: string | null) => trialWhen({ completionDate, startDate, status }, TODAY);
  assert.deepEqual(
    [when("RECRUITING", "2026-05", "2027-01-10"), when("NOT_YET_RECRUITING", "2027-02-01", "2028"), when("COMPLETED", "2024-01", "2026-12-20"), when("RECRUITING", null, null)],
    ["Ends Jan 2027", "Starts Feb 2027", "Ended Dec 2026", null],
    "one date a row, by month",
  );
  assert.deepEqual([trialDateLabel("2026-12-02"), trialDateLabel("2026-05"), trialDateLabel(null)], ["2 Dec 2026", "May 2026", "Not given"]);
}

export async function runClinicalTrialsOwnProductsTests() {
  const standIn = database(
    [{ disease_terms: ["epilepsy"], id: "a", product_codes: ["CO001"], product_name: "Conviban" }, { disease_terms: ["pain"], id: "b", product_codes: ["RO001"], product_name: "Royanoxicam" }],
    [{ id: "NCT00000001", watchIds: ["a"] }, { id: "NCT00000002", watchIds: ["b"] }],
  );
  const login = (login_id: string, role: string, scope: string[] | null) => ({ hr_id: login_id, is_active: true, login_id, product_scope_override: scope, role });
  Object.assign(standIn.tables, { app_auth_users: [login("PM-1", "Product Manager", ["CO001"]), login("PM-0", "Product Manager", []), login("GP-1", "Group Product Manager", ["RO001"]), login("MM-1", "Marketing Manager", ["CO001"])], employees: [] });
  await withPostgrestStandIn(standIn, async () => {
    const open = async (loginId: string, role: string) => {
      const page = await loadClinicalTrialsPage({ hrId: loginId, loginId, role } as AccessContext, { product: "b" });
      return [page.board.rows.map((row) => row.nctId.slice(-1)).join(""), page.watches.map((item) => item.productName).join(), page.ownOnly];
    };
    assert.deepEqual(await open("PM-1", "Product Manager"), ["1", "Conviban", true]);
    assert.deepEqual(await open("PM-0", "Product Manager"), ["", "", true], "a login with no product sees none, never everybody's");
    assert.deepEqual(await open("GP-1", "Group Product Manager"), ["2", "Royanoxicam", true]);
    assert.deepEqual(await open("MM-1", "Marketing Manager"), ["2", "Conviban,Royanoxicam", false], "the Marketing Manager sees every product, whatever the login's sales scope");

    const group = { hrId: "GP-1", loginId: "GP-1", role: "Group Product Manager" } as AccessContext;
    await assert.rejects(confirmTrialWatch(group, "a"), (error) => error instanceof ClinicalTrialsError && error.status === 404, "and nobody confirms a colleague's names");
    await confirmTrialWatch(group, "b");
  });
}

export function runClinicalTrialsSaveTests() {
  const read: RegistryTrial = readStudy(study({ id: "NCT00000001", status: "COMPLETED" }))!.trial;
  const now = "2026-12-22T07:00:00.000Z";
  const first = trialUpsertRow(read, undefined, now);
  assert.deepEqual([first.previous_status, first.status_changed_at], [null, null], "the first read of a trial is not a change");
  const moved = trialUpsertRow(read, { previous_status: null, status: "RECRUITING", status_changed_at: null }, now);
  assert.deepEqual([moved.previous_status, moved.status_changed_at], ["RECRUITING", now]);
  const same = trialUpsertRow(read, { previous_status: "RECRUITING", status: "COMPLETED", status_changed_at: "2026-12-01" }, now);
  assert.deepEqual([same.previous_status, same.status_changed_at], ["RECRUITING", "2026-12-01"], "a second read keeps the change it saw");

  assert.deepEqual(readTerms('Epilepsy, "migraine" OR x;epilepsy'), ["epilepsy", "migraine or x"], "nobody can type search syntax into the registry");
  assert.deepEqual(readTerms("Parkinson's disease, Ménière’s disease"), ["parkinson disease", "meniere disease"], "an apostrophe or an accent does not break the word");
  assert.deepEqual(readWatchInput({ diseaseTerms: "epilepsy, الصرع", productName: "Conviban" }), { message: "Write the names in English letters.", ok: false }, "Arabic is refused, never dropped quietly");
  assert.equal(readWatchInput({ productName: "Conviban" }).ok, false);
  assert.equal(readWatchInput({ diseaseTerms: "PD", productName: "Conviban" }).ok, false, "two letters match other diseases");
  assert.equal(readWatchInput({ diseaseTerms: "epilepsy", productName: "Conviban" }).ok, true);
  const leftOut = (leaveOutTerms: string) => readWatchInput({ diseaseTerms: "pneumonia", leaveOutTerms, productName: "Dolabactin" });
  const kept = leftOut("Tuberculosis, TB");
  assert.deepEqual(kept.ok && kept.input.leaveOutTerms, ["tuberculosis", "tb"], "a word to leave out is only checked here, so it may be as short as TB");
  assert.deepEqual(leftOut("pneumonia"), { message: '"pneumonia" is both looked up and left out. Remove one of them.', ok: false });
  assert.equal(leftOut("السل").ok, false);
}

type StoredRow = { id: string; status?: string; conditions?: string[]; drugs?: string[]; kind?: "ingredient" | "disease"; watchIds?: string[] };

function storedTrials(rows: StoredRow[]) {
  return rows.map(({ conditions, drugs, id, kind, status, watchIds }) => ({
    clinical_trial_matches: (watchIds ?? ["w1"]).map((watch_id) => ({ kind: kind ?? "disease", watch_id })),
    completion_date: null,
    conditions: conditions ?? ["Epilepsy"],
    countries: [],
    egypt_sites: [],
    first_posted: null,
    interventions: drugs ?? [],
    nct_id: id,
    phases: [],
    previous_status: null,
    results_posted: null,
    sponsor: null,
    start_date: null,
    status: status ?? "RECRUITING",
    status_changed_at: null,
    title: "A trial",
  }));
}

function database(watches: Record<string, unknown>[], rows: StoredRow[]): StandIn {
  const base = { active: true, children_only: false, confirmed_at: null, confirmed_by_hr_id: null, ingredient_terms: [], last_checked_at: "2026-12-20T07:00:00Z", last_error: null, leave_out_terms: [], line: null, product_codes: [], sort: 1 };
  return {
    tables: {
      audit_logs: [],
      clinical_trial_matches: rows.flatMap((row) => (row.watchIds ?? ["w1"]).map((watch_id) => ({ kind: row.kind ?? "disease", nct_id: row.id, watch_id }))),
      clinical_trial_watches: watches.map((row) => ({ ...base, product_name: row.id, ...row })),
      clinical_trials: storedTrials(rows),
      source_of_sales_products: [],
    },
  };
}

const matchIds = (standIn: StandIn) => standIn.tables.clinical_trial_matches!.map((row) => row.nct_id).sort();
const trialIds = (standIn: StandIn) => standIn.tables.clinical_trials!.map((row) => row.nct_id).sort();

export async function runClinicalTrialsRefreshTests() {
  // 1 is still found. 2 is still running but is not about epilepsy. 3 has finished. 4 was taken down. 5 belongs
  // to no product. 6 finished long ago. Migraine cannot be read.
  const standIn = database(
    [{ disease_terms: ["epilepsy"], id: "w1" }, { disease_terms: ["migraine"], id: "w2", last_checked_at: null }],
    [{ id: "NCT00000001" }, { id: "NCT00000002" }, { id: "NCT00000003" }, { id: "NCT00000004" }, { id: "NCT00000005", watchIds: [] }, { id: "NCT00000006", status: "COMPLETED" }],
  );
  const registry = answering((url) => {
    if (url.searchParams.get("filter.ids")) {
      return { body: { studies: [study({ conditions: ["Lung Cancer"], id: "NCT00000002" }), study({ conditions: ["Epilepsy"], id: "NCT00000003", status: "COMPLETED" })] } };
    }
    if (url.searchParams.get("query.cond")?.includes("migraine")) return { body: {}, status: 500 };
    return { body: { studies: [study({ conditions: ["Epilepsy"], id: "NCT00000001" })] } };
  });
  await withPostgrestStandIn(standIn, async (seen) => {
    const dry = await refreshClinicalTrials({ ...registry.reader, dryRun: true });
    assert.deepEqual([dry.checked, dry.changed, dry.removed, dry.failed.map((item) => item.product)], [1, 1, 2, ["w2"]]);
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "a dry run writes nothing");
    await refreshClinicalTrials(registry.reader);
  });
  const left = ["NCT00000001", "NCT00000003", "NCT00000006"];
  assert.deepEqual(matchIds(standIn), left, "a running trial that no longer fits, or was taken down, leaves the product; a finished one stays");
  assert.deepEqual(trialIds(standIn), left, "a trial no product holds is not kept");
  const ended = standIn.tables.clinical_trials!.find((row) => row.nct_id === "NCT00000003")!;
  assert.deepEqual([ended.status, ended.previous_status], ["COMPLETED", "RECRUITING"]);
  const [read, unread] = standIn.tables.clinical_trial_watches!;
  assert.ok(read!.last_checked_at !== "2026-12-20T07:00:00Z" && !read!.last_error);
  assert.ok(!unread!.last_checked_at && String(unread!.last_error).includes("500"), "a product that could not be read says so and keeps its old date");

  // The second question (what became of the ones that left) fails: the first answer is stored all the same.
  const half = database([{ disease_terms: ["epilepsy"], id: "w1" }], [{ id: "NCT00000002" }]);
  const halfAnswered = answering((url) => (url.searchParams.get("filter.ids") ? { body: {}, status: 500 } : { body: { studies: [study({ conditions: ["Epilepsy"], id: "NCT00000001" })] } }));
  await withPostgrestStandIn(half, async () => {
    const result = await refreshClinicalTrials(halfAnswered.reader);
    assert.deepEqual(result.failed.map((item) => item.product), ["Trials that left the list"], "and the weekly job says so");
  });
  assert.deepEqual(matchIds(half), ["NCT00000001", "NCT00000002"], "one failed question never costs the week's read");

  // The first read after a change of words also lets go of finished studies that only borrowed the ingredient.
  const borrowed = database(
    [{ disease_terms: [], id: "w1", ingredient_terms: ["rasagiline"], last_checked_at: null }],
    [{ conditions: ["Healthy"], drugs: ["Drug X", "Rasagiline"], id: "NCT00000001", kind: "ingredient", status: "COMPLETED" }, { conditions: ["Healthy"], drugs: ["Rasagiline"], id: "NCT00000002", kind: "ingredient", status: "COMPLETED" }],
  );
  await withPostgrestStandIn(borrowed, async () => void (await refreshClinicalTrials(answering(() => ({ body: { studies: [] } })).reader)));
  assert.deepEqual(matchIds(borrowed), ["NCT00000002"]);

  // And of finished ones that carry a word to leave out; once read with those words, a finished trial stays.
  const finished = (lastCheckedAt: string | null) =>
    database(
      [{ disease_terms: ["epilepsy"], id: "w1", last_checked_at: lastCheckedAt, leave_out_terms: ["tuberculosis"] }],
      [{ conditions: ["Epilepsy", "Tuberculosis"], id: "NCT00000001", status: "COMPLETED" }, { id: "NCT00000002", status: "COMPLETED" }],
    );
  const [firstRead, laterRead] = [finished(null), finished("2026-12-20T07:00:00Z")];
  for (const world of [firstRead, laterRead]) await withPostgrestStandIn(world, async () => void (await refreshClinicalTrials(answering(() => ({ body: { studies: [] } })).reader)));
  assert.deepEqual([matchIds(firstRead), matchIds(laterRead)], [["NCT00000002"], ["NCT00000001", "NCT00000002"]]);
}

export async function runClinicalTrialsSaveWordsTests() {
  const access = { hrId: "B-10", loginId: "B-10", role: "Super Admin" } as AccessContext;
  const words = (change: Partial<TrialWatch>) => ({ active: true, childrenOnly: false, diseaseTerms: ["migraine"], id: "w1", ingredientTerms: [], leaveOutTerms: [], productName: "Conviban", ...change });
  // 1 runs, 2 finished and is about migraine too, 3 finished and is not.
  const start = () =>
    database(
      [{ disease_terms: ["epilepsy"], id: "w1", product_name: "Conviban" }],
      [{ id: "NCT00000001" }, { conditions: ["Migraine"], id: "NCT00000002", status: "COMPLETED" }, { id: "NCT00000003", status: "COMPLETED" }],
    );
  const migraine = () =>
    answering((url) => ({ body: { studies: [url.searchParams.get("filter.ids") ? study({ conditions: ["Epilepsy"], id: "NCT00000001" }) : study({ conditions: ["Migraine"], id: "NCT00000009" })] } }));

  const good = start();
  const asked = migraine();
  await withPostgrestStandIn(good, async () => {
    assert.deepEqual(await saveTrialWatch(access, words({}), asked.reader), { id: "w1", problem: null, trials: 1 });
  });
  assert.deepEqual(matchIds(good), ["NCT00000002", "NCT00000009"], "new words replace the old words' trials, and keep a finished one they still fit");
  assert.equal(asked.asked.filter((url) => url.searchParams.get("query.cond")).length, 1, "a save asks the registry once");
  assert.ok(good.tables.clinical_trial_watches![0]!.last_checked_at);
  const audit = good.tables.audit_logs![0]!;
  assert.deepEqual([audit.entity_type, audit.entity_id], ["clinical_trial_watch", "w1"]);
  assert.match(JSON.stringify(audit), /epilepsy.*migraine|migraine.*epilepsy/, "the log keeps the words before and after");
  const [saved] = good.tables.clinical_trial_watches!;
  assert.ok(saved!.confirmed_at && saved!.confirmed_by_hr_id === "B-10", "whoever writes the names stands behind them");

  // Confirming says the names are right as they are: nothing is read again and no trial moves.
  const asIs = start();
  await withPostgrestStandIn(asIs, async (seen) => {
    await confirmTrialWatch(access, "w1");
    await assert.rejects(confirmTrialWatch(access, "gone"), (error) => error instanceof ClinicalTrialsError && error.status === 404);
    assert.equal(seen.filter((entry) => entry.kind === "outbound").length, 0);
  });
  const [confirmed] = asIs.tables.clinical_trial_watches!;
  assert.deepEqual([confirmed!.confirmed_by_hr_id, confirmed!.last_checked_at, matchIds(asIs).length], ["B-10", "2026-12-20T07:00:00Z", 3]);
  assert.match(String(asIs.tables.audit_logs![0]!.summary), /Confirmed the names Phoenix looks up for Conviban/);

  // A save that only stops following a product is not a word on its names.
  const stopped = start();
  await withPostgrestStandIn(stopped, async () => void (await saveTrialWatch(access, words({ active: false, diseaseTerms: ["epilepsy"] }), migraine().reader)));
  assert.equal(stopped.tables.clinical_trial_watches![0]!.confirmed_at, null);
  // New words to leave out are new words: the trials are read again with them.
  const narrower = start();
  await withPostgrestStandIn(narrower, async () => void (await saveTrialWatch(access, words({ diseaseTerms: ["epilepsy"], leaveOutTerms: ["surgery"] }), asked.reader)));
  assert.deepEqual(narrower.tables.clinical_trial_watches![0]!.leave_out_terms, ["surgery"]);
  assert.equal(asked.asked.filter((url) => url.searchParams.get("query.cond")?.includes("epilepsy")).length, 1);

  const down = start();
  await withPostgrestStandIn(down, async () => {
    const saved = await saveTrialWatch(access, words({}), answering(() => ({ body: {}, status: 503 })).reader);
    assert.match(saved.problem ?? "", /could not be read/);
  });
  assert.equal(matchIds(down).length, 3, "a registry that is down never empties the product");
  const [kept] = down.tables.clinical_trial_watches!;
  assert.deepEqual([kept!.disease_terms, kept!.last_checked_at], [["migraine"], null], "the words are saved, and the next read replaces the old words' trials");
  await withPostgrestStandIn(down, async () => void (await refreshClinicalTrials(migraine().reader)));
  assert.deepEqual(matchIds(down), ["NCT00000002", "NCT00000009"], "which is what the weekly read then does");

  const broad = start();
  await withPostgrestStandIn(broad, async (seen) => {
    await assert.rejects(saveTrialWatch(access, words({ diseaseTerms: ["cancer"] }), answering(() => ({ body: { nextPageToken: "again", studies: [] } })).reader), /narrower/);
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "words that find too much change nothing");
  });
}

const OURS = [{ kind: "ingredient" as const, watchId: "a" }];

export function runClinicalTrialsNewsTests() {
  const old = { firstPosted: "2020-01-01", matches: OURS };
  const moved = (previousStatus: string, status: string, statusChangedAt = "2026-12-20T07:00:00Z") => ({ ...old, previousStatus, status, statusChangedAt });
  const news = (change: Partial<StoredTrial>) => trialNews(trial(change), TODAY);
  assert.deepEqual(news({ countries: ["Egypt"], matches: OURS }), ["new_in_egypt"]);
  assert.deepEqual(news({ countries: ["Egypt"], matches: OURS, status: "COMPLETED" }), ["new_in_egypt"], "many are registered only once they have finished");
  assert.deepEqual(news({ countries: ["Egypt"], matches: OURS, status: "WITHDRAWN" }), []);
  assert.deepEqual(news({ countries: ["France"], matches: OURS }), [], "a new trial abroad stays on the screen");
  assert.deepEqual(news({ countries: ["Egypt"], ...moved("NOT_YET_RECRUITING", "RECRUITING") }), ["started_in_egypt"]);
  assert.deepEqual(news({ countries: ["France"], ...moved("NOT_YET_RECRUITING", "RECRUITING") }), []);
  assert.deepEqual(news({ countries: ["Egypt"], ...moved("RECRUITING", "ACTIVE_NOT_RECRUITING") }), []);
  assert.deepEqual(["TERMINATED", "SUSPENDED", "WITHDRAWN", "COMPLETED"].map((status) => news(moved("RECRUITING", status)).join()), ["stopped", "stopped", "stopped", ""]);
  assert.deepEqual(news(moved("RECRUITING", "TERMINATED", "2026-10-01T07:00:00Z")), [], "old news is not told");
  assert.deepEqual([news({ ...old, resultsPosted: "2026-12-10" }), news({ ...old, resultsPosted: "2026-10-10" })], [["results"], []]);

  // Who hears it: the Marketing Manager of every product, a Group and a Product Manager of their own.
  const listeners = [{ confirms: true, hrId: "MM", watchIds: null }, { confirms: true, hrId: "GPM", watchIds: new Set(["a"]) }, { confirms: false, hrId: "PM-A", watchIds: new Set(["a"]) }, { confirms: false, hrId: "PM-B", watchIds: new Set(["b"]) }];
  const followed = [watch("a", { confirmedAt: "2026-12-22", productName: "Dolabactin" }), watch("b", { confirmedAt: "2026-12-22" })];
  const notices = (change: Partial<StoredTrial>, watches = followed) => trialNoticesFor({ listeners, todayIso: TODAY, trials: [trial({ matches: OURS, ...change })], watches });
  const told = (list: TrialNotice[]) => list.map((notice) => notice.hrId);
  const ended = notices({ egyptSites: ["One", "Two", "Three"], leadResearcher: "Mona Ali", stopReason: "No funds.", title: "Ours.", ...moved("RECRUITING", "TERMINATED") });
  assert.deepEqual(told(ended), ["MM", "GPM", "PM-A"]);
  assert.equal(ended[0]!.title, "A trial with our ingredient has stopped: Dolabactin");
  assert.equal(ended[0]!.message, "Ours. Run by Sponsor. Led by Mona Ali. In Egypt: One; Two and 1 more. Status: Stopped early. Reason given: No funds.");
  assert.equal(ended[0]!.link, "/employee-portals/clinical-trials?product=all&status=all&q=NCT00000001", "the bell opens on that trial, finished or not");
  assert.notEqual(ended[0]!.key, notices(moved("RECRUITING", "SUSPENDED"))[0]!.key, "on hold, then ended for good, are two things to hear");
  assert.deepEqual(notices({ countries: ["Egypt"], matches: [{ kind: "disease", watchId: "a" }] }), [], "a competitor's trial rings no bell");
  assert.deepEqual(notices({ countries: ["Egypt"] }, [watch("a", { active: false, confirmedAt: "2026-12-22" })]), [], "nor does a product no longer followed");

  const unread = trialNoticesFor({ listeners, todayIso: TODAY, trials: [], watches: [watch("a"), watch("b"), watch("c", { active: false })] });
  assert.deepEqual(told(unread), ["MM", "GPM"], "only somebody who can change the names is asked to check them");
  assert.match(unread[0]!.message, /2 products are not confirmed yet/);
  assert.match(unread[1]!.message, /1 product is not confirmed yet/, "a Group Product Manager is asked about their own");
}

export async function runClinicalTrialsBellTests() {
  const login = (hr_id: string, role: string, change: Record<string, unknown> = {}) => ({ hr_id, is_active: true, is_test_persona: false, login_id: hr_id, product_scope_override: null, role, ...change });
  const people = ["GP-1", "MM-1", "PM-1", "PM-2", "MR-1", "GP-9", "MM-9", "MM-8"];
  const standIn = database([{ id: "a", ingredient_terms: ["rasagiline"], product_codes: ["RA001"], product_name: "Rasagil" }, { id: "b", product_codes: ["XX001"] }], []);
  Object.assign(standIn.tables, {
    app_auth_users: [
      login("GP-1", "Group Product Manager", { product_scope_override: ["RA001"] }),
      login("MM-1", "Marketing Manager"),
      login("PM-1", "Product Manager", { product_scope_override: ["RA001"] }),
      login("PM-2", "Product Manager", { product_scope_override: ["XX001"] }),
      login("MR-1", "Medical Rep"),
      login("GP-9", "Group Product Manager"),
      login("MM-9", "Marketing Manager", { is_test_persona: true }),
      login("MM-8", "Marketing Manager", { is_active: false }),
    ],
    clinical_trials: [
      {
        clinical_trial_matches: [{ kind: "ingredient", watch_id: "a" }],
        countries: ["Egypt"],
        first_posted: "2026-12-10",
        nct_id: "NCT00000001",
        status: "RECRUITING",
        title: "Rasagiline in Assiut",
      },
    ],
    employees: people.map((hr_id) => ({ employment_status: hr_id === "GP-9" ? "Terminated" : "Active", full_name: hr_id, hr_id })),
    notification_deliveries: [],
    notification_events: [],
    notification_preferences: [],
  });
  const stored = () => standIn.tables.notification_events!;
  const who = (eventType: string) => stored().filter((row) => row.event_type === eventType).map((row) => row.employee_hr_id).sort();
  await withPostgrestStandIn(standIn, async (seen) => {
    const dry = await tellClinicalTrialsNews({ dryRun: true, todayIso: TODAY });
    assert.equal(dry.notices.length, 5);
    assert.equal(seen.filter((entry) => entry.kind === "write").length, 0, "a dry run rings nothing");

    assert.equal((await tellClinicalTrialsNews({ todayIso: TODAY })).failed, 0);
    assert.deepEqual(who("trial_news"), ["GP-1", "MM-1", "PM-1"], "not another product's manager, a rep, a closed or test login, or somebody who left");
    assert.deepEqual(who("confirm_names"), ["GP-1", "MM-1"]);
    assert.deepEqual([...new Set(standIn.tables.notification_deliveries!.map((row) => row.channel))], ["in_app"], "the bell and nothing else");
    assert.equal(seen.filter((entry) => entry.kind === "outbound").length, 0, "nothing leaves: no email, no Telegram, no push");

    const again = await tellClinicalTrialsNews({ todayIso: "2026-12-27" });
    assert.deepEqual([again.notices.length, stored().length], [0, 5], "the next week tells nobody the same thing twice");
  });
  assert.deepEqual(resolveNotificationPolicy({ eventType: "trial_news", module: "clinical_trials" }).channels, ["in_app"]);
}

export function runClinicalTrialsWiringTests() {
  // The whole Marketing department sees it (owner, 2026-12-22): the page opens AND the sidebar offers it.
  const seats: Array<[PhoenixRole, boolean, boolean]> = [
    ["Product Manager", true, false],
    ["Group Product Manager", true, true],
    ["Marketing Manager", true, true],
    ["Medical Rep", false, false],
    ["District Manager", false, false],
  ];
  for (const [role, opens, edits] of seats) {
    const held: readonly string[] = permissionMatrix[role].marketing_functions ?? [];
    assert.deepEqual(
      [held.includes("read"), held.includes("approve")],
      [opens, edits],
      `${role}: opens the page, changes the words`,
    );
    assert.equal(resolveEmployeePortalNavVisibility(role, role, null, "Marketing").showMarketingFunctionsTab, opens, `${role}: sidebar`);
  }
  const source = (path: string) => stripComments(readFileSync(path, "utf8"));
  assert.match(source("app/api/clinical-trials/watches/route.ts"), /assertPermission\(access, "marketing_functions", "approve"\)/);
  for (const page of ["app/(admin)/admin/clinical-trials/page.tsx", "app/employee-portals/clinical-trials/page.tsx"]) {
    assert.match(source(page), /if \(!\(await canAccess\(access, "marketing_functions", "read"\)\)\) \{\s*redirect\(/, `${page} keeps its own gate`);
  }
  const slug = "phoenix-clinical-trials-refresh";
  assert.equal(findJobSchedule(slug)?.schedule, "53 8 * * 0");
  const job = (JOBS as Record<string, { path: string; schedule: Record<string, number[]> }>)["clinical-trials-refresh"];
  assert.deepEqual([job?.path, job?.schedule.hours, job?.schedule.minutes, job?.schedule.wdays], ["/api/cron/clinical-trials-refresh", [8], [53], [0]]);
  assert.equal(findAccessRegistryEntry("/api/cron/clinical-trials-refresh", "GET")?.authMode, "cron-secret");
  assert.deepEqual(INTEGRATIONS.find((entry) => entry.id === "clinicaltrials-gov")?.health, { kind: "heartbeat", slugs: [slug] });
}
