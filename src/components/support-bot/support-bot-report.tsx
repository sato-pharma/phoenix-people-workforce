"use client";

// Phoenix Support — the Report tab (Phase 3): what the bot starts itself, and what it costs.
//
//   - A screen that may be failing. When several different people meet an error on one screen in a short
//     time, it is put here (and in the Super Admin's own chat with the bot) with two buttons. Nothing
//     reaches an employee unless "Tell them" is pressed; "It is fixed" tells the same people it works again.
//   - The last seven days in numbers: solved by the bot against passed on, what reached him most, what
//     people needed help with most, and the validation refusal rate beside what it was before the bot.
//   - Sent by the bot on its own: every outage notice, reminder and new-joiner page, by name.
//   - AI cost and the one off-switch.
//
// The Super Admin's alone: the route behind it refuses everybody else, the stand-in included. A part the
// server could not read arrives as null and is said in words here — never drawn as a zero.

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { getJson, postJson } from "@/components/recruitment/recruitment-fetch";
import { Action } from "@/components/recruitment/workstation/workstation-look";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import type { SupportOutageView, SupportOutreachView, SupportReportView } from "@/lib/support-bot/report-admin";
import { SUPPORT_ADMIN_API, type SupportOutageAction } from "@/lib/support-bot/rules";
import { cn } from "@/lib/utils";

import { SupportEmpty, SupportNotice, SupportPanel } from "./support-bot-parts";

const OUTAGE_BUTTONS: Record<SupportOutageAction, string> = { fixed: "It is fixed", skip: "It is nothing", tell: "Tell them" };

function viewFrom(data: Record<string, unknown>): SupportReportView | null {
  const report = data.report as SupportReportView | undefined;
  return report && typeof report === "object" && report.ai && report.rules ? report : null;
}

const many = (count: number, one: string, more: string): string => `${count} ${count === 1 ? one : more}`;

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 border border-phx-line bg-white px-3 py-2">
      <span className="break-words text-[10px] font-black uppercase leading-tight tracking-[0.14em] text-phx-ink-faint">{label}</span>
      <span className="text-[18px] font-black leading-none tabular-nums text-phx-ink">{value}</span>
    </div>
  );
}

