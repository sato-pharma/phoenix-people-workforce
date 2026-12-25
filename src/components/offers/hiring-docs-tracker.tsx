"use client";

// The Hiring Docs Tracker, drawn (owner, 17 Dec 2026). One row per person who was sent an offer: where
// they stand, which papers are in and which are still owed. The rules are in
// `src/lib/offers/hiring-docs-tracker-logic.ts`.
//
// IT SHOWS AND CHANGES NOTHING. Papers are received and ticked on Hiring Documents, which is not this
// seat's page; the one action here is a WhatsApp message a person reads and sends.
//
// Built from the recruitment kit: a table on a desktop, cards on a phone, square, and no sideways
// scroll. The table switches on its OWN width (48rem, `@3xl`), never the window's: with the sidebar open a
// 1024px window leaves it about 730px, where five columns would break words.

import { useState } from "react";
import { BellRing, CheckCircle2, FolderCheck, Mail, MailCheck, Phone, SearchX } from "lucide-react";

import { adminChipDepthClassName, adminRecessedDepthClassName } from "@/components/admin/admin-design-tokens";
import { WhatsAppGlyph } from "@/components/organogram/whatsapp-button";
import {
  RecruitmentEmptyState,
  RecruitmentKpiStrip,
  RecruitmentPanel,
  RecruitmentPill,
  RecruitmentTabBar,
  recruitmentPillToneClassName,
  recruitmentToolbarClassName,
  type RecruitmentPillTone,
} from "@/components/recruitment/recruitment-premium";
import { BreakableCode } from "@/components/ui/breakable-code";
import { phxWhatsAppShareButtonClassName } from "@/components/ui/brand-tokens";
import { Button } from "@/components/ui/button";
import { phxFieldClassName, phxLabelClassName } from "@/components/ui/form-tokens";
import { systemLegalEntity } from "@/config/system-settings";
import { cairoDate } from "@/lib/format/cairo-datetime";
import {
  filterTrackerPeople,
  TRACKER_FIRST_SENT_DAY,
  papersCount,
  papersOwed,
  trackerGaps,
  trackerReminder,
  type TrackerGroup,
  type TrackerPaper,
  type TrackerPerson,
  type TrackerStage,
} from "@/lib/offers/hiring-docs-tracker-logic";
import { toWhatsAppDialNumber, whatsAppSendUrl } from "@/lib/recruitment/whatsapp-templates/send-link";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

const STAGE: Record<TrackerStage, { label: string; tone: RecruitmentPillTone }> = {
  accepted_no_record: { label: "Not hired yet", tone: "amber" },
  declined: { label: "Declined", tone: "slate" },
  hired: { label: "Hired", tone: "emerald" },
  left: { label: "Left the company", tone: "slate" },
  pending_documents: { label: "Not hired yet", tone: "amber" },
  revising: { label: "Offer being updated", tone: "slate" },
  waiting: { label: "No answer yet", tone: "sky" },
  withdrawn: { label: "Offer withdrawn", tone: "slate" },
};

/** A calendar day as the screen prints it. Noon, so no clock change can move it to the day before. */
function day(key: string | null): string {
  return key ? cairoDate(`${key}T12:00:00Z`) : "";
}

function standingLine(person: TrackerPerson, todayKey: string): { text: string; warn: boolean } | null {
  if (person.stage === "pending_documents" && person.postponedUntil) {
    const passed = person.postponedUntil < todayKey;
    return { text: passed ? `Promised the papers by ${day(person.postponedUntil)}, now passed` : `Promised the papers by ${day(person.postponedUntil)}`, warn: passed };
  }
  if (person.stage === "accepted_no_record") return { text: "No employee record yet", warn: true };
  if (person.expired) return { text: "The offer's answer date has passed", warn: true };
  return null;
}

/** What an owed paper's chip adds to its name. */
function owedNote(paper: TrackerPaper, beforeHire: boolean): string | null {
  if (paper.state === "partial") return paper.slot === "photo" ? "one on file, prints to collect" : "file in, not confirmed";
  if (paper.state === "late") return beforeHire ? null : `due ${day(paper.dueOn)}, passed`;
  if (beforeHire) return paper.holdsHire ? null : "on the first day";
  return paper.dueOn ? `due ${day(paper.dueOn)}` : null;
}

const headCellClassName = "px-4 py-2.5 text-left text-phx-2xs font-black uppercase tracking-[0.12em]";
const bodyCellClassName = "min-w-0 break-words px-4 py-3 align-top";

