"use client";

import { AlertTriangle, ChevronDown, ChevronUp, Mail, Phone, RefreshCw } from "lucide-react";
import * as React from "react";

import { AdminCallout, AdminTableShell } from "@/components/admin/admin-design-system";
import { WhatsAppGlyph } from "@/components/organogram/whatsapp-button";
import { BreakableCode } from "@/components/ui/breakable-code";
import { Button } from "@/components/ui/button";
import { CheckTile, FieldLabel, FormError } from "@/components/ui/form-kit";
import { phxTextareaClassName } from "@/components/ui/form-tokens";
import { Input } from "@/components/ui/input";
import { rowDetailToggleProps, TableRowDetail } from "@/components/ui/table-row-detail";
import { systemLegalEntity } from "@/config/system-settings";
import { joinerWhatsAppMessage } from "@/lib/hiring-documents/joiner-whatsapp";
import {
  HIRING_JOINER_NOTES_MAX,
  joinerDayOneItems,
  joinerIsUrgent,
  joinerPapersProgress,
  joinerStanding,
  joinersSummary,
  type JoinerDayOneItem,
  type JoinerPapersProgress,
} from "@/lib/hiring-documents/joiners-logic";
import type {
  HiringDocumentDefinition,
  HiringDocumentEmployeeRow,
  HiringJoiner,
  HiringJoinersData,
} from "@/lib/hiring-documents/types";
import { stableEnGbFormatter, utcDate } from "@/lib/format/cairo-datetime";
import { canonicalHrIdKey } from "@/lib/hr-id";
import { daysUntilLabel } from "@/lib/hr/talent-acquisition-logic";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import { toWhatsAppDialNumber, whatsAppSendUrl } from "@/lib/recruitment/whatsapp-templates/send-link";
import { cn } from "@/lib/utils";

type Draft = {
  attendanceDate: string;
  attendanceTime: string;
  notes: string;
  papersConfirmed: boolean;
};

type Props = {
  canManage: boolean;
  documents: HiringDocumentDefinition[];
  employees: HiringDocumentEmployeeRow[];
  /** How many are arriving, once known, for the tab that holds this panel. */
  onArrivingCount?: (count: number) => void;
  onReceivePapers: (employeeHrId: string, documentId: string) => void;
};

type JoinersRead = { data: HiringJoinersData | null; error: string | null };

async function readJoiners(): Promise<JoinersRead> {
  const fallback = "The joiners list could not be read.";
  try {
    const response = await fetch("/api/hiring-documents/joiners", { cache: "no-store" });
    const body = (await response.json().catch(() => null)) as (HiringJoinersData & { message?: string }) | null;
    if (!response.ok || !body?.joiners) return { data: null, error: body?.message ?? fallback };
    return { data: body, error: null };
  } catch (error) {
    return { data: null, error: readFailureMessage(error, fallback) };
  }
}

function draftOf(joiner: HiringJoiner): Draft {
  return {
    attendanceDate: joiner.attendanceDate ?? "",
    attendanceTime: joiner.attendanceTime ?? "",
    notes: joiner.notes ?? "",
    papersConfirmed: joiner.papersConfirmed,
  };
}

function isDirty(joiner: HiringJoiner, draft: Draft): boolean {
  const saved = draftOf(joiner);
  return (
    saved.attendanceDate !== draft.attendanceDate ||
    saved.attendanceTime !== draft.attendanceTime ||
    saved.notes !== draft.notes ||
    saved.papersConfirmed !== draft.papersConfirmed
  );
}

function formatDay(key: string): string {
  const date = new Date(`${key}T00:00:00`);
  if (Number.isNaN(date.getTime())) return key;
  return utcDate(key);
}

function formatSavedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return stableEnGbFormatter({
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    month: "short",
    timeZone: "Africa/Cairo",
    year: "numeric",
  }).format(date);
}

const MISSING_LABEL = { day: "day", papers: "papers", time: "time" } as const;

const DAY_ONE_TONE: Record<JoinerDayOneItem["state"], string> = {
  done: "text-phx-ok",
  late: "font-black text-phx-danger",
  neutral: "text-phx-ink-soft",
  open: "text-phx-warn",
  unread: "text-phx-ink-faint",
};

const headerClassName =
  "bg-phx-accent-soft px-3 py-3 text-left text-phx-2xs font-black uppercase tracking-[0.16em] text-phx-ink-soft";
const cellClassName = "border-b border-phx-line px-3 py-3 align-top";