function CountList({ empty, lines, title }: { empty: string; lines: ReadonlyArray<{ count: number; label: string }>; title: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-[11px] font-black uppercase tracking-[0.14em] text-phx-ink-2">{title}</span>
      {lines.length === 0 ? (
        <p className="break-words text-[12px] leading-snug text-phx-ink-soft">{empty}</p>
      ) : (
        <ul className="flex flex-col">
          {lines.map((line) => (
            <li className="flex items-start justify-between gap-3 border-b border-phx-line py-1.5 last:border-b-0" key={line.label}>
              <span className="min-w-0 break-words text-[13px] leading-snug text-phx-ink">{line.label}</span>
              <span className="shrink-0 text-[13px] font-black tabular-nums text-phx-ink">{line.count}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OutageRow({ busy, onPress, outage }: { busy: boolean; onPress: (outage: SupportOutageView, action: SupportOutageAction) => void; outage: SupportOutageView }) {
  return (
    <li className="flex flex-col gap-2 border-b border-phx-line py-3 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="break-words text-[14px] font-black leading-snug text-phx-ink">{outage.screenLabel}</p>
        <p className="break-words text-[12px] leading-snug text-phx-ink-soft">
          {many(outage.peopleCount, "person", "people")} met an error on it, {many(outage.errorCount, "error", "errors")} in all{outage.sinceText ? `, the first at ${outage.sinceText} Cairo time` : ""}.
        </p>
        <p className="break-words text-[13px] leading-snug text-phx-ink-2">{outage.statusText}</p>
      </div>
      {outage.actions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {outage.actions.map((action) => (
            <Action disabled={busy} key={action} onClick={() => onPress(outage, action)} size="md" tone={action === "skip" ? "quiet" : "primary"}>
              {OUTAGE_BUTTONS[action]}
            </Action>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function SentList({ rows }: { rows: readonly SupportOutreachView[] }) {
  return (
    <>
      {/* A phone gets one card a message; a wider screen the same rows as a table that cannot outgrow its box. */}
      <ul className="flex flex-col sm:hidden">
        {rows.map((row) => (
          <li className="flex flex-col gap-0.5 border-b border-phx-line py-2 first:pt-0 last:border-b-0 last:pb-0" key={row.id}>
            <span className="break-words text-[13px] font-black leading-snug text-phx-ink">{row.kindLabel}</span>
            <span className="break-words text-[12px] leading-snug text-phx-ink-2">
              {row.personName ?? "Name not on file"}
              {row.detail ? ` — ${row.detail}` : ""}
            </span>
            <span className="break-words text-[12px] leading-snug text-phx-ink-soft">
              {row.atText ?? ""} · {row.statusText}
            </span>
          </li>
        ))}
      </ul>
      <table className="hidden w-full table-fixed border-collapse text-left sm:table">
        <colgroup>
          <col className="w-[24%]" />
          <col className="w-[40%]" />
          <col className="w-[36%]" />
        </colgroup>
        <thead>
          <tr className="border-b border-phx-line text-[10px] font-black uppercase tracking-[0.14em] text-phx-ink-faint">
            <th className="py-1.5 pr-3 font-black">What</th>
            <th className="py-1.5 pr-3 font-black">To whom, about what</th>
            <th className="py-1.5 font-black">When, and what happened</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr className="border-b border-phx-line align-top last:border-b-0" key={row.id}>
              <td className="break-words py-2 pr-3 text-[13px] font-bold leading-snug text-phx-ink">{row.kindLabel}</td>
              <td className="break-words py-2 pr-3 text-[13px] leading-snug text-phx-ink-2">
                {row.personName ?? "Name not on file"}
                {row.detail ? ` — ${row.detail}` : ""}
              </td>
              <td className="break-words py-2 text-[12px] leading-snug text-phx-ink-soft">
                {row.atText ?? ""} · {row.statusText}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function SupportBotReport() {
  const [view, setView] = useState<SupportReportView | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = viewFrom(await getJson(`${SUPPORT_ADMIN_API}/report`));
      if (next) setView(next);
      setProblem(next ? null : "The report could not be read just now.");
    } catch (caught) {
      setProblem(readFailureMessage(caught, "The report could not be read just now."));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the awaited read
    void load();
  }, [load]);

  async function send(body: Record<string, unknown>, failed: string) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setDone(null);
    try {
      const data = await postJson(`${SUPPORT_ADMIN_API}/report`, body);
      const next = viewFrom(data);
      if (next) setView(next);
      setDone(typeof data.message === "string" ? data.message : null);
    } catch (caught) {
      setProblem(saveFailureMessage(caught, failed));
    } finally {
      setBusy(false);
    }
  }

  if (!view) {
    return problem ? (
      <SupportNotice tone="warn">{problem}</SupportNotice>
    ) : (
      <p className="flex items-center gap-2 text-[12px] text-phx-ink-soft">
        <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
        Reading the report
      </p>
    );
  }

  const { ai, outages, outreach, rules, week } = view;
  const aiOff = ai.off === true;

  return (
    <div className="flex flex-col gap-4">
      {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
      {done ? <SupportNotice tone="good">{done}</SupportNotice> : null}

      <SupportPanel title="A screen that may be failing">
        <div className="flex flex-col gap-3">
          <p className="break-words text-[13px] leading-snug text-phx-ink-2">
            When {rules.minPeople} different people meet an error on one screen within {rules.windowMinutes} minutes, it is put to you here and in your own chat with the bot. Nothing is sent to anybody
            unless you press “Tell them”. The notice then goes to the people who met the error and have a chat with the bot, and to anybody who writes to the bot while it lasts. A notice ends by itself
            after {rules.announcedHours} hours; one you do not answer runs out after {rules.proposalHours}.
          </p>
          {outages === null ? (
            <SupportNotice tone="warn">The list could not be read just now.</SupportNotice>
          ) : outages.length === 0 ? (
            <SupportEmpty body="No screen has failed for several people in the last two weeks." compact title="Nothing to decide" />
          ) : (
            <ul className="flex flex-col">
              {outages.map((outage) => (
                <OutageRow busy={busy} key={outage.id} onPress={(row, action) => void send({ outage: { action, id: row.id } }, "That was not done.")} outage={outage} />
              ))}
            </ul>
          )}
        </div>
      </SupportPanel>

      <SupportPanel title={week ? `The last seven days — ${week.fromText} to ${week.toText}, Cairo` : "The last seven days"}>
        {week === null ? (
          <SupportNotice tone="warn">The chats could not be read just now, so there are no numbers to show.</SupportNotice>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <Stat label="Chats opened" value={week.numbers.opened} />
              <Stat label="Solved by the bot" value={week.numbers.solvedByBot} />
              <Stat label="Passed to you" value={week.numbers.handedOver} />
              <Stat label="Still waiting for an answer" value={week.numbers.waitingForAnswer} />
              <Stat label="Closed, not solved" value={week.numbers.closedUnsolved} />
              <Stat label="Still open with the bot" value={week.numbers.stillWithBot} />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <CountList empty="Nothing was passed to you in these seven days." lines={week.numbers.topReasons} title="What reached you most" />
              <CountList empty="The bot sent no answer or guide page in these seven days." lines={week.numbers.topAsked} title="What people needed help with most" />
            </div>
            <p className="break-words border-t border-phx-line pt-3 text-[13px] leading-snug text-phx-ink-2">
              {week.refusals === null
                ? "Validation refusals could not be read just now."
                : week.refusalRate === null
                  ? `No validation was decided in these seven days. Before Phoenix Support, ${week.baselineRate ?? 0}% of decided validations were refused.`
                  : `Validation refusals: ${week.refusalRate}% (${week.refusals.rejected} of ${week.refusals.approved + week.refusals.rejected} decided), against ${week.baselineRate ?? 0}% before Phoenix Support.`}
            </p>
            <p className="break-words text-[12px] leading-snug text-phx-ink-soft">The same numbers reach your chat with the bot once a week, on Sunday at 10:00 Cairo time.</p>
          </div>
        )}
      </SupportPanel>

      <SupportPanel title="Sent by the bot on its own — the last two weeks">
        <div className="flex flex-col gap-3">
          <p className="break-words text-[13px] leading-snug text-phx-ink-2">
            Besides an outage notice, the bot writes first for two things only, between 09:00 and 17:00 Cairo time and never on a Friday: a reminder when a request returned to somebody has waited a
            full day, once; and three short guide pages for a new joiner, one a day, once you have approved them on the Guides tab.
          </p>
          {outreach === null ? (
            <SupportNotice tone="warn">The list could not be read just now.</SupportNotice>
          ) : outreach.length === 0 ? (
            <SupportEmpty body="The bot has not written to anybody first in the last two weeks." compact title="Nothing sent" />
          ) : (
            <SentList rows={outreach} />
          )}
        </div>
      </SupportPanel>

      <SupportPanel title="AI cost and the off-switch">
        <div className="flex flex-col gap-3">
          <p className="break-words text-[13px] leading-snug text-phx-ink-2">
            The bot pays for an AI reading when it works out what a message means, drafts a reply for you, reads a picture or writes out a voice note. With the AI off it makes none of them: it still
            answers with its buttons, its fixed texts and the guide pages, and still passes chats to you.
          </p>
          {ai.off === null ? (
            <SupportNotice tone="warn">Whether the AI is on could not be read just now.</SupportNotice>
          ) : (
            <div aria-label="The AI" className="flex flex-wrap gap-2" role="group">
              {[
                { label: "AI on", off: false },
                { label: "AI off", off: true },
              ].map((item) => (
                <Action
                  aria-pressed={aiOff === item.off}
                  className={cn(aiOff === item.off ? "border-phx-ink-2 bg-phx-surface-2 text-phx-ink" : undefined)}
                  disabled={busy || aiOff === item.off}
                  key={item.label}
                  onClick={() => void send({ aiOff: item.off }, "The switch was not changed.")}
                  size="md"
                >
                  {item.label}
                </Action>
              ))}
            </div>
          )}
          {aiOff ? <SupportNotice tone="warn">The AI is off. A typed message the bot cannot place gets the menu, and a picture or a voice note is kept on the ticket for you.</SupportNotice> : null}
          {ai.periods === null ? (
            <SupportNotice tone="warn">The readings could not be read just now.</SupportNotice>
          ) : (
            <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
              {ai.periods.map((period) => (
                <div className="flex min-w-0 flex-col gap-1.5 border border-phx-line bg-white px-3 py-2" key={period.label}>
                  <span className="text-[10px] font-black uppercase leading-tight tracking-[0.14em] text-phx-ink-faint">{period.label}</span>
                  <span className="break-words text-[15px] font-black leading-tight text-phx-ink">
                    {many(period.calls, "reading", "readings")}
                    {period.costText ? ` · about ${period.costText}` : ""}
                  </span>
                  {period.calls > 0 && !period.costText ? <span className="break-words text-[12px] leading-snug text-phx-ink-soft">No price on file for these, so no cost is shown.</span> : null}
                  {period.costText && period.unpricedCalls > 0 ? (
                    <span className="break-words text-[12px] leading-snug text-phx-ink-soft">{many(period.unpricedCalls, "reading is", "readings are")} not in that figure: no price on file.</span>
                  ) : null}
                  {period.byPurpose.map((purpose) => (
                    <span className="flex items-start justify-between gap-3 text-[12px] leading-snug text-phx-ink-2" key={purpose.label}>
                      <span className="min-w-0 break-words">{purpose.label}</span>
                      <span className="shrink-0 font-black tabular-nums text-phx-ink">{purpose.calls}</span>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          )}
          <p className="break-words text-[12px] leading-snug text-phx-ink-soft">
            The cost is an estimate from the providers’ published prices ({ai.priced.map((price) => price.model).join(", ")}). A model with no price on file is counted and left out of the figure. The
            invoice is the only authority.
          </p>
        </div>
      </SupportPanel>
    </div>
  );
}
