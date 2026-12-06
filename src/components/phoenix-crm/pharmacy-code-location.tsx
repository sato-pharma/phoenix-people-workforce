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
 * 🔴 EACH IS ASKED ONLY WHILE THE PHARMACY DOES NOT HOLD IT YET. A pharmacy that is already pinned
 * reads one quiet line in place of the button — never a second ask.
 *
 * 🔴 EITHER CODE, OR BOTH (owner, 6 Dec 2026: "make me able to add either only POS or Ibn Sina, or make
 * me able to add both"). With no code on file both boxes show and ONE is enough. A pharmacy that holds
 * one distributor's code keeps the OTHER distributor's box, plainly optional — hiding both boxes there
 * would mean the second code could never be added. Only one that holds both shows no box. The wording
 * of the three states is `pharmacyCodeAsk`.
 *
 * 🔴 NOTHING HERE JUDGES WHAT HE GIVES (Golden Rule #1). The code is taken as he types it — no lookup,
 * no "that code is not known" — and the button says "Location captured" and nothing about the reading.
 */

import { CaptureLocation, type CapturedPin } from "@/components/phoenix-crm/capture-location";
import { CrmField, crmInputClassName } from "@/components/phoenix-crm/ui";
import {
  PHARMACY_CODE_FIELDS,
  PHARMACY_CODE_HINT,
  PHARMACY_CODE_MAX,
  pharmacyCodeAsk,
  type PharmacyCodeDistributor,
} from "@/lib/phoenix-crm/pharmacy-details-rules";

/** The two boxes as he left them. */
export type PharmacyCodesTyped = Record<PharmacyCodeDistributor, string>;

export const NO_PHARMACY_CODES: PharmacyCodesTyped = { pharma_overseas: "", ibn_sina: "" };

/** What a save sends for the two boxes: each trimmed, an empty one as null. */
export function pharmacyCodesPayload(codes: PharmacyCodesTyped): { pharmaOverseasCode: string | null; ibnSinaCode: string | null } {
  return { pharmaOverseasCode: codes.pharma_overseas.trim() || null, ibnSinaCode: codes.ibn_sina.trim() || null };
}

/**
 * The code boxes, side by side where there is room and one under the other on a phone. Both unless
 * `show` names fewer; the hint says either one, or both.
 */
export function PharmacyCodeBoxes({
  codes,
  disabled,
  hint = PHARMACY_CODE_HINT,
  idPrefix,
  onChange,
  show,
}: {
  codes: PharmacyCodesTyped;
  disabled: boolean;
  hint?: string;
  idPrefix: string;
  onChange: (next: PharmacyCodesTyped) => void;
  /** The boxes to draw, when not both (`pharmacyDetailsNeeded().openCodes`). */
  show?: readonly PharmacyCodeDistributor[];
}) {
  const fields = show ? PHARMACY_CODE_FIELDS.filter((field) => show.includes(field.distributor)) : PHARMACY_CODE_FIELDS;
  return (
    <div className="grid min-w-0 gap-2">
      <p className="break-words text-xs font-semibold text-slate-500">{hint}</p>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        {fields.map((field) => (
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
  openCodes,
  pin,
}: {
  codes: PharmacyCodesTyped;
  disabled: boolean;
  idPrefix: string;
  /** From `pharmacyDetailsNeeded`: false when this pharmacy already holds a code. */
  needsCode: boolean;
  /** From `pharmacyDetailsNeeded`: the code boxes still on the screen — the one it does not hold yet. */
  openCodes: readonly PharmacyCodeDistributor[];
  /** From `pharmacyDetailsNeeded`: false when this pharmacy is already pinned. */
  needsPin: boolean;
  onCodes: (next: PharmacyCodesTyped) => void;
  onPin: (next: CapturedPin | null) => void;
  pin: CapturedPin | null;
}) {
  const ask = pharmacyCodeAsk({ needsCode, openCodes });
  return (
    <div className="grid min-w-0 gap-3">
      {ask.boxes.length > 0 ? (
        <div className="grid min-w-0 gap-2">
          <p className="break-words text-sm font-black text-slate-800">Its code</p>
          {ask.saved ? <p className="break-words text-sm font-bold text-slate-700">{ask.saved}</p> : null}
          <PharmacyCodeBoxes codes={codes} disabled={disabled} hint={ask.hint ?? undefined} idPrefix={idPrefix} onChange={onCodes} show={ask.boxes} />
        </div>
      ) : (
        <p className="break-words text-sm font-bold text-slate-700">{ask.saved}</p>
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
