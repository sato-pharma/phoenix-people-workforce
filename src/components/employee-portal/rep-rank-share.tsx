"use client";

import { useCallback, useRef, useState } from "react";
import { FileText, Image as ImageIcon, Loader2, Share } from "lucide-react";

import { adminSoftDepthClassName } from "@/components/admin/admin-design-tokens";
import { useDismissOnOutsideInteraction } from "@/hooks/use-dismiss-on-outside-interaction";

import {
  SHARE_TARGETS,
  performanceShareCaption,
  shareComposerUrl,
  shareFallbackHint,
  type ShareTargetId,
} from "@/lib/share/social-share";
import type { RepRankStanding } from "@/lib/employee-portal/rep-rank";
import { ordinal } from "@/lib/employee-portal/rep-rank-view";
import { readFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";

/**
 * The one small control beside his rank: save the performance card, or take it to a share.
 *
 * 🔒 NEVER BIGGER THAN THE RANK (owner, 2026-10-03: "the share strip is taking more space than the rank,
 * what is the primary and what is the extra?"). It is a bare glyph on the period's own line; the six
 * choices open under it and close on a press outside.
 *
 * NOTHING POSTS ON ITS OWN. The share buttons open the OS share sheet with the picture (the only
 * route to WhatsApp Status, and the real mechanism on the reps' tablets) or that platform's own
 * composer with the picture saved to attach. Every share is his own tap about his own card.
 */

const SHARE_BUTTON = `inline-flex h-9 items-center justify-center gap-1.5 border border-slate-200 bg-white text-phx-sm font-semibold text-slate-700 transition hover:border-orange-400 hover:text-orange-600 disabled:opacity-50 ${adminSoftDepthClassName}`;

type ShareFile = { blob: Blob; filename: string };

function WhatsAppGlyph({ className }: { className?: string }) {
  return (
    <svg aria-hidden className={className} fill="currentColor" focusable="false" viewBox="0 0 24 24">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
    </svg>
  );
}

function LinkedInGlyph({ className }: { className?: string }) {
  return (
    <svg aria-hidden className={className} fill="currentColor" focusable="false" viewBox="0 0 24 24">
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
    </svg>
  );
}

function FacebookGlyph({ className }: { className?: string }) {
  return (
    <svg aria-hidden className={className} fill="currentColor" focusable="false" viewBox="0 0 24 24">
      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
    </svg>
  );
}

function Glyph({ id, className }: { id: ShareTargetId; className?: string }) {
  if (id === "linkedin") return <LinkedInGlyph className={className} />;
  if (id === "facebook") return <FacebookGlyph className={className} />;
  return <WhatsAppGlyph className={className} />;
}

/** Synchronously, inside the click: a composer opened after an await is blocked as a popup. */
function supportsFileShare(): boolean {
  try {
    const nav = navigator as Navigator & { canShare?: (data?: ShareData) => boolean };
    const probe = [new File([new Uint8Array()], "x.png", { type: "image/png" })];
    return typeof nav.share === "function" && typeof nav.canShare === "function" && nav.canShare({ files: probe });
  } catch {
    return false;
  }
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function RepRankShare({ standing }: { standing: RepRankStanding }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useDismissOnOutsideInteraction(box, open, setOpen);

  const render = useCallback(async (format: "png" | "pdf"): Promise<Blob> => {
    const response = await fetch("/api/employee-portals/performance-card", {
      body: JSON.stringify({ format }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    if (!response.ok) {
      // The route answers its refusals in plain words — show HIS sentence, never a status code.
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(replyMessage(body, "Your card could not be rendered."));
    }
    return response.blob();
  }, []);

  const save = useCallback(
    async (format: "png" | "pdf") => {
      setBusy(format);
      setNote(null);
      try {
        saveBlob(await render(format), `sato-performance-card.${format}`);
      } catch (cause) {
        setNote(readFailureMessage(cause, "Your card could not be rendered."));
      } finally {
        setBusy(null);
      }
    },
    [render],
  );

  const share = useCallback(
    async (target: ShareTargetId) => {
      setBusy(target);
      setNote(null);
      // Opened synchronously so it keeps user activation; navigated or closed once we know more.
      const popup = supportsFileShare() ? null : window.open("", "_blank");
      try {
        const blob = await render("png");
        const file: ShareFile = { blob, filename: "sato-performance-card.png" };
        const caption = performanceShareCaption(standing.windowLabel, rankClauseOf(standing));

        if (supportsFileShare()) {
          const payload = new File([file.blob], file.filename, { type: "image/png" });
          await (navigator as Navigator & { share: (d: ShareData) => Promise<void> }).share({
            files: [payload],
            text: caption,
          });
          if (popup) popup.close();
          return;
        }

        // No file sharing here: save the picture, mint the public link so the platform can preview
        // the card, and open that platform's composer for him to attach it.
        saveBlob(file.blob, file.filename);
        let pageUrl: string | null = null;
        try {
          const minted = await fetch("/api/employee-portals/performance-card", { method: "GET" });
          if (minted.ok) pageUrl = ((await minted.json()) as { shareUrl?: string }).shareUrl ?? null;
        } catch {
          pageUrl = null;
        }
        const composer = shareComposerUrl(target, caption, pageUrl ?? undefined);
        if (composer) {
          if (popup && !popup.closed) popup.location.href = composer;
          else window.open(composer, "_blank", "noopener,noreferrer");
        } else if (popup) {
          popup.close();
        }
        setNote(shareFallbackHint(target));
      } catch (cause) {
        if (popup && !popup.closed) popup.close();
        // A share the person cancelled from the OS sheet is not an error worth shouting about.
        const message = readFailureMessage(cause, "");
        if (!/abort/i.test(message)) setNote(message || "The picture could not be shared.");
      } finally {
        setBusy(null);
      }
    },
    [render, standing],
  );

  return (
    <span className="inline-flex" ref={box}>
      <button
        aria-expanded={open}
        aria-label={open ? "Close save and share" : "Save or share this as a card"}
        // The glyph is 13px beside 12px words; the press area is a full 32px, drawn outside the line.
        className="relative inline-flex h-[13px] w-[13px] items-center justify-center text-slate-500 transition after:absolute after:-inset-2.5 after:content-[''] hover:text-orange-600"
        onClick={() => {
          setOpen((value) => !value);
          setNote(null);
        }}
        title={open ? "Close save and share" : "Save or share this as a card"}
        type="button"
      >
        <Share aria-hidden className="h-[13px] w-[13px]" strokeWidth={2} />
      </button>
      {open ? (
        <span
          className={`absolute left-2 top-full z-30 mt-1 block w-[236px] @[78rem]:left-auto @[78rem]:right-2 border border-slate-200 bg-white p-3 text-left ${adminSoftDepthClassName}`}
        >
          <span className="block text-phx-sm font-semibold leading-none text-slate-500">Save the card</span>
          <span className="mt-2 grid grid-cols-2 gap-2">
            {(["png", "pdf"] as const).map((format) => (
              <button
                className={SHARE_BUTTON}
                disabled={busy !== null}
                key={format}
                onClick={() => void save(format)}
                type="button"
              >
                {busy === format ? (
                  <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
                ) : format === "png" ? (
                  <ImageIcon aria-hidden className="h-3.5 w-3.5" />
                ) : (
                  <FileText aria-hidden className="h-3.5 w-3.5" />
                )}
                {format === "png" ? "Picture" : "PDF"}
              </button>
            ))}
          </span>
          <span className="mt-3 block text-phx-sm font-semibold leading-none text-slate-500">Share it</span>
          <span className="mt-2 grid grid-cols-4 gap-2">
            {SHARE_TARGETS.map((target) => (
              <button
                aria-label={`Share to ${target.label}`}
                className={SHARE_BUTTON}
                disabled={busy !== null}
                key={target.id}
                onClick={() => void share(target.id)}
                title={`Share to ${target.label}`}
                type="button"
              >
                {busy === target.id ? (
                  <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
                ) : target.id === "whatsapp-status" ? (
                  // WhatsApp and WhatsApp Status share one glyph, so a square frame round the mark says
                  // "story", or the two buttons read as the same one twice.
                  <span className="flex h-[18px] w-[18px] items-center justify-center border border-current">
                    <Glyph className="h-2.5 w-2.5" id={target.id} />
                  </span>
                ) : (
                  <Glyph className="h-3.5 w-3.5" id={target.id} />
                )}
              </button>
            ))}
          </span>
          {note ? (
            <span className="mt-3 block text-phx-sm font-semibold leading-snug text-[#b45309]" role="status">
              {note}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

/** The clause the shared caption carries — company first, his line when that is all he holds. */
function rankClauseOf(standing: RepRankStanding): string | null {
  if (standing.company) return `Ranked ${ordinal(standing.company.rank)} of ${standing.company.outOf} medical reps`;
  if (standing.line) {
    return `Ranked ${ordinal(standing.line.rank)} of ${standing.line.outOf} in ${standing.line.lineName}`;
  }
  return null;
}
