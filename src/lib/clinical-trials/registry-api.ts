// ClinicalTrials.gov — the public registry of the U.S. National Library of Medicine. Free, no key.
//
// WHY THE SEARCH IS WIDE AND THEN CHECKED. The registry's own search follows synonyms and spellings, so it finds
// "Parkinson's Disease" from "parkinson disease"; asked for the exact words instead, it lost 35 of 96 running
// trials (measured 2026-12-23). But it also reads "Parkinson disease" as "PD" and answers with cancer trials of
// PD-1 drugs, and "CHB" (hepatitis B) as chronic bronchitis. So the registry is asked in its own way, and a
// trial is kept only when its title or one of its OWN conditions (or its own drugs) carries our words. The
// registry's own disease tags are never the reason.
//
// Nothing about Phoenix, the company or a person is ever sent: a request holds public medical words only.

import { carriesName } from "@/lib/market-watch/names";
import { writtenNamesOf } from "@/lib/market-watch/written-names";

import { ClinicalTrialsError, type RegistryTrial, type TrialMatchKind, type TrialWatch } from "./types";

export const TRIALS_ENDPOINT = "https://clinicaltrials.gov/api/v2/studies";
const PAGE_SIZE = 200;
/** 200 a page: a word list that needs more than this is too broad to read, and is refused by name. */
export const MAX_PAGES = 5;
const TIMEOUT_MS = 20_000;
const ID_CHUNK = 80;
/** A public service has bad minutes: a busy, broken or silent answer is asked again after these waits. */
const RETRY_WAITS_MS: readonly number[] = [1_000, 4_000];

/** How the registry is reached; a test hands in its own answers and no waits. */
export type RegistryReader = { fetchImpl?: typeof fetch; waitsMs?: readonly number[] };

export const LIVE_STATUSES = ["RECRUITING", "NOT_YET_RECRUITING", "ACTIVE_NOT_RECRUITING", "ENROLLING_BY_INVITATION"] as const;

const FIELDS = [
  "NCTId",
  "BriefTitle",
  "OverallStatus",
  "WhyStopped",
  "StartDate",
  "CompletionDate",
  "StudyFirstPostDate",
  "LastUpdatePostDate",
  "LeadSponsorName",
  "LeadSponsorClass",
  "Condition",
  "InterventionName",
  "InterventionOtherName",
  "InterventionMeshTerm",
  "Phase",
  "StudyType",
  "EnrollmentCount",
  "LocationCountry",
  "LocationFacility",
  "LocationCity",
  "OverallOfficialName",
  "OverallOfficialAffiliation",
  "OverallOfficialRole",
  "ResponsiblePartyInvestigatorFullName",
  "ResponsiblePartyInvestigatorAffiliation",
  "HasResults",
  "ResultsFirstPostDate",
].join(",");

const LIVE = `AREA[OverallStatus](${LIVE_STATUSES.join(" OR ")})`;
const TESTS_A_PRODUCT =
  "AREA[StudyType]INTERVENTIONAL AND AREA[InterventionType](DRUG OR BIOLOGICAL OR DIETARY_SUPPLEMENT OR COMBINATION_PRODUCT)";

export function isLiveStatus(status: string): boolean {
  return (LIVE_STATUSES as readonly string[]).includes(status);
}

/** One question to the registry: its own disease or treatment search, and the limits every answer must meet. */
export type RegistrySearch = { "query.cond"?: string; "query.intr"?: string; "query.term": string };

function anyOf(terms: readonly string[]): string {
  return terms.map((term) => `(${term})`).join(" OR ");
}

const ENGLISH = /^[\x20-\x7e]+$/;

/** Our own words and every other name sponsors register the ingredient under: codes, foreign brands, plurals. */
export function trialNamesOf(ingredientTerms: readonly string[]): string[] {
  const written = writtenNamesOf(ingredientTerms).flatMap((entry) => [...entry.names, ...entry.inTrials]);
  // The registry's search has its own syntax, so only letters, digits, spaces and hyphens are sent.
  return [...new Set([...ingredientTerms, ...written.filter((name) => ENGLISH.test(name)).map((name) => name.replace(/[^A-Za-z0-9 -]+/g, " ").trim())])];
}

