import { strict as assert } from "node:assert";
import fs from "node:fs";
import path from "node:path";

import {
  buildChannelEffectiveness,
  buildFunnel,
  firstHumanDecisionAt,
  hiredCandidates,
  interviewedCandidateIds,
  MIN_CHANNEL_CANDIDATES,
  offersMade,
} from "../src/lib/recruitment/hiring-analytics.ts";

/**
 * The number this module exists to stop being wrong.
 *
 * The ATS plan carried "WhatsApp 373 at 16% vs email 223 at 50%" and drew the obvious conclusion:
 * move recruitment spend to email. Re-derived from production 2026-09-05 with automated sweeps
 * excluded, it is 18.4% against 23.8% — a 5.4-point gap, not 34 — and a WhatsApp applicant hears
 * back roughly FOUR TIMES SOONER. The original counted one automated pass over 65 candidates as
 * 65 screening decisions.
 *
 * So these tests are mostly about what must NOT be counted, and about refusing to print a
 * percentage that a person would act on when the denominator cannot carry one.
 */
export function runRecruitmentHiringAnalyticsTests() {
  const t = (hours: number) => new Date(Date.UTC(2026, 0, 1, hours)).toISOString();
  /** The first `size` people of one pool, so a smaller group is always inside a larger one. */
  const people = (size: number, from = 0) => new Set(Array.from({ length: size }, (_, index) => `p${from + index}`));

  // ── a batch sweep is not a decision ──────────────────────────────────────────────────────────
  {
    const decided = firstHumanDecisionAt([
      { candidateId: "a", createdAt: t(1), toStatus: "rejected", actorHrId: "ops:non-egyptian-reject-20260828" },
      { candidateId: "b", createdAt: t(1), toStatus: "shortlisted", actorHrId: "B-10" },
    ]);
    assert.equal(decided.has("a"), false, "a candidate moved only by a batch has not been decided by anyone");
    assert.equal(decided.get("b"), t(1), "a candidate moved by a person has");
  }

  // ── arriving at `new`, and being undone back to it, are both non-decisions ───────────────────
  {
    const decided = firstHumanDecisionAt([
      { candidateId: "a", createdAt: t(1), toStatus: "new", actorHrId: "B-10" },
      { candidateId: "b", createdAt: t(1), toStatus: "shortlisted", actorHrId: "B-10" },
      { candidateId: "b", createdAt: t(2), toStatus: "new", actorHrId: "B-10" },
    ]);
    assert.equal(decided.has("a"), false, "arriving at `new` is where a candidate starts, not a decision");
    assert.equal(
      decided.get("b"),
      t(1),
      "an undo back to `new` must not become a second decision - one press and its own undo would "
        + "otherwise read as two candidates screened",
    );
  }

  // ── the FIRST decision wins, in BOTH arrival orders ──────────────────────────────────────────
  //
  // Both orders, because one of them is not a test. A "keep the last write" bug returns the right
  // answer when the events happen to arrive newest-first, so asserting only that order passes a
  // broken implementation - which is exactly what the first version of this test did.
  {
    const newestFirst = firstHumanDecisionAt([
      { candidateId: "a", createdAt: t(5), toStatus: "rejected", actorHrId: "B-10" },
      { candidateId: "a", createdAt: t(2), toStatus: "shortlisted", actorHrId: "B-10" },
    ]);
    assert.equal(newestFirst.get("a"), t(2), "time-to-decision must measure the first answer, not the last");

    const oldestFirst = firstHumanDecisionAt([
      { candidateId: "a", createdAt: t(2), toStatus: "shortlisted", actorHrId: "B-10" },
      { candidateId: "a", createdAt: t(5), toStatus: "rejected", actorHrId: "B-10" },
    ]);
    assert.equal(
      oldestFirst.get("a"),
      t(2),
      "and still the first answer when the events arrive oldest-first - this is the order a "
        + "last-write-wins bug gets wrong",
    );
  }

  // ── a rate is refused when the denominator cannot carry one ──────────────────────────────────
  {
    const small = buildChannelEffectiveness(
      [
        { id: "a", source: "referral", createdAt: t(0) },
        { id: "b", source: "referral", createdAt: t(0) },
        { id: "c", source: "referral", createdAt: t(0) },
      ],
      [{ candidateId: "a", createdAt: t(1), toStatus: "shortlisted", actorHrId: "B-10" }],
    );
    assert.equal(small[0].candidates, 3);
    assert.equal(small[0].decidedByAPerson, 1);
    assert.equal(
      small[0].decidedRate,
      null,
      "1 of 3 must not be printed as 33% - a rate on a tiny denominator is noise wearing a "
        + "percentage sign, and it reads as a finding",
    );
    assert.ok(small[0].medianHoursToFirstDecision !== null, "the timings are still reported; only the rate is withheld");
  }

  // ── and given a real denominator, the rate is computed ───────────────────────────────────────
  {
    const candidates = Array.from({ length: MIN_CHANNEL_CANDIDATES }, (_, index) => ({
      id: `c${index}`,
      source: "whatsapp",
      createdAt: t(0),
    }));
    const events = candidates.slice(0, 5).map((candidate) => ({
      candidateId: candidate.id,
      createdAt: t(4),
      toStatus: "shortlisted",
      actorHrId: "B-10",
    }));
    const [channel] = buildChannelEffectiveness(candidates, events);
    assert.equal(channel.decidedRate, 5 / MIN_CHANNEL_CANDIDATES, "at the threshold the rate is reported");
    assert.equal(channel.medianHoursToFirstDecision, 4);
  }

  // ── median and mean are BOTH reported, because they disagree and both matter ─────────────────
  {
    // Four fast answers and one that took a month: the mean says six days, the median says four
    // hours. A person waiting for an answer experiences the median.
    const candidates = Array.from({ length: MIN_CHANNEL_CANDIDATES }, (_, index) => ({
      id: `c${index}`,
      source: "email",
      createdAt: t(0),
    }));
    const events = [
      ...[0, 1, 2, 3].map((index) => ({
        candidateId: `c${index}`,
        createdAt: t(4),
        toStatus: "shortlisted",
        actorHrId: "B-10",
      })),
      { candidateId: "c4", createdAt: t(720), toStatus: "shortlisted", actorHrId: "B-10" },
    ];
    const [channel] = buildChannelEffectiveness(candidates, events);
    assert.equal(channel.medianHoursToFirstDecision, 4, "the median is unmoved by the one slow answer");
    assert.ok(
      (channel.meanHoursToFirstDecision ?? 0) > 140,
      "the mean is dragged by it - reporting only one of the two would hide either the typical "
        + "experience or the backlog",
    );
  }

  // ── channel names normalise, so one channel is not reported as three ─────────────────────────
  {
    const rows = buildChannelEffectiveness(
      [
        { id: "a", source: "WhatsApp", createdAt: t(0) },
        { id: "b", source: " whatsapp ", createdAt: t(0) },
        { id: "c", source: null, createdAt: t(0) },
      ],
      [],
    );
    assert.equal(rows.length, 2, "WhatsApp and whatsapp are one channel");
    assert.equal(rows[0].channel, "whatsapp");
    assert.equal(rows[0].candidates, 2);
    assert.equal(rows[1].channel, "(unrecorded)", "a missing source is named, never dropped from the total");
  }

  // ── an event before the candidate row is a data fault, not a fast answer ─────────────────────
  {
    const [channel] = buildChannelEffectiveness(
      Array.from({ length: MIN_CHANNEL_CANDIDATES }, (_, index) => ({
        id: `c${index}`,
        source: "email",
        createdAt: t(10),
      })),
      [{ candidateId: "c0", createdAt: t(2), toStatus: "shortlisted", actorHrId: "B-10" }],
    );
    assert.equal(channel.decidedByAPerson, 1, "the decision still counts - it did happen");
    assert.equal(
      channel.medianHoursToFirstDecision,
      null,
      "but a negative span must not enter the timing - it would pull the median toward a time that "
        + "never happened",
    );
  }

  // ── the funnel converts from the step ABOVE, not from the top ────────────────────────────────
  {
    const funnel = buildFunnel([
      { label: "Candidates", people: people(745) },
      { label: "Shortlisted", people: people(14) },
      { label: "Interviewed", people: people(1) },
      { label: "Hired", people: people(0) },
    ]);
    assert.deepEqual(funnel.map((step) => step.count), [745, 14, 1, 0], "a step counts the people in it");
    assert.equal(funnel[0].conversionFromPrevious, null, "the first step has nothing to convert from");
    assert.ok(Math.abs((funnel[1].conversionFromPrevious ?? 0) - 14 / 745) < 1e-9);
    assert.ok(
      Math.abs((funnel[2].conversionFromPrevious ?? 0) - 1 / 14) < 1e-9,
      "1 of 14 says the interview step is where the pipeline stops; 1 of 745 only says everything "
        + "is small",
    );
    assert.equal(funnel[3].conversionFromPrevious, 0, "a real zero is a zero, not a null");
    assert.ok(funnel.every((step) => step.whyNoShare === null), "and a step with a share needs no excuse for one");
  }

  // ── "97 offers, 9700.0% of interviews" ───────────────────────────────────────────────────────
  //
  // What the card read on production on 2026-12-15: 712 candidates, 1 interview, 97 offers, 2 hired. Each
  // count was divided by the one before it, and they came from tables that do not contain each other.
  {
    const funnel = buildFunnel([
      { label: "Candidates", people: people(712) },
      { label: "Interviewed", people: people(1) },
      { label: "Offers", count: 97, whyNoShare: "Counts every offer letter." },
      { label: "Hired", people: people(55) },
    ]);
    for (const step of funnel) {
      assert.ok((step.conversionFromPrevious ?? 0) <= 1, `${step.label} must never print a share above 100%`);
    }
    const [, , offers, hired] = funnel;
    assert.equal(offers.count, 97, "the count itself is right and stays on the card");
    assert.equal(offers.conversionFromPrevious, null, "letters are not people out of the interview step");
    assert.equal(offers.whyNoShare, "Counts every offer letter.", "and the card says so in the step's own words");
    assert.equal(
      hired.conversionFromPrevious,
      null,
      "55 of 97 would look believable and is still untrue - the step above cannot show these people are in it",
    );
    assert.match(hired.whyNoShare ?? "", /not a share of offers/, "a step given no words of its own still explains itself");
  }

  // ── a SMALLER count is not a subset, so size alone can never earn a share ────────────────────
  {
    const [, overlapping] = buildFunnel([
      { label: "Interviewed", people: people(10) },
      { label: "Hired", people: people(4, 8) }, // p8 to p11: two were interviewed, two never were
    ]);
    assert.equal(overlapping.count, 4);
    assert.equal(
      overlapping.conversionFromPrevious,
      null,
      "4 of 10 is under 100% and still false: two of the four did not come through the step above",
    );
    assert.ok(overlapping.whyNoShare, "so it says why instead");
  }

  // ── who sat an interview: people, from both places one is recorded ───────────────────────────
  {
    const now = new Date(t(10));
    const booking = (candidate_id: string | null, hour: number, outcome: string | null) => ({
      candidate_id,
      outcome,
      starts_at: t(hour),
    });
    const sat = interviewedCandidateIds(
      [
        booking("two-rounds", 1, "shortlisted"),
        booking("two-rounds", 5, "rejected"),
        booking("not-answered-yet", 2, null),
        booking("did-not-come", 3, "did_not_come"),
        booking("withdrew", 3, "withdrew"),
        booking("no-answer", 3, "no_answer"),
        booking("came-the-second-time", 3, "will_reschedule"),
        booking("came-the-second-time", 6, "attended"),
        booking("booked-for-later", 20, null),
        booking(null, 4, "attended"), // somebody from outside Recruitment: no candidate record
      ],
      [
        { candidateId: "two-rounds", scheduledAt: t(1), outcome: "passed" },
        { candidateId: "only-on-the-application", scheduledAt: t(1), outcome: null },
        { candidateId: "never-replied", scheduledAt: t(1), outcome: "no_response" },
        { candidateId: "no-time-set", scheduledAt: null, outcome: null },
      ],
      now,
    );
    assert.deepEqual(
      [...sat].sort(),
      ["came-the-second-time", "not-answered-yet", "only-on-the-application", "two-rounds"],
      "one person however many rounds, from either door; never a no-show, an interview still to come, or an outsider",
    );
  }

  // ── a hire is the candidate's own status, with the application behind it where there is one ──
  {
    const application = (id: string, candidate_id: string, tag: string | null) => ({
      attributed_channel_code: tag,
      candidate_id,
      converted_employee_hr_id: null,
      id,
      last_stage_changed_at: null,
    });
    const hired = hiredCandidates(
      [
        { id: "no-application", status: "hired" },
        { id: "tagged", status: "hired" },
        { id: "record-lags", status: "shortlisted" },
        { id: "not-hired", status: "shortlisted" },
      ],
      [
        application("a1", "tagged", null),
        application("a2", "tagged", "PX-MRE"),
        application("a3", "record-lags", null),
      ],
    );
    assert.deepEqual(
      hired.map(({ application: behind, candidate }) => [candidate.id, behind?.attributed_channel_code ?? null]),
      [
        ["no-application", null],
        ["tagged", "PX-MRE"],
        ["record-lags", null],
      ],
      "55 people were hired while 2 applications said so - a hire must not need an application, and one person "
        + "with two of them is one hire that keeps its tag",
    );
  }

  // ── a zero denominator mid-funnel must not divide ────────────────────────────────────────────
  {
    const funnel = buildFunnel([
      { label: "Offers", people: people(0) },
      { label: "Hires", people: people(0) },
    ]);
    assert.equal(
      funnel[1].conversionFromPrevious,
      null,
      "0 of 0 is unknown, not 0% and certainly not NaN on a screen",
    );
  }

  // ── The Offers step counted the empty table ───────────────────────────────────────────────────
  //
  // Measured on production 2026-09-08: `ats_offers` held 0 rows and had never held one, while
  // `offers` held 3 — two sent that day. The funnel read its Offers step from `ats_offers` alone,
  // so it showed ZERO while three real letters were out with real people. Zero is the worst wrong
  // answer available, because it is also exactly what "no offers yet" looks like: nothing alerts on
  // it and nothing contradicts it.
  {
    assert.equal(offersMade(0, 3), 3, "three letters and no governed offer is three offers, not zero");
    assert.equal(offersMade(2, 0), 2, "the governed chain alone still counts");
    assert.equal(offersMade(2, 3), 5, "both doors count — there is no key to deduplicate them on");
    assert.equal(offersMade(0, 0), 0, "genuinely none is still none");
    // A `head: true` count comes back null when the row is absent, and `null + 3` is 3, not NaN.
    assert.equal(offersMade(null, 3), 3, "a null count must not poison the sum");
    assert.equal(offersMade(undefined, undefined), 0, "two missing counts are zero, never NaN");
  }

  // And the reader itself must ask BOTH tables. The pure function above cannot see which tables the
  // query list names, and querying one of them is the whole original defect.
  {
    const source = fs.readFileSync(
      path.join(process.cwd(), "src", "lib", "recruitment", "hiring-analytics.ts"),
      "utf8",
    );
    for (const table of ['from("ats_offers")', 'from("offers")']) {
      assert.ok(
        source.includes(table),
        `the funnel must count ${table} — reading only one of the two offer tables is the defect this fixes`,
      );
    }
    assert.ok(
      source.includes("offersMade("),
      "the Offers step must go through offersMade, so the rule stays testable",
    );
    // The same defect on the interview step: 1 row in `ats_interviews` against 206 on the calendar.
    for (const table of ['from("ats_interview_bookings")', 'from("ats_interviews")']) {
      assert.ok(source.includes(table), `the interview step must read ${table} - an interview is recorded in two places`);
    }
  }
}
