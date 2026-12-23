"use client";

// Phoenix Support — the Connection tab: whether the support bot is connected to this Phoenix, read from
// Telegram itself, and the one button that connects it.
//
// The Phoenix Support bot is a SEPARATE bot from the notification bot, with its own key. Its key is set
// on the server (never typed into a screen or a chat); this button then points the bot at Phoenix and
// publishes its menu and description. Pressing it again is safe.

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { getJson, postJson } from "@/components/recruitment/recruitment-fetch";
import { Action, ActionLink } from "@/components/recruitment/workstation/workstation-look";
import { readFailureMessage, saveFailureMessage } from "@/lib/http/connection-words";
import type { SupportConnectionView } from "@/lib/support-bot/admin";
import { SUPPORT_ADMIN_API } from "@/lib/support-bot/rules";
import { cn } from "@/lib/utils";

import { SupportFact, SupportNotice, SupportPanel } from "./support-bot-parts";

type Step = { detail: string; ok: boolean; step: string };

const STATE_SAYS: Record<SupportConnectionView["state"], { says: string; tone: "good" | "warn" }> = {
  connected: { says: "Connected. Telegram delivers every message sent to the bot to this Phoenix.", tone: "good" },
  key_missing: {
    says: "The bot's key is not set on this server yet. Add it to the server's variables under the name TELEGRAM_SUPPORT_BOT_TOKEN, wait for the server to restart, then press Connect the bot.",
    tone: "warn",
  },
  not_connected: { says: "The key is set, but Telegram is not sending this bot's messages to this Phoenix yet. Press Connect the bot.", tone: "warn" },
  unreachable: { says: "Telegram did not answer just now, so the connection could not be checked. Try again in a moment.", tone: "warn" },
};

function connectionFrom(data: Record<string, unknown>): SupportConnectionView | null {
  const connection = data.connection as SupportConnectionView | undefined;
  return connection && typeof connection.state === "string" ? connection : null;
}

export function SupportBotConnection() {
  const [connection, setConnection] = useState<SupportConnectionView | null>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = connectionFrom(await getJson(`${SUPPORT_ADMIN_API}/connection`));
      if (next) setConnection(next);
      setProblem(next ? null : "The connection could not be read just now.");
    } catch (caught) {
      setProblem(readFailureMessage(caught, "The connection could not be read just now."));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the awaited read
    void load();
  }, [load]);

  async function connect() {
    setBusy(true);
    setProblem(null);
    try {
      const data = await postJson(`${SUPPORT_ADMIN_API}/connection`, {});
      const next = connectionFrom(data);
      if (next) setConnection(next);
      const report = data.report as { steps?: Step[] } | undefined;
      setSteps(Array.isArray(report?.steps) ? report.steps : null);
    } catch (caught) {
      setProblem(saveFailureMessage(caught, "The bot was not connected."));
    } finally {
      setBusy(false);
    }
  }

  if (!connection) {
    return problem ? (
      <SupportNotice tone="warn">{problem}</SupportNotice>
    ) : (
      <p className="flex items-center gap-2 text-[12px] text-phx-ink-soft">
        <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
        Asking Telegram about the bot
      </p>
    );
  }

  const state = STATE_SAYS[connection.state];

  return (
    <div className="flex flex-col gap-4">
      <SupportPanel title="The bot's connection">
        <div className="flex flex-col gap-3">
          <SupportNotice tone={state.tone}>{state.says}</SupportNotice>
          {problem ? <SupportNotice tone="warn">{problem}</SupportNotice> : null}
          {connection.botUsername ? (
            <p className="break-words text-[13px] text-phx-ink-2">
              The bot is{" "}
              <span className="font-black text-phx-ink" dir="ltr">
                @{connection.botUsername}
              </span>
              . This is the name employees search for in Telegram.
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Action disabled={busy || !connection.keySet} onClick={() => void connect()} size="md" tone="primary">
              {busy ? <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> : null}
              Connect the bot
            </Action>
            <Action disabled={busy} onClick={() => void load()} size="md" tone="ghost">
              Check again
            </Action>
            {connection.botUsername ? (
              <ActionLink href={`https://t.me/${encodeURIComponent(connection.botUsername)}`} rel="noreferrer" target="_blank" tone="quiet">
                Open the bot in Telegram
              </ActionLink>
            ) : null}
          </div>
          {connection.waitingMessages !== null && connection.waitingMessages > 0 ? (
            <SupportNotice tone="warn">
              {connection.waitingMessages} {connection.waitingMessages === 1 ? "message is" : "messages are"} waiting at Telegram and have not reached Phoenix yet.
            </SupportNotice>
          ) : null}
          {connection.webhookError ? (
            <SupportNotice tone="warn">
              Telegram&apos;s last delivery problem{connection.webhookErrorAtText ? `, ${connection.webhookErrorAtText}` : ""}: {connection.webhookError}
            </SupportNotice>
          ) : null}
        </div>
      </SupportPanel>

      {steps ? (
        <SupportPanel title="What Connect the bot just did">
          <ol className="flex flex-col">
            {steps.map((step) => (
              <li className="flex flex-col gap-0.5 border-b border-phx-line py-2 first:pt-0 last:border-b-0 last:pb-0" key={step.step}>
                <span className="flex flex-wrap items-baseline gap-2">
                  <span className="min-w-0 break-words text-[13px] font-bold text-phx-ink">{step.step}</span>
                  <span className={cn("text-[11px] font-black uppercase tracking-[0.1em]", step.ok ? "text-phx-ok" : "text-phx-danger")}>{step.ok ? "Done" : "Not done"}</span>
                </span>
                <span className="break-words text-[12px] leading-snug text-phx-ink-2">{step.detail}</span>
              </li>
            ))}
          </ol>
        </SupportPanel>
      ) : null}

      <SupportPanel title="What the bot can do on this server">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SupportFact
            good={connection.aiReady}
            label="Understands written messages"
            says={connection.aiReady ? "The bot reads what a person writes, in Arabic or English, and picks the right guide." : "No AI key is set on this server, so the bot works with its buttons alone."}
          />
          <SupportFact
            good={connection.voiceReady}
            label="Understands voice notes"
            says={connection.voiceReady ? "A voice note is written out and read like a typed message." : "No speech key is set on this server, so the bot asks the person to type instead."}
          />
          <SupportFact
            good={connection.pictureReady}
            label="Reads photos and screenshots"
            says={
              connection.pictureReady
                ? "A photo or a screenshot is read: what it shows and the words in it. You see the reading under the picture on the ticket; the bot never repeats it to the person."
                : "No AI key is set on this server, so a picture is kept on the ticket and the bot asks the person to say what the problem is."
            }
          />
        </div>
      </SupportPanel>
    </div>
  );
}