/**
 * WHO IS ARRIVING, AND WHAT WAS AGREED WITH THEM (owner, 2026-11-02: "Contact the joiner, confirm
 * papers and attendance time"). The accepted offers from today on, each with the joiner's mobile and
 * email, how far their papers have come, and the day and time HR agreed.
 *
 * One line per joiner, so the list reads at a glance; the confirmation form opens beneath its own row
 * as a joined panel, one at a time. It was a form in every row, which made each row a screen tall.
 *
 * It sends nothing: the mobile, the email and the WhatsApp message are links that open the viewer's own
 * phone, mail app and chat, with the message written and waiting for them to press send.
 * A failed read says so and offers a retry, never "nobody is joining".
 */
export function HiringJoinersPanel({ canManage, documents, employees, onArrivingCount, onReceivePapers }: Props) {
  const [data, setData] = React.useState<HiringJoinersData | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [drafts, setDrafts] = React.useState<Record<string, Draft>>({});
  const [openId, setOpenId] = React.useState<string | null>(null);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [rowError, setRowError] = React.useState<{ message: string; offerId: string } | null>(null);
  const [savedId, setSavedId] = React.useState<string | null>(null);

  const applyRead = React.useCallback((result: JoinersRead) => {
    if (result.data) {
      const next = result.data;
      setData(next);
      setDrafts(Object.fromEntries(next.joiners.map((joiner) => [joiner.offerId, draftOf(joiner)])));
    }
    setLoadError(result.error);
    setIsLoading(false);
  }, []);

  React.useEffect(() => {
    void readJoiners().then(applyRead);
  }, [applyRead]);

  const employeeByKey = React.useMemo(
    () => new Map(employees.map((employee) => [canonicalHrIdKey(employee.hrId) ?? employee.hrId, employee])),
    [employees],
  );

  function setDraft(offerId: string, patch: Partial<Draft>) {
    setSavedId(null);
    setDrafts((current) => ({ ...current, [offerId]: { ...current[offerId]!, ...patch } }));
  }

  async function save(joiner: HiringJoiner) {
    const draft = drafts[joiner.offerId];
    if (!canManage || !draft) return;
    setBusyId(joiner.offerId);
    setRowError(null);
    setSavedId(null);
    try {
      const response = await fetch("/api/hiring-documents/joiners", {
        body: JSON.stringify({
          attendanceDate: draft.attendanceDate || null,
          attendanceTime: draft.attendanceTime || null,
          notes: draft.notes || null,
          offerId: joiner.offerId,
          papersConfirmed: draft.papersConfirmed,
        }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });
      const body = (await response.json().catch(() => null)) as (HiringJoinersData & { message?: string }) | null;
      if (!response.ok || !body?.joiners) throw new Error(body?.message ?? "That could not be saved. Try again.");
      setData(body);
      // Only the saved joiner takes the server's answer: another joiner's unsaved edits stay.
      setDrafts((current) =>
        Object.fromEntries(
          body.joiners.map((next) => [
            next.offerId,
            next.offerId === joiner.offerId ? draftOf(next) : (current[next.offerId] ?? draftOf(next)),
          ]),
        ),
      );
      setSavedId(joiner.offerId);
    } catch (error) {
      setRowError({
        message: saveFailureMessage(error, "That could not be saved. Try again."),
        offerId: joiner.offerId,
      });
    } finally {
      setBusyId(null);
    }
  }

  const joiners = data?.joiners ?? [];
  const todayKey = data?.todayKey ?? "";
  const summary = joinersSummary(joiners);
  const arrivingCount = data ? joiners.length : null;

  React.useEffect(() => {
    if (arrivingCount !== null) onArrivingCount?.(arrivingCount);
  }, [arrivingCount, onArrivingCount]);

  function renderPeople(joiner: HiringJoiner) {
    return (
      <>
        <p className="break-words text-sm font-black text-phx-ink" dir="auto">{joiner.name}</p>
        {joiner.title ? <p className="mt-0.5 break-words text-phx-xs font-semibold text-phx-ink-soft">{joiner.title}</p> : null}
        {joiner.territory ? <p className="break-words text-phx-xs font-semibold text-phx-ink-faint">{joiner.territory}</p> : null}
      </>
    );
  }

  function renderStart(joiner: HiringJoiner) {
    if (!joiner.startKey) {
      return (
        <>
          <p className="break-words text-sm font-black text-phx-warn">No readable date</p>
          <p className="text-phx-xs font-semibold text-phx-ink-soft">Check the offer letter</p>
        </>
      );
    }
    const urgent = joinerIsUrgent(joiner, todayKey);
    return (
      <>
        <p className="text-sm font-black text-phx-ink">{formatDay(joiner.startKey)}</p>
        <p className={cn("text-phx-xs font-semibold", urgent ? "font-black text-phx-danger" : "text-phx-ink-soft")}>
          {daysUntilLabel(todayKey, joiner.startKey)}
        </p>
      </>
    );
  }

  /**
   * The chat with the message in the box. Null for a seat that cannot act here, a number WhatsApp could
   * not open, or a checklist that did not load: with no papers to read, the message would tell the
   * joiner they had handed everything in.
   */
  function whatsAppHref(joiner: HiringJoiner): string | null {
    if (!canManage || !documents.some((document) => document.documentGroup === "required")) return null;
    const number = toWhatsAppDialNumber(joiner.mobile);
    if (!number) return null;
    const draft = drafts[joiner.offerId] ?? draftOf(joiner);
    const employee = employeeByKey.get(canonicalHrIdKey(joiner.employeeHrId) ?? "");
    return whatsAppSendUrl(
      number,
      joinerWhatsAppMessage({
        attendanceDate: draft.attendanceDate || null,
        attendanceTime: draft.attendanceTime || null,
        companyName: systemLegalEntity.legalNameEn,
        documents,
        employeeDocuments: employee?.documents ?? null,
        name: joiner.name,
      }),
    );
  }

  function renderContact(joiner: HiringJoiner) {
    const whatsApp = whatsAppHref(joiner);
    return (
      <div className="space-y-1.5 text-phx-xs font-semibold">
        {joiner.mobile ? (
          <a className="flex items-center gap-1.5 text-phx-accent-press hover:underline" dir="ltr" href={`tel:${joiner.mobile}`}>
            <Phone className="h-3.5 w-3.5 shrink-0" />
            {joiner.mobile}
          </a>
        ) : (
          <p className="font-black text-phx-warn">No mobile on file</p>
        )}
        {whatsApp ? (
          <a
            className="flex items-center gap-1.5 text-phx-accent-press hover:underline"
            href={whatsApp}
            rel="noopener noreferrer"
            target="_blank"
            title="Opens WhatsApp with the message written. You can change it, then press send."
          >
            <WhatsAppGlyph className="h-3.5 w-3.5 shrink-0" />
            WhatsApp message
          </a>
        ) : null}
        {joiner.email ? (
          <a className="flex items-start gap-1.5 text-phx-accent-press hover:underline" href={`mailto:${joiner.email}`}>
            <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 break-words">
              <BreakableCode value={joiner.email} />
            </span>
          </a>
        ) : (
          <p className="text-phx-ink-faint">No email on file</p>
        )}
      </div>
    );
  }

  function renderPapers(joiner: HiringJoiner) {
    if (!joiner.employeeHrId) {
      return <p className="text-phx-xs font-semibold text-phx-ink-soft">Papers can be received once the joining form creates the record.</p>;
    }
    const employee = employeeByKey.get(canonicalHrIdKey(joiner.employeeHrId) ?? joiner.employeeHrId);
    if (!employee) {
      return <p className="text-phx-xs font-semibold text-phx-ink-soft">Not on the checklist yet.</p>;
    }
    const progress: JoinerPapersProgress = joinerPapersProgress(documents, employee);
    const percent = progress.total > 0 ? Math.round((progress.received / progress.total) * 100) : 0;
    return (
      <div className="space-y-2">
        <div>
          <p className="text-sm font-black tabular-nums text-phx-ink">
            {progress.received} of {progress.total}
            <span className="ml-1 text-phx-xs font-semibold text-phx-ink-soft">received</span>
          </p>
          <div
            aria-label="Papers received"
            aria-valuemax={progress.total}
            aria-valuemin={0}
            aria-valuenow={progress.received}
            className="mt-1 h-1 w-full bg-phx-line"
            role="progressbar"
          >
            <div className="h-full bg-phx-accent" style={{ width: `${percent}%` }} />
          </div>
        </div>
        {canManage && progress.firstOutstandingId ? (
          <Button
            className="h-auto min-h-9 w-full whitespace-normal px-2 py-1.5 leading-tight"
            onClick={() => onReceivePapers(employee.hrId, progress.firstOutstandingId as string)}
            variant="secondary"
          >
            Receive papers
          </Button>
        ) : null}
      </div>
    );
  }

  function renderDayOne(joiner: HiringJoiner) {
    return (
      <ul aria-label="Ready for the first day" className="space-y-0.5 text-phx-xs font-semibold">
        {joinerDayOneItems(joiner, todayKey).map((item) => (
          <li className="break-words" key={item.key}>
            <span className="text-phx-ink-soft">{item.label}: </span>
            <span className={DAY_ONE_TONE[item.state]}>{item.value}</span>
          </li>
        ))}
      </ul>
    );
  }

  function renderStanding(joiner: HiringJoiner) {
    const standing = joinerStanding(joiner);
    if (standing.kind === "confirmed") {
      return (
        <>
          <p className="text-sm font-black text-phx-ok">Confirmed</p>
          <p className="text-phx-xs font-semibold text-phx-ink-soft">
            Attends {formatDay(joiner.attendanceDate as string)} at {joiner.attendanceTime}
          </p>
        </>
      );
    }
    return (
      <>
        <p className={cn("text-sm font-black", standing.kind === "partial" ? "text-phx-warn" : "text-phx-ink")}>
          {standing.kind === "partial" ? "In progress" : "Nothing agreed yet"}
        </p>
        {standing.kind === "partial" ? (
          <p className="text-phx-xs font-semibold text-phx-ink-soft">
            Still to agree: {standing.missing.map((item) => MISSING_LABEL[item]).join(", ")}
          </p>
        ) : null}
      </>
    );
  }

  function renderToggle(joiner: HiringJoiner, panelId: string) {
    const open = openId === joiner.offerId;
    const Chevron = open ? ChevronUp : ChevronDown;
    const label = !canManage ? "View" : joinerStanding(joiner).kind === "open" ? "Record" : "Change";
    return (
      <Button
        {...rowDetailToggleProps(panelId, open)}
        className="h-9 w-full gap-1.5"
        onClick={() => setOpenId(open ? null : joiner.offerId)}
        variant="secondary"
      >
        {open ? "Close" : label}
        <Chevron className="h-4 w-4" />
      </Button>
    );
  }

  function renderForm(joiner: HiringJoiner, draft: Draft, idPrefix: string, fieldsClassName: string) {
    const busy = busyId === joiner.offerId;
    return (
      <div className="space-y-3">
        <div className={fieldsClassName}>
          <div className="flex items-end">
            <div className="w-full">
              <CheckTile
                checked={draft.papersConfirmed}
                onChange={(next) => {
                  if (canManage) setDraft(joiner.offerId, { papersConfirmed: next });
                }}
              >
                Papers confirmed
              </CheckTile>
            </div>
          </div>
          <div>
            <FieldLabel htmlFor={`${idPrefix}-date-${joiner.offerId}`}>Attendance date</FieldLabel>
            <Input
              disabled={!canManage || busy}
              id={`${idPrefix}-date-${joiner.offerId}`}
              onChange={(event) => setDraft(joiner.offerId, { attendanceDate: event.target.value })}
              type="date"
              value={draft.attendanceDate}
            />
          </div>
          <div>
            <FieldLabel htmlFor={`${idPrefix}-time-${joiner.offerId}`}>Attendance time</FieldLabel>
            <Input
              disabled={!canManage || busy}
              id={`${idPrefix}-time-${joiner.offerId}`}
              onChange={(event) => setDraft(joiner.offerId, { attendanceTime: event.target.value })}
              type="time"
              value={draft.attendanceTime}
            />
          </div>
        </div>
        <div>
          <FieldLabel htmlFor={`${idPrefix}-note-${joiner.offerId}`}>Note</FieldLabel>
          <textarea
            className={phxTextareaClassName}
            disabled={!canManage || busy}
            id={`${idPrefix}-note-${joiner.offerId}`}
            maxLength={HIRING_JOINER_NOTES_MAX}
            onChange={(event) => setDraft(joiner.offerId, { notes: event.target.value })}
            rows={2}
            value={draft.notes}
          />
        </div>
        {rowError?.offerId === joiner.offerId ? <FormError>{rowError.message}</FormError> : null}
        <div className="flex flex-wrap items-center gap-3">
          {canManage ? (
            <Button className="h-10" disabled={busy || !isDirty(joiner, draft)} onClick={() => void save(joiner)}>
              {busy ? "Saving" : "Save"}
            </Button>
          ) : null}
          <p className="text-phx-xs font-semibold text-phx-ink-soft">
            {savedId === joiner.offerId ? "Saved. " : ""}
            {joiner.updatedAt
              ? `Last saved ${formatSavedAt(joiner.updatedAt)}${joiner.updatedByName ? ` by ${joiner.updatedByName}` : ""}`
              : "Nothing recorded yet"}
          </p>
        </div>
      </div>
    );
  }

  return (
    <AdminTableShell
      action={
        !isLoading && !loadError && joiners.length > 0 ? (
          <p className="text-phx-xs font-bold tabular-nums text-phx-ink-soft">
            {summary.arriving} arriving
            {summary.toConfirm > 0 ? <span className="text-phx-warn"> · {summary.toConfirm} to confirm</span> : null}
            {summary.noMobile > 0 ? <span className="text-phx-warn"> · {summary.noMobile} no mobile</span> : null}
          </p>
        ) : undefined
      }
      description="Everyone with an accepted offer who starts today or later. Contact them, confirm their papers and the time they attend."
      title="Joiners arriving"
    >
      {isLoading ? (
        <div aria-busy="true" className="space-y-2 p-4">
          <span className="sr-only">Loading the joiners.</span>
          <div className="h-12 animate-pulse bg-phx-line/40" />
          <div className="h-12 animate-pulse bg-phx-line/40" />
          <div className="h-12 animate-pulse bg-phx-line/40" />
        </div>
      ) : null}

      {!isLoading && loadError ? (
        <div className="p-4">
          <AdminCallout tone="danger">
            <AlertTriangle className="mt-0.5 h-5 w-5 text-[#B91C1C]" />
            <div>
              <h3 className="text-sm font-bold text-[#B91C1C]">The joiners list could not be read</h3>
              <p className="mt-1 text-sm text-[#991B1B]">{loadError}</p>
              <Button
                className="mt-3 h-9 gap-2"
                onClick={() => {
                  setIsLoading(true);
                  void readJoiners().then(applyRead);
                }}
                variant="secondary"
              >
                <RefreshCw className="h-4 w-4" />
                Try again
              </Button>
            </div>
          </AdminCallout>
        </div>
      ) : null}

      {!isLoading && !loadError && joiners.length === 0 ? (
        <p className="p-4 text-sm font-semibold text-phx-ink-soft">Nobody with an accepted offer starts today or later.</p>
      ) : null}

      {!isLoading && !loadError && joiners.length > 0 ? (
        <>
          <div className="hidden md:block">
            <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
              <colgroup>
                <col className="w-[24%]" />
                <col className="w-[22%]" />
                <col className="w-[16%]" />
                <col className="w-[18%]" />
                <col className="w-[20%]" />
              </colgroup>
              <thead>
                <tr>
                  <th className={headerClassName}>Joiner</th>
                  <th className={headerClassName}>Contact</th>
                  <th className={headerClassName}>Papers</th>
                  <th className={headerClassName}>First day</th>
                  <th className={headerClassName}>Confirmed with them</th>
                </tr>
              </thead>
              <tbody>
                {joiners.map((joiner) => {
                  const draft = drafts[joiner.offerId];
                  const panelId = `joiner-row-panel-${joiner.offerId}`;
                  return (
                    <React.Fragment key={joiner.offerId}>
                      <tr>
                        <td className={cellClassName}>
                          <div className="space-y-2">
                            <div>{renderPeople(joiner)}</div>
                            <div>{renderStart(joiner)}</div>
                          </div>
                        </td>
                        <td className={cellClassName}>{renderContact(joiner)}</td>
                        <td className={cellClassName}>{renderPapers(joiner)}</td>
                        <td className={cellClassName}>{renderDayOne(joiner)}</td>
                        <td className={cellClassName}>
                          <div className="space-y-2">
                            <div>{renderStanding(joiner)}</div>
                            {renderToggle(joiner, panelId)}
                          </div>
                        </td>
                      </tr>
                      {draft && openId === joiner.offerId ? (
                        <TableRowDetail className="px-3 pb-4" colSpan={5} id={panelId}>
                          {renderForm(joiner, draft, "joiner-desktop", "grid gap-3 lg:grid-cols-3")}
                        </TableRowDetail>
                      ) : null}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="space-y-3 p-4 md:hidden">
            {joiners.map((joiner) => {
              const draft = drafts[joiner.offerId];
              const panelId = `joiner-card-panel-${joiner.offerId}`;
              return (
                <div className="space-y-3 border border-phx-line bg-white p-4 shadow-none" key={joiner.offerId}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">{renderPeople(joiner)}</div>
                    <div className="text-right">
                      {renderStart(joiner)}
                    </div>
                  </div>
                  {renderContact(joiner)}
                  {renderPapers(joiner)}
                  {renderDayOne(joiner)}
                  <div>{renderStanding(joiner)}</div>
                  {renderToggle(joiner, panelId)}
                  {draft && openId === joiner.offerId ? (
                    <div className="border-t border-phx-line pt-3" id={panelId}>
                      {renderForm(joiner, draft, "joiner-mobile", "grid gap-3 sm:grid-cols-3")}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      ) : null}
    </AdminTableShell>
  );
}
