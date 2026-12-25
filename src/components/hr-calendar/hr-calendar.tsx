"use client";

import {
  Baby,
  CalendarDays,
  Cake,
  Printer,
  RefreshCw,
  Search,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import {
  AdminCallout,
  AdminInsightChip,
  AdminPageHero,
  AdminSectionHeader,
  AdminStatCard,
  AdminTableShell,
} from "@/components/admin/admin-design-system";
import {
  PortalEmptyState,
  PortalRecordCard,
  PortalRecordFields,
  PortalResponsiveDataList,
} from "@/components/employee-portal/portal-primitives";
import { BreakableCode } from "@/components/ui/breakable-code";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDateOnly, parseDateOnly } from "@/lib/date-only";
import {
  buildHrCalendarDays,
  buildHrCalendarEvents,
  labelHrCalendarEvent,
} from "@/lib/hr-calendar/calendar-logic";
import { AEGIS_DAYS_BACK, buildHrCalendarQualityEvents } from "@/lib/hr-calendar/quality-days";
import type {
  HrCalendarEmployee,
  HrCalendarEvent,
  HrCalendarEventType,
  HrCalendarQuality,
  HrCalendarQualityEvent,
} from "@/lib/hr-calendar/types";
import { cn, formatEmployeeDisplayName } from "@/lib/utils";
import type { ReactNode } from "react";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { phxSelectClassName } from "@/components/ui/form-tokens";


type Props = {
  initialData: HrCalendarEmployee[] | null;
  initialError: string | null;
  /** Whether the viewer may print milestone cards — Super Admin only, gated server-side. */
  canPrintCards: boolean;
  /** AEGIS's audit and training days (owner, 24 Dec 2026), or why they are not here. */
  quality: HrCalendarQuality;
};

type EventTypeFilter = HrCalendarEventType | HrCalendarQualityEvent["eventType"] | "all";
/** One line of the list: somebody's own day, or a day of AEGIS with the people it needs. */
type CalendarRow = { event: HrCalendarEvent; kind: "person" } | { event: HrCalendarQualityEvent; kind: "quality" };

/**
 * The milestones deep link for one event, or null when the row has no card. The workspace opens on
 * this person and this period; a `b<n>` period prints a birthday card, an `Ny`/`1m` a service one,
 * and `0d` the arrival itself — the first day as a member of the family.
 */
function cardHref(event: HrCalendarEvent): string | null {
  if (!event.spec) return null;
  const params = new URLSearchParams({ hrId: event.employee.hrId, period: event.spec });
  return `/milestones?${params.toString()}`;
}

const allValue = "__all__";
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const selectClassName  = phxSelectClassName;
const panelClassName =
  "rounded-[28px] border border-white/75 bg-white/94 shadow-[0_28px_90px_rgba(15,23,42,0.12)] ring-1 ring-slate-900/5";
const months = [
  { label: "January", value: 1 },
  { label: "February", value: 2 },
  { label: "March", value: 3 },
  { label: "April", value: 4 },
  { label: "May", value: 5 },
  { label: "June", value: 6 },
  { label: "July", value: 7 },
  { label: "August", value: 8 },
  { label: "September", value: 9 },
  { label: "October", value: 10 },
  { label: "November", value: 11 },
  { label: "December", value: 12 },
];

function HrCalendarPageShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative overflow-hidden rounded-[34px] border border-[#FED7AA]/80 bg-[radial-gradient(circle_at_10%_0%,rgba(249,115,22,0.13),transparent_34%),linear-gradient(135deg,#FFF7ED_0%,#F8FAFC_44%,#FFFFFF_100%)] p-4 shadow-[0_30px_110px_rgba(15,23,42,0.11)] sm:p-5">
      <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-phx-accent/45 to-transparent" />
      <div className="relative space-y-6">{children}</div>
    </div>
  );
}

function parseDate(value: string | null) {
  return parseDateOnly(value);
}

