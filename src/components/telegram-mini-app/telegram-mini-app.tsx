"use client";

/**
 * The Approvals screen inside Telegram (src/lib/notifications/telegram-mini-app/service.ts holds the
 * rules). Telegram opens /telegram-app with its signed initData in the address's #fragment
 * (`tgWebAppData`); the fragment never reaches a server log, and it is taken out of the address once
 * read. Every call sends it back in the body: there is no Phoenix session here.
 *
 * No Telegram script is loaded — the page reads the fragment itself and tells Telegram it is ready
 * through the two documented bridges (the phone apps' TelegramWebviewProxy, the web client's
 * postMessage), so the site policy gains no third-party script for it.
 */
import { useCallback, useEffect, useState } from "react";

import { adminPanelClassName, adminPanelHeaderClassName } from "@/components/admin/admin-design-tokens";
import { APPROVAL_ACTION_LABEL, approvalActionClassName } from "@/components/approvals-hub/approval-action-kit";
import { phxLabelClassName, phxTextareaClassName } from "@/components/ui/form-tokens";
import type { MiniAppItem } from "@/lib/notifications/telegram-mini-app/service";

const STORAGE_KEY = "phx-telegram-mini-app-init";
const TELEGRAM_WEB_ORIGIN = "https://web.telegram.org";

type TelegramWindow = Window & {
  Telegram?: { WebApp?: { initData?: string } };
  TelegramWebviewProxy?: { postEvent?: (event: string, data: string) => void };
};

function readInitData(): string {
  const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("tgWebAppData") ?? "";
  if (fromHash) {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, fromHash);
    } catch {
      // A webview without storage still works until it is reloaded.
    }
    window.history.replaceState(null, "", window.location.pathname);
    return fromHash;
  }
  const fromSdk = (window as TelegramWindow).Telegram?.WebApp?.initData ?? "";
  if (fromSdk) return fromSdk;
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function tellTelegram(event: "web_app_ready" | "web_app_expand") {
  const win = window as TelegramWindow;
  try {
    win.TelegramWebviewProxy?.postEvent?.(event, "");
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(JSON.stringify({ eventData: {}, eventType: event }), TELEGRAM_WEB_ORIGIN);
    }
  } catch {
    // Outside Telegram there is nobody to tell.
  }
}

type LoadState =
  | { kind: "loading" }
  | { kind: "refused"; message: string }
  | { kind: "ready"; items: MiniAppItem[] };

async function postJson(path: string, body: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const response = await fetch(path, {
    body: JSON.stringify(body),
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  const data = ((await response.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  return { data, ok: response.ok && data.ok === true, status: response.status };
}

function messageOf(data: Record<string, unknown>, fallback: string): string {
  return typeof data.message === "string" && data.message.trim() ? data.message : fallback;
}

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

export function TelegramMiniApp() {
  const [initData, setInitData] = useState("");
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [decided, setDecided] = useState<Array<{ id: string; words: string; name: string }>>([]);

  const load = useCallback(async (data: string) => {
    if (!data) {
      setState({ kind: "refused", message: "Open this from the Approvals button in your chat with the Phoenix bot." });
      return;
    }
    try {
      const result = await postJson("/api/telegram/mini-app/approvals", { initData: data });
      if (!result.ok) {
        setState({ kind: "refused", message: messageOf(result.data, "Your requests could not be read. Open Phoenix to see them.") });
        return;
      }
      setState({ items: (result.data.items as MiniAppItem[]) ?? [], kind: "ready" });
    } catch {
      setState({ kind: "refused", message: "Phoenix did not answer. Check the connection, then close and reopen Approvals." });
    }
  }, []);

  useEffect(() => {
    const data = readInitData();
    tellTelegram("web_app_ready");
    tellTelegram("web_app_expand");
    // The read happens after mount because the fragment exists only in the browser; the timer keeps
    // the state updates out of the effect's own body.
    const timer = window.setTimeout(() => {
      setInitData(data);
      void load(data);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const onDecided = (id: string, words: string) => {
    if (state.kind !== "ready") return;
    const item = state.items.find((candidate) => candidate.id === id);
    setDecided((previous) => [...previous, { id, name: item?.employeeName ?? "", words }]);
    setState({ items: state.items.filter((candidate) => candidate.id !== id), kind: "ready" });
  };

  return (
    <main className="mx-auto w-full max-w-xl px-3 py-4 text-slate-900">
      <h1 className="text-lg font-black">Approvals</h1>
      <p className="mb-4 text-sm text-slate-600">Leave and excuse requests waiting for you. Expenses and orders stay in Phoenix.</p>
      {decided.length > 0 ? (
        <ul className="mb-4 grid gap-1 text-sm">
          {decided.map((entry) => (
            <li className="border-l-4 border-emerald-600 bg-white px-3 py-2" key={entry.id}>
              {entry.words}: {entry.name}
            </li>
          ))}
        </ul>
      ) : null}
      {state.kind === "loading" ? <p className="text-sm text-slate-600">Reading your requests.</p> : null}
      {state.kind === "refused" ? <p className="border-l-4 border-rose-500 bg-white px-3 py-2 text-sm text-slate-800">{state.message}</p> : null}
      {state.kind === "ready" && state.items.length === 0 ? (
        <p className="border-l-4 border-slate-400 bg-white px-3 py-2 text-sm text-slate-700">Nothing is waiting for you.</p>
      ) : null}
      {state.kind === "ready" ? (
        <div className="grid gap-4">
          {state.items.map((item) => (
            <RequestCard initData={initData} item={item} key={item.id} onDecided={onDecided} />
          ))}
        </div>
      ) : null}
    </main>
  );
}
