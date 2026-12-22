// ClinicalTrials.gov — the public registry of the U.S. National Library of Medicine. Free, no key.
//
// WHY THE SEARCH IS STRICT AND THEN CHECKED AGAIN. The registry's ordinary disease search follows synonyms:
// "Parkinson disease" is also "PD", so it answers with cancer trials of PD-1 drugs (measured 2026-12-22). So
// each word list is asked of the named fields only, with word-level matching, and every trial that comes back
// is kept only when its title or one of its OWN conditions (or its own drugs) carries our words. The
// registry's own disease tags are never the reason: it reads "PD-1" as Parkinson's and "CHB" (hepatitis B) as
// chronic bronchitis, so 50 cancer trials stood under Parkinson's disease on the first read.
//
// Nothing about Phoenix, the company or a person is ever sent: a request holds public medical words only.

import type { RegistryTrial, TrialMatchKind, TrialWatch } from "./types";

export const TRIALS_ENDPOINT = "https://clinicaltrials.gov/api/v2/studies";
const PAGE_SIZE = 200;
/** 200 a page: a word list that needs more than this is too broad to read, and is refused by name. */
export const MAX_PAGES = 5;
const TIMEOUT_MS = 20_000;
const ID_CHUNK = 80;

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
  "HasResults",
].join(",");

const LIVE = `AREA[OverallStatus](${LIVE_STATUSES.join(" OR ")})`;
const TESTS_A_PRODUCT =
  "AREA[StudyType]INTERVENTIONAL AND AREA[InterventionType](DRUG OR BIOLOGICAL OR DIETARY_SUPPLEMENT OR COMBINATION_PRODUCT)";

export function isLiveStatus(status: string): boolean {
  return (LIVE_STATUSES as readonly string[]).includes(status);
}

function anyOf(areas: readonly string[], terms: readonly string[]): string {
  const parts = terms.flatMap((term) => areas.map((area) => `AREA[${area}]EXPANSION[Term]"${term}"`));
  return `(${parts.join(" OR ")})`;
}

/** Trials of the product's own ingredient: running now, or touched in the last year. */
export function ingredientQuery(watch: Pick<TrialWatch, "ingredientTerms" | "childrenOnly">, todayIso: string): string | null {
  if (watch.ingredientTerms.length === 0) return null;
  const yearAgo = `${Number(todayIso.slice(0, 4)) - 1}${todayIso.slice(4) === "-02-29" ? "-02-28" : todayIso.slice(4)}`;
  const words = anyOf(["InterventionName", "InterventionOtherName", "InterventionMeshTerm", "BriefTitle"], watch.ingredientTerms);
  return `${words} AND (${LIVE} OR AREA[LastUpdatePostDate]RANGE[${yearAgo},MAX])${children(watch)}`;
}

/** Other drugs running now for the product's diseases: every company's, and anyone's with a site in Egypt. */
export function diseaseQuery(watch: Pick<TrialWatch, "diseaseTerms" | "childrenOnly">): string | null {
  if (watch.diseaseTerms.length === 0) return null;
  const words = anyOf(["Condition", "BriefTitle"], watch.diseaseTerms);
  return `${words} AND ${LIVE} AND ${TESTS_A_PRODUCT} AND (AREA[LeadSponsorClass]INDUSTRY OR AREA[LocationCountry]Egypt)${children(watch)}`;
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
    };
    sponsorCollaboratorsModule?: { leadSponsor?: { name?: string; class?: string } };
    conditionsModule?: { conditions?: string[] };
    designModule?: { studyType?: string; phases?: string[]; enrollmentInfo?: { count?: number } };
    armsInterventionsModule?: { interventions?: { name?: string; otherNames?: string[] }[] };
    contactsLocationsModule?: { locations?: { country?: string }[] };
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

