"use client";

// Phoenix Support — who is shown the "Get help" button (on the Connection tab).
//
// The button sits on the rep's validation screen and opens the bot already knowing which customer and which
// step the person is on. The owner's accepted default is "one district's reps for a week, then every rep",
// so this is a dial with three stops: nobody, one team, every rep. It starts at nobody: connecting the bot
// never puts a new button in front of the whole field force by itself.
//
// It decides where Phoenix SHOWS the button, not who may write to the bot: anybody who finds the bot in
// Telegram is still answered. The server reads the dial; this panel only turns it.

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { getJson, postJson } from "@/components/recruitment/recruitment-fetch";
import { Action } from "@/components/recruitment/workstation/workstation-look";
import { phxLabelClassName, phxSelectClassName } from "@/components/ui/form-tokens";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import type { SupportAudienceView } from "@/lib/support-bot/audience";
import { SUPPORT_ADMIN_API, type SupportHelpAudienceMode } from "@/lib/support-bot/rules";
import { cn } from "@/lib/utils";

import { SupportNotice, SupportPanel } from "./support-bot-parts";

const STOPS: ReadonlyArray<{ id: SupportHelpAudienceMode; label: string; says: string }> = [
  { id: "off", label: "Nobody yet", says: "The button is hidden from everyone." },
  { id: "team", label: "One team", says: "Only the reps of the team you choose see the button, and their district manager." },
  { id: "everyone", label: "Every rep", says: "Everyone who validates customers sees the button." },
];

function viewFrom(data: Record<string, unknown>): SupportAudienceView | null {
  const audience = data.audience as SupportAudienceView | undefined;
  return audience && typeof audience.mode === "string" && Array.isArray(audience.teams) ? audience : null;
}

export function SupportBotAudience() {
  const [view, setView] = useState<SupportAudienceView | null>(null);
  const [mode, setMode] = useState<SupportHelpAudienceMode>("off");
  const [teamSeatId, setTeamSeatId] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const take = useCallback((next: SupportAudienceView) => {
    setView(next);
    setMode(next.mode);
    setTeamSeatId(next.teamSeatId ?? "");
  }, []);

  const load = useCallback(async () => {
    try {
      const next = viewFrom(await getJson(`${SUPPORT_ADMIN_API}/audience`));
      if (next) take(next);
      setProblem(next ? null : "Who sees the Get help button could not be read just now.");
    } catch (caught) {
      setProblem(readFailureMessage(caught, "Who sees the Get help button could not be read just now."));
    }
  }, [take]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the awaited read
    void load();
  }, [load]);

  async function save() {
    setBusy(true);
    setProblem(null);
    setSaved(false);
    try {
      const next = viewFrom(await postJson(`${SUPPORT_ADMIN_API}/audience`, { mode, teamSeatId: mode === "team" ? teamSeatId : null }));
      if (next) take(next);
      setSaved(Boolean(next));
    } catch (caught) {
      setProblem(saveFailureMessage(caught, "The choice was not saved."));
    } finally {
      setBusy(false);
    }
  }

  if (!view) {
    return (
      <SupportPanel title="Who sees the Get help button">
        {problem ? (
          <SupportNotice tone="warn">{problem}</SupportNotice>
        ) : (
          <p className="flex items-center gap-2 text-[12px] text-phx-ink-soft">
            <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
            Reading who sees the button
          </p>
        )}
      </SupportPanel>
    );
  }

  const unchanged = mode === view.mode && (mode !== "team" || teamSeatId === (view.teamSeatId ?? ""));
  const stop = STOPS.find((candidate) => candidate.id === mode);

  return (
    <SupportPanel title="Who sees the Get help button">
      <div className="flex flex-col gap-3">
        <p className="break-words text-[13px] leading-snug text-phx-ink-2">
          Get help is a button on the rep&apos;s validation screen. It opens the bot in Telegram already knowing which customer and which step the person is on. Start with one team, then show it to
          every rep. Whatever you choose here, anybody who writes to the bot in Telegram is still answered.
        </p>
        <SupportNotice tone={view.mode === "off" ? "quiet" : "good"}>{view.says}</SupportNotice>
        <div aria-label="Who sees the Get help button" className="flex flex-wrap gap-2" role="group">
          {STOPS.map((item) => (
            <Action
              aria-pressed={mode === item.id}
              className={cn(mode === item.id ? "border-phx-ink-2 bg-phx-surface-2 text-phx-ink" : undefined)}
              disabled={busy}
              key={item.id}
              onClick={() => {
                setMode(item.id);
                setSaved(false);
              }}
              size="md"
            >
              {item.label}
            </Action>
          ))}
        </div>
        {stop ? <p className="break-words text-[12px] leading-snug text-phx-ink-soft">{stop.says}</p> : null}
        {mode === "team" ? (
          <label className="flex min-w-0 flex-col">
            <span className={phxLabelClassName}>The team</span>
            <select
              className={phxSelectClassName}
              disabled={busy}
              onChange={(event) => {
                setTeamSeatId(event.target.value);
                setSaved(false);
              }}
              value={teamSeatId}
            >
              <option value="">Choose a team</option>
              {view.teams.map((team) => (
                <option key={team.seatId} value={team.seatId}>
                  {team.label} ({team.reps} {team.reps === 1 ? "rep" : "reps"})
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
        {saved && unchanged ? <SupportNotice tone="good">Saved. It reaches every rep&apos;s screen within a minute.</SupportNotice> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Action disabled={busy || unchanged || (mode === "team" && !teamSeatId)} onClick={() => void save()} size="md" tone="primary">
            {busy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
            Save
          </Action>
        </div>
      </div>
    </SupportPanel>
  );
}
