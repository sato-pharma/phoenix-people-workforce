"use client";

/**
 * Performance Record — the screen.
 *
 * The owner's ask of 6 December 2026: choose the manager, choose the period, and take away the same
 * paper he was sent that day. So this screen is three fields and one button. It shows no figure of its
 * own: the record is a document to read beside a person's file, and a second rendering of its numbers
 * here would be a second thing to keep in step with the paper.
 *
 * LAYOUT RULES THIS SCREEN OBEYS. The form wears the one form design (`form-kit`, `form-tokens`).
 * One column on a phone, four on a desk, nothing that scrolls sideways at 375px, and no text cut
 * with an ellipsis: a long name wraps. Corners are square.
 */

import { Download, Loader2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";

import { FormError, FormField } from "@/components/ui/form-kit";
import {
  phxButtonAccentClassName,
  phxButtonGhostClassName,
  phxFieldClassName,
  phxFormPanelClassName,
} from "@/components/ui/form-tokens";
import { readFailureMessage } from "@/lib/http/connection-words";
import type { PerformanceRecordSubject } from "@/lib/performance-record/model";
import { PERFORMANCE_RECORD_MAX_DAYS, resolveRecordPeriod } from "@/lib/performance-record/period";
import { cn } from "@/lib/utils";

const DAY_MS = 86_400_000;

function shiftDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

function longDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  return `${date.getUTCDate()} ${date.toLocaleString("en-GB", { month: "long", timeZone: "UTC" })} ${date.getUTCFullYear()}`;
}

/** The hiring date when the record can reach back to it; the last ninety days when it cannot. */
function defaultFrom(subject: PerformanceRecordSubject | null, todayIso: string): string {
  const earliest = shiftDays(todayIso, -(PERFORMANCE_RECORD_MAX_DAYS - 1));
  if (subject?.hireDate && subject.hireDate >= earliest && subject.hireDate <= todayIso) return subject.hireDate;
  return shiftDays(todayIso, -89);
}

/** The name the server gave the file, read back from its header. */
function fileNameOf(response: Response): string {
  const header = response.headers.get("Content-Disposition") ?? "";
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      // A name that will not decode is not worth failing a finished download over.
    }
  }
  return "Performance Record.pdf";
}

