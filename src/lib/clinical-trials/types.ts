// Clinical Trials — the shapes the reader, the database and the screen share. Pure.

/** ingredient: the trial uses the product's own active ingredient. disease: another drug, same disease. */
export type TrialMatchKind = "ingredient" | "disease";

export type TrialWatch = {
  id: string;
  productName: string;
  line: string | null;
  productCodes: string[];
  ingredientTerms: string[];
  diseaseTerms: string[];
  /** A trial that carries one of these is left out: tuberculosis, for an antibiotic we sell for the chest. */
  leaveOutTerms: string[];
  childrenOnly: boolean;
  active: boolean;
  lastCheckedAt: string | null;
  lastError: string | null;
  /** When Marketing last said these names are right, and who. Null until then. */
  confirmedAt: string | null;
  confirmedByHrId: string | null;
};

/** One trial as ClinicalTrials.gov describes it today. */
export type RegistryTrial = {
  nctId: string;
  title: string;
  status: string;
  studyType: string | null;
  phases: string[];
  sponsor: string | null;
  sponsorClass: string | null;
  conditions: string[];
  interventions: string[];
  countries: string[];
  startDate: string | null;
  completionDate: string | null;
  enrollment: number | null;
  firstPosted: string | null;
  lastUpdatePosted: string | null;
  hasResults: boolean;
  resultsPosted: string | null;
  stopReason: string | null;
  /** The researcher who leads it and where that person works, as the registry prints them. Never a phone or an email. */
  leadResearcher: string | null;
  leadAffiliation: string | null;
  /** Its hospitals in Egypt: "Assiut University hospital, Asyut". */
  egyptSites: string[];
};

/** A stored trial, with what Phoenix saw change and the products it was found for. */
export type StoredTrial = RegistryTrial & {
  previousStatus: string | null;
  statusChangedAt: string | null;
  matches: { watchId: string; kind: TrialMatchKind }[];
};

export const NOT_ON_THE_LIST = "That product is no longer on the list. Refresh the page.";

export class ClinicalTrialsError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "ClinicalTrialsError";
    this.status = status;
  }
}
