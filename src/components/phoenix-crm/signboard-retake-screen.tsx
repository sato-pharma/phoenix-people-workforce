"use client";

/**
 * Phoenix CRM — "Retake the signboard photo" for a place the system sent back to its rep (2026-10-18).
 *
 * The audit of the places filed "Not readable" found photos that do not show the customer's name at
 * all — a hospital front, a bare door, a blurred street — and only a new photo of that door can fix
 * one. The rep reads WHY on the place (`signboardRetake`), photographs the nameplate here, and the new
 * photo is read on the spot by the same scanner a new place meets: a photo with no readable name is
 * refused with what to fix, and the third is saved for the Super Admin. The location never moves.
 *
 * One form, two doors: the clinic's card on the List (`SignboardRetakeScreen`), and the day screen right after
 * a visit to that clinic is saved (owner, 25 Dec 2026, "Show it on the visit": `SignboardRetakeForm`).
 */

import { useState } from "react";

import { crmPost, errorCodeOf, messageOf } from "@/components/phoenix-crm/api";
import { releaseCapturedPhoto } from "@/components/phoenix-crm/captured-photo";
import type { ListNotice, ListScreenBase } from "@/components/phoenix-crm/list-screens";
import { LivePhotoCapture, type CapturedPhoto } from "@/components/phoenix-crm/live-photo-capture";
import { CrmBackBar, CrmBlock, CrmButton, CrmNote, CrmPanel } from "@/components/phoenix-crm/ui";
import { useBrowserNamed } from "@/components/phoenix-crm/use-browser-name";
import { NAMEPLATE_FRAME_NOTE } from "@/lib/phoenix-crm/entry-rules";
import { SIGN_PHOTO_BUTTON } from "@/lib/phoenix-crm/sign-photo-request";

type RetakeSaved = { placeId: string; customerId: string; confirmed: boolean; message: string };

export function SignboardRetakeForm({
  address,
  advice,
  backLabel,
  customerName,
  onBack,
  onDone,
  placeId,
  seatId,
  test,
}: {
  address: string | null;
  /** What to photograph differently: the request's own sentence. */
  advice: string;
  backLabel: string;
  customerName: string;
  onBack: () => void;
  onDone: (notice: ListNotice) => void;
  placeId: string;
  seatId: string;
  test: boolean;
}) {
  const browserNamed = useBrowserNamed();
  const [photo, setPhoto] = useState<CapturedPhoto | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    if (saving || !photo) return;
    setSaving(true);
    setProblem(null);
    try {
      const saved = await crmPost<RetakeSaved>(
        "/api/phoenix-crm/list/places/signboard",
        {
          placeId,
          seatId,
          test,
          photoPath: photo.path,
          shutterLat: photo.shutterLat,
          shutterLon: photo.shutterLon,
          shutterAccuracyMeters: photo.shutterAccuracyMeters,
          shutterCapturedAt: photo.shutterCapturedAt,
        },
        "place",
      );
      releaseCapturedPhoto(photo);
      onDone({ tone: saved.confirmed ? "good" : "info", title: `New signboard photo saved: ${customerName}`, message: saved.message });
    } catch (error) {
      // A photo the scanner refused (or a slot that cannot be used again) is spent: the rep reads why,
      // and the camera opens again for the next try.
      if ((errorCodeOf(error) ?? "").startsWith("phoenix_crm_photo_")) {
        releaseCapturedPhoto(photo);
        setPhoto(null);
      }
      setProblem(messageOf(error));
      setSaving(false);
    }
  }

  return (
    <CrmPanel>
      <CrmBackBar backLabel={backLabel} onBack={onBack} title={SIGN_PHOTO_BUTTON} />
      <CrmBlock>
        <p className="break-words text-base font-black text-slate-950">
          <span dir="auto">{customerName}</span>
        </p>
        {address ? <p className="mt-0.5 break-words text-xs font-semibold text-slate-600">{address}</p> : null}
        <CrmNote className="mt-3" title="Why a new photo is needed" tone="warn">
          {advice}
        </CrmNote>
        <div className="mt-3">
          <LivePhotoCapture
            disabled={saving}
            frameGuide={{ note: NAMEPLATE_FRAME_NOTE }}
            hint="Stand at this place's own door and photograph the customer's nameplate, close enough that the name fills the box. The location stays as it was validated."
            onChange={(next) => {
              setPhoto(next);
              setProblem(null);
            }}
            purpose="place"
            seatId={seatId}
            test={test}
            title={`Phoenix CRM customer: ${customerName}`}
            value={photo}
          />
        </div>
        {problem ? (
          <CrmNote className="mt-3" tone="bad">
            {browserNamed(problem)}
          </CrmNote>
        ) : null}
        <div className="mt-3 grid gap-2 sm:flex sm:flex-wrap">
          <CrmButton busy={saving} disabled={!photo} onClick={() => void save()} variant="primary">
            Save the new photo
          </CrmButton>
          <CrmButton disabled={saving} onClick={onBack}>
            Cancel
          </CrmButton>
        </div>
      </CrmBlock>
    </CrmPanel>
  );
}

/** The List's door: the clinic read from the list on screen, and refused when it is no longer waiting. */
export function SignboardRetakeScreen({
  customerId,
  onBack,
  onDone,
  placeId,
  refreshing,
  seatId,
  test,
  view,
}: ListScreenBase & {
  customerId: string;
  onBack: () => void;
  onDone: (notice: ListNotice) => void;
  placeId: string;
}) {
  const customer = view.customers.find((entry) => entry.customerId === customerId) ?? null;
  const place = customer?.places.find((entry) => entry.placeId === placeId) ?? null;

  if (!customer || !place || !place.signboardRetake || !view.canEdit) {
    return (
      <CrmPanel>
        <CrmBackBar backLabel="Customer" onBack={onBack} title={SIGN_PHOTO_BUTTON} />
        <CrmBlock>
          <p className="text-sm font-medium leading-6 text-slate-600">
            {refreshing ? "Loading the list." : "This place is not waiting for a new signboard photo."}
          </p>
        </CrmBlock>
      </CrmPanel>
    );
  }

  return (
    <SignboardRetakeForm
      address={place.address}
      advice={place.signboardRetake}
      backLabel="Customer"
      customerName={customer.name}
      onBack={onBack}
      onDone={onDone}
      placeId={placeId}
      seatId={seatId}
      test={test}
    />
  );
}
