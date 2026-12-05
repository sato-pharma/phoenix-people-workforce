/**
 * Private calendar — "Visits I did not log on Phoenix": the ready-made answers, the rules a claim must meet, and the
 * shapes every screen reads. Pure and client-safe: the rep's form, the server and the tests read this one file.
 *
 * Owner, 5 Dec 2026: "with every doctor the rep writes in the calendar dispute, he must clarify why didn't he do
 * this visit or submit it on Phoenix, and if he tell that for example no network or anything like this, tell him
 * why didn't you use the offline app ... make him choose ready-made answers, and this is a must ... optional to
 * write a comment, and the approval is per visit, and I can select and multiple respond on approval or rejection
 * of visits, and my response is written optional." He chose:
 *
 *   - a reason of its own, picked from the person's OWN Phoenix CRM list for that day — never typed names;
 *   - FOUR answers to "why was it not logged", one required. "It did not show" is not one of them: a visit that was
 *     logged always shows ("this must never happen that someone log a visit and it not show");
 *   - on "No network", a second question: Phoenix keeps a visit without network and sends it when the signal
 *     returns — why was that not used? Four answers, one required;
 *   - "Something else", on either question, needs his comment; otherwise the comment is optional;
 *   - the Super Admin decides each visit, ticks several and answers them with one press, his reply optional; an
 *     approved visit is entered and counts at once, and the day closes itself when its last visit is decided:
 *     accepted if any visit was approved, rejected if none was.
 */

export type UnloggedWhyCode = "no_network" | "not_saved" | "forgot" | "other";
export type UnloggedOfflineCode = "did_not_know" | "tried_not_saved" | "not_installed" | "other";
export type VisitClaimStatus = "pending" | "approved" | "rejected";

export const UNLOGGED_WHY_ANSWERS: ReadonlyArray<{ code: UnloggedWhyCode; label: string }> = [
  { code: "no_network", label: "No network" },
  { code: "not_saved", label: "Phoenix showed a message and did not save it" },
  { code: "forgot", label: "I forgot to log it" },
  { code: "other", label: "Something else" },
];

/** Asked only after "No network" — the owner's own question, in his words. */
export const UNLOGGED_OFFLINE_QUESTION =
  "Phoenix saves a visit without network and sends it when the signal returns. Why didn't you use it?";

export const UNLOGGED_OFFLINE_ANSWERS: ReadonlyArray<{ code: UnloggedOfflineCode; label: string }> = [
  { code: "did_not_know", label: "I didn't know it works without network" },
  { code: "tried_not_saved", label: "I tried and it did not save" },
  { code: "not_installed", label: "Phoenix was not on my phone" },
  { code: "other", label: "Something else" },
];

/** A comment, or the Super Admin's reply, stops here (the table's own check says the same). */
export const UNLOGGED_COMMENT_MAX_CHARS = 1000;
/** One day's claim names this many visits at most — far above a full field day. */
export const UNLOGGED_MAX_VISITS = 40;

const WHY_CODES = new Set<string>(UNLOGGED_WHY_ANSWERS.map((answer) => answer.code));
const OFFLINE_CODES = new Set<string>(UNLOGGED_OFFLINE_ANSWERS.map((answer) => answer.code));

export function isUnloggedWhyCode(value: unknown): value is UnloggedWhyCode {
  return typeof value === "string" && WHY_CODES.has(value);
}

export function isUnloggedOfflineCode(value: unknown): value is UnloggedOfflineCode {
  return typeof value === "string" && OFFLINE_CODES.has(value);
}

/** One customer on the person's own list that day, as the picker offers him. */
export type UnloggedVisitOption = {
  /** The customer's id on his list — what a pick sends back. */
  key: string;
  name: string;
  speciality: string | null;
  isPharmacy: boolean;
  /** On the plan he had sent for that day. */
  onPlan: boolean;
  /** Already logged that day — one visit a customer a day, so there is nothing to claim. */
  visited: boolean;
  /** Carried over and not validated yet: an approved visit counts once he is. */
  pending: boolean;
};

export type UnloggedVisitOptions =
  | { available: true; date: string; options: UnloggedVisitOption[] }
  | { available: false; date: string; why: string };

/** One visit as the form sends it. */
export type UnloggedVisitDraft = {
  key: string;
  whyCode: UnloggedWhyCode | "";
  offlineCode: UnloggedOfflineCode | "";
  comment: string;
};

export type ValidUnloggedVisitClaim = {
  key: string;
  whyCode: UnloggedWhyCode;
  offlineCode: UnloggedOfflineCode | null;
  comment: string;
};

/** One saved claim, as every screen reads it. */
export type VisitClaim = {
  id: string;
  disputeId: string;
  customerKey: string;
  customerName: string;
  customerSpeciality: string | null;
  onPlan: boolean;
  whyCode: UnloggedWhyCode;
  offlineCode: UnloggedOfflineCode | null;
  comment: string;
  status: VisitClaimStatus;
  decisionNote: string | null;
  decidedByHrId: string | null;
  decidedAt: string | null;
  /** What entering an approved visit found: entered, or it was already on the record that day. */
  entryNote: string | null;
  createdAt: string;
};

/** One request's claims for the Dispute Center box: its owner reads each answer, the Super Admin reads and decides. */
export type VisitClaimsForCase = {
  disputeId: string;
  date: string;
  requestStatus: "pending_review" | "accepted" | "rejected";
  claims: VisitClaim[];
  /** The Super Admin, on a request still open. */
  canDecide: boolean;
};

/** One request's visits still waiting for the Super Admin — a group in the inbox's queue. */
export type VisitClaimRequest = {
  disputeId: string;
  employeeHrId: string;
  employeeName: string | null;
  date: string;
  claims: VisitClaim[];
};

