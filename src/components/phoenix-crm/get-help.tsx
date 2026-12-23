"use client";

/**
 * Phoenix CRM — "Get help": one optional button that opens the Phoenix Support bot in Telegram, already
 * knowing which customer and which step the person is on (owner, 5 Dec 2026: "most of the issues you will
 * meet in the validation… I want you to help the people step by step in the validation").
 *
 * 🔒 IT IS A WAY OUT, NEVER A STEP. Nothing waits on it, nothing is saved by it, and the form behind it is
 * left exactly as it was: Telegram opens in a tab of its own, so a photo already taken is still there when
 * the person comes back (golden rule #1: the rep's app is easy, and adding a step needs the owner's word).
 *
 * 🔒 IT SENDS ONLY WHAT THIS SCREEN ALREADY SHOWED THE PERSON — the customer's name, AM or PM, the step,
 * and the fixed reason on a "validate again" note. The server keeps only that shape
 * (`parseSupportHelpContext`), and the bot reads no customer data of its own.
 *
 * WHO SEES IT is the server's answer, never this file's: the page asks `supportHelpButtonFor` (the bot is
 * set up, the person is signed in as themself, and the owner's dial reaches them) and hands the answer
 * down through `CrmSupportHelpProvider`. The default is NOT shown, so a screen drawn anywhere else — the
 * admin shell, a test account — never grows the button by accident.
 */

import { createContext, useContext, useState, type ReactNode } from "react";
import { LifeBuoy } from "lucide-react";

import { CrmButton, CrmNote } from "@/components/phoenix-crm/ui";
import { readFailureMessage } from "@/lib/http/connection-words";
import { SUPPORT_NO_TELEGRAM, SUPPORT_PRESS_START } from "@/lib/support-bot/help-words";

const CrmSupportHelpContext = createContext(false);

export function CrmSupportHelpProvider({ available, children }: { available: boolean; children: ReactNode }) {
  return <CrmSupportHelpContext.Provider value={available}>{children}</CrmSupportHelpContext.Provider>;
}

export function useCrmSupportHelp(): boolean {
  return useContext(CrmSupportHelpContext);
}

/** What the screen tells the bot. Every field is optional but the topic; the server checks each one's shape. */
export type CrmGetHelpContext = {
  customerId?: string | null;
  customerName?: string | null;
  listType?: string | null;
  reason?: string | null;
  /** The step's own label on the rail — "Signboard". */
  step?: string | null;
  topic: "validation";
};

const NOT_AVAILABLE = "Phoenix Support is not available just now. Please try again in a moment.";
const OFFLINE = "No connection. Check the phone's internet and try again.";

/** Asks Phoenix for the person's own one-time link. Throws a sentence written for the person. */
async function askForHelpLink(context: CrmGetHelpContext): Promise<string> {
  let response: Response;
  try {
    response = await fetch("/api/support-bot/help-link", {
      body: JSON.stringify(context),
      cache: "no-store",
      headers: { "content-type": "application/json" },
      method: "POST",
    });
  } catch {
    throw new Error(OFFLINE);
  }
  const body = (await response.json().catch(() => null)) as { message?: unknown; success?: unknown; url?: unknown } | null;
  // Only ever a Telegram address: this is the one place the screen opens a link the server handed it.
  if (response.ok && body?.success === true && typeof body.url === "string" && body.url.startsWith("https://t.me/")) return body.url;
  throw new Error(typeof body?.message === "string" && body.message.trim() ? body.message.trim() : NOT_AVAILABLE);
}

export function CrmGetHelp({
  className,
  context,
  lead,
}: {
  className?: string;
  context: CrmGetHelpContext;
  /** The line beside the button — what it is for, on this screen. */
  lead: string;
}) {
  const available = useCrmSupportHelp();
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  if (!available) return null;

  async function open() {
    // The tab is opened inside the press itself: a phone treats one opened after the answer arrives as a
    // pop-up and blocks it. It stays blank for the moment the link takes, then goes to Telegram.
    const tab = window.open("", "_blank");
    setBusy(true);
    setProblem(null);
    setOpened(false);
    setLink(null);
    try {
      const url = await askForHelpLink(context);
      if (tab && !tab.closed) {
        tab.opener = null;
        tab.location.replace(url);
        setOpened(true);
      } else {
        // No tab could be opened (an installed app, a strict browser): the person opens the link by hand.
        setLink(url);
      }
    } catch (caught) {
      tab?.close();
      setProblem(readFailureMessage(caught, NOT_AVAILABLE));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={className}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 basis-56 break-words text-xs font-semibold leading-5 text-slate-500">{lead}</p>
        <CrmButton busy={busy} onClick={() => void open()} size="sm">
          {busy ? null : <LifeBuoy aria-hidden className="h-4 w-4 shrink-0" />}
          Get help
        </CrmButton>
      </div>
      {link ? (
        <p className="mt-2 min-w-0">
          <a
            className="inline-flex min-h-10 max-w-full items-center justify-center rounded-none border border-slate-900 bg-slate-900 px-4 py-2 text-center text-sm font-black text-white hover:bg-slate-800"
            href={link}
            onClick={() => {
              // The link works once: after the press it is gone, and Get help makes a fresh one. A tick
              // later, so the browser follows the link before the link leaves the page.
              window.setTimeout(() => {
                setLink(null);
                setOpened(true);
              }, 0);
            }}
            rel="noreferrer"
            target="_blank"
          >
            Open Phoenix Support in Telegram
          </a>
        </p>
      ) : null}
      {opened ? (
        <p className="mt-2 break-words text-xs font-semibold leading-5 text-emerald-800" role="status">
          Phoenix Support opened in Telegram. Everything you entered here is still here when you come back.
        </p>
      ) : null}
      {link || opened ? (
        // Telegram shows START before anything reaches the bot (owner, 9 Dec 2026: "Add the START line").
        <>
          <p className="mt-2 break-words text-xs font-black leading-5 text-slate-900">{SUPPORT_PRESS_START}</p>
          <p className="mt-1 break-words text-xs font-semibold leading-5 text-slate-500">{SUPPORT_NO_TELEGRAM}</p>
        </>
      ) : null}
      {problem ? (
        <CrmNote className="mt-2" tone="bad">
          {problem}
        </CrmNote>
      ) : null}
    </div>
  );
}
