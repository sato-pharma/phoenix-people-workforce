"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

import { FormError, FormField } from "@/components/ui/form-kit";
import { phxButtonAccentClassName, phxButtonGhostClassName, phxCheckInputClassName, phxFieldClassName } from "@/components/ui/form-tokens";
import type { WatchOnPage } from "@/lib/clinical-trials/service";

// What Phoenix looks up for each product. Everyone who opens the page reads it; the Group Product Manager,
// the Marketing Manager and the Super Admin change it, or confirm it as it is. A save reads the registry for that
// product at once.

function wordsLine(terms: readonly string[]): string {
  return terms.map((term) => term.charAt(0).toUpperCase() + term.slice(1)).join(", ") || "None";
}

type Draft = { id: string | null; productName: string; ingredientTerms: string; diseaseTerms: string; leaveOutTerms: string; childrenOnly: boolean; active: boolean };

const BLANK: Draft = { active: true, childrenOnly: false, diseaseTerms: "", id: null, ingredientTerms: "", leaveOutTerms: "", productName: "" };

function draftOf(watch: WatchOnPage): Draft {
  return {
    active: watch.active,
    childrenOnly: watch.childrenOnly,
    diseaseTerms: watch.diseaseTerms.join(", "),
    id: watch.id,
    ingredientTerms: watch.ingredientTerms.join(", "),
    leaveOutTerms: watch.leaveOutTerms.join(", "),
    productName: watch.productName,
  };
}

/** The one door for both: a save sends the names, a confirmation only says they are right. */
async function send(body: unknown): Promise<{ ok: boolean; message?: string; problem?: string | null }> {
  const response = await fetch("/api/clinical-trials/watches", {
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
    method: "POST",
  });
  const answer = (await response.json().catch(() => ({}))) as { message?: string; problem?: string | null };
  return { ...answer, ok: response.ok };
}