function Contact({ person }: { person: TrackerPerson }) {
  const reminder = trackerReminder(person, systemLegalEntity.legalNameEn);
  const number = reminder ? toWhatsAppDialNumber(person.mobile) : null;
  return (
    <div className="mt-1.5 space-y-1 text-xs font-semibold">
      {person.mobile ? (
        <a className="flex items-center gap-1.5 text-slate-600 hover:text-orange-700 hover:underline" href={`tel:${person.mobile}`}>
          <Phone aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span dir="ltr">{person.mobile}</span>
        </a>
      ) : null}
      {person.email ? (
        <a className="flex items-start gap-1.5 text-slate-600 hover:text-orange-700 hover:underline" href={`mailto:${person.email}`}>
          <Mail aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
          <span className="min-w-0 break-words"><BreakableCode value={person.email} /></span>
        </a>
      ) : null}
      {reminder && number ? (
        <a
          className={cn("mt-1", phxWhatsAppShareButtonClassName)}
          href={whatsAppSendUrl(number, reminder)}
          rel="noopener noreferrer"
          target="_blank"
          title="Opens WhatsApp with the missing papers written out. You can change it, then press send."
        >
          <WhatsAppGlyph className="h-3.5 w-3.5 shrink-0" />
          Remind
        </a>
      ) : null}
    </div>
  );
}

function Person({ person }: { person: TrackerPerson }) {
  return (
    <>
      <p className="text-sm font-bold text-slate-950" dir="auto">
        {person.name}
      </p>
      <p className="mt-0.5 text-xs leading-5 text-slate-500">{[person.title, person.territory].filter(Boolean).join(" · ")}</p>
      <Contact person={person} />
    </>
  );
}

function Standing({ person, todayKey }: { person: TrackerPerson; todayKey: string }) {
  const line = standingLine(person, todayKey);
  return (
    <>
      <RecruitmentPill tone={STAGE[person.stage].tone}>{STAGE[person.stage].label}</RecruitmentPill>
      {line ? <p className={cn("mt-1.5 text-xs font-semibold leading-5", line.warn ? "text-rose-700" : "text-slate-700")}>{line.text}</p> : null}
      <p className="mt-1 text-xs leading-5 text-slate-500">
        Offer sent {cairoDate(person.sentAt)}
        {person.offersSent > 1 ? `, the latest of ${person.offersSent}` : ""}
      </p>
    </>
  );
}

function FirstDay({ person, todayKey }: { person: TrackerPerson; todayKey: string }) {
  if (person.group === "closed") return <span className="text-sm text-slate-400">—</span>;
  if (!person.startKey) return <p className="text-sm font-semibold text-rose-700">No date on the offer</p>;
  return (
    <>
      <p className="text-sm font-bold tabular-nums text-slate-900">{day(person.startKey)}</p>
      {person.stage === "hired" && person.startKey > todayKey ? <p className="mt-0.5 text-xs text-slate-500">Not started yet</p> : null}
    </>
  );
}

function Progress({ person }: { person: TrackerPerson }) {
  if (!person.papers) return <span className="text-sm text-slate-400">—</span>;
  const { received, total } = papersCount(person.papers);
  const share = total > 0 ? Math.round((received / total) * 100) : 0;
  return (
    <>
      <p className="text-sm font-black tabular-nums text-slate-950">
        {received} of {total}
      </p>
      <span aria-hidden="true" className={`mt-1.5 block h-1.5 w-full max-w-32 bg-slate-100 ${adminRecessedDepthClassName}`}>
        <span className={cn("block h-full", share === 100 ? "bg-emerald-600" : "bg-orange-500")} style={{ width: `${share}%` }} />
      </span>
      {person.signed && person.signed.total > 0 ? (
        <p className="mt-1.5 text-xs leading-5 text-slate-500">
          Signed at the company: {person.signed.received} of {person.signed.total}
        </p>
      ) : null}
    </>
  );
}