export function PerformanceRecordView({
  subjects,
  todayIso,
}: {
  subjects: PerformanceRecordSubject[];
  todayIso: string;
}) {
  const [search, setSearch] = useState("");
  const [hrId, setHrId] = useState("");
  const [fromIso, setFromIso] = useState(() => defaultFrom(null, todayIso));
  const [toIso, setToIso] = useState(todayIso);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloaded, setDownloaded] = useState<string | null>(null);

  /**
   * ONE TYPEABLE BOX (owner, 2026-09-28, on Field Activity: "make me able to type in the combo box").
   * The label carries the title, the line and the district beside the name, so two managers with the
   * same first name are told apart, and it is the label that maps back to the person.
   */
  const labelOf = useCallback(
    (subject: PerformanceRecordSubject) =>
      [subject.name, subject.jobTitle, subject.lineName, subject.districtName].filter(Boolean).join(" · "),
    [],
  );

  const matches = useCallback(
    (needle: string) =>
      subjects.filter((subject) =>
        [subject.name, subject.jobTitle, subject.lineName, subject.districtName]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(needle)),
      ),
    [subjects],
  );

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return needle ? matches(needle) : subjects;
  }, [matches, search, subjects]);

  const picked = useMemo(() => subjects.find((subject) => subject.hrId === hrId) ?? null, [hrId, subjects]);

  const pick = useCallback(
    (typed: string) => {
      setSearch(typed);
      setError(null);
      setDownloaded(null);
      const needle = typed.trim().toLowerCase();
      // An exact label is a choice from the list; one remaining match while typing is the same answer
      // a keystroke earlier. Anything wider leaves nobody chosen rather than guessing who was meant.
      const exact = subjects.find((subject) => labelOf(subject).toLowerCase() === needle);
      const narrowed = exact ? [exact] : needle ? matches(needle) : [];
      const chosen = narrowed.length === 1 ? narrowed[0] : null;
      setHrId(chosen ? chosen.hrId : "");
      // A newly chosen manager opens on their own hiring date; the end of the period is left alone.
      if (chosen && chosen.hrId !== hrId) setFromIso(defaultFrom(chosen, todayIso));
    },
    [hrId, labelOf, matches, subjects, todayIso],
  );

  const period = useMemo(() => resolveRecordPeriod(fromIso, toIso, todayIso), [fromIso, toIso, todayIso]);

  const download = useCallback(async () => {
    if (!hrId || !period.ok) return;
    setBuilding(true);
    setError(null);
    setDownloaded(null);
    try {
      const query = new URLSearchParams({ from: period.fromIso, hrId, to: period.toIso });
      const response = await fetch(`/api/admin/performance-record/pdf?${query.toString()}`);
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        setError(payload?.message ?? "The record could not be made.");
        return;
      }
      const blob = await response.blob();
      const fileName = fileNameOf(response);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setDownloaded(fileName);
    } catch (caught) {
      setError(readFailureMessage(caught, "The record could not be made."));
    } finally {
      setBuilding(false);
    }
  }, [hrId, period]);

  const sinceHiring = picked?.hireDate ?? null;

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-black text-slate-950">Performance Record</h1>
        <p className="mt-1 text-sm font-semibold text-slate-500">
          One district or national sales manager, over the period you choose: sales against target, KPIs, customer
          counts, double visits and the other records on file, as one PDF.
        </p>
      </div>

      <div className={cn(phxFormPanelClassName, "p-4")}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <FormField
            className="md:col-span-2"
            hint={
              picked
                ? `Selected: ${[picked.name, picked.lineName, picked.districtName].filter(Boolean).join(" · ")}${
                    picked.hireDate ? ` · hired ${longDate(picked.hireDate)}` : ""
                  }`
                : search.trim()
                  ? `${filtered.length} match${filtered.length === 1 ? "" : "es"}. Keep typing, or pick one from the list.`
                  : `${subjects.length} district and national sales managers`
            }
            htmlFor="performance-record-manager"
            label="Manager"
            required
          >
            <input
              autoComplete="off"
              className={phxFieldClassName}
              id="performance-record-manager"
              list="performance-record-managers"
              onChange={(event) => pick(event.target.value)}
              placeholder="Type a name, a line or a district"
              value={search}
            />
            {/* The browser's own combo list: it opens on focus and narrows as the name is typed. */}
            <datalist id="performance-record-managers">
              {filtered.map((subject) => (
                <option key={subject.hrId} value={labelOf(subject)} />
              ))}
            </datalist>
          </FormField>

          <FormField htmlFor="performance-record-from" label="From" required>
            <input
              className={phxFieldClassName}
              id="performance-record-from"
              max={todayIso}
              onChange={(event) => setFromIso(event.target.value)}
              type="date"
              value={fromIso}
            />
          </FormField>

          <FormField error={period.ok ? null : period.reason} htmlFor="performance-record-to" label="To" required>
            <input
              className={phxFieldClassName}
              id="performance-record-to"
              onChange={(event) => setToIso(event.target.value)}
              type="date"
              value={toIso}
            />
          </FormField>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            className={phxButtonAccentClassName}
            disabled={building || !hrId || !period.ok}
            onClick={() => void download()}
            type="button"
          >
            {building ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {building ? "Building the record" : "Download the PDF"}
          </button>
          {sinceHiring ? (
            <button
              className={phxButtonGhostClassName}
              disabled={building || fromIso === sinceHiring}
              onClick={() => setFromIso(sinceHiring)}
              type="button"
            >
              Since hiring
            </button>
          ) : null}
          <button
            className={phxButtonGhostClassName}
            disabled={building || toIso === todayIso}
            onClick={() => setToIso(todayIso)}
            type="button"
          >
            Up to today
          </button>
        </div>

        <p className="mt-3 text-sm font-semibold text-slate-500">
          {building
            ? "Every figure is being read from the system now. This takes about a minute; the file downloads by itself."
            : `Every figure is read from the system when you press the button, so the file takes about a minute. A period can cover up to ${PERFORMANCE_RECORD_MAX_DAYS} days.`}
        </p>
        {downloaded ? <p className="mt-2 text-sm font-bold text-emerald-700">Downloaded: {downloaded}</p> : null}
        <FormError className="mt-3">{error}</FormError>
      </div>
    </div>
  );
}
