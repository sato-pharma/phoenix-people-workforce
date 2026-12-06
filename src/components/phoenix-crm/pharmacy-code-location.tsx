"use client";

/**
 * Phoenix CRM — a pharmacy's code boxes and its Capture location button, as every rep screen that takes
 * a pharmacy's data shows them.
 *
 * Owner, 6 Dec 2026: "to submit the pharmacy details while logging a visit must add pharmacy name,
 * pharmacy code in POS or Ibn Sina, add a button to capture the pharmacy location" — and "the pharmacy
 * is optional, but if will enter its data must enter all what I said". The rule is
 * `pharmacy-details-rules.ts`; this is only how the two things are asked, in ONE place, so Add visit,
 * the visit's write-up and Add a pharmacy can never word them three ways.
 *
 * 🔴 EACH IS ASKED ONLY WHILE THE PHARMACY DOES NOT HOLD IT YET. A pharmacy that already has a code, or
 * is already pinned, reads one quiet line in place of the box — never a second ask.
 *
 * 🔴 NOTHING HERE JUDGES WHAT HE GIVES (Golden Rule #1). The code is taken as he types it — no lookup,
 * no "that code is not known" — and the button says "Location captured" and nothing about the reading.
 */

import { CaptureLocation, type CapturedPin } from "@/components/phoenix-crm/capture-location";
import { CrmField, crmInputClassName } from "@/components/phoenix-crm/ui";
import { PHARMACY_CODE_FIELDS, PHARMACY_CODE_MAX, type PharmacyCodeDistributor } from "@/lib/phoenix-crm/pharmacy-details-rules";

/** The two boxes as he left them. */
export type PharmacyCodesTyped = Record<PharmacyCodeDistributor, string>;

export const NO_PHARMACY_CODES: PharmacyCodesTyped = { pharma_overseas: "", ibn_sina: "" };

/** What a save sends for the two boxes: each trimmed, an empty one as null. */
export function pharmacyCodesPayload(codes: PharmacyCodesTyped): { pharmaOverseasCode: string | null; ibnSinaCode: string | null } {
  return { pharmaOverseasCode: codes.pharma_overseas.trim() || null, ibnSinaCode: codes.ibn_sina.trim() || null };
}

/** The two code boxes, side by side where there is room and one under the other on a phone. */
export function PharmacyCodeBoxes({
  codes,
  disabled,
  idPrefix,
  onChange,
}: {
  codes: PharmacyCodesTyped;
  disabled: boolean;
  idPrefix: string;
  onChange: (next: PharmacyCodesTyped) => void;
}) {
  return (
    <div className="grid min-w-0 gap-2">
      <p className="break-words text-xs font-semibold text-slate-500">Write the one the pharmacy gave you. One of the two is enough.</p>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        {PHARMACY_CODE_FIELDS.map((field) => (
          <CrmField htmlFor={`${idPrefix}-code-${field.distributor}`} key={field.distributor} label={field.label}>
            <input
              autoCapitalize="off"
              autoComplete="off"
              className={crmInputClassName}
              dir="ltr"
              disabled={disabled}
              id={`${idPrefix}-code-${field.distributor}`}
              maxLength={PHARMACY_CODE_MAX}
              onChange={(event) => onChange({ ...codes, [field.distributor]: event.target.value })}
              value={codes[field.distributor]}
            />
          </CrmField>
        ))}
      </div>
    </div>
  );
}

/**
 * The code and the location together, each only while it is still needed — the block under the
 * pharmacy's name on Add visit and on the visit's write-up.
 */
export function PharmacyCodeAndLocation({
  codes,
  disabled,
  idPrefix,
  needsCode,
  needsPin,
  onCodes,
  onPin,
  pin,
}: {
  codes: PharmacyCodesTyped;
  disabled: boolean;
  idPrefix: string;
  /** From `pharmacyDetailsNeeded`: false when this pharmacy already holds a code. */
  needsCode: boolean;
  /** From `pharmacyDetailsNeeded`: false when this pharmacy is already pinned. */
  needsPin: boolean;
  onCodes: (next: PharmacyCodesTyped) => void;
  onPin: (next: CapturedPin | null) => void;
  pin: CapturedPin | null;
}) {
  return (
    <div className="grid min-w-0 gap-3">
      {needsCode ? (
        <div className="grid min-w-0 gap-2">
          <p className="break-words text-sm font-black text-slate-800">Its code</p>
          <PharmacyCodeBoxes codes={codes} disabled={disabled} idPrefix={idPrefix} onChange={onCodes} />
        </div>
      ) : (
        <p className="break-words text-sm font-bold text-slate-700">Its code is already saved.</p>
      )}
      {needsPin ? (
        <div className="grid min-w-0 gap-2">
          <p className="break-words text-sm font-black text-slate-800">Its location</p>
          <CaptureLocation disabled={disabled} onChange={onPin} value={pin} where="pharmacy" />
        </div>
      ) : (
        <p className="break-words text-sm font-bold text-slate-700">Its location is already saved.</p>
      )}
    </div>
  );
}
