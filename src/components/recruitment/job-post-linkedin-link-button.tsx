"use client";

import { Check, ClipboardCopy } from "lucide-react";
import { useState } from "react";

import { phxButtonGhostClassName } from "@/components/ui/form-tokens";

/**
 * Copies the address a LinkedIn job post sends its applicants to. LinkedIn's own Easy Apply keeps the CV
 * inside LinkedIn, so the post is set to an external website and this link goes there. A browser that
 * refuses the clipboard shows the address instead, ready to select.
 */
export function JobPostLinkedInLinkButton({ url }: { url: string }) {
  const [state, setState] = useState<"idle" | "copied" | "shown">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("shown");
    }
  }

  return (
    <span className="flex min-w-0 flex-wrap items-center justify-end gap-2">
      {state === "shown" ? <span className="min-w-0 select-all break-all text-xs text-slate-700">{url}</span> : null}
      <button className={phxButtonGhostClassName} onClick={copy} title={url} type="button">
        {state === "copied" ? <Check aria-hidden className="h-4 w-4" /> : <ClipboardCopy aria-hidden className="h-4 w-4" />}
        <span aria-live="polite">{state === "copied" ? "LinkedIn link copied" : "Copy LinkedIn apply link"}</span>
      </button>
    </span>
  );
}
