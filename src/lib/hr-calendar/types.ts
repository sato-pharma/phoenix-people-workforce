import type { AegisQualityDay } from "@/lib/aegis/hr";

export type HrCalendarEmployee = {
  areaName: string;
  birthDate: string;
  fullName: string;
  hireDate: string;
  hrId: string;
  jobTitle: string;
  lineName: string;
  managerName: string;
  workEmail: string | null;
};

export type HrCalendarEventType = "anniversary" | "birthday" | "first_month" | "new_hire";

export type HrCalendarEvent = {
  date: string;
  employee: HrCalendarEmployee;
  eventType: HrCalendarEventType;
  tenureYears: number;
  /**
   * The milestone period this row can be printed as — `0d` for the arrival (the first day as a
   * member of the family), `1m`, `5y`, `b4` — or null when the row has no card (a birthday or
   * anniversary with no usable date). A calendar chip is a link only when this is set.
   */
  spec: string | null;
};

/** An audit, an inspection or a training day of AEGIS, with the people it needs (owner, 24 Dec 2026). */
export type HrCalendarQualityEvent = {
  about: string;
  /** The days of the month on screen it covers, 1 to 31. */
  daysInMonth: number[];
  eventType: "audit" | "training";
  from: string;
  key: string;
  /** Those of the people it needs who are on this calendar. */
  people: HrCalendarEmployee[];
  to: string;
  what: string;
};

/** `off`: Phoenix is not linked to AEGIS, so the calendar says nothing of it. */
export type HrCalendarQuality = { state: "off" | "unavailable" } | { days: AegisQualityDay[]; state: "ready" };

export type HrWeeklyOffMode = "working" | "am_only" | "pm_only" | "full_day";

export type HrWeeklyOffPolicy = {
  friday: HrWeeklyOffMode;
  saturday: HrWeeklyOffMode;
  thursday: HrWeeklyOffMode;
};
