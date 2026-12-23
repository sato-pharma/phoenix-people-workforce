"use client";

// Phoenix Support — the Your desk tab: when the Super Admin is away and who stands in, when what is still
// waiting is repeated, and the night hours when nothing is sent (owner, 6 Dec 2026).
//
//   - Every hand-over alerts at once. The reminders only repeat the chats nobody has answered yet.
//   - At night nothing is sent: a hand-over made then waits on the bell in Phoenix, and one message when
//     the night ends lists what arrived.
//   - While "away" is on, the ONE person named here is alerted too and can open, answer and close every
//     chat — from this screen's Chats tab or from their own chat with the bot. Their words reach the
//     employee under their own name. Everything else on this screen stays the Super Admin's alone, and
//     switching "away" off ends the stand-in's access at once.
//
// Nobody on the list is identified to this page by anything but a name, a role and a key that means
// nothing outside it. The server decides who can be named; this panel only chooses.

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { getJson, postJson } from "@/components/recruitment/recruitment-fetch";
import { Action } from "@/components/recruitment/workstation/workstation-look";
import { phxLabelClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import type { SupportOwnerDeskView } from "@/lib/support-bot/owner-admin";
import { SUPPORT_ADMIN_API } from "@/lib/support-bot/rules";
import { cn } from "@/lib/utils";

import { SupportFact, SupportNotice, SupportPanel } from "./support-bot-parts";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const MOST_REMINDERS = 4;
const hourText = (hour: number): string => `${String(hour).padStart(2, "0")}:00`;

function viewFrom(data: Record<string, unknown>): SupportOwnerDeskView | null {
  const desk = data.desk as SupportOwnerDeskView | undefined;
  return desk && Array.isArray(desk.candidates) && Array.isArray(desk.digestHours) ? desk : null;
}

/** The same question the server asks: is this hour inside the night? Equal hours mean there is no night. */
function inNight(hour: number, from: number, to: number): boolean {
  if (from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

export function SupportBotDesk() {
  const [view, setView] = useState<SupportOwnerDeskView | null>(null);
  const [away, setAway] = useState(false);
  const [standInKey, setStandInKey] = useState("");
  const [digestHours, setDigestHours] = useState<number[]>([]);
  const [nightFromHour, setNightFromHour] = useState(22);
  const [nightToHour, setNightToHour] = useState(8);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const take = useCallback((next: SupportOwnerDeskView) => {
    setView(next);
    setAway(next.away);
    setStandInKey(next.standIn?.key ?? "");
    setDigestHours(next.digestHours);
    setNightFromHour(next.nightFromHour);
    setNightToHour(next.nightToHour);
  }, []);

  const load = useCallback(async () => {
    try {
      const next = viewFrom(await getJson(`${SUPPORT_ADMIN_API}/desk`));
      if (next) take(next);
      setProblem(next ? null : "The desk settings could not be read just now.");
    } catch (caught) {
      setProblem(readFailureMessage(caught, "The desk settings could not be read just now."));
    }
  }, [take]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the awaited read
    void load();
  }, [load]);

  async function save() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setSaved(false);
    try {
      const next = viewFrom(await postJson(`${SUPPORT_ADMIN_API}/desk`, { away, digestHours, nightFromHour, nightToHour, standInKey: standInKey || null }));
      if (next) take(next);
      setSaved(Boolean(next));
    } catch (caught) {
      setProblem(saveFailureMessage(caught, "The desk settings were not saved."));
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
        Reading the desk settings
      </p>
    );
  }

  const change = () => setSaved(false);
  const sameHours = digestHours.length === view.digestHours.length && digestHours.every((hour, index) => hour === view.digestHours[index]);
  const unchanged = away === view.away && standInKey === (view.standIn?.key ?? "") && sameHours && nightFromHour === view.nightFromHour && nightToHour === view.nightToHour;
  const noNight = nightFromHour === nightToHour;
  const remindersInNight = digestHours.filter((hour) => inNight(hour, nightFromHour, nightToHour));
  // Somebody named earlier who can no longer be chosen still has to be shown, or the select would silently show nobody.
  const namedButGone = view.standIn && !view.candidates.some((candidate) => candidate.key === view.standIn?.key) ? view.standIn : null;

  function toggleHour(hour: number) {
    change();
    setDigestHours((current) => (current.includes(hour) ? current.filter((item) => item !== hour) : current.length >= MOST_REMINDERS ? current : [...current, hour].sort((a, b) => a - b)));
  }

  return (
    <div className="flex flex-col gap-4">
      <SupportNotice tone={view.away ? "warn" : "quiet"}>{view.says}</SupportNotice>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <SupportFact
          good={view.ownTelegram}
          label="Your own chat with the bot"
          says={
            view.ownTelegram
              ? "A chat that needs you arrives in your own chat with the Phoenix Support bot, with the suggested reply and the buttons to send it, write your own or take it over."
              : "You have not opened the Phoenix Support bot on Telegram with your own account yet. Until you do, a chat that needs you reaches the bell in Phoenix, the notification bot and your phone alert, without the reply buttons."
          }
        />
        {view.standIn ? (
          <SupportFact
            good={view.standIn.stillServed && view.standIn.telegram}
            label="Your stand-in's chat with the bot"
            says={
              !view.standIn.stillServed
                ? `${view.standIn.name} can no longer be served: the login is switched off or the person has left. Name somebody else.`
                : view.standIn.telegram
                  ? `${view.standIn.name} has opened the Phoenix Support bot on Telegram, so alerts reach that chat while you are away${view.standIn.screen ? ", and the Chats tab of this screen opens too." : ". That chat is where this person answers: this screen does not open for a login that uses the employee portal."}`
                  : view.standIn.screen
                    ? `${view.standIn.name} has not opened the Phoenix Support bot on Telegram yet. While you are away the alerts reach the bell in Phoenix, the notification bot and the phone alert, and the Chats tab of this screen opens.`
                    : `${view.standIn.name} has not opened the Phoenix Support bot on Telegram yet, and this screen does not open for a login that uses the employee portal. Ask this person to open the bot on Telegram before you switch away on, or the chats cannot be answered.`
            }
          />
        ) : null}
      </div>

      <SupportPanel title="When you are away">
        <div className="flex flex-col gap-3">
          <p className="break-words text-[13px] leading-snug text-phx-ink-2">
            Name one person to stand in for you. While away is on, that person is alerted with you and can open, answer and close every chat; what they send reaches the employee under their own name, on
            your behalf. They cannot change anything else on this screen. Switching away off ends their access at once.
          </p>
          <label className="flex min-w-0 flex-col">
            <span className={phxLabelClassName}>Your stand-in</span>
            <select
              className={phxSelectClassName}
              disabled={busy}
              onChange={(event) => {
                change();
                setStandInKey(event.target.value);
                if (!event.target.value) setAway(false);
              }}
              value={standInKey}
            >
              <option value="">Nobody</option>
              {namedButGone ? <option value={namedButGone.key}>{namedButGone.name} (no longer on the list)</option> : null}
              {view.candidates.map((candidate) => (
                <option key={candidate.key} value={candidate.key}>
                  {candidate.label}
                </option>
              ))}
            </select>
          </label>
          <div aria-label="Whether you are away" className="flex flex-wrap gap-2" role="group">
            {[
              { id: false, label: "I am here" },
              { id: true, label: "I am away" },
            ].map((item) => (
              <Action
                aria-pressed={away === item.id}
                className={cn(away === item.id ? "border-phx-ink-2 bg-phx-surface-2 text-phx-ink" : undefined)}
                disabled={busy || (item.id && !standInKey)}
                key={item.label}
                onClick={() => {
                  change();
                  setAway(item.id);
                }}
                size="md"
              >
                {item.label}
              </Action>
            ))}
          </div>
          {!standInKey ? <p className="break-words text-[12px] leading-snug text-phx-ink-soft">Name a stand-in before you switch away on. Without one, nobody would be alerted in your place.</p> : null}
        </div>
      </SupportPanel>

      <SupportPanel title="Reminders and night hours">
        <div className="flex flex-col gap-3">
          <p className="break-words text-[13px] leading-snug text-phx-ink-2">
            Every chat that needs you alerts you the moment it arrives. A reminder only repeats the chats nobody has answered yet, so one missed on a busy morning is not missed all day. All times are
            Cairo time.
          </p>
          <div className="flex flex-col gap-1.5">
            <span className={phxLabelClassName}>Remind me at — choose one to {MOST_REMINDERS} hours</span>
            <div aria-label="Reminder hours" className="flex flex-wrap gap-1.5" role="group">
              {HOURS.map((hour) => {
                const on = digestHours.includes(hour);
                return (
                  <Action
                    aria-pressed={on}
                    className={cn("tabular-nums", on ? "border-phx-ink-2 bg-phx-surface-2 text-phx-ink" : undefined)}
                    disabled={busy || (!on && digestHours.length >= MOST_REMINDERS)}
                    key={hour}
                    onClick={() => toggleHour(hour)}
                    tone={on ? "quiet" : "ghost"}
                  >
                    {hourText(hour)}
                  </Action>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col">
              <span className={phxLabelClassName}>Nothing is sent from</span>
              <select
                className={phxSelectClassName}
                disabled={busy}
                onChange={(event) => {
                  change();
                  setNightFromHour(Number(event.target.value));
                }}
                value={nightFromHour}
              >
                {HOURS.map((hour) => (
                  <option key={hour} value={hour}>
                    {hourText(hour)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-w-0 flex-col">
              <span className={phxLabelClassName}>Until</span>
              <select
                className={phxSelectClassName}
                disabled={busy}
                onChange={(event) => {
                  change();
                  setNightToHour(Number(event.target.value));
                }}
                value={nightToHour}
              >
                {HOURS.map((hour) => (
                  <option key={hour} value={hour}>
                    {hourText(hour)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="break-words text-[12px] leading-snug text-phx-ink-soft">
            {noNight
              ? "The two hours are the same, so there are no night hours: a chat that needs you alerts at any time."
              : `Between ${hourText(nightFromHour)} and ${hourText(nightToHour)} a chat that needs you waits on the bell in Phoenix. At ${hourText(nightToHour)} one message lists what arrived.`}
          </p>
          {remindersInNight.length > 0 ? (
            <SupportNotice tone="warn">
              {remindersInNight.map(hourText).join(" and ")} {remindersInNight.length === 1 ? "is" : "are"} inside the night hours, when nothing is sent. Move {remindersInNight.length === 1 ? "it" : "them"} or change
              the night hours.
            </SupportNotice>
          ) : null}
        </div>
      </SupportPanel>

      {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
      {saved && unchanged ? <SupportNotice tone="good">Saved. It applies from the next chat that needs you.</SupportNotice> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Action disabled={busy || unchanged || digestHours.length === 0 || remindersInNight.length > 0 || (away && !standInKey)} onClick={() => void save()} size="md" tone="primary">
          {busy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
          Save
        </Action>
      </div>
    </div>
  );
}