/** One answer from the registry, or null when it is not a trial we can name. */
export function readStudy(raw: unknown): ReadTrial | null {
  const study = raw as RawStudy;
  const protocol = study?.protocolSection;
  const nctId = clean(protocol?.identificationModule?.nctId);
  const title = clean(protocol?.identificationModule?.briefTitle);
  const status = clean(protocol?.statusModule?.overallStatus);
  if (!/^NCT\d{8}$/.test(nctId) || !title || !status) return null;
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
      enrollment: typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null,
      firstPosted: fullDate(protocol?.statusModule?.studyFirstPostDateStruct?.date),
      hasResults: study.hasResults === true,
      interventions: names,
      lastUpdatePosted: fullDate(protocol?.statusModule?.lastUpdatePostDateStruct?.date),
      nctId,
      phases: unique(protocol?.designModule?.phases ?? []),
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

/** Plain words: lower case, no possessive, no punctuation, and a plural is its singular. */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/['’]s\b/g, "")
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

async function getJson(params: Record<string, string>, fetchImpl: typeof fetch): Promise<{ studies: unknown[]; nextPageToken: string | null }> {
  const url = new URL(TRIALS_ENDPOINT);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetchImpl(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`ClinicalTrials.gov answered ${response.status}`);
  const body = (await response.json()) as { nextPageToken?: unknown; studies?: unknown };
  // An answer with no list is a changed service, never "no trials".
  if (!Array.isArray(body.studies)) throw new Error("ClinicalTrials.gov's answer had no list of trials");
  return { nextPageToken: typeof body.nextPageToken === "string" ? body.nextPageToken : null, studies: body.studies };
}

async function searchAll(term: string, fetchImpl: typeof fetch): Promise<ReadTrial[]> {
  const found: ReadTrial[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const body: { studies: unknown[]; nextPageToken: string | null } = await getJson(
      { fields: FIELDS, pageSize: String(PAGE_SIZE), "query.term": term, ...(pageToken ? { pageToken } : {}) },
      fetchImpl,
    );
    for (const raw of body.studies) {
      const study = readStudy(raw);
      if (study) found.push(study);
    }
    pageToken = body.nextPageToken;
    if (!pageToken) return found;
  }
  throw new Error(`These words find more than ${PAGE_SIZE * MAX_PAGES} trials. Use narrower ones.`);
}

/** Every trial for one product, each with why it is there. The same ingredient wins over the same disease. */
export async function findTrialsForWatch(
  watch: Pick<TrialWatch, "ingredientTerms" | "diseaseTerms" | "childrenOnly">,
  todayIso: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Map<string, { trial: RegistryTrial; kind: TrialMatchKind }>> {
  const byIngredient = ingredientQuery(watch, todayIso);
  const byDisease = diseaseQuery(watch);
  const [ingredient, disease] = await Promise.all([
    byIngredient ? searchAll(byIngredient, fetchImpl) : [],
    byDisease ? searchAll(byDisease, fetchImpl) : [],
  ]);
  const found = new Map<string, { trial: RegistryTrial; kind: TrialMatchKind }>();
  for (const read of disease) {
    if (carriesTerm(read.conditionTexts, watch.diseaseTerms)) found.set(read.trial.nctId, { kind: "disease", trial: read.trial });
  }
  for (const read of ingredient) {
    if (carriesTerm(read.ingredientTexts, watch.ingredientTerms)) found.set(read.trial.nctId, { kind: "ingredient", trial: read.trial });
  }
  return found;
}

/** Named trials, wherever they stand now: how a trial that left the running list is told apart as finished or stopped. */
export async function readTrialsById(nctIds: readonly string[], fetchImpl: typeof fetch = fetch): Promise<RegistryTrial[]> {
  const trials: RegistryTrial[] = [];
  for (let at = 0; at < nctIds.length; at += ID_CHUNK) {
    const chunk = nctIds.slice(at, at + ID_CHUNK);
    const body = await getJson({ fields: FIELDS, "filter.ids": chunk.join(","), pageSize: String(ID_CHUNK) }, fetchImpl);
    for (const raw of body.studies) {
      const study = readStudy(raw);
      if (study) trials.push(study.trial);
    }
  }
  return trials;
}
