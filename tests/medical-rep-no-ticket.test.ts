import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { GooglePointAnswer } from "../src/lib/google-maps/server.ts";
import {
  validateMedicalRepSimpleExpenseInput,
  type MedicalRepSimpleExpenseAttachment,
} from "../src/lib/outstation/medical-rep-expenses.ts";
import { NO_TICKET_PLACE_REQUIRED_MESSAGE, priceMedicalRepNoTicketFare } from "../src/lib/outstation/medical-rep-no-ticket.ts";
import { NoTicketFareUnavailableError, noTicketFareRecord, resolveNoTicketFare } from "../src/lib/outstation/train-fare.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * A MEDICAL REP CAN SAY "NO TICKET", AND THE TRIP IS PAID THE FARE A DISTRICT MANAGER'S NO-TICKET TRIP IS
 * PAID (owner, 2026-12-15: "in med rep outstation expenses make an option no ticket that calculates like
 * it does with DMs, only if no ticket").
 *
 * Pins: one fare calculation for both roles; the typed amounts never reaching a No-ticket claim; the
 * Ticket form unchanged; a trip that cannot be priced refused with words the rep can act on; and the
 * preview route gated before its billable map lookup.
 */

const HOME = { latitude: 30.0444, longitude: 31.2357 };
const ASYUT = { lat: 27.1809, lng: 31.1837 };
const found = (point: { lat: number; lng: number }) => async (): Promise<GooglePointAnswer> => ({ ...point, status: "found" });

const photo: MedicalRepSimpleExpenseAttachment = {
  bytes: Buffer.from("jpeg"),
  contentType: "image/jpeg",
  fileName: "trip.jpg",
  size: 4,
};
const base = {
  attachments: [photo, { ...photo, bytes: Buffer.from("more"), fileName: "trip-2.jpg" }],
  goTicketAmount: 900,
  notes: "Hospital visits",
  returnTicketAmount: 900,
  toLocation: "Asyut",
  toPlaceId: "ChIJasyut",
  tripEndDate: "2026-12-14",
  tripStartDate: "2026-12-14",
};

const source = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8")).replaceAll("\r\n", "\n");

async function sameFareAsAManager() {
  const asked: string[] = [];
  const fare = await priceMedicalRepNoTicketFare({
    home: HOME,
    locatePlace: async (placeId) => {
      asked.push(placeId);
      return { ...ASYUT, status: "found" };
    },
    placeId: "  ChIJasyut ",
  });
  assert.deepEqual(asked, ["ChIJasyut"], "the chosen place is looked up, once");
  assert.equal(fare.oneWayFare, 210);
  assert.equal(fare.totalFare, 420, "HEADLINE: the fixed fare, there and back");

  const manager = resolveNoTicketFare({ destination: { latitude: ASYUT.lat, longitude: ASYUT.lng }, home: HOME });
  assert.equal(manager.status, "priced");
  if (manager.status === "priced") {
    assert.deepEqual(fare, noTicketFareRecord(manager), "HEADLINE: the rep's fare is the district manager's, to the station");
  }
}

async function refusals() {
  const refused = async (input: Parameters<typeof priceMedicalRepNoTicketFare>[0], words: RegExp) => {
    await assert.rejects(priceMedicalRepNoTicketFare(input), (error: unknown) => {
      assert.ok(error instanceof NoTicketFareUnavailableError, "a refusal the routes answer as a 400, never a fault");
      assert.match(error.message, words);
      assert.doesNotMatch(error.message, /Fuel/, "a rep's form has no Fuel, so he is never told to choose it");
      return true;
    });
  };
  for (const placeId of [null, undefined, "", "   "]) {
    await refused(
      { home: HOME, locatePlace: () => assert.fail("no place chosen: the map is never asked"), placeId },
      new RegExp(NO_TICKET_PLACE_REQUIRED_MESSAGE.slice(0, 40)),
    );
  }
  await refused({ home: null, locatePlace: found(ASYUT), placeId: "x" }, /home location is not on file.*Choose Ticket\./);
  await refused({ home: HOME, locatePlace: found({ lat: 30.05, lng: 31.24 }), placeId: "x" }, /same station.*Choose Ticket\./);
  await refused({ home: HOME, locatePlace: async () => ({ status: "failed" }), placeId: "x" }, /Try again/);
  await refused({ home: HOME, locatePlace: async () => ({ status: "none" }), placeId: "x" }, /no longer on the map/);

  // The manager's form keeps its own words.
  const manager = resolveNoTicketFare({ destination: { latitude: ASYUT.lat, longitude: ASYUT.lng }, home: null });
  assert.match(manager.status === "unavailable" ? manager.reason : "", /Choose Fuel or Ticket\.$/);
}

function typedAmounts() {
  const noTicket = validateMedicalRepSimpleExpenseInput({ ...base, noTicket: true });
  assert.equal(noTicket.noTicket, true);
  assert.deepEqual(
    [noTicket.goTicketAmount, noTicket.returnTicketAmount, noTicket.ticketAmount],
    [0, 0, 0],
    "HEADLINE: amounts sent with a No-ticket trip are dropped, never claimed",
  );
  // Photos are optional with No ticket (owner, 2026-12-27: "make photos optional for no ticket").
  for (const attachments of [[], [photo]]) {
    assert.equal(
      validateMedicalRepSimpleExpenseInput({ ...base, attachments, noTicket: true }).attachments.length,
      attachments.length,
      "HEADLINE: a No-ticket trip is sent with no photo, or with one",
    );
    assert.throws(
      () => validateMedicalRepSimpleExpenseInput({ ...base, attachments, noTicket: false }),
      /at least 2 photos are required/i,
      "a Ticket trip still needs two",
    );
  }
  assert.throws(
    () => validateMedicalRepSimpleExpenseInput({ ...base, attachments: [{ ...photo, contentType: "application/pdf" }], noTicket: true }),
    /must be a photo/i,
    "what is added is still a photo",
  );

  // Ticket is the form as it always was, said or not said.
  for (const mode of [undefined, false]) {
    const ticket = validateMedicalRepSimpleExpenseInput({ ...base, noTicket: mode });
    assert.equal(ticket.noTicket, false);
    assert.equal(ticket.ticketAmount, 1800);
    assert.throws(
      () => validateMedicalRepSimpleExpenseInput({ ...base, goTicketAmount: 0, noTicket: mode, returnTicketAmount: 0 }),
      /at least one ticket amount is required/i,
    );
  }
}

function savedClaim() {
  const service = source("src/lib/outstation/service.ts");
  const start = service.indexOf("export async function submitMedicalRepSimpleExpenseRequest(");
  const end = service.indexOf("\nexport ", start + 10);
  assert.ok(start > 0 && end > start);
  const submit = service.slice(start, end);

  const priced = submit.indexOf("await priceMedicalRepNoTicketFare(");
  assert.ok(priced > 0, "the server prices the trip itself when the claim is sent");
  assert.ok(priced < submit.indexOf("assertNoDuplicateTicket("), "priced before the same-ticket guard, which compares the fare");
  assert.ok(priced < submit.indexOf("uploadOutstationTicketAttachments("), "a trip that cannot be priced stores no photo");
  for (const line of [
    "const noTicketFare = normalized.noTicket",
    "const ticketAmount = noTicketFare ? roundMoney(noTicketFare.totalFare) : normalized.ticketAmount;",
    "claimed_total_amount: ticketAmount,",
    "expected_total_amount: ticketAmount,",
    "go_ticket_amount: goTicketAmount,",
    "return_ticket_amount: returnTicketAmount,",
    "ticket_amount: ticketAmount,",
    "no_ticket_fare: noTicketFare,",
    'transportation_type: noTicketFare ? "no_ticket" : "other",',
    "allowance_amount: 0,",
    'status: "submitted",',
  ]) {
    assert.ok(submit.includes(line), `the saved claim carries: ${line}`);
  }

  const submitRoute = source("app/api/outstation/medical-rep-expenses/route.ts");
  assert.match(submitRoute, /ticketMode: z\.enum\(\["ticket", "no_ticket"\]\)\.optional\(\)/);
  assert.match(submitRoute, /noTicket: fields\.ticketMode === "no_ticket"/);
  assert.match(submitRoute, /instanceof NoTicketFareUnavailableError\) return 400;/);
}

