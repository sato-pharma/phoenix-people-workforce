"use client";

// What the three Rep Development forms share on the client: the one save call, a read-only field in
// the field skin, the rows a person types (action plan, strengths, development plan), the level key
// and the wizard's own footer. Every control wears the one form design (src/components/ui/form-kit).

import { useCallback, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";

import {
  FieldLabel,
  FormActions,
  FormBlockHeader,
  FormField,
  phxButtonAddBlockClassName,
  phxButtonGhostClassName,
  phxButtonPrimaryClassName,
  phxFieldClassName,
  phxFieldGridTwoClassName,
} from "@/components/ui/form-kit";
import type { PlanRow } from "@/lib/coaching/rep-development/calculations";
import type { RepDevelopmentRecord } from "@/lib/coaching/rep-development/service";
import type { CompetencyLevel } from "@/lib/coaching/rep-development/vocabulary";
import { saveFailureMessage } from "@/lib/http/connection-words";
import { replyMessage } from "@/lib/http/reply-words";
import { cn } from "@/lib/utils";

export type RepDevelopmentSave = (
  form: "coaching" | "competency" | "appraisal",
  action: string,
  payload: Record<string, unknown>,
) => Promise<RepDevelopmentRecord | null>;

/** One save call for every form: posts, reports the error in words, and refreshes the page's data. */
export function useRepDevelopmentSave(repHrId: string, year: number) {
  const router = useRouter();
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const save: RepDevelopmentSave = useCallback(
    async (form, action, payload) => {
      setError(null);
      setNotice(null);
      setSaving(`${form}:${action}`);
      try {
        const response = await fetch("/api/coaching/rep-development", {
          body: JSON.stringify({ action, form, payload, repHrId, year }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        });
        const body = (await response.json().catch(() => ({}))) as { data?: RepDevelopmentRecord; error?: string };
        if (!response.ok || !body.data) throw new Error(replyMessage(body, "The form could not be saved."));
        router.refresh();
        return body.data;
      } catch (cause) {
        setError(saveFailureMessage(cause, "The form could not be saved. Please try again."));
        return null;
      } finally {
        setSaving(null);
      }
    },
    [repHrId, router, year],
  );

  return { error, notice, save, saving, setError, setNotice };
}

/** A read-only value printed in the field skin, so the facts sit exactly where inputs would. */
export function ReadOnlyField({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0">
      <FieldLabel>{label}</FieldLabel>
      <div className="flex min-h-[40px] items-center border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-900">
        <span className="min-w-0 break-words">{value || "-"}</span>
      </div>
      {hint ? <span className="mt-1 block text-xs leading-relaxed text-slate-400">{hint}</span> : null}
    </div>
  );
}

/** Text a person wrote, printed where the box would be. */
export function ReadOnlyText({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <FieldLabel>{label}</FieldLabel>
      <p className="min-h-[40px] whitespace-pre-wrap break-words border border-slate-200 bg-slate-50 px-3 py-2 text-sm leading-6 text-slate-800">
        {value || "-"}
      </p>
    </div>
  );
}

export type PlanField = { key: string; label: string; type?: "text" | "date" };

/** The rows a person types — the paper's small tables, one block per row so they fit a phone. */
export function PlanRowsEditor({
  title,
  fields,
  rows,
  onChange,
  maxRows,
  disabled,
  addLabel,
  emptyText,
  newRow,
}: {
  title: string;
  fields: readonly PlanField[];
  rows: PlanRow[];
  onChange: (next: PlanRow[]) => void;
  maxRows: number;
  disabled?: boolean;
  addLabel: string;
  emptyText: string;
  /** What a new row starts with (the coaching report starts its deadline on the next visit). Blank when not given. */
  newRow?: () => PlanRow;
}) {
  const setCell = (index: number, key: string, value: string) => {
    onChange(rows.map((row, at) => (at === index ? { ...row, [key]: value } : row)));
  };
  const blank = { ...(Object.fromEntries(fields.map((field) => [field.key, ""])) as PlanRow), ...(newRow?.() ?? {}) };
  return (
    <div className="min-w-0 border border-slate-200">
      <FormBlockHeader label={title} />
      <div className="space-y-3 p-4">
        {rows.length === 0 ? <p className="text-sm text-slate-500">{emptyText}</p> : null}
        {rows.map((row, index) => (
          <div key={index} className="border border-slate-200">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-1.5">
              <span className="text-phx-2xs font-black uppercase tracking-[0.14em] text-slate-500 tabular-nums">
                {String(index + 1).padStart(2, "0")}
              </span>
              {disabled ? null : (
                <button
                  aria-label={`Remove row ${index + 1}`}
                  className="inline-flex h-7 w-7 items-center justify-center text-slate-400 hover:text-rose-600"
                  onClick={() => onChange(rows.filter((_, at) => at !== index))}
                  type="button"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="p-3">
              <div className={phxFieldGridTwoClassName}>
                {fields.map((field) =>
                  disabled ? (
                    <ReadOnlyField key={field.key} label={field.label} value={row[field.key] ?? ""} />
                  ) : (
                    <FormField key={field.key} label={field.label}>
                      <input
                        className={phxFieldClassName}
                        maxLength={400}
                        onChange={(event) => setCell(index, field.key, event.target.value)}
                        type={field.type ?? "text"}
                        value={row[field.key] ?? ""}
                      />
                    </FormField>
                  ),
                )}
              </div>
            </div>
          </div>
        ))}
        {!disabled && rows.length < maxRows ? (
          <button className={phxButtonAddBlockClassName} onClick={() => onChange([...rows, { ...blank }])} type="button">
            <Plus className="h-4 w-4" />
            {addLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** The four levels and what each means, in the paper's words. */
export function LevelKey({ heading, levels }: { heading: string; levels: readonly CompetencyLevel[] }) {
  return (
    <div className="border border-slate-200">
      <FormBlockHeader label={heading} />
      <dl className="grid grid-cols-1 sm:grid-cols-2">
        {levels.map((entry) => (
          <div key={entry.level} className="flex gap-3 border-b border-slate-100 px-4 py-2.5 sm:odd:border-r">
            <dt className="flex h-7 w-7 shrink-0 items-center justify-center bg-slate-900 text-xs font-black tabular-nums text-white">
              {entry.level}
            </dt>
            <dd className="min-w-0 text-xs leading-relaxed text-slate-600">
              <span className="block font-black text-slate-900">{entry.name}</span>
              {entry.meaning}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Back and Next, with the form's own save buttons beside Next on every step. */
export function WizardFooter({
  step,
  total,
  onStepChange,
  actions,
}: {
  step: number;
  total: number;
  onStepChange: (next: number) => void;
  /** The save buttons. Shown on every step, so a draft can be saved from anywhere. */
  actions?: ReactNode;
}) {
  return (
    <FormActions
      className={cn("flex-wrap gap-y-2")}
      left={
        <button className={phxButtonGhostClassName} disabled={step === 1} onClick={() => onStepChange(step - 1)} type="button">
          <ChevronLeft className="h-4 w-4" />
          Back
        </button>
      }
      right={
        <span className="flex flex-wrap items-center justify-end gap-2">
          {actions}
          {step < total ? (
            <button className={phxButtonPrimaryClassName} onClick={() => onStepChange(step + 1)} type="button">
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : null}
        </span>
      }
    />
  );
}