/** What one press of Approve or Reject did. */
export type VisitClaimsDecision = {
  decided: VisitClaim[];
  /** Approved but could not be entered: left waiting, with the reason. */
  failed: Array<{ claimId: string; name: string; error: string }>;
  /** Decided by someone else meanwhile, or on a request no longer open — left as they were. */
  alreadyDecided: string[];
  /** The requests whose last visit this decided, and how each closed. */
  closed: Array<{ disputeId: string; status: "accepted" | "rejected" }>;
};

export const VISIT_CLAIM_STATUS_LABELS: Record<VisitClaimStatus, string> = {
  approved: "Approved",
  pending: "Waiting for a decision",
  rejected: "Not approved",
};

function tidyComment(raw: unknown): string {
  return typeof raw === "string"
    ? raw.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
    : "";
}

/** Whether a claim's answers need his comment: "Something else" on either question. */
export function unloggedCommentRequired(whyCode: string, offlineCode: string | null | undefined): boolean {
  return whyCode === "other" || offlineCode === "other";
}

/**
 * What still stops one visit's answers, in one sentence, or null when they are complete — the form and the server
 * ask the same question, so the button and the refusal can never disagree.
 */
export function unloggedVisitProblem(draft: Pick<UnloggedVisitDraft, "whyCode" | "offlineCode" | "comment">, name: string): string | null {
  if (!isUnloggedWhyCode(draft.whyCode)) return `Choose why ${name} was not logged on Phoenix.`;
  if (draft.whyCode === "no_network" && !isUnloggedOfflineCode(draft.offlineCode)) {
    return `Answer why the visit to ${name} was not saved without network.`;
  }
  const comment = tidyComment(draft.comment);
  if (comment.length > UNLOGGED_COMMENT_MAX_CHARS) return `Keep the comment on ${name} under ${UNLOGGED_COMMENT_MAX_CHARS} characters.`;
  const offline = draft.whyCode === "no_network" ? draft.offlineCode : null;
  if (unloggedCommentRequired(draft.whyCode, offline) && comment.length === 0) {
    return `You chose "Something else" for ${name} — say what it was in the comment.`;
  }
  return null;
}

/** The first problem across every picked visit, or null when the claim can be sent. */
export function unloggedClaimsProblem(drafts: readonly UnloggedVisitDraft[], nameOf: (key: string) => string): string | null {
  if (drafts.length === 0) return "Pick at least one visit from your list.";
  if (drafts.length > UNLOGGED_MAX_VISITS) return `One day names ${UNLOGGED_MAX_VISITS} visits at most.`;
  for (const draft of drafts) {
    const problem = unloggedVisitProblem(draft, nameOf(draft.key));
    if (problem) return problem;
  }
  return null;
}

/**
 * Checks the visits a claim names and returns them tidied, or throws one plain sentence the person can act on.
 * Whether each key is really on HIS list that day, and not logged already, is the server's to check.
 */
export function validateUnloggedVisitClaims(raw: unknown): ValidUnloggedVisitClaim[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("Pick at least one visit from your list.");
  if (raw.length > UNLOGGED_MAX_VISITS) throw new Error(`One day names ${UNLOGGED_MAX_VISITS} visits at most.`);
  const seen = new Set<string>();
  return raw.map((entry, index) => {
    const value = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
    const key = typeof value.key === "string" ? value.key.trim() : "";
    if (!key) throw new Error("Pick each visit from your list.");
    if (seen.has(key.toLowerCase())) throw new Error("The same customer is picked twice. Pick each one once.");
    seen.add(key.toLowerCase());
    const label = `visit ${index + 1}`;
    const whyCode = value.whyCode;
    const offlineCode = whyCode === "no_network" ? value.offlineCode : "";
    const comment = tidyComment(value.comment);
    const problem = unloggedVisitProblem(
      { comment, offlineCode: (offlineCode ?? "") as UnloggedOfflineCode | "", whyCode: (whyCode ?? "") as UnloggedWhyCode | "" },
      label,
    );
    if (problem) throw new Error(problem);
    return {
      comment,
      key,
      offlineCode: whyCode === "no_network" ? (offlineCode as UnloggedOfflineCode) : null,
      whyCode: whyCode as UnloggedWhyCode,
    };
  });
}

export function unloggedWhyLabel(code: UnloggedWhyCode): string {
  return UNLOGGED_WHY_ANSWERS.find((answer) => answer.code === code)?.label ?? code;
}

export function unloggedOfflineLabel(code: UnloggedOfflineCode): string {
  return UNLOGGED_OFFLINE_ANSWERS.find((answer) => answer.code === code)?.label ?? code;
}

/** His answers in one line: "No network — I didn't know it works without network". */
export function visitClaimAnswerText(claim: Pick<VisitClaim, "whyCode" | "offlineCode">): string {
  const why = unloggedWhyLabel(claim.whyCode);
  return claim.whyCode === "no_network" && claim.offlineCode ? `${why} — ${unloggedOfflineLabel(claim.offlineCode)}` : why;
}

/**
 * How the day closes once its visits are decided (owner: "Visits decide the day"): null while any visit still waits,
 * accepted when at least one was approved, rejected when none was.
 */
export function requestOutcomeFromClaims(statuses: readonly VisitClaimStatus[]): "accepted" | "rejected" | null {
  if (statuses.length === 0 || statuses.includes("pending")) return null;
  return statuses.includes("approved") ? "accepted" : "rejected";
}

/** "3 of 4 visits approved" — the day's own decision note when its visits closed it. */
export function claimsOutcomeNote(statuses: readonly VisitClaimStatus[]): string {
  const approved = statuses.filter((status) => status === "approved").length;
  return `${approved} of ${statuses.length} ${statuses.length === 1 ? "visit" : "visits"} approved.`;
}
