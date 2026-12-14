import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  calculateOrganogramStructureKpis,
  organogramHasSalesSeats,
} from "../src/lib/reports/organogram-safety.ts";
import type { OrganogramReportRow } from "../src/lib/reports/vacancies.ts";

/**
 * The Head Office organogram holds no sales seat, yet it drew the four sales-seat cards (Medical
 * Sales Representatives, District, Regional and National Sales Managers) and "Total Line
 * Structure", every one reading 0 of 0, a "Structure Completion" panel reading "0 of 0 sales seats
 * filled" over an empty bar, and a "National Sales Manager" box on the spine that could
 * only repeat "Head Office" (owner, 2026-12-14: "fix the Head Office organogram's sales-seat
 * cards"). A line with no sales seat now shows none of them; a sales line keeps both, an open seat
 * counting as a seat.
 */

function seat(overrides: Partial<OrganogramReportRow>): OrganogramReportRow {
  return {
    hrId: "X-1",
    jobTitle: "Staff",
    positionTitle: null,
    sourceRowNumber: null,
    type: "employee",
    vacancyCode: null,
    ...overrides,
  } as unknown as OrganogramReportRow;
}

export function runOrganogramHeadOfficeSalesSeatCardsTests() {
  const headOffice = [
    seat({ hrId: "B-185", jobTitle: "Finance and Admin Manager" }),
    seat({ hrId: "B-10", jobTitle: "HR Manager" }),
    seat({ hrId: "OF-0006", jobTitle: "Training Manager" }),
    seat({ hrId: "SFE-1", jobTitle: "SFE Manager" }),
    seat({ hrId: "HR-OPEN-1", jobTitle: "HR Specialist", type: "vacancy", vacancyCode: "HR-OPEN-1" }),
  ];
  const headOfficeKpis = calculateOrganogramStructureKpis(headOffice);
  assert.equal(headOfficeKpis.total.total, 0, "Head Office titles must not be counted as sales seats");
  assert.equal(
    organogramHasSalesSeats(headOfficeKpis),
    false,
    "a line with no sales seat must hide the sales-seat cards and the National Sales Manager box",
  );

  // One open medical rep seat is still a sales line: the cards must stay, reading 0 of 1.
  const salesLine = [
    seat({ hrId: "B-185", jobTitle: "Finance and Admin Manager" }),
    seat({ hrId: "MR-OPEN-1", jobTitle: "Medical Representative", type: "vacancy", vacancyCode: "MR-OPEN-1" }),
  ];
  const salesKpis = calculateOrganogramStructureKpis(salesLine);
  assert.equal(salesKpis.medicalRep.vacant, 1);
  assert.equal(organogramHasSalesSeats(salesKpis), true, "an open sales seat keeps the cards");

  // The chart gates both pieces on that answer.
  const chart = readFileSync(new URL("../src/components/organogram/org-chart.tsx", import.meta.url), "utf8");
  const stripGate = chart.indexOf("{hasSalesSeats ? (");
  assert.ok(stripGate > 0, "the KPI strip must render only when the line has a sales seat");
  assert.ok(chart.indexOf("<KpiCard", stripGate) > stripGate, "the KpiCards must sit inside the hasSalesSeats gate");
  const completionGate = chart.indexOf("{hasSalesSeats ? (", stripGate + 1);
  assert.ok(
    completionGate > stripGate && chart.indexOf("<CompletionBar", completionGate) > completionGate,
    "Structure Completion must render only when the line has a sales seat (it would read 0 of 0)",
  );
  assert.equal(
    chart.indexOf("<CompletionBar", completionGate),
    chart.indexOf("<CompletionBar", stripGate),
    "no ungated Structure Completion may sit before the gated one",
  );
  const spineGate = chart.indexOf("{lineLeader || hasSalesSeats ? (");
  assert.ok(spineGate > 0, "the National Sales Manager box must render only with a leader or a sales seat");
  assert.ok(
    chart.indexOf('?? "National Sales Manager"', spineGate) > spineGate,
    "the National Sales Manager box must sit inside its gate",
  );

  console.log("  ✓ organogram: a line without sales seats shows no sales-seat cards and no NSM box");
}