function formatDate(value: string) {
  return formatDateOnly(value, "en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function dayOfMonth(value: string) {
  return parseDate(value)?.getDate() ?? 0;
}

function uniqueOptions(values: string[]) {
  return Array.from(new Set(values.filter(Boolean))).sort((a, b) =>
    a.localeCompare(b),
  );
}

function eventLabel(event: HrCalendarEvent) {
  return labelHrCalendarEvent(event.eventType, event.tenureYears);
}

function eventClass(eventType: HrCalendarEventType) {
  if (eventType === "new_hire") {
    return "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]";
  }

  if (eventType === "first_month") {
    return "border-[#BAE6FD] bg-[#F0F9FF] text-[#075985]";
  }

  if (eventType === "birthday") {
    return "border-phx-line-strong bg-phx-paper text-phx-ink-2";
  }

  return "border-[#FED7AA] bg-phx-accent-soft text-phx-accent-press";
}

function eventBadgeTone(eventType: HrCalendarEventType): BadgeTone {
  if (eventType === "new_hire") {
    return "ok";
  }

  if (eventType === "first_month") {
    return "info";
  }

  if (eventType === "birthday") {
    return "neutral";
  }

  return "warn";
}

function eventDayLabel(eventType: HrCalendarEventType) {
  if (eventType === "new_hire") {
    return "New hire";
  }

  if (eventType === "first_month") {
    return "First month";
  }

  if (eventType === "birthday") {
    return "Birthday";
  }

  return "Anniversary";
}

function qualityClass(eventType: HrCalendarQualityEvent["eventType"]) {
  return eventType === "audit" ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]" : "border-[#C7D2FE] bg-[#EEF2FF] text-[#3730A3]";
}

function qualityDates(event: HrCalendarQualityEvent) {
  return event.from === event.to ? formatDate(event.from) : `${formatDate(event.from)} to ${formatDate(event.to)}`;
}

/** More names than this open under a press: a training for everyone is the whole company. */
const NAMES_SHOWN = 6;

function QualityPeople({ people }: { people: HrCalendarEmployee[] }) {
  if (people.length === 0) return <span>Nobody on this calendar</span>;
  const names = people.map((person) => formatEmployeeDisplayName(person.fullName)).join(", ");
  if (people.length <= NAMES_SHOWN) return <span className="break-words">{names}</span>;
  return (
    <details>
      <summary className="cursor-pointer font-semibold text-phx-accent-press">{people.length} people</summary>
      <p className="mt-1 break-words">{names}</p>
    </details>
  );
}

/** What the badge does not already say: an inspection by the Authority is no audit of ours. */
const qualityExtra = (event: HrCalendarQualityEvent) => (event.what === "Audit" || event.what === "Training" ? null : event.what);

const rowKey = (row: CalendarRow) =>
  row.kind === "quality" ? row.event.key : `${row.event.eventType}-${row.event.employee.hrId}-${row.event.date}`;
const rowDay = (row: CalendarRow) => (row.kind === "quality" ? (row.event.daysInMonth[0] ?? 0) : dayOfMonth(row.event.date));

export function HrCalendar({ canPrintCards, initialData, initialError, quality }: Props) {
  const today = new Date();

  // A "Print card" link, shown only to someone who may print and only for a row that has a card.
  // Same href everywhere; the three surfaces (grid chip, mobile card, desktop row) style it to fit.
  function cardActions(event: HrCalendarEvent) {
    if (!canPrintCards) return null;
    const href = cardHref(event);
    if (!href) return null;
    return (
      <Link
        className="inline-flex items-center gap-1 text-phx-xs font-semibold text-phx-accent-press underline-offset-2 hover:underline"
        href={href}
        onClick={(clickEvent) => clickEvent.stopPropagation()}
      >
        <Printer className="h-3 w-3" />
        Print card
      </Link>
    );
  }

  const currentMonth = today.getMonth() + 1;
  const currentYear = today.getFullYear();

  const [areaFilter, setAreaFilter] = useState(allValue);
  const [eventTypeFilter, setEventTypeFilter] = useState<EventTypeFilter>("all");
  const [lineFilter, setLineFilter] = useState(allValue);
  const [query, setQuery] = useState("");
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const rows = useMemo(() => initialData ?? [], [initialData]);

  const allEvents = useMemo(
    () => buildHrCalendarEvents(rows, selectedMonth, selectedYear),
    [rows, selectedMonth, selectedYear],
  );

  const qualityDays = quality.state === "ready" ? quality.days : null;
  const allQuality = useMemo(
    () => (qualityDays ? buildHrCalendarQualityEvents(qualityDays, rows, selectedMonth, selectedYear) : []),
    [qualityDays, rows, selectedMonth, selectedYear],
  );

  const filterOptions = useMemo(
    () => ({
      areas: uniqueOptions(rows.map((row) => row.areaName)),
      lines: uniqueOptions(rows.map((row) => row.lineName)),
    }),
    [rows],
  );

  const filteredEvents = useMemo(() => {
    const search = query.trim().toLowerCase();

    return allEvents.filter((event) => {
      const searchable = [
        event.employee.fullName,
        event.employee.hrId,
        event.employee.jobTitle,
        event.employee.managerName,
      ]
        .join(" ")
        .toLowerCase();

      return (
        (!search || searchable.includes(search)) &&
        (eventTypeFilter === "all" || event.eventType === eventTypeFilter) &&
        (lineFilter === allValue || event.employee.lineName === lineFilter) &&
        (areaFilter === allValue || event.employee.areaName === areaFilter)
      );
    });
  }, [allEvents, areaFilter, eventTypeFilter, lineFilter, query]);

  // A day of AEGIS is in scope when its own words match, or when somebody it needs does.
  const filteredQuality = useMemo(() => {
    const search = query.trim().toLowerCase();
    const inScope = (person: HrCalendarEmployee) =>
      (lineFilter === allValue || person.lineName === lineFilter) && (areaFilter === allValue || person.areaName === areaFilter);
    return allQuality.filter((event) => {
      if (eventTypeFilter !== "all" && event.eventType !== eventTypeFilter) return false;
      const people = event.people.filter(inScope);
      if ((lineFilter !== allValue || areaFilter !== allValue) && people.length === 0) return false;
      return (
        !search ||
        `${event.what} ${event.about}`.toLowerCase().includes(search) ||
        people.some((person) => [person.fullName, person.hrId, person.jobTitle, person.managerName].join(" ").toLowerCase().includes(search))
      );
    });
  }, [allQuality, areaFilter, eventTypeFilter, lineFilter, query]);

  const rowsInScope = useMemo<CalendarRow[]>(
    () =>
      [
        ...filteredQuality.map((event): CalendarRow => ({ event, kind: "quality" })),
        ...filteredEvents.map((event): CalendarRow => ({ event, kind: "person" })),
      ].sort((left, right) => rowDay(left) - rowDay(right)),
    [filteredEvents, filteredQuality],
  );

  const eventsByDay = useMemo(() => {
    const map = new Map<number, CalendarRow[]>();

    for (const row of rowsInScope) {
      for (const day of row.kind === "quality" ? row.event.daysInMonth : [rowDay(row)]) {
        map.set(day, [...(map.get(day) ?? []), row]);
      }
    }

    // An audit or a training is on its square before the birthdays, so "+3 more" never hides it.
    for (const [day, list] of map) {
      map.set(day, [...list.filter((row) => row.kind === "quality"), ...list.filter((row) => row.kind === "person")]);
    }

    return map;
  }, [rowsInScope]);

  const calendarCells = useMemo(
    () => buildHrCalendarDays(selectedMonth, selectedYear),
    [selectedMonth, selectedYear],
  );
  const selectedMonthLabel =
    months.find((month) => month.value === selectedMonth)?.label ?? "Month";
  const newHireCount = filteredEvents.filter(
    (event) => event.eventType === "new_hire",
  ).length;
  const anniversaryCount = filteredEvents.filter(
    (event) => event.eventType === "anniversary",
  ).length;
  const birthdayCount = filteredEvents.filter(
    (event) => event.eventType === "birthday",
  ).length;
  const hasActiveFilters =
    areaFilter !== allValue ||
    eventTypeFilter !== "all" ||
    lineFilter !== allValue ||
    query.trim() ||
    selectedMonth !== currentMonth ||
    selectedYear !== currentYear;
  const activeFilterCount = [
    areaFilter !== allValue ? areaFilter : "",
    eventTypeFilter !== "all" ? eventTypeFilter : "",
    lineFilter !== allValue ? lineFilter : "",
    query.trim(),
    selectedMonth !== currentMonth ? String(selectedMonth) : "",
    selectedYear !== currentYear ? String(selectedYear) : "",
  ].filter(Boolean).length;

  function resetFilters() {
    setAreaFilter(allValue);
    setEventTypeFilter("all");
    setLineFilter(allValue);
    setQuery("");
    setSelectedMonth(currentMonth);
    setSelectedYear(currentYear);
  }

  if (initialError) {
    return (
      <Card className={`${panelClassName} overflow-hidden p-0`}>
        <AdminPageHero
          badges={
            <div className="flex flex-wrap gap-2">
              <AdminInsightChip>HR Calendar</AdminInsightChip>
            </div>
          }
          description="Track anniversaries, new hires, and birthdays."
          eyebrow="People Operations"
          icon={<CalendarDays className="h-3.5 w-3.5" />}
          title="HR Calendar"
        />
        <div className="p-5">
          <AdminCallout tone="danger">
            <CalendarDays className="mt-0.5 h-4 w-4 text-danger" />
            <div>
              <h2 className="text-sm font-semibold text-[#991B1B]">
                HR Calendar data unavailable
              </h2>
              <p className="mt-1 text-sm text-[#991B1B]">{initialError}</p>
            </div>
          </AdminCallout>
        </div>
      </Card>
    );
  }

  return (
    <HrCalendarPageShell>
      <AdminPageHero
        actions={
          <Button
            className="h-11 gap-2 rounded-2xl"
            disabled={!hasActiveFilters}
            onClick={resetFilters}
            variant="secondary"
          >
            <RefreshCw className="h-4 w-4" />
            Reset {activeFilterCount > 0 ? `(${activeFilterCount})` : ""}
          </Button>
        }
        badges={
          <div className="flex flex-wrap gap-2">
            <AdminInsightChip>{allEvents.length + allQuality.length} events</AdminInsightChip>
            <AdminInsightChip tone="orange">
              {selectedMonthLabel} {selectedYear}
            </AdminInsightChip>
            <AdminInsightChip tone="slate">
              {rowsInScope.length} in scope
            </AdminInsightChip>
          </div>
        }
        description={
          quality.state === "off"
            ? "Anniversaries, birthdays, and new hires in a monthly calendar."
            : "Anniversaries, birthdays, new hires, audits and training days in a monthly calendar."
        }
        eyebrow="People Operations"
        icon={<CalendarDays className="h-3.5 w-3.5" />}
        title="HR Calendar"
      />

      {quality.state === "unavailable" ? (
        <AdminCallout tone="warning">
          <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="text-sm font-semibold">
            AEGIS did not answer just now, so its audit and training days are missing from this calendar. Everything else is here.
          </p>
        </AdminCallout>
      ) : null}

      {quality.state === "ready" && today.getTime() - new Date(selectedYear, selectedMonth - 1, 1).getTime() > AEGIS_DAYS_BACK * 86_400_000 ? (
        <AdminCallout>
          <CalendarDays className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="text-sm font-semibold">Audit and training days show here for three months. Older ones are in AEGIS.</p>
        </AdminCallout>
      ) : null}

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <AdminStatCard
          description="Calendar items in scope"
          icon={<CalendarDays className="h-5 w-5" />}
          label="Total Events"
          value={rowsInScope.length}
        />
        <AdminStatCard
          description="First month on the team"
          icon={<UserPlus className="h-5 w-5" />}
          label="New Hires"
          value={newHireCount}
        />
        <AdminStatCard
          description="Annual work milestones"
          icon={<Cake className="h-5 w-5" />}
          label="Anniversaries"
          value={anniversaryCount}
        />
        <AdminStatCard
          description="Birth dates in scope"
          icon={<Baby className="h-5 w-5" />}
          label="Birthdays"
          value={birthdayCount}
        />
      </div>

      <AdminTableShell
        action={
          <Button
            className="h-11 gap-2 rounded-2xl"
            disabled={!hasActiveFilters}
            onClick={resetFilters}
            variant="secondary"
          >
            <RefreshCw className="h-4 w-4" />
            Reset {activeFilterCount > 0 ? `(${activeFilterCount})` : ""}
          </Button>
        }
        description="Use month, year, keyword, event type, line, and area filters to scope events."
        title="Filters"
      >
        <div className="grid gap-3 p-4 xl:grid-cols-6">
          <label className="block">
            <span className="mb-1.5 block text-phx-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Month</span>
            <SearchableSelect
              className={selectClassName}
              onChange={(event) => setSelectedMonth(Number(event.target.value))}
              value={selectedMonth}
            >
              {months.map((month) => (
                <option key={month.value} value={month.value}>
                  {month.label}
                </option>
              ))}
            </SearchableSelect>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-phx-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Year</span>
            <SearchableSelect
              className={selectClassName}
              onChange={(event) => setSelectedYear(Number(event.target.value))}
              value={selectedYear}
            >
              {Array.from(
                { length: 7 },
                (_, index) => currentYear - 3 + index,
              ).map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </SearchableSelect>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-phx-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Search</span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-phx-ink-soft" />
              <Input
                className="pl-9"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Name, HR ID, manager"
                value={query}
              />
            </span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-phx-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Event Type</span>
            <SearchableSelect
              className={selectClassName}
              onChange={(event) =>
                setEventTypeFilter(
                  event.target.value as EventTypeFilter,
                )
              }
              value={eventTypeFilter}
            >
              <option value="all">All events</option>
              <option value="new_hire">New hires</option>
              <option value="first_month">First month</option>
              <option value="anniversary">Anniversaries</option>
              <option value="birthday">Birthdays</option>
              {quality.state === "off" ? null : <option value="audit">Audits</option>}
              {quality.state === "off" ? null : <option value="training">Training days</option>}
            </SearchableSelect>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-phx-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Line</span>
            <SearchableSelect
              className={selectClassName}
              onChange={(event) => setLineFilter(event.target.value)}
              value={lineFilter}
            >
              <option value={allValue}>All lines</option>
              {filterOptions.lines.map((line) => (
                <option key={line} value={line}>
                  {line}
                </option>
              ))}
            </SearchableSelect>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-phx-xs font-black uppercase tracking-[0.14em] text-phx-ink-soft">Area</span>
            <SearchableSelect
              className={selectClassName}
              onChange={(event) => setAreaFilter(event.target.value)}
              value={areaFilter}
            >
              <option value={allValue}>All areas</option>
              {filterOptions.areas.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </SearchableSelect>
          </label>
        </div>
      </AdminTableShell>

      <Card className={`${panelClassName} overflow-hidden p-0`}>
        <AdminSectionHeader
          title={`${selectedMonthLabel} ${selectedYear}`}
          description="Events are grouped by calendar day. Birthdays are shown only when a birth date exists."
        />
        {/*
          The month grid is DESKTOP ONLY, which is the owner's admin-shell rule (AGENTS.md §4):
          desktop shows the full dashboard, mobile never does — mobile gets cards. It was
          `overflow-x-auto` over `min-w-[980px]`, so on a 375px phone the viewer met a 980px
          calendar and had to drag it sideways a screen and a half to reach Thursday.

          Nothing is lost by hiding it there: `eventsByDay` is built from `filteredEvents` (see
          the memo above), the very same set the Event Details card below renders as cards. The
          phone gets that list; the desktop gets both. The grid is fluid now rather than 980px,
          so it fills whatever width there is and the day chips wrap — no floor, no scroll.
        */}
        <div className="hidden md:block">
          <div className="bg-white/80">
            <div className="grid grid-cols-7 border-b border-[#FED7AA] bg-phx-accent-soft/80 backdrop-blur">
              {weekdays.map((weekday) => (
                <div
                  className="px-3 py-2 text-phx-2xs font-black uppercase tracking-[0.14em] text-phx-ink-soft"
                  key={weekday}
                >
                  {weekday}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {calendarCells.map((date, index) => {
                const day = date?.getDate() ?? null;
                const dayEvents = day ? eventsByDay.get(day) ?? [] : [];
                const isToday =
                  date &&
                  date.getFullYear() === today.getFullYear() &&
                  date.getMonth() === today.getMonth() &&
                  date.getDate() === today.getDate();

                return (
                  <div
                    className={cn(
                      "min-h-36 border-b border-r border-phx-line bg-white/95 p-2 transition-colors hover:bg-phx-accent-soft/55",
                      !date && "bg-phx-paper",
                      isToday && "bg-phx-accent-soft",
                    )}
                    key={`${index}-${day ?? "empty"}`}
                  >
                    {day ? (
                      <>
                        <div
                          className={cn(
                            "mb-2 flex h-6 w-6 items-center justify-center rounded-full text-sm font-semibold text-phx-ink",
                            isToday && "bg-orange-600 text-white",
                          )}
                        >
                          {day}
                        </div>
                        <div className="space-y-1.5">
                          {dayEvents.slice(0, 4).map((row) => {
                            if (row.kind === "quality") {
                              return (
                                <div
                                  className={cn(
                                    "block rounded-xl border px-2 py-1.5 text-xs shadow-[0_8px_18px_rgba(15,23,42,0.04)]",
                                    qualityClass(row.event.eventType),
                                  )}
                                  key={rowKey(row)}
                                >
                                  <p className="break-words font-semibold">{row.event.what}</p>
                                  <p className="break-words text-phx-xs font-medium opacity-80">{row.event.about}</p>
                                </div>
                              );
                            }
                            const { event } = row;
                            // Identical classes whether it is a link or not — the plan's rule, so a
                            // printable chip and a plain one read exactly alike but one is clickable.
                            const chipClass = cn(
                              "block rounded-xl border px-2 py-1.5 text-xs shadow-[0_8px_18px_rgba(15,23,42,0.04)]",
                              eventClass(event.eventType),
                            );
                            const key = rowKey(row);
                            const chipTitle = `${formatEmployeeDisplayName(event.employee.fullName)} - ${eventLabel(event)}`;
                            const body = (
                              <>
                                <p className="break-words font-semibold">
                                  {formatEmployeeDisplayName(event.employee.fullName)}
                                </p>
                                <p className="break-words text-phx-xs font-medium opacity-80">
                                  {eventLabel(event)}
                                </p>
                              </>
                            );
                            const href = canPrintCards ? cardHref(event) : null;
                            return href ? (
                              <Link className={chipClass} href={href} key={key} title={`${chipTitle} — print card`}>
                                {body}
                              </Link>
                            ) : (
                              <div className={chipClass} key={key} title={chipTitle}>
                                {body}
                              </div>
                            );
                          })}
                          {dayEvents.length > 4 ? (
                            <div className="rounded-xl border border-phx-line-strong bg-phx-paper px-2 py-1 text-xs font-medium text-phx-ink-soft">
                              +{dayEvents.length - 4} more
                            </div>
                          ) : null}
                        </div>
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Card>

      <Card className={`${panelClassName} overflow-hidden p-0`}>
        <AdminSectionHeader
          action={
            <Badge variant="neutral">
              {rowsInScope.length} visible
            </Badge>
          }
          description="Compact list for review and filtering."
          title={`Event Details (${rowsInScope.length})`}
        />
        {/* This list is what a phone gets in place of the month grid above — same events,
            one card each. The desktop half is a fixed-column table; neither has a width floor
            any more, so nothing here scrolls sideways at any viewport. */}
        <PortalResponsiveDataList
          empty={
            <PortalEmptyState
              message="Try another month, year, line, area, or event type."
              title="No HR calendar events found."
            />
          }
          getKey={rowKey}
          items={rowsInScope}
          renderCard={(row) => {
            if (row.kind === "quality") {
              return (
                <PortalRecordCard
                  meta={<span>{qualityDates(row.event)}</span>}
                  status={<Badge tone={row.event.eventType === "audit" ? "danger" : "info"}>{row.event.eventType === "audit" ? "Audit" : "Training"}</Badge>}
                  title={row.event.about || row.event.what}
                >
                  <PortalRecordFields
                    fields={[
                      ...(qualityExtra(row.event) ? [{ label: "Kind", value: qualityExtra(row.event) }] : []),
                      { label: "Needs", value: <QualityPeople people={row.event.people} /> },
                    ]}
                  />
                </PortalRecordCard>
              );
            }
            const { event } = row;
            return (
            <PortalRecordCard
              meta={
                <span>
                  {formatDate(event.date)} · <span className="font-mono">{event.employee.hrId}</span>
                </span>
              }
              actions={cardActions(event)}
              status={
                <Badge tone={eventBadgeTone(event.eventType)}>
                  {eventDayLabel(event.eventType)}
                </Badge>
              }
              title={formatEmployeeDisplayName(event.employee.fullName)}
            >
              <PortalRecordFields
                fields={[
                  { label: "Job Title", value: event.employee.jobTitle },
                  { label: "Line", value: event.employee.lineName },
                  { label: "Area", value: event.employee.areaName },
                  { label: "Manager", value: event.employee.managerName },
                  { label: "Work Email", value: event.employee.workEmail ?? "No work email" },
                ]}
              />
            </PortalRecordCard>
            );
          }}
          renderTable={() => (
            <div className="hidden bg-white/80 md:block">
              {/*
                Fits-the-screen golden rule (AGENTS.md §4). Mobile gets `renderCard` already, so the
                mobile half was met; this desktop half was `overflow-x-auto` over a
                `min-w-[980px]` floor, which is more than the content column has at 768px or in a
                1024px window — Line, Area and Manager sat behind a sideways scroll on a laptop.

                Fixed by MERGING columns, as the rule prescribes, never by shrinking type: eight
                columns become six. HR ID joins the employee cell that already carried the name and
                email, and Line and Area — two short codes about the same seat — share one column.
              */}
          <table className="w-full table-fixed text-left text-sm">
            <colgroup>
              <col className="w-[10.5%]" />
              <col className="w-[14.5%]" />
              <col className="w-[23%]" />
              <col className="w-[18%]" />
              <col className="w-[16%]" />
              <col className="w-[18%]" />
            </colgroup>
            <thead>
              <tr className="border-b border-[#FED7AA] bg-phx-accent-soft/80 text-phx-2xs font-black uppercase tracking-[0.16em] text-phx-ink-soft">
                {["Date", "Event", "Employee", "Job Title", "Line · Area", "Manager"].map((column) => (
                  <th className="break-words px-3 py-3" key={column}>
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-phx-line">
              {rowsInScope.map((row) => {
                if (row.kind === "quality") {
                  return (
                    <tr className="transition-colors hover:bg-phx-accent-soft/55" key={`${rowKey(row)}-row`}>
                      <td className="break-words px-3 py-3 font-medium text-phx-ink">{qualityDates(row.event)}</td>
                      <td className="px-3 py-3">
                        <Badge tone={row.event.eventType === "audit" ? "danger" : "info"}>
                          {row.event.eventType === "audit" ? "Audit" : "Training"}
                        </Badge>
                      </td>
                      <td className="break-words px-3 py-3" colSpan={4}>
                        <p className="break-words font-semibold text-phx-ink">{row.event.about || row.event.what}</p>
                        {qualityExtra(row.event) ? <p className="mt-0.5 break-words text-xs font-semibold text-phx-ink-soft">{qualityExtra(row.event)}</p> : null}
                        <div className="mt-0.5 break-words text-xs text-phx-ink-soft">
                          <QualityPeople people={row.event.people} />
                        </div>
                      </td>
                    </tr>
                  );
                }
                const { event } = row;
                return (
                  <tr
                    className="transition-colors hover:bg-phx-accent-soft/55"
                    key={`${rowKey(row)}-row`}
                  >
                    <td className="break-words px-3 py-3 font-medium text-phx-ink">
                      {formatDate(event.date)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-col items-start gap-1.5">
                        <Badge tone={eventBadgeTone(event.eventType)}>
                          {eventDayLabel(event.eventType)}
                        </Badge>
                        {cardActions(event)}
                      </div>
                    </td>
                    <td className="break-words px-3 py-3">
                      <div>
                        <p className="break-words font-semibold text-phx-ink">
                          {formatEmployeeDisplayName(event.employee.fullName)}
                        </p>
                        {/* An email address has no space to break at: it wraps after its "@" or a dot. */}
                        <p className="mt-0.5 break-words text-xs text-phx-ink-soft">
                          <BreakableCode value={event.employee.workEmail ?? "No work email"} />
                        </p>
                        <p className="mt-0.5 break-words font-mono text-xs text-phx-ink-soft">
                          {event.employee.hrId}
                        </p>
                      </div>
                    </td>
                    <td className="break-words px-3 py-3 text-phx-ink-soft">
                      {event.employee.jobTitle}
                    </td>
                    <td className="break-words px-3 py-3 text-phx-ink-soft">
                      {event.employee.lineName} · {event.employee.areaName}
                    </td>
                    <td className="break-words px-3 py-3 text-phx-ink-soft">
                      {event.employee.managerName}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
            </div>
          )}
        />
      </Card>
    </HrCalendarPageShell>
  );
}