function previewRouteAndForm() {
  const route = source("app/api/outstation/medical-rep-no-ticket-fare/route.ts");
  const handler = route.slice(route.indexOf("export async function GET"));
  const quote = handler.indexOf("quoteMedicalRepNoTicketFare(");
  const permission = handler.indexOf('assertPermission(access, "outstation", "create")');
  const role = handler.indexOf("isMedicalRepExpenseViewer(access)");
  assert.ok(permission > 0 && role > permission && quote > role, "both gates run before the billable map lookup");
  assert.match(handler, /instanceof NoTicketFareUnavailableError[\s\S]{0,200}status: 400/);

  const form = source("src/components/employee-portal/medical-rep-expenses.tsx");
  assert.match(form, /useState\(false\);\s*const \[fareQuote/, "Ticket is the form's starting choice");
  const start = form.indexOf("function NoTicketFarePanel(");
  const panel = form.slice(start, form.indexOf("\nfunction ", start + 10));
  assert.ok(start > 0 && panel.length > 200);
  assert.doesNotMatch(panel, /<input|<Input|onChange/, "the fixed fare is shown, never typed");
  assert.match(form, /if \(fareRequestRef\.current === requestId\) setFareQuote\(next\);/, "a late answer for another place is dropped");
}

export async function runMedicalRepNoTicketTests() {
  await sameFareAsAManager();
  await refusals();
  typedAmounts();
  savedClaim();
  previewRouteAndForm();
}
