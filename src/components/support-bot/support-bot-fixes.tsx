"use client";

// Phoenix Support — the Fixes tab (Phase 4, owner, 6 Dec 2026: "Mobile and home address").
//
//   - Corrections people asked for on their OWN record: their mobile number or their home address. Each one
//     shows what the record holds beside what the person sent, and nothing changes until "Approve" is pressed —
//     here or under the same card in his own chat with the bot. An approved change can be undone for a day.
//     After that, and after a refusal or an undo, the two values are wiped on the server and the row says so.
//   - Claude sessions: each time "Ask Claude to look into it" was pressed on a ticket or a failing screen, with
//     the link to the session. Claude opens a DRAFT pull request at most; merging stays his word.
//
// The Super Admin's alone: the route behind it refuses everybody else, the stand-in included. A list the
// server could not read arrives as null and is said in words — never drawn as empty.

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { getJson, postJson } from "@/components/recruitment/recruitment-fetch";
import { Action, ActionLink } from "@/components/recruitment/workstation/workstation-look";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import type { SupportFixSessionView, SupportFixView, SupportFixesView } from "@/lib/support-bot/fixes-admin";
import { SUPPORT_ADMIN_API, type SupportFixAction } from "@/lib/support-bot/rules";
import { cn } from "@/lib/utils";

import { SupportEmpty, SupportNotice, SupportPanel } from "./support-bot-parts";

const FIX_BUTTONS: Record<SupportFixAction, string> = { approve: "Approve", reject: "Do not approve", undo: "Undo this change" };

function viewFrom(data: Record<string, unknown>): SupportFixesView | null {
  const fixes = data.fixes as SupportFixesView | undefined;
  return fixes && typeof fixes === "object" && fixes.rules ? fixes : null;
}

function ValueLine({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-[10px] font-black uppercase leading-tight tracking-[0.14em] text-phx-ink-faint">{label}</span>
      <span className="whitespace-pre-wrap break-words text-[13px] leading-snug text-phx-ink" dir="auto">
        {value ?? "No longer kept"}
      </span>
    </div>
  );
}

function FixRow({ busy, fix, onPress }: { busy: boolean; fix: SupportFixView; onPress: (fix: SupportFixView, action: SupportFixAction) => void }) {
  const showValues = fix.oldLine !== null || fix.newLine !== null;
  return (
    <li className="flex flex-col gap-2 border-b border-phx-line py-3 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="break-words text-[14px] font-black leading-snug text-phx-ink">
          <span dir="auto">{fix.personName}</span> — {fix.detail}
        </p>
        <p className="break-words text-[12px] leading-snug text-phx-ink-soft">
          Asked {fix.askedAtText ?? ""} · {fix.statusText}
        </p>
      </div>
      {showValues ? (
        <div className={cn("grid grid-cols-1 gap-2 border border-phx-line bg-phx-surface-2 px-3 py-2 sm:grid-cols-2")}>
          <ValueLine label={fix.status === "proposed" ? "On the record now" : "It was"} value={fix.oldLine} />
          <ValueLine label={fix.status === "proposed" ? "They sent" : "It is now"} value={fix.newLine} />
        </div>
      ) : null}
      {fix.actions.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {fix.actions.map((action) => (
            <Action disabled={busy} key={action} onClick={() => onPress(fix, action)} size="md" tone={action === "approve" ? "primary" : action === "reject" ? "ghost" : "quiet"}>
              {FIX_BUTTONS[action]}
            </Action>
          ))}
        </div>
      ) : null}
    </li>
  );
}

