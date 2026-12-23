"use client";

/**
 * Phoenix Support — the portal page behind the menu row (owner, 9 Dec 2026: "Phoenix Support in the
 * menu", so anybody can reach it for any question, not only on the validation screen).
 *
 * One button opens Phoenix Support in Telegram already knowing who the person is: it asks Phoenix for
 * their own one-time link (`/api/support-bot/help-link`, the same address as the rep's Get help) with NO
 * screen context, so the bot greets them by name and shows its menu. The tab is opened inside the press,
 * because a phone blocks one opened after a network wait as a pop-up.
 *
 * It says the one thing four reps missed on 6–8 Dec: Telegram shows START first, and nothing reaches
 * Phoenix Support until it is pressed.
 */

import { useState } from "react";
import { LifeBuoy, MessageCircle, Send, ShieldCheck } from "lucide-react";

import { adminSoftDepthClassName } from "@/components/admin/admin-design-tokens";
import { PortalSection } from "@/components/employee-portal/portal-primitives";
import { readFailureMessage } from "@/lib/http/connection-words";
import { SUPPORT_NO_TELEGRAM, SUPPORT_PRESS_START, SUPPORT_WRITE_DIRECTLY } from "@/lib/support-bot/help-words";

const NOT_AVAILABLE = "Phoenix Support is not available just now. Please try again in a moment.";
const OFFLINE = "No connection. Check the phone's internet and try again.";

/** Asks Phoenix for the person's own one-time link. Throws a sentence written for the person. */
async function askForSupportLink(): Promise<string> {
  let response: Response;
  try {
    response = await fetch("/api/support-bot/help-link", {
      body: JSON.stringify({}),
      cache: "no-store",
      headers: { "content-type": "application/json" },
      method: "POST",
    });
  } catch {
    throw new Error(OFFLINE);
  }
  const body = (await response.json().catch(() => null)) as { message?: unknown; success?: unknown; url?: unknown } | null;
  // Only ever a Telegram address: the one link this page opens is the one the server handed it.
  if (response.ok && body?.success === true && typeof body.url === "string" && body.url.startsWith("https://t.me/")) return body.url;
  throw new Error(typeof body?.message === "string" && body.message.trim() ? body.message.trim() : NOT_AVAILABLE);
}

const STEPS = [
  { body: "Press Open Phoenix Support below. Telegram opens.", icon: LifeBuoy },
  { body: SUPPORT_PRESS_START, icon: Send },
  { body: "Write your question, send a voice note or a screenshot, in Arabic or English.", icon: MessageCircle },
] as const;

export function PhoenixSupportPortalPage({ refusal }: { refusal: string | null }) {
  const [busy, setBusy] = useState(false);
  const [opened, setOpened] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function open() {
    const tab = window.open("", "_blank");
    setBusy(true);
    setProblem(null);
    setOpened(false);
    setLink(null);
    try {
      const url = await askForSupportLink();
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
    <div className="min-w-0 space-y-5">
      <PortalSection
        description="Stuck on anything in Phoenix: signing in, leave, expenses, validating a customer, your customer list? Ask Phoenix Support on Telegram at any time. Anything it cannot solve goes straight to Omar Gawish, HR Manager."
        eyebrow="Telegram"
        title="Ask Phoenix Support"
      >
        <div className="min-w-0 space-y-5 px-4 py-4 sm:px-5 sm:py-5">
          <ol className="grid min-w-0 gap-3 md:grid-cols-3">
            {STEPS.map((step, index) => {
              const Icon = step.icon;
              return (
                <li className={`flex min-w-0 items-start gap-3 rounded-none border border-slate-200 bg-slate-50/60 px-3 py-3 ${adminSoftDepthClassName}`} key={step.body}>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-none bg-slate-900 text-sm font-black text-white">{index + 1}</span>
                  <span className="min-w-0 break-words text-sm font-semibold leading-6 text-slate-800">
                    <Icon aria-hidden className="mr-1.5 inline h-4 w-4 align-[-2px] text-orange-600" />
                    {step.body}
                  </span>
                </li>
              );
            })}
          </ol>

          {refusal ? (
            <p className="break-words rounded-none border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold leading-6 text-amber-900" role="status">
              {refusal}
            </p>
          ) : (
            <div className="min-w-0 space-y-2">
              <button
                className="inline-flex min-h-11 w-full max-w-full items-center justify-center gap-2 rounded-none border border-slate-900 bg-slate-900 px-5 py-2 text-center text-sm font-black text-white hover:bg-slate-800 disabled:cursor-wait disabled:opacity-70 sm:w-auto"
                disabled={busy}
                onClick={() => void open()}
                type="button"
              >
                <LifeBuoy aria-hidden className="h-4 w-4 shrink-0" />
                {busy ? "Opening Phoenix Support" : "Open Phoenix Support"}
              </button>
              {link ? (
                <p className="min-w-0">
                  <a
                    className="inline-flex min-h-10 max-w-full items-center justify-center rounded-none border border-slate-900 bg-white px-4 py-2 text-center text-sm font-black text-slate-900 hover:bg-slate-50"
                    href={link}
                    onClick={() => {
                      // The link works once: after the press it is gone, and the button makes a fresh one.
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
                <p className="break-words text-sm font-semibold leading-6 text-emerald-800" role="status">
                  Phoenix Support opened in Telegram. {SUPPORT_PRESS_START}
                </p>
              ) : null}
              {problem ? (
                <p className="break-words rounded-none border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold leading-6 text-red-800" role="alert">
                  {problem}
                </p>
              ) : null}
            </div>
          )}

          <div className="min-w-0 space-y-2 border-t border-slate-100 pt-4">
            <p className="break-words text-sm font-medium leading-6 text-slate-600">{SUPPORT_NO_TELEGRAM}</p>
            <p className="break-words text-sm font-medium leading-6 text-slate-600">{SUPPORT_WRITE_DIRECTLY}</p>
            <p className="flex min-w-0 items-start gap-2 break-words text-sm font-medium leading-6 text-slate-600">
              <ShieldCheck aria-hidden className="mt-1 h-4 w-4 shrink-0 text-emerald-700" />
              <span className="min-w-0">Phoenix Support never asks for your password.</span>
            </p>
          </div>
        </div>
      </PortalSection>
    </div>
  );
}