function Papers({ person }: { person: TrackerPerson }) {
  if (!person.papers) {
    return (
      <p className="text-xs leading-5 text-slate-500">
        {person.group === "waiting" ? "Papers are asked for once the offer is accepted." : "No papers are needed."}
      </p>
    );
  }
  const beforeHire = person.group === "before_hire";
  const owed = papersOwed(person.papers);
  const received = person.papers.filter((paper) => paper.state === "in");
  return (
    <div className="space-y-2">
      {owed.length > 0 ? (
        <ul aria-label="Still missing" className="flex flex-wrap gap-1.5">
          {owed.map((paper) => {
            const note = owedNote(paper, beforeHire);
            return (
              <li
                className={cn(
                  "min-w-0 border px-1.5 py-0.5 text-xs font-semibold leading-5",
                  recruitmentPillToneClassName[paper.state === "partial" || (beforeHire && !paper.holdsHire) ? "amber" : "rose"],
                  adminChipDepthClassName,
                )}
                key={paper.slot}
              >
                {paper.label}
                {note ? <span className="font-medium"> · {note}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <p className="text-xs leading-5 text-slate-500">
        {received.length > 0 ? (
          <>
            <span className="font-bold text-emerald-700">In:</span> {received.map((paper) => (paper.optional ? `${paper.label} (not required)` : paper.label)).join(" · ")}
          </>
        ) : (
          "Nothing is in yet."
        )}
      </p>
    </div>
  );
}

export function HiringDocsTrackerView({ offersSent, people, todayKey }: { offersSent: number; people: TrackerPerson[]; todayKey: string }) {
  const [group, setGroup] = useState<TrackerGroup | "all">("all");
  const [slot, setSlot] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE_SIZE);

  const countOf = (wanted: TrackerGroup) => people.filter((person) => person.group === wanted).length;
  const beforeHire = countOf("before_hire");
  const hiredMissing = countOf("hired_missing");
  const gaps = trackerGaps(people);
  const matches = filterTrackerPeople(people, { group, search, slot });
  const rows = matches.slice(0, shown);

  const tabs: Array<{ count: number; key: TrackerGroup | "all"; label: string }> = [
    { count: people.length, key: "all", label: "Everyone" },
    { count: beforeHire, key: "before_hire", label: "Not hired yet" },
    { count: countOf("waiting"), key: "waiting", label: "Waiting for an answer" },
    { count: hiredMissing, key: "hired_missing", label: "Hired, papers missing" },
    { count: countOf("complete"), key: "complete", label: "All papers in" },
    { count: countOf("closed"), key: "closed", label: "Closed" },
  ];

  const groupLabel = tabs.find((tab) => tab.key === group)?.label ?? "Everyone";
  const chosenGap = gaps.find((gap) => gap.slot === slot);

  if (people.length === 0) {
    return (
      <RecruitmentPanel icon={<FolderCheck aria-hidden="true" className="h-4 w-4" />} title="Offers and papers">
        <RecruitmentEmptyState message="Everyone sent a job offer from December 2026 on appears here, with the papers they still have to bring." title="No offer sent yet" />
      </RecruitmentPanel>
    );
  }

  return (
    <div className="space-y-5">
      <RecruitmentKpiStrip
        items={[
          {
            description: `from ${offersSent} offer${offersSent === 1 ? "" : "s"} sent since ${day(TRACKER_FIRST_SENT_DAY)}`,
            icon: <MailCheck aria-hidden="true" className="h-4 w-4" />,
            label: "People sent an offer",
            tone: "blue",
            value: <span className="tabular-nums">{people.length}</span>,
          },
          {
            description: "accepted, held up by their papers",
            icon: <BellRing aria-hidden="true" className="h-4 w-4" />,
            label: "Not hired yet",
            tone: "orange",
            value: <span className="tabular-nums">{beforeHire}</span>,
          },
          {
            description: "working here with papers missing",
            icon: <FolderCheck aria-hidden="true" className="h-4 w-4" />,
            label: "Hired, papers missing",
            tone: "rose",
            value: <span className="tabular-nums">{hiredMissing}</span>,
          },
          {
            description: "nothing left to bring",
            icon: <CheckCircle2 aria-hidden="true" className="h-4 w-4" />,
            label: "All papers in",
            tone: "emerald",
            value: <span className="tabular-nums">{countOf("complete")}</span>,
          },
        ]}
      />

      {gaps.length > 0 ? (
        <RecruitmentPanel
          bodyClassName="p-4 sm:p-5"
          description="People still owing each paper, of the people it is asked of. Press one to list them."
          icon={<FolderCheck aria-hidden="true" className="h-4 w-4" />}
          title="What is missing"
        >
          <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2 xl:grid-cols-4">
            {gaps.map((gap) => {
              const chosen = slot === gap.slot;
              return (
                <button
                  aria-pressed={chosen}
                  className={cn(
                    "flex min-w-0 flex-col justify-between border-l-2 px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400",
                    chosen ? "border-l-orange-500 bg-orange-50" : "border-l-transparent hover:bg-slate-50",
                  )}
                  key={gap.slot}
                  onClick={() => {
                    setSlot(chosen ? null : gap.slot);
                    setShown(PAGE_SIZE);
                  }}
                  type="button"
                >
                  <span className="flex w-full items-baseline justify-between gap-3">
                    <span className="min-w-0 break-words text-sm font-bold text-slate-900">{gap.label}</span>
                    <span className="shrink-0 text-sm font-black tabular-nums text-slate-950">
                      {gap.owed}
                      <span className="text-xs font-semibold text-slate-500"> of {gap.people}</span>
                    </span>
                  </span>
                  <span aria-hidden="true" className={`mt-1.5 block h-1.5 w-full bg-slate-100 ${adminRecessedDepthClassName}`}>
                    <span className="block h-full bg-orange-500" style={{ width: `${gap.people > 0 ? (gap.owed / gap.people) * 100 : 0}%` }} />
                  </span>
                </button>
              );
            })}
          </div>
        </RecruitmentPanel>
      ) : null}

      <RecruitmentTabBar
        label="Where they stand"
        onChange={(next) => {
          setGroup(next);
          setShown(PAGE_SIZE);
        }}
        tabs={tabs}
        value={group}
      />

      <div className={recruitmentToolbarClassName}>
        <div className="min-w-0 grow basis-64">
          <label className={phxLabelClassName} htmlFor="hiring-docs-search">
            Find a person
          </label>
          <input
            className={phxFieldClassName}
            id="hiring-docs-search"
            onChange={(event) => {
              setSearch(event.target.value);
              setShown(PAGE_SIZE);
            }}
            placeholder="Name, position, area, email or mobile"
            type="search"
            value={search}
          />
        </div>
        {slot ? (
          <Button
            className="h-10"
            onClick={() => {
              setSlot(null);
              setShown(PAGE_SIZE);
            }}
            variant="secondary"
          >
            Show every paper
          </Button>
        ) : null}
      </div>

      <RecruitmentPanel
        count={matches.length}
        icon={<MailCheck aria-hidden="true" className="h-4 w-4" />}
        title={chosenGap ? `${groupLabel}: ${chosenGap.label} still missing` : groupLabel}
      >
        {rows.length === 0 ? (
          <RecruitmentEmptyState
            icon={<SearchX aria-hidden="true" className="h-5 w-5" />}
            message="Nobody matches what you chose. Clear the search or pick another tab."
            title="Nobody here"
          />
        ) : (
          <>
            <div className="@container">
            <div className="hidden @3xl:block">
            <table className="w-full table-fixed">
              <colgroup>
                <col className="w-[25%]" />
                <col className="w-[19%]" />
                <col className="w-[12%]" />
                <col className="w-[13%]" />
                <col className="w-[31%]" />
              </colgroup>
              <thead>
                <tr className="border-b border-slate-300">
                  <th className={headCellClassName}>Person</th>
                  <th className={headCellClassName}>Where they stand</th>
                  <th className={headCellClassName}>First day</th>
                  <th className={headCellClassName}>Papers in</th>
                  <th className={headCellClassName}>Which papers</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((person) => (
                  <tr className="transition-colors hover:bg-orange-50/40" key={person.key}>
                    <td className={bodyCellClassName}>
                      <Person person={person} />
                    </td>
                    <td className={bodyCellClassName}>
                      <Standing person={person} todayKey={todayKey} />
                    </td>
                    <td className={bodyCellClassName}>
                      <FirstDay person={person} todayKey={todayKey} />
                    </td>
                    <td className={bodyCellClassName}>
                      <Progress person={person} />
                    </td>
                    <td className={bodyCellClassName}>
                      <Papers person={person} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>

            <ul className="divide-y divide-slate-200 @3xl:hidden">
              {rows.map((person) => (
                <li className="space-y-3 break-words px-4 py-4" key={person.key}>
                  <div>
                    <Person person={person} />
                  </div>
                  <div>
                    <Standing person={person} todayKey={todayKey} />
                  </div>
                  {person.group === "closed" ? null : (
                    <div className="grid grid-cols-2 gap-3">
                      <div className="min-w-0">
                        <p className="text-phx-2xs font-black uppercase tracking-[0.12em] text-slate-500">First day</p>
                        <FirstDay person={person} todayKey={todayKey} />
                      </div>
                      {person.papers ? (
                        <div className="min-w-0">
                          <p className="text-phx-2xs font-black uppercase tracking-[0.12em] text-slate-500">Papers in</p>
                          <Progress person={person} />
                        </div>
                      ) : null}
                    </div>
                  )}
                  <Papers person={person} />
                </li>
              ))}
            </ul>

            </div>
            {matches.length > rows.length ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3">
                <p className="text-xs font-semibold tabular-nums text-slate-500">
                  {rows.length} of {matches.length} shown
                </p>
                <Button onClick={() => setShown((current) => current + PAGE_SIZE)} variant="secondary">
                  Show {Math.min(PAGE_SIZE, matches.length - rows.length)} more
                </Button>
              </div>
            ) : null}
          </>
        )}
      </RecruitmentPanel>
    </div>
  );
}
