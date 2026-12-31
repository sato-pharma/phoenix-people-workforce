import { CheckCircle2 } from "lucide-react";

/** Beside a pharmacy the save validates as it stands (owner, 24 Dec 2026: "no need to validate it again"). */
export function PharmacyOnRecordNote() {
  return (
    <p className="flex items-start gap-1.5 text-phx-sm font-bold text-emerald-700">
      <CheckCircle2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="min-w-0">Validated. Its location and its code are on file. No photo needed.</span>
    </p>
  );
}

/** Customer Validation: a pharmacy added with everything on file. Nothing to fill; its details open only to change them. */
export function PharmacyOnRecordCard({ codes, name, onEdit }: { codes: readonly string[]; name: string; onEdit: () => void }) {
  return (
    <div className="flex flex-col gap-3 border border-emerald-200 bg-emerald-50/60 p-3 sm:flex-row sm:items-center sm:justify-between" data-testid="pharmacy-on-record">
      <div className="min-w-0 space-y-1">
        <p className="break-words text-left text-phx-md font-bold text-slate-900">
          <bdi>{name}</bdi>
        </p>
        <p className="break-words text-phx-sm font-semibold text-slate-600">{codes.join(" · ")}</p>
        <PharmacyOnRecordNote />
      </div>
      <button
        className="min-h-10 shrink-0 border border-slate-300 bg-white px-3 text-phx-sm font-bold text-slate-700 hover:bg-slate-50 sm:min-h-8"
        onClick={onEdit}
        type="button"
      >
        Edit details
      </button>
    </div>
  );
}