function ConfirmNames({ watch }: { watch: WatchOnPage }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();

  async function confirm() {
    setSaving(true);
    setError(null);
    try {
      const answer = await send({ confirm: true, id: watch.id });
      if (answer.ok) startRefresh(() => router.refresh());
      else setError(answer.message ?? "Not saved. Try again.");
    } catch {
      setError("Not saved. Check the connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <button className="text-sm font-black text-orange-700 underline underline-offset-2 disabled:opacity-50" disabled={saving || refreshing} onClick={confirm} type="button">
        Confirm
        <span className="sr-only"> the names of {watch.productName}</span>
      </button>
      {error ? <span className="block text-xs font-bold text-rose-700">{error}</span> : null}
    </>
  );
}

function Editor({ initial, onClose }: { initial: Draft; onClose: () => void }) {
  const router = useRouter();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const answer = await send(draft);
      if (!answer.ok) {
        setError(answer.message ?? "Not saved. Try again.");
        return;
      }
      startRefresh(() => router.refresh());
      if (answer.problem) {
        setError(`Saved, but the trials could not be read: ${answer.problem}`);
        return;
      }
      onClose();
    } catch {
      setError("Not saved. Check the connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const busy = saving || refreshing;
  return (
    <form className="space-y-4 border-t border-slate-200 bg-slate-50 p-4" onSubmit={save}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <FormField label="Product" required>
          <input className={phxFieldClassName} maxLength={80} onChange={(event) => setDraft({ ...draft, productName: event.target.value })} value={draft.productName} />
        </FormField>
        <FormField hint="In English, with a comma between names." label="Active ingredient">
          <input className={phxFieldClassName} onChange={(event) => setDraft({ ...draft, ingredientTerms: event.target.value })} value={draft.ingredientTerms} />
        </FormField>
        <FormField hint="In English, with a comma between names." label="Diseases it is sold for">
          <input className={phxFieldClassName} onChange={(event) => setDraft({ ...draft, diseaseTerms: event.target.value })} value={draft.diseaseTerms} />
        </FormField>
        <FormField hint="A trial that names one of these is not shown. With a comma between names." label="Leave out trials about">
          <input className={phxFieldClassName} onChange={(event) => setDraft({ ...draft, leaveOutTerms: event.target.value })} value={draft.leaveOutTerms} />
        </FormField>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm font-bold text-slate-700">
        <label className="flex items-center gap-2">
          <input checked={draft.childrenOnly} className={phxCheckInputClassName} onChange={(event) => setDraft({ ...draft, childrenOnly: event.target.checked })} type="checkbox" />
          Only trials that take children
        </label>
        <label className="flex items-center gap-2">
          <input checked={draft.active} className={phxCheckInputClassName} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} type="checkbox" />
          Follow this product
        </label>
      </div>
      {error ? <FormError>{error}</FormError> : null}
      <div className="flex flex-wrap gap-2">
        <button className={phxButtonAccentClassName} disabled={busy} type="submit">
          {busy ? "Saving and reading trials" : "Save"}
        </button>
        <button className={phxButtonGhostClassName} disabled={busy} onClick={onClose} type="button">
          Cancel
        </button>
      </div>
    </form>
  );
}

export function WatchList({ watches, canEdit, canAdd }: { watches: WatchOnPage[]; canEdit: boolean; canAdd: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="scroll-mt-24 border border-slate-200 bg-white" id="what-we-follow">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-300 p-4">
        <div>
          <h2 className="text-base font-black text-slate-900">What we follow</h2>
          <p className="mt-0.5 text-sm text-slate-600">Phoenix looks up these names every Sunday morning.</p>
        </div>
        {canAdd ? (
          <button className={phxButtonGhostClassName} onClick={() => setOpen(open === "new" ? null : "new")} type="button">
            Add a product
          </button>
        ) : null}
      </div>
      {open === "new" ? <Editor initial={BLANK} onClose={() => setOpen(null)} /> : null}
      <div aria-hidden className="hidden grid-cols-12 gap-x-4 border-b border-slate-200 bg-slate-100 px-4 py-2 text-xs font-black text-slate-700 xl:grid">
        <span className="col-span-2">Product</span>
        <span className="col-span-3">Active ingredient</span>
        <span className="col-span-3">Diseases</span>
        <span className="col-span-2">Trials</span>
      </div>
      <ul>
        {watches.map((watch) => (
          <li className="border-b border-slate-200 last:border-b-0" key={watch.id}>
            <div className="grid grid-cols-1 gap-x-4 gap-y-1 p-4 text-sm xl:grid-cols-12">
              <p className="xl:col-span-2">
                <span className="block break-words font-black text-slate-900">{watch.productName}</span>
                {watch.line ? <span className="block text-xs text-slate-500">{watch.line}</span> : null}
              </p>
              <div className="break-words text-slate-700 xl:col-span-3">
                <span className="block xl:hidden text-xs font-bold text-slate-500">Active ingredient</span>
                {wordsLine(watch.ingredientTerms)}
                {watch.alsoWritten.length > 0 ? (
                  <details className="mt-1 text-xs text-slate-600">
                    <summary className="cursor-pointer font-bold text-orange-700">
                      {watch.alsoWritten.length} other {watch.alsoWritten.length === 1 ? "name" : "names"} looked up
                    </summary>
                    <span className="mt-1 block leading-5">{wordsLine(watch.alsoWritten)}</span>
                  </details>
                ) : null}
              </div>
              <p className="break-words text-slate-700 xl:col-span-3">
                <span className="block xl:hidden text-xs font-bold text-slate-500">Diseases</span>
                {wordsLine(watch.diseaseTerms)}
                {watch.childrenOnly ? " (only trials that take children)" : ""}
                {watch.leaveOutTerms.length > 0 ? <span className="mt-1 block text-xs text-slate-600">Left out: {wordsLine(watch.leaveOutTerms)}</span> : null}
              </p>
              <p className="text-slate-700 xl:col-span-2">
                <span className="block font-bold tabular-nums text-slate-900">{watch.active ? `${watch.liveTrials} running` : "Not followed"}</span>
                {watch.lastCheckedAt ? null : <span className="block text-xs text-slate-600">Not read yet</span>}
                {watch.confirmedAt ? (
                  watch.confirmedBy ? <span className="block text-xs text-slate-600">Names confirmed by {watch.confirmedBy}</span> : null
                ) : watch.active ? (
                  <span className="block text-xs font-bold text-orange-700">Names not confirmed yet</span>
                ) : null}
              </p>
              {canEdit ? (
                <div className="flex flex-wrap items-start gap-x-4 gap-y-1 xl:col-span-2 xl:justify-end">
                  {watch.active && !watch.confirmedAt ? <ConfirmNames watch={watch} /> : null}
                  <button className="text-sm font-black text-orange-700 underline underline-offset-2" onClick={() => setOpen(open === watch.id ? null : watch.id)} type="button">
                    Edit
                    <span className="sr-only"> {watch.productName}</span>
                  </button>
                </div>
              ) : null}
              {watch.lastError ? <p className="text-xs font-bold text-rose-700 xl:col-span-12">The last read failed: {watch.lastError}</p> : null}
            </div>
            {open === watch.id ? <Editor initial={draftOf(watch)} key={watch.id} onClose={() => setOpen(null)} /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
