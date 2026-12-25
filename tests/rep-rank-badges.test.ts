import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  COMPANY_RANK_BADGE_LIMIT,
  LINE_RANK_BADGE_LIMIT,
  repRankStanding,
} from "../src/lib/employee-portal/rep-rank.ts";
import { ordinal, repRankView } from "../src/lib/employee-portal/rep-rank-view.ts";
import type { AchievementRow } from "../src/lib/sales/monthly-targets.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * THE MEDICAL REP'S RANK ON HIS LANDING PAGE.
 *
 * Owner, 2026-10-03: *"on medical reps landing overview I want to add a motivating badge if his ach%
 * is from the top 15 medical reps in the company — show him 'you ranked the 8th out of' and tell the
 * medical reps count of the company in the period from to. If not from 15 do not show anything. The
 * same thing but if from the top 7 in his line, so Hassan … area Pedia line will have 2 badges."*
 *
 * Four things can go wrong silently, and each is pinned below.
 *
 *  1. THE RANK COULD DISAGREE WITH THE PERCENTAGE PRINTED ABOVE IT. Achievement is ALL sales ÷
 *     target off the closing engine (Rule #1) — what the published closing and his portal overview
 *     divide. Re-deriving it, or dividing only the targeted slice (the covered rule it used until
 *     2026-10-25), puts a rank on the page that the closing contradicts.
 *  2. THE WINDOW COULD SILENTLY NARROW TO ONE MONTH. Owner, 2026-10-03, correcting the first
 *     build: *"do not calculate only August, calculate up to date — example for now 7 and 8, when
 *     9 closing is published then 7 8 9."* So the board is every PUBLISHED month summed and
 *     divided once, it widens by itself when a closing is published, and the badge prints the
 *     window it actually used — the keycard beside it shows ONE month and the two differ by
 *     design.
 *  3. A LEAVER COULD HOLD A PLACE. Source of Sales keeps a resigned rep's money, correctly, so a
 *     departed name sits on the raw board and pushes everyone below it down one. Measured on
 *     production for 2026-08: 3 of 73 ranked seats had already left, one of them in 8th place.
 *  4. A CONSOLATION BADGE COULD CREEP IN. "If not from 15 do not show anything" is the owner's own
 *     sentence. A greyed badge, a "keep going" line or a rank printed outside the band all break it.
 *
 * Comments are stripped before every source read: this file's prose spells the strings it pins, and
 * a test that matched its own explanation would pin nothing (AGENTS.md §2.1).
 */

const RANK = "src/lib/employee-portal/rep-rank.ts";
const SNAPSHOT = "src/lib/employee-portal/home-snapshot.ts";
const CENTER = "src/components/employee-portal/portal-command-center.tsx";
const PANEL = "src/components/employee-portal/rep-identity-panel.tsx";
const FIELD = "src/components/employee-portal/rep-identity-field.ts";
const PICKER = "src/components/employee-portal/rep-kpi-month-picker.tsx";
const SHARE = "src/components/employee-portal/rep-rank-share.tsx";

/** Source with comments removed and whitespace flattened — these files are hard-wrapped at ~100 cols. */
const flat = (path: string) => stripComments(readFileSync(path, "utf8")).replace(/\s+/g, " ");

/** One achievement row, with every field the engine returns so the fixtures stay type-complete. */
function row(partial: {
  repHrId: string;
  lineCode?: string | null;
  period?: string;
  actualValue: number;
  targetValue: number | null;
}): AchievementRow {
  const targetValue = partial.targetValue;
  return {
    period: partial.period ?? "2026-08",
    lineCode: partial.lineCode === undefined ? "cns" : partial.lineCode,
    regionCode: "RG1",
    areaCode: "AR1",
    areaState: "active",
    isOther: false,
    repSeatId: `seat-${partial.repHrId}`,
    repHrId: partial.repHrId,
    dmSeatId: "dm-seat",
    dmHrId: "B-900",
    productCode: "GU001",
    actualUnits: 1,
    actualValue: partial.actualValue,
    targetUnits: targetValue == null ? null : 1,
    targetValue,
    achievementValue: targetValue ? partial.actualValue / targetValue : null,
    achievementUnits: null,
    hasTarget: targetValue != null && targetValue > 0,
    hasActual: partial.actualValue > 0,
  };
}

const PUBLISHED = new Set([
  "cns|2026-07",
  "pedia|2026-07",
  "anti_infective|2026-07",
  "cns|2026-08",
  "pedia|2026-08",
  "anti_infective|2026-08",
]);

export function runRepRankBadgesTests() {
  // ── 1. The owner's own numbers ───────────────────────────────────────────────────────────────
  assert.equal(COMPANY_RANK_BADGE_LIMIT, 15, "the company badge is the top 15 — the owner's number");
  assert.equal(LINE_RANK_BADGE_LIMIT, 7, "the line badge is the top 7 — the owner's number");

  // ── 2. The ranking itself ────────────────────────────────────────────────────────────────────
  // Achievement descending, never raw sales: B-2 outsells B-1 and is still behind it, because
  // achievement is what the badge ranks.
  const board = [
    row({ repHrId: "B-1", actualValue: 200, targetValue: 100 }),
    row({ repHrId: "B-2", actualValue: 900, targetValue: 1000 }),
    row({ repHrId: "B-3", actualValue: 150, targetValue: 100 }),
  ];
  const first = repRankStanding(board, PUBLISHED, { hrId: "B-1" });
  assert.ok(first?.company, "a rep at 200% must hold a company badge");
  assert.equal(first.company.rank, 1, "200% ranks above 150% and 90%");
  assert.equal(first.company.outOf, 3, "out-of counts every rep that could be scored");
  assert.equal(Math.round(first.company.achievementPercent), 200, "the % on the badge is sales ÷ target");

  // ALL sales ÷ target, as the closing divides: B-4 sells 100 against his one target of 200 and 300
  // on an untargeted product, so the closing reads 400/200 = 200%. The covered rule read 50%
  // (production: PD0017 July, 21.76% on the badge against the closing's 25.90%).
  const mixed = [
    row({ repHrId: "B-4", actualValue: 100, targetValue: 200 }),
    row({ repHrId: "B-4", actualValue: 300, targetValue: null }),
    row({ repHrId: "B-5", actualValue: 150, targetValue: 100 }),
  ];
  const mixedStanding = repRankStanding(mixed, PUBLISHED, { hrId: "B-4" });
  assert.equal(
    Math.round(mixedStanding?.company?.achievementPercent ?? 0),
    200,
    "the badge divides ALL his sales by his target (400/200), never the targeted slice alone (50%)",
  );
  assert.equal(mixedStanding?.company?.rank, 1, "and ranks on it: 200% stands above 150%");
  assert.equal(
    repRankStanding(board, PUBLISHED, { hrId: "B-2" })?.company?.rank,
    3,
    "the biggest seller is LAST here — the board ranks achievement, not sales",
  );
  assert.equal(
    repRankStanding(board, PUBLISHED, { hrId: "b1" })?.company?.rank,
    1,
    "HR ids match hyphen- and case-insensitively: the engine's casing is not the repo's",
  );

  // Sales break a tie, the same way every portal leaderboard breaks one.
  const tied = [
    row({ repHrId: "B-10", actualValue: 100, targetValue: 100 }),
    row({ repHrId: "B-11", actualValue: 500, targetValue: 500 }),
  ];
  assert.equal(
    repRankStanding(tied, PUBLISHED, { hrId: "B-11" })?.company?.rank,
    1,
    "two reps both at 100% — the larger sales value takes the higher place",
  );

  // ── 3. Who is NOT on the board ───────────────────────────────────────────────────────────────
  // A rep with no target is not ranked and is not in anybody's denominator: 0% would be arithmetic,
  // not performance, and counting them in "out of N" would be a lie to every other rep.
  const withNoTarget = [
    row({ repHrId: "B-1", actualValue: 200, targetValue: 100 }),
    row({ repHrId: "B-2", actualValue: 150, targetValue: 100 }),
    row({ repHrId: "B-9", actualValue: 400, targetValue: null }),
  ];
  assert.equal(
    repRankStanding(withNoTarget, PUBLISHED, { hrId: "B-9" }),
    null,
    "a rep with no target gets no badge — there is nothing to be a percentage of",
  );
  assert.equal(
    repRankStanding(withNoTarget, PUBLISHED, { hrId: "B-1" })?.company?.outOf,
    2,
    "and they are not in the denominator either",
  );

  // A LEAVER comes off before the ranking, so the serving rep behind them moves up.
  const activeOnly = new Set(["B1", "B3"]);
  const withLeaver = [
    row({ repHrId: "B-1", actualValue: 200, targetValue: 100 }),
    row({ repHrId: "B-2", actualValue: 180, targetValue: 100 }),
    row({ repHrId: "B-3", actualValue: 150, targetValue: 100 }),
  ];
  assert.equal(
    repRankStanding(withLeaver, PUBLISHED, { hrId: "B-3" })?.company?.rank,
    3,
    "control: with nobody filtered, the third rep is third",
  );
  const afterLeaver = repRankStanding(withLeaver, PUBLISHED, { hrId: "B-3", activeHrKeys: activeOnly });
  assert.equal(afterLeaver?.company?.rank, 2, "a departed rep in 2nd must not hold the place of a serving rep");
  assert.equal(afterLeaver?.company?.outOf, 2, "and must not be counted in the 'out of N' every rep reads");
  assert.equal(
    repRankStanding(withLeaver, PUBLISHED, { hrId: "B-2", activeHrKeys: activeOnly }),
    null,
    "the leaver themself gets no badge",
  );
  // FAIL OPEN, never fail empty: a directory read that came back with nothing must rank everybody.
  assert.equal(
    repRankStanding(withLeaver, PUBLISHED, { hrId: "B-3", activeHrKeys: new Set() })?.company
      ?.outOf,
    3,
    "an empty active set is a FAILED directory read — it must rank everyone, not nobody",
  );

  // An UNPUBLISHED month is not a leaderboard. Same gate as every other sales surface.
  assert.equal(
    repRankStanding(board, new Set(), { hrId: "B-1" }),
    null,
    "no published closing for the line means no board at all",
  );
  // Head Office carries no line code, so it can never be published — and never ranked.
  assert.equal(
    repRankStanding([row({ repHrId: "B-1", actualValue: 200, targetValue: 100, lineCode: null })], PUBLISHED, {
      hrId: "B-1",
    }),
    null,
    "a row with no line is an area's row, never a person's rank",
  );

  // ── 3b. THE WINDOW IS CUMULATIVE, AND SUMMED BEFORE IT IS DIVIDED ────────────────────────────
  // Owner, 2026-10-03: "do not calculate only August, calculate up to date — example for now 7 and
  // 8, when 9 closing is published then 7 8 9." This fixture fails BOTH ways it can go wrong:
  //
  //   B-1  Jul   100 / 1,000 =  10%     B-2  Jul  500 / 1,000 = 50%
  //        Aug   400 /   100 = 400%          Aug   50 /   100 = 50%
  //        summed 500 / 1,100 = 45.5%        summed 550 / 1,100 = 50%
  //
  // Ranked on AUGUST ALONE, B-1 (400%) is first. Ranked on the AVERAGE of his monthly ratios
  // (205%) he is first too. Ranked the one correct way — summed, then divided once — he is SECOND.
  const cumulative = [
    row({ repHrId: "B-1", period: "2026-07", actualValue: 100, targetValue: 1000 }),
    row({ repHrId: "B-1", period: "2026-08", actualValue: 400, targetValue: 100 }),
    row({ repHrId: "B-2", period: "2026-07", actualValue: 500, targetValue: 1000 }),
    row({ repHrId: "B-2", period: "2026-08", actualValue: 50, targetValue: 100 }),
  ];
  const cumulativeFirst = repRankStanding(cumulative, PUBLISHED, { hrId: "B-2" });
  const cumulativeSecond = repRankStanding(cumulative, PUBLISHED, { hrId: "B-1" });
  assert.equal(cumulativeFirst?.company?.rank, 1, "the steadier rep leads the CUMULATIVE board");
  assert.equal(
    cumulativeSecond?.company?.rank,
    2,
    "a 400% August does NOT win: ranking one month, or averaging the monthly ratios, would put him first",
  );
  assert.equal(
    Math.round((cumulativeSecond?.company?.achievementPercent ?? 0) * 10) / 10,
    45.5,
    "the % is the summed window (500/1,100), never 400% and never the 205% an average would give",
  );
  assert.equal(cumulativeSecond?.fromPeriod, "2026-07", "the window starts at the earliest published month");
  assert.equal(cumulativeSecond?.toPeriod, "2026-08", "and ends at the latest one");
  assert.equal(
    cumulativeSecond?.windowLabel,
    "Jul – Aug 2026",
    "the badge prints the window it used — a rank with no period on it is a fact about nothing",
  );

  // AN UNPUBLISHED MONTH NEVER WIDENS THE WINDOW. September's rows are present and must be ignored
  // until its closing is published — at which point the window becomes Jul–Sep on its own.
  const withSeptember = [
    ...cumulative,
    row({ repHrId: "B-1", period: "2026-09", actualValue: 9000, targetValue: 100 }),
    row({ repHrId: "B-2", period: "2026-09", actualValue: 1, targetValue: 100 }),
  ];
  const stillAugust = repRankStanding(withSeptember, PUBLISHED, { hrId: "B-1" });
  assert.equal(stillAugust?.toPeriod, "2026-08", "an unpublished September must not reach the board");
  assert.equal(stillAugust?.company?.rank, 2, "nor change the ranking");
  const septemberPublished = new Set([...PUBLISHED, "cns|2026-09", "pedia|2026-09", "anti_infective|2026-09"]);
  const afterPublish = repRankStanding(withSeptember, septemberPublished, { hrId: "B-1" });
  assert.equal(afterPublish?.toPeriod, "2026-09", "publishing September widens the window with no code change");
  assert.equal(afterPublish?.windowLabel, "Jul – Sep 2026", "and the badge says so");
  assert.equal(afterPublish?.company?.rank, 1, "and his September carries him to the top of the cumulative board");

  // A single-month window still reads as a period, not as a range.
  const julyOnly = new Set(["cns|2026-07", "pedia|2026-07", "anti_infective|2026-07"]);
  assert.equal(
    repRankStanding(cumulative, julyOnly, { hrId: "B-2" })?.windowLabel,
    "Jul 2026",
    "one published month is named, never printed as a range against itself",
  );

  // ── 4. The two bands, and the silence outside them ───────────────────────────────────────────
  // 16 reps, one line. The 15th holds a company badge, the 16th holds nothing at all.
  const sixteen = Array.from({ length: 16 }, (_, index) =>
    row({ repHrId: `B-${index + 1}`, actualValue: 1600 - index * 100, targetValue: 1000 }),
  );
  assert.equal(
    repRankStanding(sixteen, PUBLISHED, { hrId: "B-15" })?.company?.rank,
    15,
    "15th of the company still earns the badge",
  );
  assert.equal(
    repRankStanding(sixteen, PUBLISHED, { hrId: "B-16" }),
    null,
    "16th earns NOTHING — neither badge, and no half-empty standing to render around: 'if not from 15 do not show anything'",
  );
  assert.equal(
    repRankStanding(sixteen, PUBLISHED, { hrId: "B-7" })?.line?.rank,
    7,
    "7th of the line still earns the line badge",
  );
  assert.equal(
    repRankStanding(sixteen, PUBLISHED, { hrId: "B-8" })?.line,
    null,
    "8th of the line does not",
  );
  assert.equal(
    repRankStanding(sixteen, PUBLISHED, { hrId: "B-404" }),
    null,
    "a rep with no rows in the month is not on the board at all",
  );

  // ── 5. The line board is its own board ───────────────────────────────────────────────────────
  // The owner's own example: strong in his line, nowhere near the company top 15. Eight CNS reps all
  // above him, and he is still 1st of Pedia.
  const twoLines = [
    ...Array.from({ length: 16 }, (_, index) =>
      row({ repHrId: `C-${index + 1}`, actualValue: 2000 - index * 10, targetValue: 1000, lineCode: "cns" }),
    ),
    row({ repHrId: "P-1", actualValue: 500, targetValue: 1000, lineCode: "pedia" }),
    row({ repHrId: "P-2", actualValue: 400, targetValue: 1000, lineCode: "pedia" }),
  ];
  const pediaBest = repRankStanding(twoLines, PUBLISHED, { hrId: "P-1" });
  assert.equal(pediaBest?.company, null, "outside the company top 15 — so no company badge");
  assert.equal(pediaBest?.line?.rank, 1, "but first in his own line");
  assert.equal(pediaBest?.line?.outOf, 2, "against his own line's reps only, never the company's");
  assert.equal(pediaBest?.line?.lineName, "Pedia", "the badge names the line, not its code");
  const cnsBest = repRankStanding(twoLines, PUBLISHED, { hrId: "C-1" });
  assert.ok(cnsBest?.company && cnsBest.line, "a rep can hold BOTH badges — the owner's two-badge case");
  assert.equal(cnsBest.line.lineName, "CNS", "and the second badge names his line");

  // A rep holding rows on two lines belongs to the line carrying most of their money — not to
  // whichever line the engine happened to return first. Two of 73 seats straddled lines in 2026-08.
  const straddler = [
    row({ repHrId: "B-1", actualValue: 10, targetValue: 100, lineCode: "cns" }),
    row({ repHrId: "B-1", actualValue: 900, targetValue: 1000, lineCode: "pedia" }),
    row({ repHrId: "P-9", actualValue: 100, targetValue: 1000, lineCode: "pedia" }),
  ];
  assert.equal(
    repRankStanding(straddler, PUBLISHED, { hrId: "B-1" })?.line?.lineName,
    "Pedia",
    "the rep's line is where the money is, not the first row seen",
  );

  // ── 6. The loader's own guards ───────────────────────────────────────────────────────────────
  const rankSource = flat(RANK);
  assert.ok(
    /loadAchievementRange\(SALES_VS_TARGET_FLOOR, current\)/.test(rankSource),
    `${RANK}: the window runs from the engine floor to today — every published month, not one`,
  );
  assert.ok(
    !/period: options\.period|row\.period !== /.test(rankSource),
    `${RANK}: no single-period filter may come back — the board is cumulative (owner, 2026-10-03)`,
  );
  assert.ok(
    /getEmployeeDirectoryRows\(\)\.catch/.test(rankSource),
    `${RANK}: the directory read is caught — a failed lookup ranks everybody, it never fails the page`,
  );
  assert.ok(
    rankSource.includes("applyAchievementAreaMerges"),
    `${RANK}: Fayoum/Beni Suef merge BEFORE grouping, like every other consumer of these rows`,
  );
  assert.ok(
    rankSource.includes("isRowPublished"),
    `${RANK}: published rows only — an unpublished month is an unfinished one, not a leaderboard`,
  );

  // ── 7. The tile's month, and the badge's own window ──────────────────────────────────────────
  // These are DIFFERENT windows and must stay visibly different: the keycard is one month, the
  // badge is every published month summed. The tile's label is still single-sourced so it cannot
  // drift from the number it sits above.
  const snapshot = flat(SNAPSHOT);
  assert.ok(
    snapshot.includes("effectivePeriod"),
    `${SNAPSHOT}: the month the tile actually shows is computed once, server-side`,
  );
  assert.ok(
    /effectivePeriod: currentPoint && currentPoint\.targetValue > 0 \? currentPeriod/.test(snapshot),
    `${SNAPSHOT}: the picked month counts only when it is published WITH a target — the tile's own rule`,
  );
  assert.ok(
    /newestFirst\.find\(\(point\) => point\.targetValue > 0\)/.test(snapshot),
    `${SNAPSHOT}: the fallback is the newest published month WITH a target, off the same four points the tile draws`,
  );
  assert.ok(
    /mrAchievementPeriod,/.test(snapshot) && /mrRankStanding,/.test(snapshot),
    `${SNAPSHOT}: both fields must reach the snapshot the page renders`,
  );
  assert.ok(
    /loadRepRankStanding\(hrId\)\.catch\(\(\) => null\)/.test(snapshot),
    `${SNAPSHOT}: the rank takes NO period — it ranks the published window — and never rejects`,
  );
  assert.ok(
    !/loadRepRankStanding\(hrId, /.test(snapshot),
    `${SNAPSHOT}: passing a period back in would narrow the board to one month again`,
  );

  const center = flat(CENTER);
  assert.ok(
    /const achMonth = mrAchievementPeriod \?/.test(center),
    `${CENTER}: the Achievement tile's own month label comes from mrAchievementPeriod`,
  );
  // 🔒 ONE PIECE DIRECTLY UNDER HIS BANNER (owner, 25 Dec 2026): the rank, his details and the KPI month. The
  // same panel stands there while the rank is still being read, with no figure and no promise of one.
  const rep = center.slice(center.indexOf("function MedicalRepCommandCenter("), center.indexOf("async function RepDayColumn("));
  assert.ok(rep.length > 2000, `${CENTER}: the rep's landing must be found, or the checks below prove nothing`);
  assert.match(
    rep,
    /details=\{ <Suspense fallback=\{<RepIdentityPanel [^>]*standing=\{null\} \/>\}> <RepHonourCard [^>]*standing=\{cards\.rankStanding\} \/> <\/Suspense> \}/,
    `${CENTER}: the rank streams into the panel under his banner, and the page never waits for it`,
  );
  assert.equal(
    (center.match(/<RepIdentityPanel [^>]*standing=\{mrRankStanding\} \/>/g) ?? []).length,
    1,
    `${CENTER}: ONE panel carries the rank — never a second strip or a second badge`,
  );
  // 🔒 "Remove this section, Medical Representative / Field Performance" (owner, 2026-10-03). The bar
  // the strip used to sit above is gone from the REP's landing — the other roles keep theirs.
  assert.ok(
    !/<PortalContextBar context="Field Performance" role="Medical Representative"/.test(center),
    `${CENTER}: no "Medical Representative · Field Performance" bar on the rep's landing — he removed it`,
  );
  // 🔒 LINE · JOINED · REPORTS TO ON ONE LINE, AT EVERY WIDTH (owner, 2026-10-03: "in mobile view I want
  // this to be in one line, not two"). It paired Line + Joined on a phone and stacked Reports To under
  // them. The row no longer turns into a column below sm, and the last cell takes what is left. Every
  // cell stays min-w-0 and its value wraps: a long name breaks onto a second line inside its own cell,
  // never an ellipsis and never a sideways scroll (measured with "Anti Infective" and a three-part
  // manager name at 375px — one row, nothing clipped, page overflow 0).
  assert.ok(
    /<div className="relative flex gap-px">/.test(center) && !/flex flex-col gap-px sm:flex-row/.test(center),
    `${CENTER}: Line, Joined and Reports To share ONE row on a phone — never stacked into two`,
  );
  assert.ok(
    !/RepRankBadges|RepPerformanceCardShare|RepHonourStrip/.test(center),
    `${CENTER}: the two medals, the export panel and the striped bar are gone — he replaced them`,
  );

  // ── 8. Which rank is the big one ─────────────────────────────────────────────────────────────
  // Owner, 25 Dec 2026: "the one that is big, the company rank … and the one after the line Anti Infective is
  // the line rank", then "if no company rank make the line rank, it is the big one".
  const place = (rank: number, outOf: number) => ({ rank, outOf, ranked: outOf, vacant: 0, achievementPercent: 80 });
  const window = { fromPeriod: "2026-07", toPeriod: "2026-11", windowLabel: "Jul – Nov 2026" };
  const inLine = { ...place(3, 38), lineName: "Anti Infective" };
  assert.deepEqual(
    repRankView({ ...window, company: place(8, 111), line: inLine }),
    { main: { rank: 8, outOf: 111, label: "Company rank" }, lineRank: { rank: 3, outOf: 38 } },
    "both ranks: the company's is the big one, his line's sits after his line's name",
  );
  assert.deepEqual(
    repRankView({ ...window, company: null, line: inLine }),
    { main: { rank: 3, outOf: 38, label: "Line rank" }, lineRank: null },
    "no company rank: his line rank is the big one, and it is never printed twice",
  );
  assert.deepEqual(
    repRankView({ ...window, company: place(15, 111), line: null }),
    { main: { rank: 15, outOf: 111, label: "Company rank" }, lineRank: null },
    "a company rank alone prints no line rank he does not hold",
  );
  assert.equal(repRankView({ ...window, company: null, line: null }), null, "outside both bands there is nothing to print");
  assert.equal(repRankView(null), null, "and nothing while the rank is still being read");
  assert.deepEqual([1, 2, 3, 8, 11, 12, 13, 21, 111].map(ordinal), ["1st", "2nd", "3rd", "8th", "11th", "12th", "13th", "21st", "111th"], "a rank inside a sentence reads as an ordinal");

  // ── 9. The panel ─────────────────────────────────────────────────────────────────────────────
  const panel = flat(PANEL);
  const field = flat(FIELD);
  const picker = flat(PICKER);
  const share = flat(SHARE);
  assert.match(panel, /\{main\.rank\} <\/span>/, `${PANEL}: the figure is the big rank`);
  assert.match(panel, /of \{main\.outOf\}/, `${PANEL}: with how many it is out of`);
  assert.match(panel, /\{main\.label\}/, `${PANEL}: and it says whose rank it is`);
  assert.equal((panel.match(/\{standing\.windowLabel\}/g) ?? []).length, 1, `${PANEL}: a rank with no period on it is a fact about nothing`);
  {
    const order = ['<Line label="Line">', '<Line label="Line rank">', '<Line label="Joined">', '<Line className="@[82rem]:shrink" label="Reports to">', "<RepKpiMonthPicker className={REP_FIELD_LINE}"].map((part) => panel.indexOf(part));
    assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > (order[i - 1] ?? 0))), `${PANEL}: Line, then Line rank right after it, Joined, Reports to and the KPI month, in that order (${order.join(", ")})`);
  }
  // "Make the number smaller. You don't have to make it this big." The box is cut to the figure's own ink, so the
  // distances he asked for ("always take care of the distances") are the ones he sees.
  assert.match(panel, /phx-rank-figure relative top-\[-0\.05em\] text-\[60px\] font-bold leading-\[0\.73\] [^"]*@\[82rem\]:text-\[84px\]/, `${PANEL}: the figure is 60px on a phone and 84px on a laptop, no bigger`);
  assert.match(field, /REP_FIELD_LINE = `flex min-h-\[34px\] flex-wrap content-center items-center gap-y-1\.5 px-4 py-1\.5 /, `${FIELD}: every row beside the rank is the same 34px, and a value too long to sit beside its label goes under it whole`);
  // "Mobile view: fix reports to be never truncated, in one sentence" (owner, 25 Dec 2026). The label keeps one width, so the
  // short names still start on one edge; the values are free to move, never told to break.
  assert.match(field, /REP_FIELD_LINE_LABEL = `\$\{REP_FIELD_LABEL\} w-16 shrink-0 whitespace-nowrap /, `${FIELD}: every value beside the rank starts on one edge`);
  assert.match(panel, /<span className=\{REP_FIELD_LINE_LABEL\}>/, `${PANEL}: and his details wear that label`);
  assert.ok(!/w-full items-center/.test(picker), `${PICKER}: the month sits beside its label, or under it, but is never made as wide as the row`);
  assert.match(field, /REP_FIELD_LINE = `[^`]*@\[82rem\]:shrink-0 /, `${FIELD}: on a laptop no date or line breaks onto two lines`);
  // "Make it zebra table" (owner, 25 Dec 2026): every second detail is tinted, with a rank and without one, and the tint
  // replaces the thin lines. :nth-child counts every sibling, so the details stand directly beside each other.
  assert.match(field, /const REP_FIELD_ZEBRA = "even:bg-slate-100";/, `${FIELD}: every second detail is tinted`);
  assert.equal((field.match(/ \$\{REP_FIELD_ZEBRA\}`;/g) ?? []).length, 2, `${FIELD}: beside a rank and with none`);
  assert.ok(!/border-b|divide-|border-t /.test(field) && !/divide-|border-b/.test(panel), `${PANEL}: no thin line is drawn between two details`);
  assert.match(panel, /<div className="grid @\[82rem\]:flex"> \{employee\.line \? <Line label="Line">/, `${PANEL}: with a rank the details are direct neighbours`);
  assert.match(panel, /<div className=\{`\$\{PANEL\} @\[56rem\]:flex @\[56rem\]:min-h-\[76px\]`\}> \{employee\.line \? <Line label="Line" row=\{REP_FIELD_OPEN_LINE\}>/, `${PANEL}: and with none`);
  assert.match(panel, /<Line className="@\[82rem\]:shrink" label="Reports to">/, `${PANEL}: only a long manager's name gives way`);
  assert.match(panel, /border-r border-slate-100 px-1\.5 /, `${PANEL}: the rank's column keeps its words off its two edges`);
  assert.match(panel, /flex flex-wrap items-center justify-center gap-x-1\.5 gap-y-2 whitespace-nowrap [^"]*"> \{standing\.windowLabel\}/, `${PANEL}: on the smallest phones the share glyph goes under the period, and the period itself never breaks`);
  // His first column is the first keycard's width, so the two edges are one edge.
  assert.match(panel, /@\[82rem\]:grid-cols-\[calc\(\(100%-1\.5rem\)\/4\)_minmax\(0,1fr\)\]/, `${PANEL}: the rank's column is one keycard wide`);
  assert.match(center, /grid grid-cols-2 gap-2 @3xl:grid-cols-4/, `${CENTER}: four keycards with three 0.5rem gaps, which is what that 1.5rem is`);
  // "Don't make it noisy. Make it classy."
  assert.ok(!/lucide-react|gradient|animate-|drop-shadow|blur/.test(panel), `${PANEL}: no icon, gradient, movement or glow beside the figure`);
  assert.equal((panel.match(/<img /g) ?? []).length, 1, `${PANEL}: the one picture is the Sato mark`);
  for (const [name, source] of [[PANEL, panel], [FIELD, field], [PICKER, picker], [SHARE, share]] as const) {
    assert.ok(!/\brounded(-|\b)/.test(source), `${name}: the square-edge golden rule`);
    assert.ok(!/truncate|line-clamp|text-ellipsis|break-words|break-all|overflow-wrap:anywhere/.test(source), `${name}: a value is never cut and never broken inside a word`);
    assert.ok(!/overflow-x-auto|min-w-\[/.test(source), `${name}: a horizontal scroll is the bug, never the fix`);
    assert.ok(!/(?:^|[\s"`])(?:sm|md|lg|xl|2xl):/.test(source), `${name}: it is drawn from the panel's own width, never the window's: with the menu open a laptop window still reads wide`);
    assert.ok(!/netSalary|payslip/i.test(source), `${name}: no payslip on a landing surface`);
  }
  assert.equal((panel.match(/className="@container"/g) ?? []).length, 2, `${PANEL}: with a rank and without one, the panel measures itself`);
  // A rep with no rank: the same table over the whole width on a phone, one row on a laptop.
  assert.match(field, /REP_FIELD_OPEN_LINE = `grid min-h-\[34px\] grid-cols-\[84px_minmax\(0,1fr\)\] /, `${FIELD}: the same 34px rows`);
  assert.match(panel, /<Line className="@\[56rem\]:shrink" label="Reports to" row=\{REP_FIELD_OPEN_LINE\}>/, `${PANEL}: and only a long manager's name gives way`);

  // The figure's own face, from our own server.
  const css = readFileSync("src/styles/portal-rep-rank.css", "utf8");
  assert.match(readFileSync("app/globals.css", "utf8"), /@import "\.\.\/src\/styles\/portal-rep-rank\.css";/, "the figure's stylesheet is loaded");
  assert.match(css, /url\("\/fonts\/playfair-display-latin\.woff2"\)/, "the face is served from public/fonts");
  assert.ok(readFileSync("public/fonts/playfair-display-latin.woff2").length > 10_000, "and the file is there");
  assert.match(css, /font-variant-numeric: lining-nums;/, "lining figures: the old-style ones hang below the line, and a 3 or a 7 would sit crooked");

  // ── 10. The month box, and the one small control ─────────────────────────────────────────────
  assert.match(picker, /cn\(phxSelectClassName, "absolute inset-x-0 top-1\/2 h-12 w-full -translate-y-1\/2 text-base opacity-0"\)/, `${PICKER}: the native select lies over its line, 48px tall to press, 16px type so a phone does not zoom the page`);
  assert.match(picker, /has-\[:focus-visible\]:outline-orange-500/, `${PICKER}: a keyboard still sees where it is`);
  assert.match(share, /const \[open, setOpen\] = useState\(false\);/, `${SHARE}: closed until he presses it`);
  assert.match(share, /useDismissOnOutsideInteraction\(box, open, setOpen\);/, `${SHARE}: a press outside closes it`);
  assert.match(share, /className="relative inline-flex h-\[13px\] w-\[13px\][^"]*after:absolute after:-inset-2\.5/, `${SHARE}: a 13px glyph with a 33px press area — never bigger than the rank ("what is the primary and what is the extra?")`);
}
