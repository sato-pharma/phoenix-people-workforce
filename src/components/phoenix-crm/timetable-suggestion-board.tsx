"use client";

/**
 * Phoenix CRM — the Place checks tab "Named on a timetable" (owner, 27 Dec 2026, "Build it"): customers still
 * waiting whom the timetable of a building on the same list already names.
 *
 * The rule is `timetable-suggestions.ts`. Each card is one customer in one building: the photo that names them,
 * the name as it is written there, and the hours read beside it, which he corrects before he presses.
 * "Validate" saves the hours, seats the customer in the building and approves the seat; "Not this customer"
 * keeps the pair off the list, with an Undo until the page is left.
 *
 * 🔴 THE SUPER ADMIN'S ALONE, LAZY AND KEPT — as "Same customer, other line". The routes refuse everyone else.
 * 🔴 THE HOURS ARE ASKED FOR TWO CARDS AT A TIME, and only for the cards drawn: each is one photo read by the AI.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AdminCallout } from "@/components/admin/admin-design-system";
import { crmPost, messageOf, useCrmGet } from "@/components/phoenix-crm/api";
import { countText } from "@/components/phoenix-crm/format";
import { CrmPhotoThumb } from "@/components/phoenix-crm/photo";
import { TimingsEditor } from "@/components/phoenix-crm/timings-editor";
import { CrmButton, CrmFacts, CrmLoadError, CrmLoading, CrmNote, CrmPill, CrmShowMore } from "@/components/phoenix-crm/ui";
import { PLACE_CHECK_PHOTO_CLASS } from "@/components/phoenix-crm/validated-place-list";
import {
  HOURS_NOT_READ,
  type SuggestionHours,
  type TimetableSuggestionAnswer,
  type TimetableSuggestionBoard,
  type TimetableSuggestionRow,
  type TimetableSuggestionSaved,
} from "@/lib/phoenix-crm/timetable-suggestions";
import type { PhoenixCrmTiming } from "@/lib/phoenix-crm/types";
import { hasActiveValidationReviewFilter, matchesValidationReviewFilters, type ValidationReviewFilters } from "@/lib/phoenix-crm/validation-review-filters";

const ROUTE = "/api/phoenix-crm/validation-reviews/timetable-suggestions";
const HOURS_ROUTE = `${ROUTE}/hours`;

const CARDS_PAGE = 10;
const HOURS_AT_ONCE = 2;

const pairOf = (row: TimetableSuggestionRow) => ({ customerId: row.customerId, sharedPlaceId: row.sharedPlaceId });

/** One question per card for as long as the tab is open, two on the wire at a time. */
function useHoursReader(): (row: TimetableSuggestionRow) => Promise<SuggestionHours> {
  const asked = useRef(new Map<string, Promise<SuggestionHours>>());
  const lanes = useRef<Promise<unknown>[]>(Array.from({ length: HOURS_AT_ONCE }, () => Promise.resolve()));
  const next = useRef(0);
  return useCallback((row) => {
    const held = asked.current.get(row.key);
    if (held) return held;
    const lane = next.current % HOURS_AT_ONCE;
    next.current += 1;
    const answer = lanes.current[lane]
      .then(() => crmPost<SuggestionHours>(HOURS_ROUTE, pairOf(row), "hours"))
      .catch((): SuggestionHours => ({ daysWithoutHour: [], note: HOURS_NOT_READ, timings: [] }));
    lanes.current[lane] = answer;
    asked.current.set(row.key, answer);
    return answer;
  }, []);
}

function visitsText(row: TimetableSuggestionRow): string {
  if (row.visits === 0) return "None yet";
  if (row.visitsHere === 0) return `${countText(row.visits)}, none at this building`;
  return row.visitsHere === row.visits ? `${countText(row.visits)}, all at this building` : `${countText(row.visits)}, ${countText(row.visitsHere)} at this building`;
}

