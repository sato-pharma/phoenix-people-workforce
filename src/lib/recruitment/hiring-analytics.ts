// Hiring analytics — how a channel actually performs, computed so the number cannot lie the way
// the last one did.
//
// ── THE NUMBER THIS REPLACES ────────────────────────────────────────────────────────────────────
//
// The ATS plan carried "WhatsApp 373 at 16% vs email 223 at 50%" and drew the obvious conclusion:
// move recruitment spend to email. Re-derived from production on 2026-09-05, excluding automated
// sweeps, the real figures are:
//
//     whatsapp   510 candidates   94 decided by a person   18.4%   96.7h to a first answer
//     email      223 candidates   53 decided by a person   23.8%  371.3h to a first answer
//
// A 5.4-point gap, not 34 — and the speed metric points the OTHER WAY: a WhatsApp applicant hears
// back roughly four times sooner. The original figure counted `ops:non-egyptian-reject-20260828`,
// a single automated pass over 65 candidates, as 65 screening decisions.
//
// So the exclusion is not a detail of this module, it is the module's reason to exist, and it lives
// in `isBatchActor` rather than being re-expressed here.
//
// ── TWO RULES ABOUT PRESENTING A RATE ───────────────────────────────────────────────────────────
//
//   1. A rate on a tiny denominator is noise wearing a percentage sign. One decision out of three
//      is "33%", which reads as a finding and is not one. Channels below MIN_CHANNEL_CANDIDATES
//      are reported with their counts and a null rate, never a number that invites a decision.
//   2. Report the MEDIAN alongside the mean. The mean hours-to-decision above is dragged by a long
//      tail of candidates nobody has looked at in months; the median is what a person waiting for
//      an answer actually experiences. Neither alone is honest.

import { isBatchActor } from "@/lib/recruitment/batch-actor";
import { chunkIds } from "@/lib/recruitment/db-batch";
import { interviewOutcomeGroup, readInterviewOutcome } from "@/lib/recruitment/interview-calendar-types";
import { assertPermission, type AccessContext } from "@/lib/auth/permissions";
import { fetchAllRows } from "@/lib/supabase/paginated";
import { getSupabaseAdmin } from "@/lib/supabase/server";
import { normalizeChannelCode } from "@/lib/recruitment/outreach/channel-code";
import { loadAdvertPlaces, placeCodeOf } from "@/lib/recruitment/outreach/advert-places";
import { listJobPostChannels } from "@/lib/recruitment/outreach/job-post-channels";
import {
  buildSourceOfHire,
  type HiredApplicationInput,
  type SourceOfHire,
} from "@/lib/recruitment/source-of-hire";

/** Below this, a channel gets counts but no percentage. */
export const MIN_CHANNEL_CANDIDATES = 20;

export type AnalyticsCandidate = {
  id: string;
  /** Free text as stored; normalised here so "WhatsApp" and "whatsapp" are one channel. */
  source: string | null;
  createdAt: string | null;
};

export type AnalyticsStatusEvent = {
  candidateId: string;
  createdAt: string | null;
  toStatus: string | null;
  actorHrId: string | null;
};

export type ChannelEffectiveness = {
  channel: string;
  candidates: number;
  decidedByAPerson: number;
  /** Null when the channel is too small to carry a percentage honestly. */
  decidedRate: number | null;
  medianHoursToFirstDecision: number | null;
  meanHoursToFirstDecision: number | null;
};

function normaliseChannel(source: string | null | undefined): string {
  const trimmed = String(source ?? "").trim().toLowerCase();
  return trimmed || "(unrecorded)";
}

/**
 * The first time a PERSON moved this candidate out of `new`.
 *
 * Three things are deliberately not counted as a decision:
 *   - a batch actor, for the reason in the header;
 *   - arriving at `new`, which is where a candidate starts;
 *   - a return to `new`, which the undo path writes — counting it would let one press and its own
 *     undo read as two candidates screened.
 */
