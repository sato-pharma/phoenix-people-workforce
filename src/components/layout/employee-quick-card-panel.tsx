"use client";

import { ArrowRight, Mail, Phone, Search, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { DeskPanelFrame, deskPanelTone } from "@/components/layout/desk-panel-frame";
import type { DeskToolPanelProps } from "@/components/layout/desk-tool";
import { BreakableCode } from "@/components/ui/breakable-code";
import { phxFieldClassName } from "@/components/ui/form-tokens";
import type { EmployeeQuickCard } from "@/lib/employees/quick-card";
import { cn } from "@/lib/utils";

/**
 * The admin topbar's EMPLOYEE QUICK CARD panel (owner, 9 Dec 2026): part of a name or an HR ID in,
 * up to eight people out, each with an Employee 360 link when the seat can open that person's.
 *
 * It asks `GET /api/employees/quick-card`, never the full `/api/employees` directory — that one
 * carries pay, the bank account and the national ID, and this is a glance from every admin page.
 * The work email and the mobile are links (mailto:, tel:) built on the server: a click opens the
 * mail app, a tap on a phone dials.
 * What a card may hold is decided on the server, in src/lib/employees/quick-card.ts.
 */

const SEARCH_DELAY_MS = 250;
const MIN_QUERY = 2;

type SearchState =
  | { query: string; status: "done"; results: EmployeeQuickCard[] }
  | { message: string; query: string; status: "failed" };

export function EmployeeQuickCardPanel({ isAdminMode, onClose, onTogglePin, pinned }: DeskToolPanelProps) {
  const tone = deskPanelTone(isAdminMode);
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<SearchState | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // The box is ready to type into the moment the card opens.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const trimmed = query.trim();

  useEffect(() => {
    if (trimmed.length < MIN_QUERY) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/employees/quick-card?q=${encodeURIComponent(trimmed)}`, { credentials: "same-origin", signal: controller.signal })
        .then(async (response) => {
          const body = (await response.json().catch(() => null)) as { message?: string; results?: EmployeeQuickCard[] } | null;
          if (!response.ok || !body || !Array.isArray(body.results)) {
            setAnswer({
              message: response.status === 403 ? "Your seat cannot look people up." : body?.message || "The employee list could not be read. Try again.",
              query: trimmed,
              status: "failed",
            });
            return;
          }
          setAnswer({ query: trimmed, results: body.results, status: "done" });
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setAnswer({ message: "The employee list could not be reached. Check the connection and try again.", query: trimmed, status: "failed" });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed]);

  const current = answer && answer.query === trimmed ? answer : null;
  const searching = trimmed.length >= MIN_QUERY && !current;

  return (
    <DeskPanelFrame
      isAdminMode={isAdminMode}
      label="Employee card"
      onClose={onClose}
      onTogglePin={onTogglePin}
      pinned={pinned}
      slot={3}
      tool="employee-card"
    >
      <div className="p-2">
        <label className="relative block">
          <span className="sr-only">Name or HR ID</span>
          <Search className={cn("pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2", tone.muted)} />
          <input
            autoComplete="off"
            className={cn(phxFieldClassName, tone.field, "pl-7")}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Name or HR ID"
            ref={inputRef}
            type="search"
            value={query}
          />
        </label>

        <div aria-live="polite" className="mt-2">
          {trimmed.length < MIN_QUERY ? (
            <p className={cn("text-[11px] leading-snug", tone.muted)}>Type at least two letters of a name, or an HR ID.</p>
          ) : searching ? (
            <p className={cn("text-[11px] leading-snug", tone.muted)}>Looking…</p>
          ) : current?.status === "failed" ? (
            <p className={cn("border-l-2 pl-2 text-[11px] leading-snug", isAdminMode ? "border-[#F8B56B] text-[#D4DDE8]" : "border-phx-accent text-phx-ink-soft")}>
              {current.message}
            </p>
          ) : current && current.results.length === 0 ? (
            <p className={cn("text-[11px] leading-snug", tone.muted)}>Nobody you can see matches “{trimmed}”.</p>
          ) : current ? (
            <ul className="space-y-1.5">
              {current.results.map((card) => (
                <li className={cn("border p-2", tone.border)} key={card.hrId}>
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <p className={cn("text-[13px] font-black leading-tight", tone.title)}>{card.displayName}</p>
                      {card.jobTitle ? <p className={cn("text-[11px] leading-snug", tone.muted)}>{card.jobTitle}</p> : null}
                    </div>
                    <p className={cn("shrink-0 text-[10px] font-bold uppercase leading-tight tracking-[0.06em]", card.current ? tone.accentText : tone.muted)}>
                      {card.statusLabel}
                    </p>
                  </div>
                  <dl className={cn("mt-1 space-y-0.5 text-[11px] leading-snug", tone.title)}>
                    <div className="flex gap-1.5">
                      <dt className={tone.muted}>HR ID</dt>
                      <dd className="font-semibold">{card.hrId}</dd>
                    </div>
                    {card.placeLabel ? (
                      <div className="flex gap-1.5">
                        <dt className={tone.muted}>Sits in</dt>
                        <dd className="min-w-0">{card.placeLabel}</dd>
                      </div>
                    ) : null}
                    {card.managerName ? (
                      <div className="flex gap-1.5">
                        <dt className={tone.muted}>Reports to</dt>
                        <dd className="min-w-0">{card.managerName}</dd>
                      </div>
                    ) : null}
                    {card.hiredLabel ? (
                      <div className="flex gap-1.5">
                        <dt className="sr-only">Joined</dt>
                        <dd className="min-w-0">
                          {card.hiredLabel}
                          {card.serviceLabel ? <span className={tone.muted}> · {card.serviceLabel}</span> : null}
                        </dd>
                      </div>
                    ) : null}
                    {card.emailHref ? (
                      <div className="flex items-center gap-1.5">
                        <dt>
                          <Mail aria-hidden className={cn("h-3 w-3", tone.muted)} />
                          <span className="sr-only">Email</span>
                        </dt>
                        <dd className="min-w-0 break-words">
                          <a className={cn("font-semibold underline-offset-2 hover:underline", tone.accentText)} dir="ltr" href={card.emailHref}>
                            <BreakableCode value={card.email} />
                          </a>
                        </dd>
                      </div>
                    ) : null}
                    {card.mobileHref ? (
                      <div className="flex items-center gap-1.5">
                        <dt>
                          <Phone aria-hidden className={cn("h-3 w-3", tone.muted)} />
                          <span className="sr-only">Mobile</span>
                        </dt>
                        <dd className="min-w-0">
                          <a className={cn("font-semibold underline-offset-2 hover:underline", tone.accentText)} dir="ltr" href={card.mobileHref}>
                            {card.mobile}
                          </a>
                        </dd>
                      </div>
                    ) : null}
                    {card.probationLabel ? (
                      <div className="flex gap-1.5">
                        <dt className="sr-only">Probation</dt>
                        <dd className={cn("min-w-0 font-semibold", tone.accentText)}>{card.probationLabel}</dd>
                      </div>
                    ) : null}
                  </dl>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {card.profileHref ? (
                      <Link
                        className={cn("inline-flex items-center gap-1 text-[11px] font-bold leading-none underline-offset-2 hover:underline", tone.accentText)}
                        href={card.profileHref}
                      >
                        Open Employee 360
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    ) : null}
                    {card.emailHref || card.mobileHref ? (
                      // A vCard of this same card: one tap saves the colleague to the phone's contacts (src/lib/employees/vcard.ts).
                      <a
                        className={cn("inline-flex items-center gap-1 text-[11px] font-bold leading-none underline-offset-2 hover:underline", tone.accentText)}
                        download
                        href={`/api/employees/quick-card/vcard?hrId=${encodeURIComponent(card.hrId)}`}
                      >
                        <UserPlus aria-hidden className="h-3 w-3" />
                        Save contact
                      </a>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </DeskPanelFrame>
  );
}
