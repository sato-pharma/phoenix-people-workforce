// A REP CONTRACTED FOR AFTERNOONS ONLY OWES NO MORNING VISIT (owner, 2026-12-17: "leave Ahmed Farag and
// Mohamed Gamal out of the morning visit KPI").
//
// The contract lives on the employee record — `employees.work_half` = `pm_only` — and is read from there,
// never from a list of names here, so the next part-timer is covered the day HR sets the field. Both men
// had logged no morning visit at all and read a red 0% against 2 a day that nobody had asked of them.
//
// What it means on every board that scores a call rate: his AM rate and AM attainment are ABSENT ("Not
// asked"), never 0%; the overall averages the measures that are left; and his days and any morning visit he
// did make leave the team's AM figure together, the way ruling A1 (`noGpsFeed`) leaves a feedless rep out.
// PM, pharmacy, coverage and frequency score him exactly as before.
//
// Pure words only, so a client component may import it. The read is in pm-only-reps.ts.

/** What an AM cell prints in place of a percentage. */
export const AM_NOT_ASKED = "Not asked";

/** Why, under the cell. */
export const AM_NOT_ASKED_WHY = "Part time, PM only";

/** Why, inside the overall KPI's printed arithmetic: "left out: AM (part time, PM only)". */
export const AM_NOT_ASKED_REASON = "part time, PM only";