export function firstHumanDecisionAt(
  events: readonly AnalyticsStatusEvent[],
): Map<string, string> {
  const first = new Map<string, string>();
  for (const event of events) {
    if (!event.candidateId || !event.createdAt) continue;
    if (isBatchActor(event.actorHrId)) continue;
    const to = String(event.toStatus ?? "").trim().toLowerCase();
    if (!to || to === "new") continue;
    const existing = first.get(event.candidateId);
    if (!existing || event.createdAt < existing) first.set(event.candidateId, event.createdAt);
  }
  return first;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function hoursBetween(from: string | null, to: string | null): number | null {
  if (!from || !to) return null;
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const hours = (end - start) / 3_600_000;
  // A negative span means the event predates the candidate row — a data fault, not a fast answer.
  // Dropping it is right; counting it would pull a median toward a time that never happened.
  return hours >= 0 ? hours : null;
}

export function buildChannelEffectiveness(
  candidates: readonly AnalyticsCandidate[],
  events: readonly AnalyticsStatusEvent[],
): ChannelEffectiveness[] {
  const decidedAt = firstHumanDecisionAt(events);
  const byChannel = new Map<string, { total: number; decided: number; hours: number[] }>();

  for (const candidate of candidates) {
    const channel = normaliseChannel(candidate.source);
    const bucket = byChannel.get(channel) ?? { total: 0, decided: 0, hours: [] };
    bucket.total += 1;
    const decided = decidedAt.get(candidate.id);
    if (decided) {
      bucket.decided += 1;
      const hours = hoursBetween(candidate.createdAt, decided);
      if (hours !== null) bucket.hours.push(hours);
    }
    byChannel.set(channel, bucket);
  }

  return [...byChannel.entries()]
    .map(([channel, bucket]) => ({
      channel,
      candidates: bucket.total,
      decidedByAPerson: bucket.decided,
      decidedRate:
        bucket.total >= MIN_CHANNEL_CANDIDATES ? bucket.decided / bucket.total : null,
      medianHoursToFirstDecision: median(bucket.hours),
      meanHoursToFirstDecision: mean(bucket.hours),
    }))
    .sort((left, right) => right.candidates - left.candidates);
}

export type FunnelStep = {
  label: string;
  count: number;
  /** Share of the step above. Null on the first step, and wherever a share would not be true. */
  conversionFromPrevious: number | null;
  /** Why the count stands alone, in plain words. Null when there is a share, or nothing to compare with. */
  whyNoShare: string | null;
};

/**
 * One step on its way in: the PEOPLE in it, or a bare count when what is counted is not people we can name.
 * `whyNoShare` is what the card says when no share can be printed.
 */
type FunnelStepInput = { label: string; whyNoShare?: string } & (
  | { people: ReadonlySet<string> }
  | { count: number }
);

/**
 * How many offers have been made — across BOTH tables that hold one.
 *
 * There are two, and the funnel only ever counted the empty one. `ats_offers` is the GOVERNED
 * offer: keyed on `application_id`, carrying the whole approval chain (submitted → approved → sent →
 * responded). `offers` is the offer LETTER: keyed on a free-text `candidate_name`/`candidate_email`,
 * carrying the document. Measured on production 2026-09-08, `ats_offers` held **0** rows and had
 * never held one, while `offers` held **3** — two of them sent that day. So the Offers step of the
 * hiring funnel read zero while three real letters were out with real people.
 *
 * Zero is the worst possible wrong answer here, because it is also what "we have not made any
 * offers yet" looks like. Nothing alerts on it and nothing contradicts it.
 *
 * THEY CANNOT BE DEDUPLICATED, and that is a fact about the schema rather than a shortcut: `offers`
 * carries no `candidate_id` and no `application_id`, so there is no key to join on — only a name
 * typed onto a letter. Summing is therefore the only honest arithmetic available, and it is exact
 * today because the two sets are disjoint (one is empty). If the governed chain is ever switched on
 * for a person who also receives a letter, this will count them twice — the fix then is to give
 * `offers` a real link, not to pick one table and hide the other.
 *
 * Expect this to disagree with the steps around it. That is not a bug in the arithmetic; it is the
 * process genuinely running outside the ATS, and the funnel showing it is the point. It is also why the
 * Offers step carries a count and no share: these are letters, not people out of the step above.
 */
export function offersMade(governed: number | null | undefined, letters: number | null | undefined): number {
  return (governed ?? 0) + (letters ?? 0);
}

/**
 * The funnel, each step against the one above it — and a share ONLY where that share is true.
 *
 * `conversionFromPrevious` is deliberately not "share of the top": a reader comparing 14 of 745
 * against 1 of 745 learns that both are small, while 1 of 14 says the interview step is where the
 * pipeline actually stops.
 *
 * A SHARE IS PROVEN, NEVER ASSUMED. This used to divide each count by the one before it and trust the
 * caller to pass nested steps. They were not nested: on 15 Dec 2026 the card read "97 offers, 9700.0% of
 * interviews", because the two counts came from tables that do not contain each other. A step now
 * gets a share only when both steps name their people and every person in it is also in the step above,
 * so a share can neither pass 100% nor be a believable-looking percentage of the wrong crowd. Anywhere
 * else the count stands alone and says why.
 */
export function buildFunnel(steps: readonly FunnelStepInput[]): FunnelStep[] {
  return steps.map((step, index) => {
    const count = "people" in step ? step.people.size : step.count;
    if (index === 0) return { label: step.label, count, conversionFromPrevious: null, whyNoShare: null };

    const above = steps[index - 1];
    const contained =
      "people" in step && "people" in above && [...step.people].every((person) => above.people.has(person));
    if (!contained) {
      return {
        label: step.label,
        count,
        conversionFromPrevious: null,
        whyNoShare:
          step.whyNoShare ??
          `Not everyone here came through the step above, so this is not a share of ${above.label.toLowerCase()}.`,
      };
    }
    return {
      label: step.label,
      count,
      conversionFromPrevious: above.people.size === 0 ? null : count / above.people.size,
      whyNoShare: null,
    };
  });
}

/** A booking on the Interview Calendar, as the funnel reads it. */
type CalendarInterviewRow = { candidate_id: string | null; starts_at: string | null; outcome: string | null };

/** An interview recorded on an application, the older door, with the candidate behind that application. */
type ApplicationInterviewRow = {
  candidateId: string | null;
  scheduledAt: string | null;
  outcome: string | null;
};

/**
 * The candidates who sat an interview — people, not bookings, so a second round is not a second person.
 *
 * THERE ARE TWO DOORS HERE TOO, and the funnel only ever counted the one nobody uses. Measured on
 * production 2026-12-15: `ats_interviews`, the interview hung on an application, held 1 row;
 * `ats_interview_bookings`, the Interview Calendar, held 206. Unlike the two offer tables these DO
 * share a key (the candidate), so somebody on both is one person.
 *
 * "SAT" means the time has come and nobody recorded that they did not turn up. `Didn't come` and the
 * three reasons under it (interview-calendar-types.ts) are a person lost BEFORE the interview. An
 * interview with no outcome yet still counts: that is the interviewer's answer missing, not the person.
 *
 * Somebody interviewed from outside Recruitment has no candidate record, so they are not a share of the
 * candidates and are not in this step. `interview-volume.ts` counts them, for the ratio that needs them.
 */
export function interviewedCandidateIds(
  calendar: readonly CalendarInterviewRow[],
  onApplications: readonly ApplicationInterviewRow[],
  now: Date,
): Set<string> {
  const hasHappened = (at: string | null) => at !== null && Date.parse(at) <= now.getTime();
  const people = new Set<string>();
  for (const row of calendar) {
    if (!row.candidate_id || !hasHappened(row.starts_at)) continue;
    if (interviewOutcomeGroup(readInterviewOutcome(row.outcome)) === "did_not_come") continue;
    people.add(row.candidate_id);
  }
  for (const row of onApplications) {
    if (!row.candidateId || !hasHappened(row.scheduledAt)) continue;
    if (row.outcome === "no_response") continue;
    people.add(row.candidateId);
  }
  return people;
}

/** A hired application, as the loader reads it. */
type HiredApplicationRow = {
  id: string;
  candidate_id: string | null;
  converted_employee_hr_id: string | null;
  attributed_channel_code: string | null;
  last_stage_changed_at: string | null;
};

/**
 * Everyone hired, one row a person, with the application behind the hire where there is one.
 *
 * A HIRE IS THE CANDIDATE'S OWN STATUS, not an application at the `hired` stage. A CV is shortlisted,
 * interviewed and hired on the candidate record, and most are never filed against a vacancy: on
 * 2026-12-15, 55 candidates were marked hired and 2 applications were. The application still matters,
 * because it holds the advert a person tagged, and one at `hired` counts even if the record lags it.
 */
export function hiredCandidates<T extends { id: string; status: string | null }>(
  candidates: readonly T[],
  applications: readonly HiredApplicationRow[],
): { candidate: T; application: HiredApplicationRow | null }[] {
  const byCandidate = new Map<string, HiredApplicationRow>();
  for (const application of applications) {
    if (!application.candidate_id) continue;
    const candidateId = String(application.candidate_id);
    const known = byCandidate.get(candidateId);
    // Two hired applications for one person are one hire; keep the one that carries the advert.
    if (!known || (!known.attributed_channel_code && application.attributed_channel_code)) {
      byCandidate.set(candidateId, application);
    }
  }
  return candidates
    .map((candidate) => ({ candidate, application: byCandidate.get(candidate.id) ?? null }))
    .filter(({ candidate, application }) => candidate.status === "hired" || application !== null);
}

// ── reading it out of the database ──────────────────────────────────────────────────────────────
//
// PAGED, because a PostgREST select stops at 1000 rows with no marker of any kind — the read simply
// returns 1000 and looks complete. There are 733 candidates and thousands of status events today,
// so an unpaged read would silently compute these rates over a truncated pool and every figure
// would be wrong in the same direction.
//
// Ordered by a column plus the id, so the order is TOTAL: without the tiebreak two rows written in
// the same millisecond can appear on two consecutive pages, or on neither. The shared pager walks to
// the end on a short page, with no page ceiling that could drop the tail without a sound.
async function readAllPages<T>(
  table: string,
  columns: string,
  orderColumn: string,
): Promise<T[]> {
  const supabase = getSupabaseAdmin();
  return fetchAllRows<T>(() => supabase.from(table).select(columns).order(orderColumn, { ascending: true }), "id");
}

export type HiringAnalytics = {
  channels: ChannelEffectiveness[];
  funnel: FunnelStep[];
  sourceOfHire: SourceOfHire;
  generatedAt: string;
  totalCandidates: number;
};

/**
 * The advert each hire's candidate actually came from, keyed by candidate.
 *
 * The EARLIEST surviving code wins — the covering message that first brought them, not a code
 * quoted later in a re-send. Candidates with no code (the majority) simply do not appear, which the
 * caller reads as "no automatic advert" and falls back to the coarse source or a manual tag.
 */
export function earliestCodePerCandidate(
  events: readonly { candidateId: string | null; code: string | null; createdAt: string | null }[],
): Map<string, string> {
  const earliest = new Map<string, { code: string; at: string }>();
  for (const event of events) {
    const candidateId = event.candidateId ? String(event.candidateId) : "";
    const code = normalizeChannelCode(event.code);
    if (!candidateId || !code) continue;
    const at = event.createdAt ?? "";
    const existing = earliest.get(candidateId);
    if (!existing || at < existing.at) earliest.set(candidateId, { at, code });
  }
  return new Map([...earliest.entries()].map(([candidateId, value]) => [candidateId, value.code]));
}

/**
 * The whole report, for the dashboard.
 *
 * The permission is asserted HERE and not only in the route: this is the security boundary, and a
 * second caller added later would otherwise inherit an unguarded read of every candidate.
 */
export async function loadHiringAnalytics(access: AccessContext): Promise<HiringAnalytics> {
  await assertPermission(access, "candidates", "read");

  const [candidateRows, eventRows] = await Promise.all([
    readAllPages<{
      id: string;
      source: string | null;
      created_at: string | null;
      status: string | null;
      status_changed_at: string | null;
    }>("ats_candidates", "id,source,created_at,status,status_changed_at", "created_at"),
    readAllPages<{
      id: string;
      candidate_id: string | null;
      created_at: string | null;
      to_status: string | null;
      actor_hr_id: string | null;
    }>("ats_candidate_status_events", "id,candidate_id,created_at,to_status,actor_hr_id", "created_at"),
  ]);

  const candidates: AnalyticsCandidate[] = candidateRows.map((row) => ({
    id: String(row.id),
    source: row.source,
    createdAt: row.created_at,
  }));
  const events: AnalyticsStatusEvent[] = eventRows.map((row) => ({
    candidateId: String(row.candidate_id ?? ""),
    createdAt: row.created_at,
    toStatus: row.to_status,
    actorHrId: row.actor_hr_id,
  }));

  const supabase = getSupabaseAdmin();
  // count(*) rather than a select length, for the same reason the reads above are paged.
  //
  // BOTH offer tables, because an offer can be made through either door and this step used to see
  // only the door nobody uses. See `offersMade` for why they cannot be deduplicated.
  //
  // The hired applications are READ, not counted: source-of-hire needs the advert a person tagged on one.
  // Both interview doors are read too, because the step counts PEOPLE and one person can sit several
  // rounds. See `interviewedCandidateIds`.
  const now = new Date();
  const [calendarRows, applicationInterviewRows, governedOffers, letterOffers, hiredAppRows, channels, advertPlaces] = await Promise.all([
    fetchAllRows<CalendarInterviewRow>(
      () =>
        supabase
          .from("ats_interview_bookings")
          .select("candidate_id,starts_at,outcome")
          .not("candidate_id", "is", null)
          .lte("starts_at", now.toISOString()),
      "id",
    ),
    fetchAllRows<{
      scheduled_at: string | null;
      outcome: string | null;
      application: { candidate_id: string | null } | null;
    }>(
      () => supabase.from("ats_interviews").select("scheduled_at,outcome,application:ats_applications(candidate_id)"),
      "id",
    ),
    supabase.from("ats_offers").select("id", { count: "exact", head: true }),
    supabase.from("offers").select("id", { count: "exact", head: true }),
    // Every hire, paged to a short page by the unique `id`: a hire a response cap dropped would leave
    // the source-of-hire report short with nothing to say so.
    fetchAllRows<HiredApplicationRow>(
      () =>
        supabase
          .from("ats_applications")
          .select("id,candidate_id,converted_employee_hr_id,attributed_channel_code,last_stage_changed_at")
          .eq("stage", "hired"),
      "id",
    ),
    listJobPostChannels({ includeInactive: true }),
    loadAdvertPlaces(),
  ]);

  const hired = hiredCandidates(
    candidateRows.map((row) => ({ ...row, id: String(row.id) })),
    hiredAppRows,
  );

  // The automatic advert for the hired candidates only — a targeted read, not the whole intake log.
  const hiredCandidateIds = hired.map(({ candidate }) => candidate.id);
  const intakeCodeByCandidate = new Map<string, string>();
  // Batches of a hundred ids (a longer `.in()` overflows the request URL and answers no rows, not an
  // error), each paged to a short page. A candidate's events all sit in one batch, so the earliest
  // code per candidate is exact.
  const intakeRows: Record<string, unknown>[] = [];
  for (const batch of chunkIds(hiredCandidateIds)) {
    intakeRows.push(
      ...(await fetchAllRows<Record<string, unknown>>(
        () =>
          supabase
            .from("ats_cv_intake_events")
            .select("candidate_id,source_channel_code,created_at")
            .in("candidate_id", batch)
            .not("source_channel_code", "is", null),
        "id",
      )),
    );
  }
  for (const [candidateId, code] of earliestCodePerCandidate(
    intakeRows.map((r) => ({
      candidateId: r.candidate_id == null ? null : String(r.candidate_id),
      // A CV from a job post's QR code carries the post's code; the report is by place.
      code: placeCodeOf(r.source_channel_code == null ? null : String(r.source_channel_code), advertPlaces),
      createdAt: r.created_at == null ? null : String(r.created_at),
    })),
  )) {
    intakeCodeByCandidate.set(candidateId, code);
  }

  const hires: HiredApplicationInput[] = hired.map(({ candidate, application }) => ({
    applicationId: application ? String(application.id) : null,
    candidateId: candidate.id,
    employeeHrId: application?.converted_employee_hr_id ?? null,
    hiredAt: application?.last_stage_changed_at ?? candidate.status_changed_at,
    manualChannelCode: application?.attributed_channel_code ?? null,
    coarseSource: candidate.source,
    autoChannelCode: intakeCodeByCandidate.get(candidate.id) ?? null,
  }));

  // Every step that can name its people does, inside the pool read above: a candidate added between two
  // of these reads must not cost the step its share.
  const pool = new Set(candidates.map((candidate) => candidate.id));
  const interviewed = interviewedCandidateIds(
    calendarRows,
    applicationInterviewRows.map((row) => ({
      candidateId: row.application?.candidate_id ?? null,
      scheduledAt: row.scheduled_at,
      outcome: row.outcome,
    })),
    now,
  );

  return {
    channels: buildChannelEffectiveness(candidates, events),
    // No "Applications" step. Every candidate applied, so it is the first step under another name; what it
    // counted was `ats_applications`, CVs filed against a vacancy by hand. That was 8 of 714 on 2026-12-15,
    // with 6 of the 55 people hired among them, so it said 99% of candidates were lost where nobody was.
    funnel: buildFunnel([
      { label: "Candidates", people: pool },
      { label: "Interviewed", people: new Set([...interviewed].filter((id) => pool.has(id))) },
      {
        label: "Offers",
        count: offersMade(governedOffers.count, letterOffers.count),
        whyNoShare:
          "Counts every offer letter, including any to people with no interview recorded, so it is not a share of those interviewed.",
      },
      {
        label: "Hired",
        people: new Set(hiredCandidateIds),
        whyNoShare:
          "Counts every candidate marked as hired, including any with no offer letter linked, so it is not a share of offers.",
      },
    ]),
    sourceOfHire: buildSourceOfHire(
      hires,
      channels.map((channel) => ({ code: channel.code, name: channel.name, kind: channel.kind })),
    ),
    generatedAt: new Date().toISOString(),
    totalCandidates: candidates.length,
  };
}
