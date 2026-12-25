"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";

import { FormError, FormField } from "@/components/ui/form-kit";
import { phxButtonAccentClassName, phxButtonGhostClassName, phxFieldClassName } from "@/components/ui/form-tokens";
import type { ProductNames } from "@/lib/market-watch/service";

// The names Phoenix looks for in a notice or a headline. Everyone who opens the page reads them; the Group Product
// Manager, the Marketing Manager and the Super Admin change them, and a change takes effect at once.

function Editor({ product, onClose }: { product: ProductNames; onClose: () => void }) {
  const router = useRouter();
  const [competitorNames, setCompetitorNames] = useState(product.competitorNames.join(", "));
  const [ownNames, setOwnNames] = useState(product.ownNames.join(", "));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, startRefresh] = useTransition();

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/market-watch/names", {
        body: JSON.stringify({ competitorNames, ownNames, watchId: product.watchId }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      if (!response.ok) {
        const answer = (await response.json().catch(() => ({}))) as { message?: string };
        setError(answer.message ?? "Not saved. Try again.");
        return;
      }
      startRefresh(() => router.refresh());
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
        <FormField hint="In English or Arabic, with a comma between names." label="Competitor names">
          <textarea className={phxFieldClassName} onChange={(event) => setCompetitorNames(event.target.value)} rows={5} value={competitorNames} />
        </FormField>
        <FormField hint="The product's Arabic name, and any other way it is written." label={`Other spellings of ${product.productName}`}>
          <textarea className={phxFieldClassName} onChange={(event) => setOwnNames(event.target.value)} rows={5} value={ownNames} />
        </FormField>
      </div>
      {error ? <FormError>{error}</FormError> : null}
      <div className="flex flex-wrap gap-2">
        <button className={phxButtonAccentClassName} disabled={busy} type="submit">
          {busy ? "Saving" : "Save"}
        </button>
        <button className={phxButtonGhostClassName} disabled={busy} onClick={onClose} type="button">
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Each name keeps its own direction: Arabic and English stand side by side here. */
function NamesLine({ names }: { names: readonly string[] }) {
  if (names.length === 0) return <>None</>;
  return names.map((name, index) => (
    <span key={name}>
      {index > 0 ? ", " : ""}
      <bdi>{name}</bdi>
    </span>
  ));
}

export function NamesList({ names, canEdit }: { names: ProductNames[]; canEdit: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="border border-slate-200 bg-white">
      <p className="border-b border-slate-300 p-4 text-sm text-slate-600">
        A notice or a headline that carries one of these names is marked. The first competitor names came from Egyptian medicine price lists on 24 Dec 2026, so check them. The active ingredients are changed on Clinical Trials.
      </p>
      <ul>
        {names.map((product) => (
          <li className="border-b border-slate-200 last:border-b-0" key={product.watchId}>
            <div className="grid grid-cols-1 gap-x-4 gap-y-2 p-4 text-sm xl:grid-cols-12">
              <p className="xl:col-span-2">
                <span className="block break-words font-black text-slate-900">{product.productName}</span>
                {product.line ? <span className="block text-xs text-slate-500">{product.line}</span> : null}
                {product.active ? null : <span className="block text-xs font-bold text-slate-600">Competitors not followed</span>}
              </p>
              <p className="break-words text-slate-700 xl:col-span-5">
                <span className="block text-xs font-bold text-slate-500">Competitor names</span>
                <NamesLine names={product.competitorNames} />
              </p>
              <p className="break-words text-slate-700 xl:col-span-2">
                <span className="block text-xs font-bold text-slate-500">Active ingredient</span>
                <NamesLine names={product.ingredients} />
              </p>
              <p className="break-words text-slate-700 xl:col-span-2">
                <span className="block text-xs font-bold text-slate-500">Other spellings of ours</span>
                <NamesLine names={product.ownNames} />
              </p>
              {canEdit ? (
                <div className="xl:col-span-1 xl:text-right">
                  <button className="text-sm font-black text-orange-700 underline underline-offset-2" onClick={() => setOpen(open === product.watchId ? null : product.watchId)} type="button">
                    Edit
                    <span className="sr-only"> the names around {product.productName}</span>
                  </button>
                </div>
              ) : null}
            </div>
            {open === product.watchId ? <Editor onClose={() => setOpen(null)} product={product} /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
