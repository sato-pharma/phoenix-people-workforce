"use client";

/**
 * Phoenix CRM — a validated PM customer's potential and the pharmacies linked to him, on his own page (owner,
 * 13 Dec 2026).
 *
 * The rep writes, once, how many prescriptions a month the customer writes for each product of his line, and
 * links at least two and up to four pharmacies within 1,500 m of one of the customer's clinics — picked from the ones the system
 * knows, or added by hand with a code (or the direct-order mark) and the location read at the pharmacy. A
 * saved figure and a linked pharmacy are kept for good: only the System Administrator changes or removes them,
 * so the rep confirms before either is saved. A direct-order pharmacy needs only its name and location; one the
 * system cannot match waits, NOT linked, for its Sato code, which the rep's manager writes — and its
 * distributor codes are then filled in from the direct-order desk (owner, 13 Dec 2026).
 *
 * 🔴 THE PHARMACIES COME FIRST (owner, 13 Dec 2026: "make him blocked to pass next step"): while the customer has
 * fewer than `PHARMACY_LINKS_MIN` LINKED pharmacies the rep's potential boxes stay shut, and the foot of the pharmacies
 * says how many he has. `saveCustomerPotential` refuses the same on the server.
 *
 * 🔴 SHOWN ONLY TO THE PEOPLE THE OWNER NAMED (`view.shown`): the rep of the territory, and the board's readers.
 * Anybody else who can open the customer — the CEO among them — sees no section at all.
 *
 * 🔴 NOTHING HERE TELLS THE REP WHY HIS LIST IS ASKED THIS (Golden Rule #1). The owner's reasoning is his own
 * and is never written on a screen: the section asks for figures and pharmacies and says nothing else.
 */

import { useMemo, useState } from "react";

import { CaptureLocation, type CapturedPin } from "@/components/phoenix-crm/capture-location";
import { crmPost, crmUrl, messageOf, useCrmGet } from "@/components/phoenix-crm/api";
import { cairoStamp, plural } from "@/components/phoenix-crm/format";
import { NO_PHARMACY_CODES, PharmacyCodeBoxes, type PharmacyCodesTyped } from "@/components/phoenix-crm/pharmacy-code-location";
import {
  CrmBlock,
  CrmButton,
  CrmCheck,
  CrmField,
  CrmLoadError,
  CrmLoading,
  CrmNote,
  CrmPill,
  CrmSaveError,
  crmInputClassName,
} from "@/components/phoenix-crm/ui";
import {
  CANNOT_CHANGE_LATER,
  DIRECT_ORDER_MANUAL_HINT,
  NO_CLINIC_FOR_PHARMACIES,
  PHARMACIES_HINT,
  PHARMACIES_TITLE,
  POTENTIAL_HINT,
  POTENTIAL_LOCKED,
  POTENTIAL_TITLE,
  SATO_CODE_EXAMPLES,
  SATO_CODE_WAITING,
  SATO_CODE_WAITING_MANAGER,
  pharmaciesStillNeededText,
} from "@/lib/phoenix-crm/customer-potential-rules";
import type { CustomerPotentialView, LinkedPharmacy, PotentialBox } from "@/lib/phoenix-crm/customer-potential-rules";

const BASE = "/api/phoenix-crm/list/potential";

type Props = { customerId: string; seatId: string; test: boolean };

/** A shop placed from its address is said to the nearest 50 m, with "about": nobody measured it at the door. */
function metersText(meters: number, about: boolean): string {
  return about ? `About ${Math.max(50, Math.round(meters / 50) * 50).toLocaleString("en-US")} m away` : `${Math.round(meters).toLocaleString("en-US")} m away`;
}

/** Digits only, at most four: the box never holds what the server would refuse. */
function digits(text: string): string {
  return text.replace(/[^\d]/g, "").slice(0, 4);
}

// ── The potential boxes ────────────────────────────────────────────────────────────────────────