/** Trials of the product's own ingredient: running now, or touched in the last year. */
export function ingredientQuery(watch: Pick<TrialWatch, "ingredientTerms" | "childrenOnly">, todayIso: string): RegistrySearch | null {
  if (watch.ingredientTerms.length === 0) return null;
  const yearAgo = `${Number(todayIso.slice(0, 4)) - 1}${todayIso.slice(4) === "-02-29" ? "-02-28" : todayIso.slice(4)}`;
  return {
    "query.intr": anyOf(trialNamesOf(watch.ingredientTerms)),
    "query.term": `(${LIVE} OR AREA[LastUpdatePostDate]RANGE[${yearAgo},MAX])${children(watch)}`,
  };
}

/** Other drugs running now for the product's diseases: every company's, and anyone's with a site in Egypt. */
export function diseaseQuery(watch: Pick<TrialWatch, "diseaseTerms" | "childrenOnly">): RegistrySearch | null {
  if (watch.diseaseTerms.length === 0) return null;
  return {
    "query.cond": anyOf(watch.diseaseTerms),
    "query.term": `${LIVE} AND ${TESTS_A_PRODUCT} AND (AREA[LeadSponsorClass]INDUSTRY OR AREA[LocationCountry]Egypt)${children(watch)}`,
  };
}

function children(watch: Pick<TrialWatch, "childrenOnly">): string {
  return watch.childrenOnly ? " AND AREA[StdAge]CHILD" : "";
}

type RawStudy = {
  hasResults?: boolean;
  protocolSection?: {
    identificationModule?: { nctId?: string; briefTitle?: string };
    statusModule?: {
      overallStatus?: string;
      whyStopped?: string;
      startDateStruct?: { date?: string };
      completionDateStruct?: { date?: string };
      studyFirstPostDateStruct?: { date?: string };
      lastUpdatePostDateStruct?: { date?: string };
      resultsFirstPostDateStruct?: { date?: string };
    };
    sponsorCollaboratorsModule?: {
      leadSponsor?: { name?: string; class?: string };
      responsibleParty?: { investigatorFullName?: string; investigatorAffiliation?: string };
    };
    conditionsModule?: { conditions?: string[] };
    designModule?: { studyType?: string; phases?: string[]; enrollmentInfo?: { count?: number } };
    armsInterventionsModule?: { interventions?: { name?: string; otherNames?: string[] }[] };
    contactsLocationsModule?: {
      locations?: { facility?: string; city?: string; country?: string }[];
      overallOfficials?: { name?: string; affiliation?: string; role?: string }[];
    };
  };
  derivedSection?: {
    interventionBrowseModule?: { meshes?: { term?: string }[] };
  };
};

export type ReadTrial = {
  trial: RegistryTrial;
  /** The texts a word list is checked against; never stored. */
  conditionTexts: string[];
  ingredientTexts: string[];
};

const ENTITIES: Record<string, string> = { "&#39;": "'", "&amp;": "&", "&apos;": "'", "&gt;": ">", "&lt;": "<", "&quot;": '"' };