function SessionList({ rows }: { rows: readonly SupportFixSessionView[] }) {
  return (
    <>
      {/* A phone gets one card a session; a wider screen the same rows as a table that cannot outgrow its box. */}
      <ul className="flex flex-col sm:hidden">
        {rows.map((row) => (
          <li className="flex flex-col gap-1 border-b border-phx-line py-2 first:pt-0 last:border-b-0 last:pb-0" key={row.id}>
            <span className="break-words text-[13px] font-black leading-snug text-phx-ink" dir="auto">
              {row.fromText}
            </span>
            <span className="break-words text-[12px] leading-snug text-phx-ink-2">{row.statusText}</span>
            <span className="text-[12px] tabular-nums text-phx-ink-soft">{row.atText ?? ""}</span>
            {row.url ? (
              <ActionLink className="self-start" href={row.url} rel="noreferrer" target="_blank" tone="ghost">
                Open the session
              </ActionLink>
            ) : null}
          </li>
        ))}
      </ul>
      <table className="hidden w-full table-fixed border-collapse text-left sm:table">
        <colgroup>
          <col className="w-[30%]" />
          <col className="w-[46%]" />
          <col className="w-[24%]" />
        </colgroup>
        <thead>
          <tr className="border-b border-phx-line text-[10px] font-black uppercase tracking-[0.14em] text-phx-ink-faint">
            <th className="py-1.5 pr-3 font-black">From</th>
            <th className="py-1.5 pr-3 font-black">Where it stands</th>
            <th className="py-1.5 font-black">When</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr className="border-b border-phx-line align-top last:border-b-0" key={row.id}>
              <td className="break-words py-2 pr-3 text-[13px] font-bold leading-snug text-phx-ink" dir="auto">
                {row.fromText}
              </td>
              <td className="break-words py-2 pr-3 text-[13px] leading-snug text-phx-ink-2">
                {row.statusText}
                {row.url ? (
                  <>
                    {" "}
                    <a className="font-bold text-phx-accent-press underline underline-offset-2" href={row.url} rel="noreferrer" target="_blank">
                      Open the session
                    </a>
                  </>
                ) : null}
              </td>
              <td className="break-words py-2 text-[12px] leading-snug tabular-nums text-phx-ink-soft">{row.atText ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export function SupportBotFixes() {
  const [view, setView] = useState<SupportFixesView | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = viewFrom(await getJson(`${SUPPORT_ADMIN_API}/fixes`));
      if (next) setView(next);
      setProblem(next ? null : "The corrections could not be read just now.");
    } catch (caught) {
      setProblem(readFailureMessage(caught, "The corrections could not be read just now."));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the awaited read
    void load();
  }, [load]);

  async function press(fix: SupportFixView, action: SupportFixAction) {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setDone(null);
    try {
      const data = await postJson(`${SUPPORT_ADMIN_API}/fixes`, { fix: { action, id: fix.id } });
      const next = viewFrom(data);
      if (next) setView(next);
      setDone(typeof data.message === "string" ? data.message : null);
    } catch (caught) {
      setProblem(saveFailureMessage(caught, "That was not done."));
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
        Reading the corrections
      </p>
    );
  }

  const { claudeReady, fixes, rules, sessions } = view;

  return (
    <div className="flex flex-col gap-4">
      {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
      {done ? (
        <p className="whitespace-pre-wrap break-words border-l-[3px] border-l-phx-ok bg-phx-ok-bg px-3 py-2 text-[12px] leading-snug text-phx-ink" role="status">
          {done}
        </p>
      ) : null}

      <SupportPanel title="Corrections people asked for">
        <div className="flex flex-col gap-3">
          <p className="break-words text-[13px] leading-snug text-phx-ink-2">
            A person who has confirmed who they are can ask the bot to correct their own mobile number or home address, and nothing else. Nothing changes on the record until you press “Approve”, here
            or in your own chat with the bot. When you approve, the person is told; you can undo it for {rules.undoHours} hours. After that, and after you do not approve one, the two values are no
            longer kept.
          </p>
          {fixes === null ? (
            <SupportNotice tone="warn">The list could not be read just now.</SupportNotice>
          ) : fixes.length === 0 ? (
            <SupportEmpty body="Nobody has asked to correct their mobile number or home address yet." compact title="Nothing to decide" />
          ) : (
            <ul className="flex flex-col">
              {fixes.map((fix) => (
                <FixRow busy={busy} fix={fix} key={fix.id} onPress={(row, action) => void press(row, action)} />
              ))}
            </ul>
          )}
        </div>
      </SupportPanel>

      <SupportPanel title="Claude sessions">
        <div className="flex flex-col gap-3">
          <p className="break-words text-[13px] leading-snug text-phx-ink-2">
            On a ticket that reached you, or a screen that may be failing, “Ask Claude to look into it” starts one Claude session. It looks for the cause in Phoenix’s code and, if it finds a real fault,
            opens a draft pull request. Nothing is merged, applied or deployed without your word. At most {rules.sessionsPerDay} sessions start in any 24 hours, and the employee’s name, numbers and
            addresses are never sent to it.
          </p>
          {claudeReady ? null : (
            <SupportNotice tone="warn">
              The Claude task is not set up on this server yet, so the button is not offered. It needs the task’s address and its token in Railway’s variables, never in a chat.
            </SupportNotice>
          )}
          {sessions === null ? (
            <SupportNotice tone="warn">The list could not be read just now.</SupportNotice>
          ) : sessions.length === 0 ? (
            <SupportEmpty body="Claude has not been asked to look into anything yet." compact title="No sessions" />
          ) : (
            <SessionList rows={sessions} />
          )}
        </div>
      </SupportPanel>
    </div>
  );
}
