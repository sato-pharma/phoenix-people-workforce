/**
 * A SYNTHETIC performance record. Nobody here exists: the people, the line, the district, the
 * territories and the year are invented, so a test of the paper's wording never prints a real
 * person's figures into a repository.
 *
 * The numbers are chosen to make the rules visible: every month's sales carry a fraction, so a total
 * rounded once (750,002) differs from the sum of its printed rows (750,003); the last month has a
 * district with no target in the comparison; two managers tie on a KPI.
 */

import type { PerformanceRecordInputs, RecordKpiPeer } from "@/lib/performance-record/model";

export const SYNTHETIC_SUBJECT_HR_ID = "ZZ-0001";

const peer = (hrId: string, name: string, overallPct: number, pmAttainmentPct: number): RecordKpiPeer => ({
  amAttainmentPct: overallPct - 5,
  amRate: Number((overallPct / 50).toFixed(2)),
  coveragePct: overallPct + 4,
  frequencyPct: overallPct - 20,
  hireDate: "2030-01-05",
  hrId,
  name,
  overallPct,
  pmAttainmentPct,
  pmRate: Number((pmAttainmentPct / 10).toFixed(2)),
});

export function syntheticPerformanceRecordInputs(): PerformanceRecordInputs {
  return {
    claims: [
      { approved: 150, claimed: 150, date: "2031-03-15", status: "approved" },
      { approved: null, claimed: 220, date: "2031-04-02", status: "rejected" },
      { approved: null, claimed: 180, date: "2031-05-20", status: "pending" },
    ],
    compareLabel: "Orion line",
    doubleVisits: {
      days: 20,
      evening: 80,
      morning: 10,
      partners: [
        { count: 70, gender: "female", hireDate: "2030-02-01", hrId: "ZZ-0011", lastWorkingDate: null, name: "Nadia Fawzy" },
        { count: 30, gender: "male", hireDate: "2031-04-01", hrId: "ZZ-0012", lastWorkingDate: null, name: "Tarek Soliman" },
      ],
      peerTotals: [90, 110],
      pharmacy: 0,
      total: 100,
      workingDays: 50,
    },
    fromIso: "2031-03-10",
    kpiMonths: [
      {
        compare: { planned: 1000, visited: 700 },
        customers: [
          { name: "Nadia Fawzy", note: "Harbour", planned: 100, visited: 70 },
          { name: "Tarek Soliman", note: "Old Town, first month", planned: 50, visited: 20 },
        ],
        month: "2031-04",
        peers: [
          { ...peer(SYNTHETIC_SUBJECT_HR_ID, "Laila Mansour", 45, 52), hireDate: "2031-03-10" },
          peer("ZZ-0002", "Hossam Radwan", 70, 66),
          // Started the same day as the subject: the pair the "started on the same day" note compares.
          { ...peer("ZZ-0003", "Mariam Sabry", 60, 52), hireDate: "2031-03-10" },
          peer("ZZ-0004", "Yehia Lotfy", 40, 30),
        ],
      },
      {
        compare: { planned: 1200, visited: 900 },
        customers: [
          { name: "Nadia Fawzy", note: "Harbour", planned: 120, visited: 90 },
          { name: "Tarek Soliman", note: "Old Town", planned: 80, visited: 30 },
        ],
        month: "2031-05",
        peers: [
          { ...peer(SYNTHETIC_SUBJECT_HR_ID, "Laila Mansour", 50, 55), hireDate: "2031-03-10" },
          peer("ZZ-0002", "Hossam Radwan", 72, 70),
          { ...peer("ZZ-0003", "Mariam Sabry", 64, 60), hireDate: "2031-03-10" },
          peer("ZZ-0004", "Yehia Lotfy", 44, 35),
        ],
      },
    ],
    morningFlags: { charged: 0, dates: ["2031-03-18", "2031-04-22"] },
    ownVisits: { days: 4, evening: 9, morning: 3, pharmacy: 0, visits: 12 },
    planKept: { pct: 40, peerPcts: [38, 42] },
    probation: { decidedOn: null, decision: null, endDate: "2031-06-09", feedbackCount: 0 },
    readOnIso: "2031-06-05",
    sales: {
      baseline: [
        {
          compareDistrictsWithoutTarget: [],
          compareSales: 3_200_000,
          compareTarget: 5_000_000,
          period: "2031-02",
          sales: 400_000.4,
          target: 500_000,
        },
      ],
      months: [
        {
          compareDistrictsWithoutTarget: [],
          compareSales: 3_000_000,
          compareTarget: 5_000_000,
          period: "2031-03",
          sales: 300_000.6,
          target: 600_000,
        },
        {
          compareDistrictsWithoutTarget: [],
          compareSales: 2_800_000,
          compareTarget: 5_000_000,
          period: "2031-04",
          sales: 250_000.6,
          target: 600_000,
        },
        {
          compareDistrictsWithoutTarget: ["Delta North"],
          compareSales: 1_500_000,
          compareTarget: 4_000_000,
          period: "2031-05",
          sales: 200_000.6,
          target: 600_000,
        },
      ],
      products: [
        { name: "Alpha Syrup", sales: 600_000, target: 1_500_000 },
        { name: "Beta Drops", sales: 150_001.8, target: 300_000 },
      ],
      units: [
        {
          byPeriod: {
            "2031-02": { sales: 250_000, target: 300_000 },
            "2031-03": { sales: 200_000, target: 350_000 },
            "2031-04": { sales: 150_000, target: 350_000 },
            "2031-05": { sales: 100_000, target: 350_000 },
          },
          holderGender: "female",
          holderHrId: "ZZ-0011",
          holderName: "Nadia Fawzy",
          holderSince: null,
          key: "area|H1",
          name: "Harbour",
          vacantSince: null,
        },
        {
          byPeriod: {
            "2031-02": { sales: 150_000.4, target: 200_000 },
            "2031-03": { sales: 100_000.6, target: 250_000 },
            "2031-04": { sales: 100_000.6, target: 250_000 },
            "2031-05": { sales: 100_000.6, target: 250_000 },
          },
          holderGender: "male",
          holderHrId: "ZZ-0012",
          holderName: "Tarek Soliman",
          holderSince: "2031-04-01",
          key: "area|O1",
          name: "Old Town",
          vacantSince: null,
        },
      ],
    },
    subject: {
      districtName: "North Coast",
      fullName: "Laila Hassan Mansour",
      gender: "female",
      hireDate: "2031-03-10",
      hrId: SYNTHETIC_SUBJECT_HR_ID,
      jobTitle: "District Sales Manager",
      level: "district",
      lineName: "Orion",
      managerName: "Karim Zaki",
      managerRole: "Regional Sales Manager",
      name: "Laila Mansour",
      probationEndDate: "2031-06-09",
    },
    team: { leavers: [], reps: 2, units: 2 },
    toIso: "2031-06-05",
  };
}
