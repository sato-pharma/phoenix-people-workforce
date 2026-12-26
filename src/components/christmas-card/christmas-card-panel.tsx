"use client";

import { FileText, Image as ImageIcon, Loader2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { phxButtonAccentClassName, phxButtonGhostClassName } from "@/components/ui/form-tokens";
import { useDialogA11y } from "@/components/ui/use-dialog-a11y";
import { christmasCardSavedCookie } from "@/lib/christmas-card/door";
import { readFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";
import { cn } from "@/lib/utils";

type Format = "jpg" | "pdf";
type Made = { photo: string | null; url: string };

const NOT_MADE = "Your card could not be made.";

/** The person's own card, as a file in the browser. What the server refuses, it refuses in words. */
async function makeCard(format: Format, signal?: AbortSignal): Promise<Made> {
  const response = await fetch(`/api/christmas-card?format=${format}`, { cache: "no-store", signal });
  if (!response.ok) {
    const reply = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(replyMessage(reply, NOT_MADE));
  }
  return { photo: response.headers.get("X-Card-Photo"), url: URL.createObjectURL(await response.blob()) };
}

function save(url: string, format: Format) {
  const link = document.createElement("a");
  link.href = url;
  link.download = `christmas-card-2027.${format}`;
  document.body.append(link);
  link.click();
  link.remove();
  document.cookie = christmasCardSavedCookie(window.location.protocol === "https:");
}

export function ChristmasCardPanel({ onClose }: { onClose: () => void }) {
  const [card, setCard] = useState<Made | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const dialog = useDialogA11y<HTMLDivElement>({ onClose, open: true });

  useEffect(() => {
    const stop = new AbortController();
    let url: string | null = null;
    makeCard("jpg", stop.signal).then(
      (made) => {
        url = made.url;
        if (stop.signal.aborted) URL.revokeObjectURL(made.url);
        else setCard(made);
      },
      (cause) => {
        if (!stop.signal.aborted) setProblem(readFailureMessage(cause, NOT_MADE));
      },
    );
    return () => {
      stop.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt]);

  const savePdf = useCallback(async () => {
    setPrinting(true);
    setProblem(null);
    try {
      const { url } = await makeCard("pdf");
      save(url, "pdf");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (cause) {
      setProblem(readFailureMessage(cause, NOT_MADE));
    } finally {
      setPrinting(false);
    }
  }, []);

  return createPortal(
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/70 p-3 sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        aria-labelledby="christmas-card-title"
        aria-modal="true"
        className="flex max-h-full w-full max-w-[400px] flex-col overflow-y-auto border border-slate-200 bg-white shadow-xl md:max-w-[728px] md:flex-row"
        ref={dialog}
        role="dialog"
      >
        {/* The picture gives way to the buttons: on a short phone both are on the screen together. */}
        <div className="flex shrink-0 items-center justify-center bg-[#081812] md:w-[440px]">
          <div className="relative aspect-[2/3] h-[min(calc(100dvh-272px),600px)] md:h-[min(calc(100dvh-48px),660px)]">
            {card ? (
              // eslint-disable-next-line @next/next/no-img-element -- a file made in this browser, not one Next can fetch
              <img alt="Your Christmas card" className="h-full w-full object-contain" src={card.url} />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center text-sm font-semibold text-[#f5ecd8]">
                {problem ? null : (
                  <>
                    <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />
                    <span role="status">Making your card</span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col p-4 md:p-6">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-bold leading-snug text-slate-950 md:text-xl" id="christmas-card-title">
              Your Christmas card
            </h2>
            <button aria-label="Close" className="-mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center text-slate-500 transition hover:bg-slate-100 hover:text-slate-900" onClick={onClose} type="button">
              <X className="h-5 w-5" />
            </button>
          </div>
          {!card && problem ? null : (
            <p className="mt-1 text-sm leading-relaxed text-slate-600 md:mt-2">
              {card?.photo === "none"
                ? "Phoenix has no photo of you yet, so the phoenix stands in for you. Add yours in My Profile and open the card again."
                : "Save it and send it, or print it as a photograph, 10 by 15 cm."}
            </p>
          )}
          {problem ? (
            <p className="mt-3 text-sm font-semibold text-rose-700" role="alert">
              {problem}
            </p>
          ) : null}
          <div className="mt-4 grid grid-cols-2 gap-2 md:mt-auto md:grid-cols-1">
            {!card && problem ? (
              <button
                className={cn(phxButtonAccentClassName, "col-span-full min-h-11 justify-center")}
                onClick={() => {
                  setProblem(null);
                  setAttempt((count) => count + 1);
                }}
                type="button"
              >
                Try again
              </button>
            ) : (
              <>
                <button className={cn(phxButtonAccentClassName, "min-h-11 justify-center")} disabled={!card} onClick={() => card && save(card.url, "jpg")} type="button">
                  <ImageIcon className="h-4 w-4 shrink-0" />
                  Save as JPG
                </button>
                <button className={cn(phxButtonGhostClassName, "min-h-11 justify-center")} disabled={!card || printing} onClick={() => void savePdf()} type="button">
                  {printing ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" /> : <FileText className="h-4 w-4 shrink-0" />}
                  Save as PDF
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