function clean(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/&(?:#39|amp|apos|gt|lt|quot);/g, (entity) => ENTITIES[entity] ?? entity).replace(/\s+/g, " ").trim();
}

function unique(values: readonly unknown[]): string[] {
  const seen = new Map<string, string>();
  for (const value of values) {
    const text = clean(value);
    if (text && !seen.has(text.toLowerCase())) seen.set(text.toLowerCase(), text);
  }
  return [...seen.values()];
}

/** The registry writes some dates as "2026-12": kept as written. A full date is needed to compare by day. */
function dateText(value: unknown): string | null {
  const text = clean(value);
  return /^\d{4}(-\d{2}(-\d{2})?)?$/.test(text) ? text : null;
}

function fullDate(value: unknown): string | null {
  const text = dateText(value);
  return text && text.length === 10 ? text : null;
}

type Protocol = NonNullable<RawStudy["protocolSection"]>;

/** The principal investigator, else another named official, else the researcher who answers for the record. */
function leadOf(protocol: Protocol): Pick<RegistryTrial, "leadResearcher" | "leadAffiliation"> {
  const officials = (protocol.contactsLocationsModule?.overallOfficials ?? []).filter((official) => clean(official.name));
  const official = officials.find((person) => person.role === "PRINCIPAL_INVESTIGATOR") ?? officials[0];
  const party = protocol.sponsorCollaboratorsModule?.responsibleParty;
  // Some records print the official in small letters only; the same person is then written properly beside it.
  const properly = clean(official?.name) !== clean(official?.name).toLowerCase();
  const name = (properly && clean(official?.name)) || clean(party?.investigatorFullName) || clean(official?.name);
  const affiliation = (properly && clean(official?.affiliation)) || clean(party?.investigatorAffiliation) || clean(official?.affiliation);
  return { leadAffiliation: affiliation || null, leadResearcher: name || null };
}

function egyptSitesOf(protocol: Protocol): string[] {
  const sites = (protocol.contactsLocationsModule?.locations ?? []).filter((site) => clean(site.country) === "Egypt");
  return unique(
    sites.map(({ facility, city }) => (plainText(clean(facility)).includes(plainText(clean(city))) ? clean(facility) : [clean(facility), clean(city)].filter(Boolean).join(", "))),
  );
}

/** One answer from the registry, or null when it is not a trial we can name. */
export function readStudy(raw: unknown): ReadTrial | null {
  const study = raw as RawStudy;
  const protocol = study?.protocolSection;
  const nctId = clean(protocol?.identificationModule?.nctId);
  const title = clean(protocol?.identificationModule?.briefTitle);
  const status = clean(protocol?.statusModule?.overallStatus);
  if (!protocol || !/^NCT\d{8}$/.test(nctId) || !title || !status) return null;
  const interventions = protocol?.armsInterventionsModule?.interventions ?? [];
  const conditions = unique(protocol?.conditionsModule?.conditions ?? []);
  const names = unique(interventions.map((item) => item.name));
  const count = protocol?.designModule?.enrollmentInfo?.count;
  return {
    conditionTexts: unique([title, ...conditions]),
    ingredientTexts: unique([
      title,
      ...names,
      ...interventions.flatMap((item) => item.otherNames ?? []),
      ...(study.derivedSection?.interventionBrowseModule?.meshes ?? []).map((mesh) => mesh.term),
    ]),
    trial: {
      completionDate: dateText(protocol?.statusModule?.completionDateStruct?.date),
      conditions,
      countries: unique((protocol?.contactsLocationsModule?.locations ?? []).map((site) => site.country)).sort(),
      egyptSites: egyptSitesOf(protocol),
      enrollment: typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null,
      firstPosted: fullDate(protocol?.statusModule?.studyFirstPostDateStruct?.date),
      hasResults: study.hasResults === true,
      interventions: names,
      lastUpdatePosted: fullDate(protocol?.statusModule?.lastUpdatePostDateStruct?.date),
      ...leadOf(protocol),
      nctId,
      phases: unique(protocol?.designModule?.phases ?? []),
      resultsPosted: fullDate(protocol?.statusModule?.resultsFirstPostDateStruct?.date),
      sponsor: clean(protocol?.sponsorCollaboratorsModule?.leadSponsor?.name) || null,
      sponsorClass: clean(protocol?.sponsorCollaboratorsModule?.leadSponsor?.class) || null,
      startDate: dateText(protocol?.statusModule?.startDateStruct?.date),
      status,
      stopReason: clean(protocol?.statusModule?.whyStopped) || null,
      studyType: clean(protocol?.designModule?.studyType) || null,
      title,
    },
  };
}

/** Lower case, "Ménière's" as "meniere": the registry's sponsors write one name in many ways. */
export function plainText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['’‘ʼ`´]s\b/g, "");
}

/** Plain words: no punctuation, and a plural is its singular. */
function words(text: string): string[] {
  return plainText(text)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => (word.length > 4 && word.endsWith("ies") ? `${word.slice(0, -3)}y` : word.length > 4 && word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("is") ? word.slice(0, -1) : word));
}

