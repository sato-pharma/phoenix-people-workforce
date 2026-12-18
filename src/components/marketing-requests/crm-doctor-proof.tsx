import { ShieldCheck } from "lucide-react";

import { ZoomablePhoto } from "@/components/ui/zoomable-photo";
import { formatStableEnGb } from "@/lib/format/cairo-datetime";
import { PHOENIX_BUSINESS_TIME_ZONE } from "@/lib/i18n/format";
import type { CrmDoctorProofSummary, CrmDoctorValidation } from "@/lib/marketing-requests/crm-doctor-proof";

function validatedOn(value: string | null): string | null {
  const parsed = value ? new Date(value) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return null;
  return formatStableEnGb(parsed, { day: "numeric", month: "long", timeZone: PHOENIX_BUSINESS_TIME_ZONE, year: "numeric" });
}

/**
 * Customer Validation's form, in place of the camera, for a doctor a rep already validated in Phoenix CRM
 * (owner, 2026-12-15). `onCaptureHere` gives the camera back when he is seen somewhere else.
 */
export function CrmDoctorProofPanel({ onCaptureHere, proof }: { onCaptureHere: () => void; proof: CrmDoctorProofSummary }) {
  const several = proof.places.length > 1;
  return (
    <div className="border border-emerald-300 bg-emerald-50 p-3" data-testid="crm-doctor-proof">
      <p className="flex items-start gap-2 text-phx-md font-black text-emerald-900">
        <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Already validated in Phoenix CRM. No photo or location needed for the doctor.</span>
      </p>
      <ul className="mt-2 space-y-1.5">
        {proof.places.map((place) => (
          <li className="border border-emerald-200 bg-white px-2.5 py-2 text-phx-sm text-slate-700" key={`${place.capturedAt}-${place.address ?? ""}`}>
            <p className="break-words text-left font-bold text-slate-900" dir="auto">
              {[place.repName, validatedOn(place.capturedAt)].filter(Boolean).join(" · ")}
            </p>
            {place.areaName || place.address ? (
              <p className="mt-0.5 break-words">
                {/* Each part isolated: an Arabic address pulls its own street number away from it otherwise. */}
                {place.areaName ? <bdi>{place.areaName}</bdi> : null}
                {place.areaName && place.address ? " · " : null}
                {place.address ? <bdi>{place.address}</bdi> : null}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="min-w-0 break-words text-phx-sm font-semibold text-emerald-900">
          {several ? "The clinic nearest the pharmacy is used." : "Finish the pharmacy below, then press Save."}
        </p>
        <button
          className="min-h-10 shrink-0 border border-slate-300 bg-white px-3 text-phx-sm font-bold text-slate-700 hover:bg-slate-50 sm:min-h-8"
          onClick={onCaptureHere}
          type="button"
        >
          Capture here instead
        </button>
      </div>
    </div>
  );
}

/** The approver's card: who validated this doctor in Phoenix CRM, when, where, and the photo. */
export function CrmDoctorValidationCard({
  customerName,
  showPhoto = true,
  validation,
}: {
  customerName: string | null;
  /** False when the same doctor photo already stands beside the customer's on this screen. */
  showPhoto?: boolean;
  validation: CrmDoctorValidation;
}) {
  const name = validation.doctorName ?? customerName ?? "the doctor";
  const facts: Array<[string, string | null]> = [
    ["Validated by", validation.repName],
    ["On", validatedOn(validation.capturedAt)],
    ["Area", validation.areaName],
    ["Clinic address", validation.address],
  ];
  return (
    <section className="border border-emerald-300 bg-white" data-testid="crm-doctor-validation">
      <p className="flex items-start gap-1.5 bg-emerald-700 px-2.5 py-1.5 text-phx-sm font-black text-white">
        <ShieldCheck aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>Doctor validated in Phoenix CRM</span>
      </p>
      {showPhoto ? (
        validation.photoUrl ? (
          <ZoomablePhoto
            alt={`Phoenix CRM validation photo of ${name}`}
            caption={`Phoenix CRM validation · ${name}`}
            className="h-56 w-full bg-slate-50 object-contain"
            src={validation.photoUrl}
          />
        ) : (
          <p className="bg-slate-50 px-2.5 py-3 text-phx-xs font-semibold text-amber-800">The validation photo could not be opened.</p>
        )
      ) : null}
      <div className="space-y-1 border-t border-emerald-200 px-2.5 py-2">
        <p className="break-words text-left text-phx-md font-bold text-slate-900" dir="auto">{name}</p>
        <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div className="min-w-0" key={label}>
              <dt className="text-phx-xs font-bold uppercase tracking-[0.08em] text-slate-500">{label}</dt>
              <dd className="break-words text-left text-phx-sm font-semibold text-slate-900" dir="auto">{value ?? "Not recorded"}</dd>
            </div>
          ))}
        </dl>
        {validation.standsAsProof ? (
          <p className="text-phx-sm font-semibold text-emerald-800">This photo and location stand as the customer&apos;s proof, so no second photo was taken.</p>
        ) : null}
      </div>
    </section>
  );
}
