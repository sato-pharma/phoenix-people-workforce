"use client";

/** The few pieces both ask forms draw: the way back, a row of choices, the note, the error, the receipt. */
import type { ReactNode } from "react";
import { CheckCircle2, ChevronLeft } from "lucide-react";

import { adminPanelClassName } from "@/components/admin/admin-design-tokens";
import { tellTelegram } from "@/components/telegram-mini-app/mini-app-client";
import {
  phxButtonAccentClassName,
  phxButtonGhostClassName,
  phxCheckTileClassName,
  phxFormErrorClassName,
  phxLabelClassName,
} from "@/components/ui/form-tokens";
import { cn } from "@/lib/utils";

export function BackRow({ disabled, onBack, title }: { disabled?: boolean; onBack: () => void; title: string }) {
  return (
    <div className="mb-3 flex items-center gap-3">
      <button aria-label="Back" className="flex h-11 w-11 shrink-0 items-center justify-center border border-slate-300 bg-white text-slate-700 disabled:opacity-40" disabled={disabled} onClick={onBack} type="button">
        <ChevronLeft className="h-4 w-4" />
      </button>
      <h1 className="text-lg font-black">{title}</h1>
    </div>
  );
}

export function Choices<T extends string>({
  columns,
  label,
  onChange,
  options,
  value,
}: {
  columns: 2 | 3;
  label: string;
  onChange: (value: T) => void;
  options: ReadonlyArray<{ label: string; value: T }>;
  value: T | null;
}) {
  return (
    <fieldset>
      <legend className={phxLabelClassName}>{label}</legend>
      <div className={`grid gap-2 ${columns === 2 ? "grid-cols-2" : "grid-cols-3"}`}>
        {options.map((option) => (
          <button
            aria-pressed={value === option.value}
            className={`${phxCheckTileClassName(value === option.value)} min-h-11 justify-center text-center`}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            {option.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function Panel({ children }: { children: ReactNode }) {
  return <section className={`${adminPanelClassName} grid gap-5 px-4 py-4`}>{children}</section>;
}

/** A sentence about the days chosen: amber when it changes what the person gets, slate when it only tells. */
export function Notice({ children, tone = "tell" }: { children: ReactNode; tone?: "tell" | "warn" }) {
  const look = tone === "warn" ? "border-amber-500 bg-amber-50 text-amber-900" : "border-slate-400 bg-slate-50 text-slate-700";
  return <p className={`break-words border-l-4 px-3 py-2 text-sm ${look}`}>{children}</p>;
}

export function SendRow({ busy, disabled, error, label, onSend }: { busy: string | null; disabled: boolean; error: string | null; label: string; onSend: () => void }) {
  return (
    <div className="grid gap-3">
      {error ? (
        <p className={phxFormErrorClassName} role="alert">
          {error}
        </p>
      ) : null}
      <button className={cn(phxButtonAccentClassName, "h-12 w-full justify-center")} disabled={disabled || Boolean(busy)} onClick={onSend} type="button">
        {busy ?? label}
      </button>
    </div>
  );
}

export function Receipt({ onMore, rows, title }: { onMore: () => void; rows: Array<{ label: string; value: string }>; title: string }) {
  return (
    <section className={adminPanelClassName}>
      <div className="flex items-center gap-2.5 border-b border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900">
        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
        <h1 className="text-base font-black">{title}</h1>
      </div>
      <dl className="grid gap-3 px-4 py-4 text-sm text-slate-900">
        {rows.map((row) => (
          <div key={row.label}>
            <dt className="text-xs font-bold uppercase tracking-[0.1em] text-slate-500">{row.label}</dt>
            <dd className="break-words font-semibold">{row.value}</dd>
          </div>
        ))}
      </dl>
      <p className="px-4 pb-4 text-sm text-slate-600">The answer comes to you here in Telegram.</p>
      <div className="grid grid-cols-2 gap-2 border-t border-slate-200 px-4 py-3">
        <button className={cn(phxButtonGhostClassName, "h-11 justify-center")} onClick={onMore} type="button">
          My requests
        </button>
        <button className={cn(phxButtonAccentClassName, "h-11 justify-center")} onClick={() => tellTelegram("web_app_close")} type="button">
          Close
        </button>
      </div>
    </section>
  );
}
