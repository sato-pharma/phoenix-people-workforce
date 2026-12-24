"use client";

/** Asking for a two-hour excuse inside Telegram: the half of the day, the day, send. */
import { useState } from "react";

import { BackRow, Choices, Notice, Panel, Receipt, SendRow } from "@/components/telegram-mini-app/ask-kit";
import { DayPicker } from "@/components/telegram-mini-app/day-picker";
import { weekdayOf, type DayRun } from "@/components/telegram-mini-app/day-run";
import { messageOf, postJson } from "@/components/telegram-mini-app/mini-app-client";
import { phxLabelClassName } from "@/components/ui/form-tokens";
import { utcDate } from "@/lib/format/cairo-datetime";
import type { AskExcuseDetails, AskExcuseReceipt } from "@/lib/notifications/telegram-mini-app/ask";
import { ASK_UNCONFIRMED } from "@/lib/notifications/telegram-mini-app/ask-words";
import { getVacationPolicyToday } from "@/lib/vacation/calculations";

const HALVES = [
  { label: "Morning", value: "morning" },
  { label: "Afternoon", value: "afternoon" },
] as const;

export function excusesLeft(excuse: AskExcuseDetails): string {
  if (excuse.remaining === 0) return `You have used your ${excuse.allowance} excuses this month.`;
  return `${excuse.remaining} of ${excuse.allowance} excuses left this month.`;
}

export function AskExcuse({ excuse, initData, onBack, onSent }: { excuse: AskExcuseDetails; initData: string; onBack: () => void; onSent: () => void }) {
  const today = getVacationPolicyToday();
  const [half, setHalf] = useState<(typeof HALVES)[number]["value"] | null>(null);
  const [run, setRun] = useState<DayRun | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<AskExcuseReceipt | null>(null);
  // Once an excuse has been on its way without a receipt, Back reads the last requests again.
  const [tried, setTried] = useState(false);

  const usedThisMonth = excuse.remaining === 0 && run !== null && run.start.slice(0, 7) === today.slice(0, 7);

  const send = async () => {
    if (!half || !run) return;
    setError(null);
    setBusy("Sending…");
    setTried(true);
    try {
      const answer = await postJson("/api/telegram/mini-app/ask", { excuseDate: run.start, excuseType: half, initData, kind: "excuse" });
      if (!answer.ok) {
        setError(messageOf(answer.data, ASK_UNCONFIRMED));
        return;
      }
      setReceipt(answer.data.receipt as AskExcuseReceipt);
    } catch {
      setError(ASK_UNCONFIRMED);
    } finally {
      setBusy(null);
    }
  };

  if (receipt) {
    return (
      <Receipt
        onMore={onSent}
        rows={[
          { label: "Excuse", value: `${receipt.excuseType === "morning" ? "Morning" : "Afternoon"} · 2 hours` },
          { label: "When", value: utcDate(receipt.excuseDate) },
          { label: "Reference", value: receipt.code },
        ]}
        title="Your excuse is sent"
      />
    );
  }

  return (
    <>
      <BackRow disabled={Boolean(busy)} onBack={tried ? onSent : onBack} title="Ask for an excuse" />
      <Panel>
        <Notice>{excusesLeft(excuse)} Each one is 2 hours.</Notice>
        <Choices columns={2} label="Which half" onChange={setHalf} options={HALVES} value={half} />
        <div>
          <p className={phxLabelClassName}>Day</p>
          <DayPicker
            isOff={(day) => weekdayOf(day) === 5}
            label="Excuse day"
            min={today}
            onChange={(next) => {
              setRun(next);
              setError(null);
            }}
            run={run}
            single
            today={today}
          />
        </div>
        {run ? <p className="border border-slate-200 bg-slate-50 px-3 py-2.5 text-base font-black text-slate-900">{utcDate(run.start)}</p> : null}
        {run && weekdayOf(run.start) === 6 ? <Notice tone="warn">This is a Saturday. Check it is the day you mean.</Notice> : null}
        {usedThisMonth ? <Notice tone="warn">Your excuses for this month are used. Choose a day next month, or ask for leave.</Notice> : null}
        {excuse.approver ? <p className="text-sm text-slate-600">Goes to {excuse.approver}.</p> : null}
        <SendRow busy={busy} disabled={!half || !run || usedThisMonth} error={error} label="Send excuse" onSend={() => void send()} />
      </Panel>
    </>
  );
}