function SuggestionCard({
  onAnswered,
  readHours,
  row,
}: {
  onAnswered: (row: TimetableSuggestionRow, saved: TimetableSuggestionSaved) => void;
  readHours: (row: TimetableSuggestionRow) => Promise<SuggestionHours>;
  row: TimetableSuggestionRow;
}) {
  const [hours, setHours] = useState<SuggestionHours | null>(row.hours);
  const [timings, setTimings] = useState<PhoenixCrmTiming[]>(row.hours?.timings ?? []);
  const [busy, setBusy] = useState<TimetableSuggestionAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Hours he wrote while the photo was still being read are his: the reading never replaces them.
  const touched = useRef(false);

  useEffect(() => {
    if (row.hours) return;
    let here = true;
    void readHours(row).then((read) => {
      if (!here) return;
      setHours(read);
      if (!touched.current) setTimings(read.timings);
    });
    return () => {
      here = false;
    };
  }, [readHours, row]);

  const answer = async (choice: "validate" | "not_him") => {
    setBusy(choice);
    setError(null);
    try {
      onAnswered(row, await crmPost<TimetableSuggestionSaved>(ROUTE, { ...pairOf(row), answer: choice, ...(choice === "validate" ? { timings } : {}) }, "saved"));
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(null);
    }
  };

  return (
    <div className="min-w-0 space-y-3 border-t-4 border-slate-200 px-4 py-4 first:border-t-0">
      <div className="min-w-0 space-y-1">
        <p className="break-words text-base font-black text-slate-950">
          <bdi>{row.name}</bdi>
        </p>
        <p className="break-words text-xs font-semibold text-slate-700">
          {row.repName} · {row.territory}
        </p>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {row.speciality ? <CrmPill tone="neutral">{row.speciality}</CrmPill> : null}
        {row.grade ? <CrmPill tone="neutral">Class {row.grade}</CrmPill> : null}
        {row.visitsHere > 0 ? <CrmPill tone="good">Visited at this building</CrmPill> : null}
        {row.whole ? <CrmPill tone="info">Whole name on the timetable</CrmPill> : <CrmPill tone="warn">Part of the name on the timetable</CrmPill>}
        {row.sharedWith.map((other) => (
          <CrmPill key={other} tone="warn">
            Could also be <bdi>{other}</bdi>
          </CrmPill>
        ))}
      </div>
      {/* A phone reads the photo first, then the hours under it; from md they stand side by side. */}
      <div className="min-w-0 space-y-3 md:grid md:grid-cols-2 md:gap-4 md:space-y-0">
        <div className="min-w-0 space-y-3">
          <CrmPhotoThumb alt={`Timetable of ${row.buildingName}`} className={PLACE_CHECK_PHOTO_CLASS} lazy path={row.photoPath} rotatable />
          {row.otherPhotos.length > 0 ? (
            <>
              <p className="break-words text-xs font-semibold text-slate-700">This building has more than one photo, and the name may be on any of them.</p>
              {row.otherPhotos.map((path) => (
                <CrmPhotoThumb alt={`Timetable of ${row.buildingName}, another photo`} className={PLACE_CHECK_PHOTO_CLASS} key={path} lazy path={path} rotatable />
              ))}
            </>
          ) : null}
          <CrmFacts
            facts={[
              { label: "Written on the timetable", value: row.nameOnBoard },
              { label: "Building", value: row.buildingName },
              { label: "Brick", value: row.brickName ?? "Not named" },
              { label: "Photo taken", value: row.photoTakenText ?? "Not recorded" },
              { label: "Visits", value: visitsText(row), wide: true },
            ]}
          />
        </div>
        <div className="min-w-0 space-y-3">
          {hours === null ? <CrmLoading label="Reading the hours from the photo" /> : hours.note ? <CrmNote tone="warn">{hours.note}</CrmNote> : null}
          <TimingsEditor
            disabled={busy !== null}
            idPrefix={`named-${row.key.replace("|", "-")}`}
            onChange={(next) => {
              touched.current = true;
              setTimings(next);
            }}
            value={timings}
          />
          {error ? <CrmNote tone="bad">{error}</CrmNote> : null}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <CrmButton busy={busy === "validate"} disabled={busy !== null || timings.length === 0} onClick={() => void answer("validate")} size="sm" variant="success">
              Validate with these hours
            </CrmButton>
            <CrmButton busy={busy === "not_him"} disabled={busy !== null} onClick={() => void answer("not_him")} size="sm" variant="secondary">
              Not this customer
            </CrmButton>
          </div>
          {hours !== null && timings.length === 0 ? <p className="break-words text-xs font-semibold text-slate-500">Add at least one day and hour to validate.</p> : null}
        </div>
      </div>
    </div>
  );
}

