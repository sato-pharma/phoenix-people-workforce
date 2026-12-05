"use client";

/**
 * Phoenix CRM — Move to PM / Move to AM, beside Edit name on Place checks (owner, 5 Dec 2026: "make an option for the
 * admin to change from am to pm or vice versa").
 *
 * It sits under the name on every row that carries an AM or PM customer and moves him to the other list, with his
 * type picked from the new list's own types (an AM hospital becomes a PM polyclinic). The server moves every copy
 * of the list — the customer, his plan days, his visits, his requests — in one call (`changeCustomerListType`). A
 * pharmacy draws nothing: it has its own list.
 *
 * 🔴 WHO SEES IT IS THE SAME PROVIDER AS EDIT NAME — `PlaceCheckNameEditProvider`, whose default is false, so the
 * SFE Manager's board, a district manager's team board and any screen that forgets the provider draw no switch.
 * The route refuses everybody but the Super Admin too; this is the screen half of the same rule.
 */

import { useRouter } from "next/navigation";
import { useState } from "react";

import { crmPost, messageOf } from "@/components/phoenix-crm/api";
import { useCanEditCustomerNames } from "@/components/phoenix-crm/place-check-name-edit";
import { placeCheckReread } from "@/components/phoenix-crm/place-check-reread";
import { CrmField, CrmSelect } from "@/components/phoenix-crm/ui";
import { phxButtonGhostClassName, phxButtonPrimaryClassName } from "@/components/ui/form-tokens";
import { listTypeMoveText, otherListType, type MovedListType } from "@/lib/phoenix-crm/list-type-move";
import { customerTypeChoices, isListedCustomerType } from "@/lib/phoenix-crm/speciality-list";

/** The route the control posts to — the one place it is spelled on the screen side. */
export const CUSTOMER_LIST_TYPE_ROUTE = "/api/phoenix-crm/customer-list-type";

export function CustomerListTypeSwitch({
  customerId,
  customerType,
  idKey,
  listType,
}: {
  customerId: string | null | undefined;
  customerType?: string | null;
  /** Keeps the box's id apart where one customer is drawn twice (a table and its phone cards). */
  idKey: string;
  listType: string;
}) {
  const canEdit = useCanEditCustomerNames();
  const router = useRouter();
  const [current, setCurrent] = useState<string>(listType.toUpperCase());
  const [draftType, setDraftType] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [moved, setMoved] = useState<MovedListType | null>(null);

  const target = otherListType(current);
  if (!canEdit || !customerId || !target) return null;
  const selectId = `list-type-${idKey}-${customerId}`;

  const open = () => {
    const keep = customerType && isListedCustomerType(customerType, target) ? customerType : "";
    setDraftType(keep);
    setProblem(null);
  };

  async function save() {
    if (draftType === null || saving || !target) return;
    setSaving(true);
    setProblem(null);
    try {
      const result = await crmPost<MovedListType>(
        CUSTOMER_LIST_TYPE_ROUTE,
        draftType ? { customerId, listType: target, customerType: draftType } : { customerId, listType: target },
        "moved",
      );
      setMoved(result);
      setCurrent(result.listType);
      setDraftType(null);
      if (result.changed) placeCheckReread.refreshNow(() => router.refresh());
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  if (draftType === null) {
    return (
      <div className="min-w-0 space-y-1" data-list-type-switch>
        {moved?.changed ? (
          <p className="break-words text-xs font-semibold text-slate-700">{listTypeMoveText(moved)}</p>
        ) : null}
        <button className={phxButtonGhostClassName} onClick={open} type="button">
          Move to {target}
        </button>
      </div>
    );
  }

  return (
    <form
      className="min-w-0 space-y-3"
      data-list-type-switch
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <CrmField htmlFor={selectId} label={`Type on the ${target} list`}>
        <CrmSelect disabled={saving} id={selectId} onChange={(event) => setDraftType(event.target.value)} value={draftType}>
          <option value="">Keep the type as it is</option>
          {customerTypeChoices(target).map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.items.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </optgroup>
          ))}
        </CrmSelect>
      </CrmField>
      <div className="flex flex-wrap gap-2">
        <button className={phxButtonPrimaryClassName} disabled={saving} type="submit">
          {saving ? "Moving…" : `Move to ${target}`}
        </button>
        <button className={phxButtonGhostClassName} disabled={saving} onClick={() => setDraftType(null)} type="button">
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