function SavedBox({ box, canAdminister, onChanged, props }: { box: PotentialBox; canAdminister: boolean; onChanged: () => void; props: Props }) {
  const [editing, setEditing] = useState(false);
  const [typed, setTyped] = useState(box.rxPerMonth === null ? "" : String(box.rxPerMonth));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function administer(action: "set_potential" | "clear_potential") {
    setBusy(true);
    setError(null);
    try {
      await crmPost(`${BASE}/administer`, { ...props, action, family: box.family, rxPerMonth: typed }, "result");
      setEditing(false);
      onChanged();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-w-0 gap-2 border border-slate-200 bg-white px-3 py-2.5">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
        <p className="min-w-0 break-words text-sm font-black text-slate-950">{box.family}</p>
        <p className="text-sm font-black text-slate-950">{box.rxPerMonth ?? 0} Rx a month</p>
      </div>
      <p className="break-words text-xs font-semibold text-slate-500">
        {box.savedByName ? `Saved by ${box.savedByName}` : "Saved"}
        {box.savedAt ? ` · ${cairoStamp(box.savedAt)}` : ""}
        {box.changedAt ? ` · changed by the System Administrator ${cairoStamp(box.changedAt)}` : ""}
      </p>
      {canAdminister ? (
        editing ? (
          <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
            <CrmField htmlFor={`potential-admin-${box.family}`} label="Prescriptions a month">
              <input className={crmInputClassName} id={`potential-admin-${box.family}`} inputMode="numeric" onChange={(event) => setTyped(digits(event.target.value))} value={typed} />
            </CrmField>
            <CrmButton busy={busy} disabled={typed === ""} onClick={() => void administer("set_potential")} variant="primary">
              Save the change
            </CrmButton>
            <CrmButton disabled={busy} onClick={() => setEditing(false)} variant="ghost">
              Cancel
            </CrmButton>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <CrmButton onClick={() => setEditing(true)} size="sm">
              Change
            </CrmButton>
            <CrmButton busy={busy} onClick={() => void administer("clear_potential")} size="sm" variant="danger">
              Remove
            </CrmButton>
          </div>
        )
      ) : null}
      {error ? <CrmSaveError message={error} /> : null}
    </div>
  );
}

function PotentialSection({ onChanged, props, view }: { onChanged: () => void; props: Props; view: CustomerPotentialView }) {
  const saved = view.boxes.filter((box) => box.rxPerMonth !== null);
  const open = view.boxes.filter((box) => box.rxPerMonth === null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filled = open.filter((box) => (typed[box.family] ?? "") !== "");
  // The System Administrator fills an empty box through the same door he changes one by.
  const canWrite = view.can.fill || view.can.administer;
  // The rep's boxes stay shut until the customer has enough pharmacies; the System Administrator's door is apart.
  const locked = view.can.fill && view.pharmaciesNeeded > 0;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      if (view.can.fill) {
        await crmPost(BASE, { ...props, entries: filled.map((box) => ({ family: box.family, rxPerMonth: typed[box.family] })) }, "result");
      } else {
        for (const box of filled) {
          await crmPost(`${BASE}/administer`, { ...props, action: "set_potential", family: box.family, rxPerMonth: typed[box.family] }, "result");
        }
      }
      setTyped({});
      setConfirming(false);
      onChanged();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CrmBlock className="border-t border-slate-100" title={POTENTIAL_TITLE}>
      <div className="grid min-w-0 gap-3">
        {canWrite ? <p className="break-words text-sm font-semibold text-slate-500">{POTENTIAL_HINT}</p> : null}
        {view.boxes.length === 0 ? <CrmNote>No product of this line is on file yet.</CrmNote> : null}
        {saved.length > 0 ? (
          <div className="grid min-w-0 gap-2 sm:grid-cols-2">
            {saved.map((box) => (
              <SavedBox box={box} canAdminister={view.can.administer} key={box.family} onChanged={onChanged} props={props} />
            ))}
          </div>
        ) : null}
        {open.length > 0 && !canWrite ? (
          <p className="break-words text-sm font-semibold text-slate-500">Not filled yet: {open.map((box) => box.family).join(" · ")}</p>
        ) : null}
        {open.length > 0 && locked ? <CrmNote tone="warn">{POTENTIAL_LOCKED}</CrmNote> : null}
        {open.length > 0 && canWrite && !locked && !confirming ? (
          <>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              {open.map((box) => (
                <CrmField
                  hint={box.products.length > 1 ? box.products.join(" · ") : undefined}
                  htmlFor={`potential-${box.family}`}
                  key={box.family}
                  label={`${box.family} · Rx a month`}
                >
                  <input
                    className={crmInputClassName}
                    id={`potential-${box.family}`}
                    inputMode="numeric"
                    onChange={(event) => setTyped((current) => ({ ...current, [box.family]: digits(event.target.value) }))}
                    placeholder="0"
                    value={typed[box.family] ?? ""}
                  />
                </CrmField>
              ))}
            </div>
            <div>
              <CrmButton disabled={filled.length === 0} onClick={() => setConfirming(true)} variant="primary">
                Review and save
              </CrmButton>
            </div>
          </>
        ) : null}
        {confirming ? (
          <CrmNote title="Save these figures?" tone="warn">
            <span className="block">{filled.map((box) => `${box.family} ${typed[box.family]} Rx a month`).join(" · ")}</span>
            <span className="mt-1 block font-bold">{CANNOT_CHANGE_LATER}</span>
            <span className="mt-3 flex flex-wrap gap-2">
              <CrmButton busy={busy} onClick={() => void save()} variant="primary">
                Save for good
              </CrmButton>
              <CrmButton disabled={busy} onClick={() => setConfirming(false)}>
                Go back
              </CrmButton>
            </span>
          </CrmNote>
        ) : null}
        {error ? <CrmSaveError message={error} /> : null}
      </div>
    </CrmBlock>
  );
}

// ── The pharmacies ─────────────────────────────────────────────────────────────────────────────

function LinkedPharmacyCard({ onChanged, pharmacy, props, view }: { onChanged: () => void; pharmacy: LinkedPharmacy; props: Props; view: CustomerPotentialView }) {
  const [code, setCode] = useState("");
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const writesCode = pharmacy.directOrder && (view.can.administer || (view.can.setSatoCode && pharmacy.waitingForSatoCode));

  async function send(path: string, payload: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await crmPost(path, { ...props, ...payload }, "result");
      setCode("");
      setRemoving(false);
      onChanged();
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  }

  const codes = [pharmacy.pharmaOverseasCode ? `Pharma Overseas ${pharmacy.pharmaOverseasCode}` : null, pharmacy.ibnSinaCode ? `Ibn Sina ${pharmacy.ibnSinaCode}` : null].filter(Boolean);
  return (
    <article className="grid min-w-0 gap-2 border border-l-[3px] border-slate-200 border-l-slate-300 bg-white px-3 py-2.5">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 break-words text-sm font-black text-slate-950" dir="auto">
          {pharmacy.name}
        </p>
        <span className="flex flex-wrap gap-1">
          {pharmacy.directOrder ? <CrmPill tone="info">Direct order</CrmPill> : null}
          {pharmacy.satoCode ? <CrmPill tone="good">{pharmacy.satoCode}</CrmPill> : null}
          {pharmacy.waitingForSatoCode ? <CrmPill tone="warn">{view.can.fill ? SATO_CODE_WAITING : SATO_CODE_WAITING_MANAGER}</CrmPill> : null}
        </span>
      </div>
      <p className="break-words text-xs font-semibold text-slate-500">
        {[pharmacy.sourceText, metersText(pharmacy.distanceMeters, pharmacy.aboutDistance), ...codes, `${pharmacy.waitingForSatoCode ? "Added" : "Linked"} by ${pharmacy.linkedByName} ${cairoStamp(pharmacy.linkedAt)}`].join(" · ")}
      </p>
      {writesCode ? (
        <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <CrmField hint={`As it stands on the direct-order desk, for example ${SATO_CODE_EXAMPLES}.`} htmlFor={`sato-${pharmacy.linkId}`} label={pharmacy.satoCode ? "Change the Sato code" : "Sato code"}>
            <input autoCapitalize="characters" autoComplete="off" className={crmInputClassName} dir="ltr" id={`sato-${pharmacy.linkId}`} maxLength={40} onChange={(event) => setCode(event.target.value)} value={code} />
          </CrmField>
          <CrmButton busy={busy} disabled={code.trim() === ""} onClick={() => void send(`${BASE}/sato-code`, { linkId: pharmacy.linkId, code })} variant="primary">
            Save the code
          </CrmButton>
        </div>
      ) : null}
      {view.can.administer ? (
        removing ? (
          <CrmNote title={`Remove ${pharmacy.name} from this customer?`} tone="warn">
            <span className="mt-2 flex flex-wrap gap-2">
              <CrmButton busy={busy} onClick={() => void send(`${BASE}/administer`, { action: "remove_pharmacy", linkId: pharmacy.linkId })} variant="danger">
                Remove it
              </CrmButton>
              <CrmButton disabled={busy} onClick={() => setRemoving(false)}>
                Keep it
              </CrmButton>
            </span>
          </CrmNote>
        ) : (
          <div>
            <CrmButton onClick={() => setRemoving(true)} size="sm" variant="danger">
              Remove
            </CrmButton>
          </div>
        )
      ) : null}
      {error ? <CrmSaveError message={error} /> : null}
    </article>
  );
}

function AddPharmacies({ onChanged, props, view }: { onChanged: () => void; props: Props; view: CustomerPotentialView }) {
  const [picks, setPicks] = useState<string[]>([]);
  const [byHand, setByHand] = useState(false);
  const [name, setName] = useState("");
  const [codes, setCodes] = useState<PharmacyCodesTyped>(NO_PHARMACY_CODES);
  const [directOrder, setDirectOrder] = useState(false);
  const [pin, setPin] = useState<CapturedPin | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const manualReady = byHand && name.trim().length >= 2 && pin !== null && (directOrder || codes.pharma_overseas.trim() !== "" || codes.ibn_sina.trim() !== "");
  // A direct-order pharmacy sends no code: its codes come from the direct-order desk with its Sato code.
  const sentCodes = directOrder ? { pharmaOverseas: "", ibnSina: "" } : { pharmaOverseas: codes.pharma_overseas.trim(), ibnSina: codes.ibn_sina.trim() };
  const count = picks.length + (manualReady ? 1 : 0);
  const room = view.slotsLeft - (byHand ? 1 : 0);
  const chosenNames = useMemo(
    () => [...view.recommended.filter((entry) => picks.includes(entry.key)).map((entry) => entry.name), ...(manualReady ? [name.trim()] : [])],
    [view.recommended, picks, manualReady, name],
  );

  function toggle(key: string, next: boolean) {
    setPicks((current) => (next ? [...current, key] : current.filter((entry) => entry !== key)));
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await crmPost(
        `${BASE}/pharmacies`,
        {
          ...props,
          picks,
          manual: manualReady ? { name: name.trim(), codes: sentCodes, directOrder, pin } : undefined,
        },
        "result",
      );
      setPicks([]);
      setByHand(false);
      setName("");
      setCodes(NO_PHARMACY_CODES);
      setDirectOrder(false);
      setPin(null);
      setConfirming(false);
      onChanged();
    } catch (failure) {
      setError(messageOf(failure));
      setConfirming(false);
    } finally {
      setBusy(false);
    }
  }

  if (confirming) {
    return (
      <CrmNote title={`Link ${plural(count, "pharmacy", "pharmacies")} to this customer?`} tone="warn">
        <span className="block" dir="auto">
          {chosenNames.join(" · ")}
        </span>
        <span className="mt-1 block font-bold">{CANNOT_CHANGE_LATER}</span>
        <span className="mt-3 flex flex-wrap gap-2">
          <CrmButton busy={busy} onClick={() => void save()} variant="primary">
            Link for good
          </CrmButton>
          <CrmButton disabled={busy} onClick={() => setConfirming(false)}>
            Go back
          </CrmButton>
        </span>
      </CrmNote>
    );
  }

  return (
    <div className="grid min-w-0 gap-3">
      <p className="break-words text-sm font-semibold text-slate-500">
        {view.slotsLeft === 1 ? "Room for 1 more pharmacy." : `Room for ${view.slotsLeft} more pharmacies.`}
      </p>
      {view.recommended.length > 0 ? (
        <div className="grid min-w-0 gap-2">
          <p className="text-phx-sm font-black uppercase tracking-[0.12em] text-slate-500">Validated pharmacies within 1,500 m</p>
          {view.recommended.map((entry) => {
            const chosen = picks.includes(entry.key);
            return (
              <CrmCheck checked={chosen} disabled={!chosen && picks.length >= room} key={entry.key} onChange={(next) => toggle(entry.key, next)}>
                <span className="block break-words text-left font-black text-slate-900" dir="auto">
                  {entry.name}
                </span>
                <span className="block break-words text-xs font-semibold text-slate-500">
                  {[metersText(entry.distanceMeters, entry.aboutDistance), entry.sourceText, entry.satoCode ? `Sato code ${entry.satoCode}` : null].filter(Boolean).join(" · ")}
                </span>
                {entry.address ? (
                  <span className="block break-words text-left text-xs font-semibold text-slate-500" dir="auto">
                    {entry.address}
                  </span>
                ) : null}
              </CrmCheck>
            );
          })}
        </div>
      ) : view.offersPharmacies ? (
        <p className="break-words text-sm font-semibold text-slate-500">{"No validated pharmacy is within 1,500 m of this customer's clinics. Add one by hand."}</p>
      ) : null}
      {byHand ? (
        <div className="grid min-w-0 gap-3 border border-slate-200 bg-slate-50 px-3 py-3">
          <CrmField htmlFor="potential-manual-name" label="Pharmacy name">
            <input className={crmInputClassName} dir="auto" id="potential-manual-name" maxLength={200} onChange={(event) => setName(event.target.value)} value={name} />
          </CrmField>
          <CrmCheck checked={directOrder} onChange={setDirectOrder}>
            A direct-order pharmacy
          </CrmCheck>
          {directOrder ? (
            <p className="break-words text-xs font-semibold text-slate-600">{DIRECT_ORDER_MANUAL_HINT}</p>
          ) : (
            <PharmacyCodeBoxes codes={codes} disabled={busy} idPrefix="potential-manual" onChange={setCodes} />
          )}
          <CaptureLocation onChange={setPin} value={pin} where="pharmacy" />
          <div>
            <CrmButton
              onClick={() => {
                setByHand(false);
                setName("");
                setCodes(NO_PHARMACY_CODES);
                setDirectOrder(false);
                setPin(null);
              }}
              size="sm"
              variant="ghost"
            >
              Cancel adding by hand
            </CrmButton>
          </div>
        </div>
      ) : picks.length < view.slotsLeft ? (
        <div>
          <CrmButton onClick={() => setByHand(true)} size="sm">
            Add a pharmacy by hand
          </CrmButton>
        </div>
      ) : null}
      <div>
        <CrmButton disabled={count === 0 || (byHand && !manualReady)} onClick={() => setConfirming(true)} variant="primary">
          Review and link
        </CrmButton>
      </div>
      {error ? <CrmSaveError message={error} /> : null}
    </div>
  );
}

