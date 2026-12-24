"use client";

/**
 * The Requests screen inside Telegram: ask for leave or an excuse, see where the last ones stand, and
 * decide what is waiting for you (src/lib/notifications/telegram-mini-app/: ask.ts and service.ts hold the
 * rules). Telegram opens /telegram-app with its signed initData in the address's #fragment
 * (`tgWebAppData`); the fragment never reaches a server log, and it is taken out of the address once
 * read. Every call sends it back in the body: there is no Phoenix session here.
 *
 * The two halves are read apart, so a slow or failed one never holds up the other, and whoever has
 * something waiting sees it first.
 */
import { useCallback, useEffect, useState } from "react";

import { adminPanelClassName, adminPanelHeaderClassName } from "@/components/admin/admin-design-tokens";
import { APPROVAL_ACTION_LABEL, approvalActionClassName } from "@/components/approvals-hub/approval-action-kit";
import { AskExcuse, excusesLeft } from "@/components/telegram-mini-app/ask-excuse";
import { AskLeave, dayCount } from "@/components/telegram-mini-app/ask-leave";
import { messageOf, postJson, readAskedForm, readInitData, tellTelegram, type AskForm } from "@/components/telegram-mini-app/mini-app-client";
import { phxButtonAccentClassName, phxButtonGhostClassName, phxLabelClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import type { AskHome, AskLatestRequest, AskLatestTone } from "@/lib/notifications/telegram-mini-app/ask";
import type { MiniAppItem } from "@/lib/notifications/telegram-mini-app/service";
import { cn } from "@/lib/utils";

type Load<T> = { kind: "loading" } | { kind: "refused"; message: string } | { kind: "ready"; value: T };

const LABEL = "text-xs font-bold uppercase tracking-[0.1em] text-slate-500";

function RequestCard({ initData, item, onDecided }: { initData: string; item: MiniAppItem; onDecided: (id: string, words: string) => void }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decide = async (decision: "approve" | "reject") => {
    setBusy(true);
    setError(null);
    try {
      const result = await postJson("/api/telegram/mini-app/decide", { decision, id: item.id, initData, kind: item.kind, reason });
      if (!result.ok) {
        setError(messageOf(result.data, "This could not be decided here. Decide it in Phoenix."));
        return;
      }
      onDecided(item.id, decision === "approve" ? "Approved" : "Rejected");
    } catch {
      setError("Phoenix did not answer. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={adminPanelClassName}>
      <header className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 ${adminPanelHeaderClassName}`}>
        <h2 className="min-w-0 break-words text-sm font-black text-white">{item.employeeName}</h2>
        <span className="text-xs font-bold uppercase tracking-[0.12em] text-white/80">{item.kind === "leave" ? "Leave" : "Excuse"}</span>
      </header>
      <dl className="grid grid-cols-1 gap-y-2 px-4 py-3 text-sm text-slate-800">
        <div>
          <dt className={LABEL}>Request</dt>
          <dd className="break-words font-semibold">{item.title}</dd>
        </div>
        <div>
          <dt className={LABEL}>When</dt>
          <dd className="break-words">{item.when}</dd>
        </div>
        {item.balance ? (
          <div>
            <dt className={LABEL}>Balance</dt>
            <dd>
              {item.balance.before} days now, {item.balance.after} after this
            </dd>
          </div>
        ) : null}
        {item.note ? (
          <div>
            <dt className={LABEL}>Their note</dt>
            <dd className="whitespace-pre-wrap break-words" dir="auto">
              {item.note}
            </dd>
          </div>
        ) : null}
        <div>
          <dt className={LABEL}>Reference</dt>
          <dd className="break-words">{item.code}</dd>
        </div>
      </dl>
      {item.earlierWaiting ? (
        <p className="mx-4 mb-3 border-l-4 border-amber-500 bg-amber-50 px-3 py-2 text-sm text-amber-900">{item.earlierWaiting}</p>
      ) : null}
      {item.aegisDays ? (
        <p className="mx-4 mb-3 break-words border-l-4 border-amber-500 bg-amber-50 px-3 py-2 text-sm text-amber-900">{item.aegisDays}</p>
      ) : null}
      <div className="border-t border-slate-200 px-4 py-3">
        {rejecting ? (
          <div className="grid gap-3">
            <label className="block">
              <span className={phxLabelClassName}>Reason (the employee reads it)</span>
              <textarea
                className={phxTextareaClassName}
                dir="auto"
                maxLength={500}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                value={reason}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                className={approvalActionClassName("reject", "regular", "flex-1")}
                disabled={busy || !reason.trim()}
                onClick={() => void decide("reject")}
                type="button"
              >
                {busy ? APPROVAL_ACTION_LABEL.working : "Send rejection"}
              </button>
              <button
                className={approvalActionClassName("neutral", "regular", "flex-1")}
                disabled={busy}
                onClick={() => {
                  setRejecting(false);
                  setError(null);
                }}
                type="button"
              >
                {APPROVAL_ACTION_LABEL.cancel}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              className={approvalActionClassName("approve", "regular", "flex-1")}
              disabled={busy || Boolean(item.earlierWaiting)}
              onClick={() => void decide("approve")}
              type="button"
            >
              {busy ? APPROVAL_ACTION_LABEL.working : APPROVAL_ACTION_LABEL.approve}
            </button>
            <button
              className={approvalActionClassName("reject", "regular", "flex-1")}
              disabled={busy}
              onClick={() => setRejecting(true)}
              type="button"
            >
              {APPROVAL_ACTION_LABEL.reject}
            </button>
          </div>
        )}
        {error ? <p className="mt-2 text-sm font-bold text-rose-700">{error}</p> : null}
        {item.openUrl ? (
          <a className="mt-3 inline-block text-sm font-bold text-orange-700 underline" href={item.openUrl} rel="noreferrer" target="_blank">
            Open in Phoenix
          </a>
        ) : null}
      </div>
    </section>
  );
}

const STATUS_LOOK: Record<AskLatestTone, string> = {
  approved: "border-emerald-600 text-emerald-700",
  closed: "border-slate-400 text-slate-600",
  refused: "border-rose-600 text-rose-700",
  returned: "border-amber-500 text-amber-800",
  waiting: "border-orange-500 text-orange-700",
};

function OwnRequests({ home, onAsk }: { home: AskHome; onAsk: (form: AskForm) => void }) {
  const { excuse, leave } = home;
  return (
    <section className={adminPanelClassName}>
      <header className={`px-4 py-2.5 ${adminPanelHeaderClassName}`}>
        <h2 className="text-sm font-black text-white">Your leave</h2>
      </header>
      <div className="grid gap-4 px-4 py-4">
        {leave.ok ? (
          <div>
            <p className={LABEL}>Annual leave you can ask for</p>
            <p className="mt-1 text-3xl font-black text-slate-900">{leave.details.availableDays === 0 ? "0 days" : dayCount(leave.details.availableDays)}</p>
            {leave.details.waitingDays > 0 ? (
              <p className="mt-1 text-sm text-slate-600">{dayCount(leave.details.waitingDays)} more already asked for and waiting.</p>
            ) : null}
            {leave.details.note ? <p className="mt-1 text-sm text-slate-600">{leave.details.note}</p> : null}
          </div>
        ) : (
          <p className="border-l-4 border-rose-500 bg-rose-50 px-3 py-2 text-sm text-rose-900">{leave.message}</p>
        )}
        {excuse ? (
          excuse.ok ? (
            <p className="text-sm text-slate-600">{excusesLeft(excuse.details)}</p>
          ) : (
            <p className="border-l-4 border-rose-500 bg-rose-50 px-3 py-2 text-sm text-rose-900">{excuse.message}</p>
          )
        ) : null}
        <div className="grid gap-2">
          <button className={cn(phxButtonAccentClassName, "h-12 w-full justify-center")} disabled={!leave.ok} onClick={() => onAsk("leave")} type="button">
            Ask for leave
          </button>
          {excuse ? (
            <button className={cn(phxButtonGhostClassName, "h-12 w-full justify-center")} disabled={!excuse.ok} onClick={() => onAsk("excuse")} type="button">
              Ask for an excuse
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function LatestRow({ row }: { row: AskLatestRequest }) {
  return (
    <li className="px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words text-sm font-bold text-slate-900">{row.title}</p>
          <p className="text-sm text-slate-600">{row.when}</p>
          <p className="text-xs text-slate-500">{row.code}</p>
        </div>
        <span className={`max-w-[45%] shrink-0 border-l-4 pl-2 text-xs font-bold ${STATUS_LOOK[row.tone]}`}>{row.status}</span>
      </div>
      {row.openUrl ? (
        <a className="mt-2 inline-block text-sm font-bold text-orange-700 underline" href={row.openUrl} rel="noreferrer" target="_blank">
          Sent back to you. Change it in Phoenix
        </a>
      ) : null}
    </li>
  );
}

function LatestRequests({ latest }: { latest: AskLatestRequest[] | null }) {
  return (
    <section className={adminPanelClassName}>
      <header className={`px-4 py-2.5 ${adminPanelHeaderClassName}`}>
        <h2 className="text-sm font-black text-white">Your last requests</h2>
      </header>
      {latest === null ? (
        <p className="px-4 py-3 text-sm text-rose-800">Your last requests could not be read just now. They are in Phoenix.</p>
      ) : latest.length === 0 ? (
        <p className="px-4 py-3 text-sm text-slate-600">You have not asked for anything yet.</p>
      ) : (
        <ul className="divide-y divide-slate-200">
          {latest.map((row) => (
            <LatestRow key={`${row.kind}-${row.id}`} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function TelegramMiniApp() {
  const [initData, setInitData] = useState("");
  const [home, setHome] = useState<Load<AskHome>>({ kind: "loading" });
  const [waiting, setWaiting] = useState<Load<MiniAppItem[]>>({ kind: "loading" });
  const [decided, setDecided] = useState<Array<{ id: string; words: string; name: string }>>([]);
  const [form, setForm] = useState<AskForm | null>(null);

  const loadHome = useCallback(async (data: string) => {
    try {
      const answer = await postJson("/api/telegram/mini-app/home", { initData: data });
      setHome(
        answer.ok
          ? { kind: "ready", value: answer.data.home as AskHome }
          : { kind: "refused", message: messageOf(answer.data, "Your requests could not be read. Open Phoenix to see them.") },
      );
    } catch {
      setHome({ kind: "refused", message: "Phoenix did not answer. Check the connection, then close this and press Requests again." });
    }
  }, []);

  const loadWaiting = useCallback(async (data: string) => {
    try {
      const answer = await postJson("/api/telegram/mini-app/approvals", { initData: data });
      setWaiting(
        answer.ok
          ? { kind: "ready", value: (answer.data.items as MiniAppItem[]) ?? [] }
          : { kind: "refused", message: messageOf(answer.data, "What is waiting for you could not be read. Open Phoenix to see it.") },
      );
    } catch {
      setWaiting({ kind: "refused", message: "What is waiting for you could not be read. Check the connection, then press Requests again." });
    }
  }, []);

  useEffect(() => {
    const asked = readAskedForm();
    const data = readInitData();
    tellTelegram("web_app_ready");
    tellTelegram("web_app_expand");
    // The read happens after mount because the fragment exists only in the browser; the timer keeps
    // the state updates out of the effect's own body.
    const timer = window.setTimeout(() => {
      if (!data) {
        setHome({ kind: "refused", message: "Open this from the Requests button in your chat with the Phoenix bot." });
        return;
      }
      setInitData(data);
      setForm(asked);
      void loadHome(data);
      void loadWaiting(data);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadHome, loadWaiting]);

  const openForm = (next: AskForm | null) => {
    setForm(next);
    window.scrollTo(0, 0);
  };

  const onSent = () => {
    openForm(null);
    setHome({ kind: "loading" });
    void loadHome(initData);
  };

  const onDecided = (id: string, words: string) => {
    if (waiting.kind !== "ready") return;
    const item = waiting.value.find((candidate) => candidate.id === id);
    setDecided((previous) => [...previous, { id, name: item?.employeeName ?? "", words }]);
    setWaiting({ kind: "ready", value: waiting.value.filter((candidate) => candidate.id !== id) });
  };

  const shell = "mx-auto w-full max-w-xl px-3 py-4 text-slate-900";

  if (home.kind === "loading") {
    return (
      <main className={shell}>
        <h1 className="mb-4 text-lg font-black">{form === "leave" ? "Ask for leave" : form === "excuse" ? "Ask for an excuse" : "Requests"}</h1>
        <p className="text-sm text-slate-600">Reading your leave and requests.</p>
      </main>
    );
  }
  if (home.kind === "refused") {
    return (
      <main className={shell}>
        <h1 className="mb-4 text-lg font-black">Requests</h1>
        <p className="border-l-4 border-rose-500 bg-white px-3 py-2 text-sm text-slate-800">{home.message}</p>
      </main>
    );
  }

  const { excuse, leave } = home.value;
  if (form === "leave" && leave.ok) {
    return (
      <main className={shell}>
        <AskLeave initData={initData} leave={leave.details} onBack={() => openForm(null)} onSent={onSent} />
      </main>
    );
  }
  if (form === "excuse" && excuse?.ok) {
    return (
      <main className={shell}>
        <AskExcuse excuse={excuse.details} initData={initData} onBack={() => openForm(null)} onSent={onSent} />
      </main>
    );
  }

  const items = waiting.kind === "ready" ? waiting.value : [];
  const own = (
    <>
      <OwnRequests home={home.value} onAsk={openForm} />
      <LatestRequests latest={home.value.latest} />
    </>
  );
  const others = (
    <>
      {items.length > 0 ? <h2 className="text-base font-black">Waiting for you ({items.length})</h2> : null}
      {decided.length > 0 ? (
        <ul className="grid gap-1 text-sm">
          {decided.map((entry) => (
            <li className="border-l-4 border-emerald-600 bg-white px-3 py-2" key={entry.id}>
              {entry.words}: {entry.name}
            </li>
          ))}
        </ul>
      ) : null}
      {waiting.kind === "refused" ? <p className="border-l-4 border-rose-500 bg-white px-3 py-2 text-sm text-slate-800">{waiting.message}</p> : null}
      {home.value.decides && waiting.kind === "ready" && items.length === 0 ? (
        <p className="border-l-4 border-slate-400 bg-white px-3 py-2 text-sm text-slate-700">Nothing is waiting for your decision.</p>
      ) : null}
      {items.map((item) => (
        <RequestCard initData={initData} item={item} key={item.id} onDecided={onDecided} />
      ))}
      {items.length > 0 ? <p className="text-sm text-slate-600">Expenses and orders are decided in Phoenix.</p> : null}
    </>
  );
  // Whoever has something to decide opened this for that, and it stays on top while they work through it.
  const decidesFirst = items.length > 0 || decided.length > 0;

  return (
    <main className={shell}>
      <h1 className="text-lg font-black">Requests</h1>
      {home.value.name ? <p className="text-sm text-slate-600">{home.value.name}</p> : null}
      {form === "excuse" && !excuse ? (
        <p className="mt-3 border-l-4 border-slate-400 bg-white px-3 py-2 text-sm text-slate-700">Excuses are not part of your job in Phoenix. You can ask for half a day of leave.</p>
      ) : null}
      <div className="mt-4 grid gap-4">
        {decidesFirst ? others : own}
        {decidesFirst ? own : others}
      </div>
    </main>
  );
}
