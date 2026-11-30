"use client";

/**
 * Phoenix CRM — Edit name, beside a customer's name on Place checks (owner, 30 Nov 2026: "make an option in check
 * places to edit the dr names").
 *
 * It sits under the name on every row that carries a customer — a waiting or decided capture, a place in use, and a
 * customer seated in a building — and changes the NAME only: no decision is made, nothing is approved or rejected,
 * and the row stays where it is. A PM doctor gets the rep's own three boxes (first, middle optional, last); an AM
 * account or a pharmacy gets one box. The saved name shows at once and the page re-reads behind it.
 *
 * 🔴 WHO SEES IT IS `PlaceCheckNameEditProvider`, WHOSE DEFAULT IS FALSE — the page passes
 * `canEditCustomerNames(viewer)` (the Super Admin alone), so the SFE Manager's board, a district manager's team
 * board and any screen that forgets the provider draw no Edit name at all. The route refuses everybody else too
 * (`editCustomerName`); this is the screen half of the same rule.
 */

import { useRouter } from "next/navigation";
import { createContext, useContext, useState, type ReactNode } from "react";

import { crmPost, errorCodeOf, messageOf } from "@/components/phoenix-crm/api";
import { placeCheckReread } from "@/components/phoenix-crm/place-check-reread";
import { DoctorNameFields } from "@/components/phoenix-crm/pm-name-fields";
import { CrmField, crmInputClassName } from "@/components/phoenix-crm/ui";
import { phxButtonGhostClassName, phxButtonPrimaryClassName } from "@/components/ui/form-tokens";
import { splitDoctorName, type DoctorNameParts } from "@/lib/phoenix-crm/pm-name-rules";

/** The route the control posts to — the one place it is spelled on the screen side. */
export const CUSTOMER_NAME_ROUTE = "/api/phoenix-crm/customer-name";

const NameEditContext = createContext(false);

/** Says whether this viewer edits names on the board — the page's `canEditCustomerNames(viewer)`. */
export function PlaceCheckNameEditProvider({ canEdit, children }: { canEdit: boolean; children: ReactNode }) {
  return <NameEditContext.Provider value={canEdit}>{children}</NameEditContext.Provider>;
}

/** Whether this board draws Edit name. False outside the provider. */
export function useCanEditCustomerNames(): boolean {
  return useContext(NameEditContext);
}

/** The error code the database's same-name guard comes back with (`phoenix_crm_rename_customer`). */
const SAME_NAME_CODE = "phoenix_crm_same_name";

type Draft = { parts: DoctorNameParts; single: string };

export function CustomerNameEdit({
  customerId,
  customerName,
  idKey,
  listType,
}: {
  customerId: string | null | undefined;
  customerName: string;
  /** Keeps the boxes' ids apart where one customer is drawn twice (a table and its phone cards). */
  idKey: string;
  listType: string;
}) {
  const canEdit = useCanEditCustomerNames();
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sameName, setSameName] = useState(false);
  const [savedName, setSavedName] = useState<string | null>(null);

  if (!canEdit || !customerId) return null;
  const doctor = listType.toUpperCase() === "PM";
  const idPrefix = `name-edit-${idKey}-${customerId}`;

  const open = () => {
    const shown = savedName ?? customerName;
    setDraft({ parts: splitDoctorName(shown), single: shown });
    setProblem(null);
    setSameName(false);
  };
  const close = () => {
    setDraft(null);
    setProblem(null);
    setSameName(false);
  };

  async function save(allowSameName: boolean) {
    if (!draft || saving) return;
    setSaving(true);
    setProblem(null);
    try {
      const renamed = await crmPost<{ customerName: string; changed: boolean }>(
        CUSTOMER_NAME_ROUTE,
        doctor ? { customerId, nameParts: draft.parts, allowSameName } : { customerId, name: draft.single, allowSameName },
        "renamed",
      );
      setSavedName(renamed.customerName);
      setDraft(null);
      setSameName(false);
      if (renamed.changed) placeCheckReread.refreshNow(() => router.refresh());
    } catch (error) {
      setSameName(errorCodeOf(error) === SAME_NAME_CODE);
      setProblem(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  if (!draft) {
    return (
      <div className="min-w-0 space-y-1" data-name-edit>
        {savedName && savedName !== customerName ? (
          <p className="break-words text-xs font-semibold text-slate-700" dir="auto">
            Name saved: {savedName}
          </p>
        ) : null}
        <button className={phxButtonGhostClassName} onClick={open} type="button">
          Edit name
        </button>
      </div>
    );
  }

  return (
    <form
      className="min-w-0 space-y-3"
      data-name-edit
      onSubmit={(event) => {
        event.preventDefault();
        void save(false);
      }}
    >
      {doctor ? (
        <DoctorNameFields
          disabled={saving}
          idPrefix={idPrefix}
          onChange={(parts) => setDraft((current) => (current ? { ...current, parts } : current))}
          stacked
          value={draft.parts}
        />
      ) : (
        <CrmField htmlFor={`${idPrefix}-name`} label="Name">
          <input
            autoComplete="off"
            className={crmInputClassName}
            dir="auto"
            disabled={saving}
            id={`${idPrefix}-name`}
            maxLength={120}
            onChange={(event) => {
              const single = event.target.value;
              setDraft((current) => (current ? { ...current, single } : current));
            }}
            required
            value={draft.single}
          />
        </CrmField>
      )}
      <div className="flex flex-wrap gap-2">
        <button className={phxButtonPrimaryClassName} disabled={saving} type="submit">
          {saving ? "Saving…" : "Save name"}
        </button>
        {sameName ? (
          <button className={phxButtonGhostClassName} disabled={saving} onClick={() => void save(true)} type="button">
            Different person, save anyway
          </button>
        ) : null}
        <button className={phxButtonGhostClassName} disabled={saving} onClick={close} type="button">
          Cancel
        </button>
      </div>
      {problem ? (
        <p className="break-words text-xs font-semibold text-rose-700" role="alert">
          {problem}
        </p>
      ) : null}
    </form>
  );
}
