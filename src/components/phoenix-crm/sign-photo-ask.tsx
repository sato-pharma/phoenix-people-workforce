"use client";

/**
 * Phoenix CRM — "New signboard photo needed" on the rep's visit (owner, 25 Dec 2026: "Show it on the visit").
 *
 * Said on the visit form, asked for once the visit is saved: no step and no press is added to the visit, and
 * nothing he has written is left behind to take a photo. Why it is here at all: sign-photo-request.ts.
 */

import { CrmButton, CrmNote } from "@/components/phoenix-crm/ui";
import {
  SIGN_PHOTO_AFTER_THE_VISIT,
  SIGN_PHOTO_BUTTON,
  SIGN_PHOTO_NEEDED_TITLE,
  signPhotoRequestsOf,
  type PlaceWithSignPhotoRequest,
  type SignPhotoRequest,
} from "@/lib/phoenix-crm/sign-photo-request";

/** On the visit form, under the customer's name. Nothing for a customer whose clinics wait on no photo. */
export function SignPhotoOnVisit({ places }: { places: ReadonlyArray<PlaceWithSignPhotoRequest> }) {
  return signPhotoRequestsOf(places).map((request) => (
    <CrmNote className="mt-2" key={request.placeId} title={SIGN_PHOTO_NEEDED_TITLE} tone="warn">
      {request.where ? (
        <span className="block break-words font-black">
          <span dir="auto">{request.where}</span>
        </span>
      ) : null}
      <span className="block">{request.advice}</span>
      <span className="mt-1 block">{SIGN_PHOTO_AFTER_THE_VISIT}</span>
    </CrmNote>
  ));
}

/** On the day screen, right after the visit is saved: he is still at the door, and the visit is already safe. */
export function SignPhotoAfterVisit({ customerName, onTake, requests }: { customerName: string; onTake: (request: SignPhotoRequest) => void; requests: ReadonlyArray<SignPhotoRequest> }) {
  return requests.map((request) => (
    <CrmNote className="mt-2" key={request.placeId} title={SIGN_PHOTO_NEEDED_TITLE} tone="warn">
      <span className="block break-words font-black">
        <span dir="auto">{request.where ?? customerName}</span>
      </span>
      <span className="block">{request.advice}</span>
      <CrmButton className="mt-2" onClick={() => onTake(request)} size="sm" variant="primary">
        {SIGN_PHOTO_BUTTON}
      </CrmButton>
    </CrmNote>
  ));
}
