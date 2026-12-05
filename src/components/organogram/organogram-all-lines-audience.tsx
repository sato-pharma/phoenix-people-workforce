"use client";

/**
 * "Select & email — all lines": the email picker opened from the LINE PICKER, before any line is
 * chosen (owner, 2026-12-05). Without it the only way to mail every Medical Representative was to
 * open Anti infective, copy, open CNS, copy, open Pedia, copy.
 *
 * Presentation only. It opens the same `OrganogramAudienceDialog` a line's chart opens, with
 * `scope="allLines"` and the rows the page already holds — the report the server scoped to this
 * viewer — so it can only ever narrow what they were shown (organogram-audience.ts, header).
 *
 * The parent leaves it out on a past "View as of" picture, exactly as the chart hides its own
 * button: the dialog reads people's CURRENT work emails, which a past month's seats must not wear.
 */

import { Users } from "lucide-react";
import * as React from "react";

import { OrganogramAudienceDialog } from "@/components/organogram/organogram-audience-dialog";
import { ORGANOGRAM_AUDIENCE_ALL_LINES_LABEL } from "@/lib/reports/organogram-audience";
import type { OrganogramRow } from "@/lib/reports/organogram-view-model";

export function OrganogramAllLinesAudience({ rows }: { rows: OrganogramRow[] }) {
  const [open, setOpen] = React.useState(false);

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap border border-phx-accent bg-phx-accent px-3 text-xs font-bold text-white shadow-sm transition hover:bg-phx-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-phx-accent/40"
          onClick={() => setOpen(true)}
          type="button"
        >
          <Users aria-hidden className="h-3.5 w-3.5" />
          Select &amp; email — all lines
        </button>
        <p className="min-w-0 flex-1 basis-56 break-words text-phx-xs font-medium text-slate-500">
          Copy every Medical Representative, every District Manager or any role across all lines,
          without opening each line.
        </p>
      </div>

      {open ? (
        <OrganogramAudienceDialog
          onClose={() => setOpen(false)}
          rows={rows}
          scope="allLines"
          scopeLabel={ORGANOGRAM_AUDIENCE_ALL_LINES_LABEL}
        />
      ) : null}
    </>
  );
}
