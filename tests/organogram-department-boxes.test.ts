import assert from "node:assert/strict";

import { buildOrganogramChartCounts } from "../src/lib/reports/organogram-counts.ts";
import {
  buildOrganogramLanes,
  HEAD_OFFICE_DEPARTMENT_FALLBACK,
  type OrganogramRow,
} from "../src/lib/reports/organogram-view-model.ts";

/**
 * Head Office people are drawn in one box per DEPARTMENT (owner, 2026-12-14: "show departments as
 * boxes on the organogram"), the same day OF-0006 moved from Marketing to a new L&D department.
 *
 * Before this the Head Office branch was grouped by MANAGER — "CEO Direct Reports" held the Finance
 * Manager, the HR Manager, the Training Manager and the SFE Manager side by side — so the chart
 * printed nobody's department. These assertions pin the boxes, who lands in each, the order inside
 * a box, the catch-all for an open seat, and that a sales seat never leaves its district lane.
 */

function row(overrides: Partial<OrganogramRow> = {}): OrganogramRow {
  return {
    areaId: null,
    areaName: null,
    departmentId: null,
    departmentName: null,
    displayName: "Person",
    employeeDepartmentName: null,
    fullName: "Person",
    hireDate: null,
    hrId: "X-1",
    jobTitle: "Medical Rep",
    lineId: 4,
    lineName: "Head Office",
    managerHrId: "AA",
    managerName: "Atta Gehad",
    positionId: null,
    positionTitle: null,
    regionName: null,
    type: "employee",
    ...overrides,
  } as unknown as OrganogramRow;
}

const person = (hrId: string, fullName: string, department: string | null, managerHrId = "AA", jobTitle = "Staff") =>
  row({
    displayName: fullName,
    employeeDepartmentName: department,
    fullName,
    hrId,
    jobTitle,
    managerHrId,
    positionTitle: jobTitle,
  });

export function runOrganogramDepartmentBoxesTests() {
  const ceo = row({
    displayName: "Atta Gehad",
    employeeDepartmentName: "Executive",
    fullName: "Atta Gehad",
    hrId: "AA",
    jobTitle: "CEO",
    lineId: null,
    lineName: null,
    managerHrId: null,
    positionTitle: "CEO",
  });
  const rows: OrganogramRow[] = [
    ceo,
    person("B-185", "Abdelnaser El Marina", "Finance", "AA", "Finance and Admin Manager"),
    person("OF-0002", "Abdelazim El Sadiq", "Finance", "AA", "Financial Advisor"),
    person("A-1", "Mahmoud Ibrahim", "Admins", "B-185", "Admin Assistant"),
    person("B-10", "Omayma Gaweesh", "Human Resources", "AA", "HR Manager"),
    person("HR-011", "Yathreb Goda", "Human Resources", "B-10", "Talent Acquisition"),
    person("OF-0006", "Shabaan Lobna", "L&D", "AA", "Training Manager"),
    person("A-9", "Hamed AboElftouh", "Marketing", "AA", "Marketing Manager"),
    person("A-8", "Ragab Sheeba", "Marketing", "A-9", "Group Product Manager"),
    person("AB", "Shawky Khalifa", "R&D", "AA", "Toll Manufacturing Manager (TMM)"),
    person("A-3", "Snagik Mai", "QPPV", "AB", "QPPV"),
    // An open Head Office seat carries no department of its own: it takes its manager's.
    row({ displayName: "Vacant", fullName: "Vacant", hrId: "HO-VAC-1", jobTitle: "HR Specialist", managerHrId: "B-10", type: "vacancy" }),
    // Neither the person nor anyone below the CEO names a department: the catch-all box.
    person("OF-0099", "No Department", null, "AA", "Driver"),
    // A sales seat on the same chart keeps its district lane.
    row({
      departmentName: "Sales",
      displayName: "Pedia Manager",
      fullName: "Pedia Manager",
      hrId: "DM-1",
      jobTitle: "District Sales Manager",
      lineId: 2,
      lineName: "Pedia",
      managerHrId: "AA",
      positionTitle: "District Sales Manager",
    }),
  ];

  const lanes = buildOrganogramLanes(rows);
  const departments = lanes.groups.filter((group) => group.kind === "department");
  const box = (name: string) => departments.find((group) => group.name === name);
  const hrIds = (name: string) => box(name)?.members.map((member) => member.hrId) ?? [];

  // 1. One box per department, alphabetical, the catch-all last; the CEO is in none of them.
  assert.deepEqual(
    departments.map((group) => group.name),
    ["Admins", "Finance", "Human Resources", "L&D", "Marketing", "QPPV", "R&D", HEAD_OFFICE_DEPARTMENT_FALLBACK],
    "every Head Office department is its own box, alphabetical, with the catch-all last",
  );
  assert.equal(
    departments.some((group) => group.members.some((member) => member.hrId === "AA")),
    false,
    "the CEO stays in the top box and never inside a department",
  );

  // 2. The case that started it: OF-0006 is in L&D, not Marketing.
  assert.deepEqual(hrIds("L&D"), ["OF-0006"], "Shabaan Lobna is the L&D box");
  assert.equal(hrIds("Marketing").includes("OF-0006"), false, "Shabaan Lobna is not in Marketing");

  // 3. A box keeps the reporting line inside it: the head first, their reports after.
  assert.deepEqual(hrIds("Marketing"), ["A-9", "A-8"], "the Marketing Manager heads his box, the GPM under him");
  assert.deepEqual(hrIds("Finance"), ["OF-0002", "B-185"], "two people who both report outside the box are drawn by name");
  // A person reporting across departments sits in HIS OWN department, not his manager's.
  assert.deepEqual(hrIds("Admins"), ["A-1"], "an admin assistant reporting to the Finance Manager sits in Admins");
  assert.deepEqual(hrIds("QPPV"), ["A-3"], "the QPPV sits in QPPV, not her manager's R&D");

  // 4. An open seat takes its manager's department; nobody vanishes.
  assert.deepEqual(hrIds("Human Resources"), ["B-10", "HR-011", "HO-VAC-1"], "the HR Manager, his report, then the open HR seat");
  assert.deepEqual(hrIds(HEAD_OFFICE_DEPARTMENT_FALLBACK), ["OF-0099"], "a person with no department lands in the catch-all box");

  // 5. No Head Office person is in two places, and none falls into a manager lane.
  const headOfficeIds = rows.filter((candidate) => candidate.lineName === "Head Office").map((candidate) => candidate.hrId);
  for (const hrId of headOfficeIds) {
    const placements = lanes.groups.flatMap((group) => group.members).filter((member) => member.hrId === hrId).length;
    assert.equal(placements, 1, `${hrId} is drawn exactly once`);
  }
  assert.equal(
    lanes.groups.some((group) => group.name === "CEO Direct Reports" || group.name === "Manager AA"),
    false,
    "the Head Office branch is no longer grouped by manager",
  );

  // 6. The sales seat keeps its district lane.
  assert.equal(
    lanes.groups.some((group) => group.dsm?.hrId === "DM-1" && group.kind !== "department"),
    true,
    "a District Sales Manager keeps his own lane",
  );

  // 7. The chart's footer counts departments apart from other reporting groups.
  const counts = buildOrganogramChartCounts(rows, lanes.groups);
  assert.equal(counts.lanes.departments, 8, "eight department boxes are counted");
  assert.equal(counts.lanes.other, 0, "no department is counted as an 'other reporting group'");
}