/** True when every word of one of our terms is in ONE of the texts. "Impairment, Cognitive" is cognitive impairment. */
export function carriesTerm(texts: readonly string[], terms: readonly string[]): boolean {
  const bags = texts.map((text) => new Set(words(text)));
  return terms.some((term) => {
    const wanted = words(term);
    return wanted.length > 0 && bags.some((bag) => wanted.every((word) => bag.has(word)));
  });
}

/**
 * Do these texts name the ingredient, by any name it is written under? Until 27 Dec 2026 only our own words counted: of
 * eleven ivy trials ten say "ivy leaves", "Prospan" or another name, and one was kept. A misspelling counts too ("Rasigiline").
 */
export function namesIngredient(texts: readonly string[], ingredientTerms: readonly string[]): boolean {
  if (carriesTerm(texts, ingredientTerms)) return true;
  const written = writtenNamesOf(ingredientTerms);
  const about = texts.join(" . ");
  return written.some((entry) => !(entry.notWith && carriesName(about, entry.notWith)) && texts.some((text) => carriesName(text, [...entry.of, ...entry.names.filter((name) => ENGLISH.test(name)), ...entry.inTrials])));
}

const HEART_RHYTHM_WORDS = ["qt", "qtc", "tqt", "tqtc", "repolarization", "repolarisation", "cardiac safety", "heart electrical activity"];

/**
 * A safety study of ANOTHER drug that only borrows our ingredient as its yardstick: moxifloxacin is the usual
 * check in heart-rhythm studies, mostly on healthy people, and they were a third of Dolabactin's list. A study
 * is about our ingredient, and stays, when nothing else is given in it (a formula fed to healthy babies), or when
 * healthy people take it and its title names it (a generic company's equivalence study).
 */
export function isYardstickStudy(trial: Pick<RegistryTrial, "title" | "conditions" | "interventions">, ingredientTerms: readonly string[]): boolean {
  const about = [trial.title, ...trial.conditions];
  const borrowed = carriesTerm(about, HEART_RHYTHM_WORDS) || (carriesTerm(about, ["healthy"]) && !namesIngredient([trial.title], ingredientTerms));
  return borrowed && trial.interventions.some((name) => !carriesTerm([name], ["placebo"]) && !namesIngredient([name], ingredientTerms));
}