/** "Not this customer" is one press, so it is taken back by one press too. */
function TakenOff({ onUndone, row }: { onUndone: (row: TimetableSuggestionRow) => void; row: TimetableSuggestionRow }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const undo = async () => {
    setBusy(true);
    setError(null);
    try {
      await crmPost<TimetableSuggestionSaved>(ROUTE, { ...pairOf(row), answer: "undo" }, "saved");
      onUndone(row);
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  };
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2 border-l-4 border-slate-300 bg-white px-3 py-2">
      <p className="min-w-0 break-words text-sm font-semibold text-slate-700">
        <bdi>{row.name}</bdi> is off the list for <bdi>{row.buildingName}</bdi>.
      </p>
      <CrmButton busy={busy} disabled={busy} onClick={() => void undo()} size="sm" variant="secondary">
        Undo
      </CrmButton>
      {error ? <CrmNote tone="bad">{error}</CrmNote> : null}
    </div>
  );
}

export function TimetableSuggestionBoardView({ filters, onLeft }: { filters: ValidationReviewFilters; onLeft: (left: number) => void }) {
  const resource = useCrmGet<TimetableSuggestionBoard>(ROUTE, "board");
  const readHours = useHoursReader();
  const [shown, setShown] = useState(CARDS_PAGE);
  const [validated, setValidated] = useState<ReadonlyMap<string, string>>(new Map());
  const [takenOff, setTakenOff] = useState<ReadonlyMap<string, TimetableSuggestionRow>>(new Map());
  const board = resource.data;

  // A validated customer leaves every building that named them.
  const left = useMemo(() => (board ? board.rows.filter((row) => !validated.has(row.customerId) && !takenOff.has(row.key)) : []), [board, takenOff, validated]);
  const leftCount = board ? left.length : null;
  useEffect(() => {
    if (leftCount !== null) onLeft(leftCount);
  }, [leftCount, onLeft]);
  const rows = useMemo(
    () => left.filter((row) => matchesValidationReviewFilters({ ...row, customerName: row.name, listType: "PM", placeLabel: row.buildingName }, filters)),
    [filters, left],
  );

  if (!board) {
    return resource.error ? <CrmLoadError message={resource.error} onRetry={resource.reload} /> : <CrmLoading label="Reading the timetables on file" />;
  }

  const onAnswered = (row: TimetableSuggestionRow, saved: TimetableSuggestionSaved) => {
    if (saved.validated) setValidated((current) => new Map(current).set(row.customerId, row.name));
    else setTakenOff((current) => new Map(current).set(row.key, row));
  };
  const onUndone = (row: TimetableSuggestionRow) =>
    setTakenOff((current) => {
      const next = new Map(current);
      next.delete(row.key);
      return next;
    });

  return (
    <div className="space-y-5">
      <AdminCallout tone="neutral">
        <span className="min-w-0 break-words">
          A rep who photographs a building&apos;s timetable seats one customer, and the photo names others. These are the ones still waiting on the same rep&apos;s
          list. Check the name and the hours against the photo: Validate saves those hours and approves the customer in that building.
        </span>
      </AdminCallout>

      {validated.size > 0 ? <CrmNote tone="good">Validated just now: <bdi>{[...validated.values()].join("، ")}</bdi>.</CrmNote> : null}
      {[...takenOff.values()].map((row) => (
        <TakenOff key={row.key} onUndone={onUndone} row={row} />
      ))}

      <section className="min-w-0 border border-slate-200 bg-white">
        <div className="min-w-0 space-y-1 border-b border-slate-200 px-4 py-3">
          <h2 className="break-words text-base font-black text-slate-950">Named on a timetable ({countText(rows.length)})</h2>
          <p className="break-words text-sm text-slate-600">Each card is one waiting customer and the timetable photo that names them. The ones already visited at that building come first.</p>
        </div>
        {rows.length === 0 ? (
          <div className="px-4 py-4">
            <AdminCallout tone="success">
              <span>{hasActiveValidationReviewFilter(filters) ? "No customer matches these filters." : "No waiting customer is named on a timetable on file."}</span>
            </AdminCallout>
          </div>
        ) : (
          <>
            {rows.slice(0, shown).map((row) => (
              <SuggestionCard key={row.key} onAnswered={onAnswered} readHours={readHours} row={row} />
            ))}
            <CrmShowMore left={rows.length - shown} onMore={() => setShown((count) => count + CARDS_PAGE)} page={CARDS_PAGE} />
          </>
        )}
      </section>
    </div>
  );
}