function PharmaciesSection({ onChanged, props, view }: { onChanged: () => void; props: Props; view: CustomerPotentialView }) {
  const canLink = view.can.link && view.hasClinic && view.slotsLeft > 0;
  return (
    <CrmBlock className="border-t border-slate-100" title={PHARMACIES_TITLE}>
      <div className="grid min-w-0 gap-3">
        {view.can.link ? <p className="break-words text-sm font-semibold text-slate-500">{PHARMACIES_HINT}</p> : null}
        {view.pharmacies.length > 0 ? (
          <div className="grid min-w-0 gap-2">
            {view.pharmacies.map((pharmacy) => (
              <LinkedPharmacyCard key={pharmacy.linkId} onChanged={onChanged} pharmacy={pharmacy} props={props} view={view} />
            ))}
          </div>
        ) : !view.can.link ? (
          <p className="break-words text-sm font-semibold text-slate-500">No pharmacy linked yet.</p>
        ) : null}
        {view.can.link && !view.hasClinic ? <CrmNote>{NO_CLINIC_FOR_PHARMACIES}</CrmNote> : null}
        {canLink ? <AddPharmacies onChanged={onChanged} props={props} view={view} /> : null}
        {view.can.fill && view.pharmaciesNeeded > 0 ? <CrmNote tone="warn">{pharmaciesStillNeededText(view.pharmacies.filter((pharmacy) => !pharmacy.waitingForSatoCode).length)}</CrmNote> : null}
      </div>
    </CrmBlock>
  );
}

export function CustomerPotential({ customerId, seatId, test }: Props) {
  const resource = useCrmGet<CustomerPotentialView>(crmUrl(BASE, { customerId, seatId, test }), "potential");
  const props = { customerId, seatId, test };
  if (resource.error && !resource.data) return <CrmLoadError message={resource.error} onRetry={resource.reload} />;
  if (!resource.data) return resource.loading ? <CrmLoading label="Loading the customer's potential" /> : null;
  const view = resource.data;
  if (!view.shown || !view.applies) return null;
  return (
    <>
      <PotentialSection onChanged={resource.reload} props={props} view={view} />
      <PharmaciesSection onChanged={resource.reload} props={props} view={view} />
    </>
  );
}