/** True for a trial of something the product is not sold for: its title, diseases or drugs carry a word to leave out. */
export function isLeftOut(trial: Pick<RegistryTrial, "title" | "conditions" | "interventions">, leaveOutTerms: readonly string[]): boolean {
  return carriesTerm([trial.title, ...trial.conditions, ...trial.interventions], leaveOutTerms);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type Answer = { studies: unknown[]; nextPageToken: string | null };

/** One request. An Error that is RETURNED is worth asking again; one that is thrown is not. */
async function askOnce(url: URL, fetchImpl: typeof fetch): Promise<Answer | Error> {
  let body: { nextPageToken?: unknown; studies?: unknown };
  let status: number;
  try {
    const response = await fetchImpl(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    status = response.status;
    body = response.ok ? ((await response.json()) as typeof body) : {};
  } catch (error) {
    return new Error("ClinicalTrials.gov did not answer", { cause: error });
  }
  if (status === 429 || status >= 500) return new Error(`ClinicalTrials.gov answered ${status}`);
  if (status !== 200) throw new Error(`ClinicalTrials.gov answered ${status}`);
  // An answer with no list is a changed service, never "no trials".
  if (!Array.isArray(body.studies)) throw new Error("ClinicalTrials.gov's answer had no list of trials");
  return { nextPageToken: typeof body.nextPageToken === "string" ? body.nextPageToken : null, studies: body.studies };
}

async function getJson(params: Record<string, string>, reader: RegistryReader): Promise<Answer> {
  const url = new URL(TRIALS_ENDPOINT);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const waits = reader.waitsMs ?? RETRY_WAITS_MS;
  for (let attempt = 0; ; attempt += 1) {
    const answer = await askOnce(url, reader.fetchImpl ?? fetch);
    if (!(answer instanceof Error)) return answer;
    if (attempt >= waits.length) throw answer;
    await wait(waits[attempt]!);
  }
}

async function searchAll(search: RegistrySearch, reader: RegistryReader): Promise<ReadTrial[]> {
  const found: ReadTrial[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const body: Answer = await getJson({ fields: FIELDS, pageSize: String(PAGE_SIZE), ...search, ...(pageToken ? { pageToken } : {}) }, reader);
    for (const raw of body.studies) {
      const study = readStudy(raw);
      if (study) found.push(study);
    }
    pageToken = body.nextPageToken;
    if (!pageToken) return found;
  }
  // A person can put this right, so it is told apart from a service that did not answer.
  throw new ClinicalTrialsError(`These words find more than ${(PAGE_SIZE * MAX_PAGES).toLocaleString("en-US")} trials. Use narrower ones.`);
}

export type FoundTrials = Map<string, { trial: RegistryTrial; kind: TrialMatchKind }>;

/** Every trial for one product, each with why it is there. The same ingredient wins over the same disease. */
export async function findTrialsForWatch(
  watch: Pick<TrialWatch, "ingredientTerms" | "diseaseTerms" | "leaveOutTerms" | "childrenOnly">,
  todayIso: string,
  reader: RegistryReader = {},
): Promise<FoundTrials> {
  const byIngredient = ingredientQuery(watch, todayIso);
  const byDisease = diseaseQuery(watch);
  const [ingredient, disease] = await Promise.all([
    byIngredient ? searchAll(byIngredient, reader) : [],
    byDisease ? searchAll(byDisease, reader) : [],
  ]);
  const found: FoundTrials = new Map();
  for (const read of disease) {
    if (carriesTerm(read.conditionTexts, watch.diseaseTerms) && !isLeftOut(read.trial, watch.leaveOutTerms)) found.set(read.trial.nctId, { kind: "disease", trial: read.trial });
  }
  for (const read of ingredient) {
    if (!namesIngredient(read.ingredientTexts, watch.ingredientTerms) || isLeftOut(read.trial, watch.leaveOutTerms)) continue;
    if (isYardstickStudy(read.trial, watch.ingredientTerms)) continue;
    found.set(read.trial.nctId, { kind: "ingredient", trial: read.trial });
  }
  return found;
}

/**
 * Named trials, wherever they stand now: how a trial that left the running list is told apart as finished or
 * stopped. `missing` are the ones the registry no longer has under that number.
 */
export async function readTrialsById(nctIds: readonly string[], reader: RegistryReader = {}): Promise<{ trials: RegistryTrial[]; missing: string[] }> {
  const trials: RegistryTrial[] = [];
  for (let at = 0; at < nctIds.length; at += ID_CHUNK) {
    const chunk = nctIds.slice(at, at + ID_CHUNK);
    const body = await getJson({ fields: FIELDS, "filter.ids": chunk.join(","), pageSize: String(ID_CHUNK) }, reader);
    for (const raw of body.studies) {
      const study = readStudy(raw);
      if (study) trials.push(study.trial);
    }
  }
  const answered = new Set(trials.map((trial) => trial.nctId));
  const missing = nctIds.filter((nctId) => !answered.has(nctId));
  // The registry almost never takes a trial down. Most of a list missing is a bad answer, not that many removals.
  if (missing.length > 2 && missing.length * 2 > nctIds.length) throw new Error(`ClinicalTrials.gov answered for ${answered.size} of ${nctIds.length} trials asked by number`);
  return { missing, trials };
}
