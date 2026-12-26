import assert from "node:assert/strict";

import { readFileSync } from "node:fs";

import {
  MEDICAL_REP_MAX_PHOTOS,
  MEDICAL_REP_MIN_PHOTOS,
  isSameMedicalRepFile,
  medicalRepPhotoProblem,
  medicalRepRepeatedFileProblem,
  validateMedicalRepOtherExpenseInput,
  validateMedicalRepSimpleExpenseInput,
  type MedicalRepSimpleExpenseAttachment,
} from "../src/lib/outstation/medical-rep-expenses.ts";
import { dataUrlToBlob } from "../src/components/outstation/prepare-ticket-attachment.ts";

const attachment: MedicalRepSimpleExpenseAttachment = {
  bytes: Buffer.from("ticket"),
  contentType: "image/jpeg",
  fileName: "ticket.jpg",
  size: 6,
};
/** A different photo: same type and length, other content. */
const secondPhoto: MedicalRepSimpleExpenseAttachment = { ...attachment, bytes: Buffer.from("return"), fileName: "return.jpg" };

/**
 * ONE CLAIM NEVER CARRIES THE SAME PHOTO TWICE (owner, 2026-12-15: "make the rep expense form refuse the
 * same photo twice"). One photo added twice passed the two-photo minimum, on three claims waiting that
 * day. Judged by content, never by name; the form and the server share one comparison.
 */
function samePhotoTwiceIsRefused() {
  const trip = {
    goTicketAmount: 120,
    notes: "Doctor visit",
    returnTicketAmount: 130,
    toLocation: "Mansoura Hospital",
    tripEndDate: "2026-05-19",
    tripStartDate: "2026-05-19",
  };
  const renamed = { ...attachment, bytes: Buffer.from("ticket"), fileName: "IMG_0002.jpg" };
  for (const noTicket of [false, true]) {
    assert.throws(
      () => validateMedicalRepSimpleExpenseInput({ ...trip, attachments: [attachment, renamed], noTicket }),
      /same photo is attached twice — every photo must be a different one/,
      "a new name does not make it a second photo",
    );
    assert.throws(
      () => validateMedicalRepSimpleExpenseInput({ ...trip, attachments: [attachment, secondPhoto, renamed], noTicket }),
      /same photo is attached twice/,
      "refused even when two other photos already meet the minimum",
    );
  }
  assert.equal(
    validateMedicalRepSimpleExpenseInput({ ...trip, attachments: [attachment, { ...secondPhoto, fileName: "ticket.jpg" }] }).attachments.length,
    2,
    "two different photos that share a name and a size both stay",
  );

  const invoice = { amount: 350, expenseDate: "2026-11-20", notes: "Printing" };
  assert.throws(
    () => validateMedicalRepOtherExpenseInput({ ...invoice, attachments: [attachment, renamed] }, "2026-11-23"),
    /same file is attached twice — every file must be a different one/,
  );
  assert.equal(validateMedicalRepOtherExpenseInput({ ...invoice, attachments: [attachment, secondPhoto] }, "2026-11-23").attachments.length, 2);

  assert.equal(isSameMedicalRepFile(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3])), false, "a longer file is another file");
  assert.equal(medicalRepRepeatedFileProblem([], "photo"), null);

  const form = readFileSync(new URL("../src/components/employee-portal/medical-rep-expenses.tsx", import.meta.url), "utf8");
  assert.ok(form.includes("isSameMedicalRepFile("), "the form compares with the server's own function");
  assert.match(form, /readNewFile\(shrunk, file\.name, \[\.\.\.attachments, \.\.\.added\], "photo"\)/, "a photo is compared with those on the form and those in the same pick");
  assert.match(form, /readNewFile\(ready, file\.name, \[\.\.\.invoices, \.\.\.added\], "file"\)/);
}

/**
 * A PICKED PHOTO IS NEVER TURNED BACK INTO A FILE THROUGH fetch() (17 Nov 2026). The app's
 * Content-Security-Policy has no `data:` under connect-src, so `fetch(dataUrl)` was refused with
 * "Failed to fetch" for every rep's photo, and with two photos required no traveling claim could go.
 */
async function photoDecodesWithoutFetch() {
  const jpegHeader = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const dataUrl = `data:image/jpeg;base64,${Buffer.from(jpegHeader).toString("base64")}`;
  const blob = dataUrlToBlob(dataUrl);
  assert.equal(blob.type, "image/jpeg");
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), jpegHeader);

  const plain = dataUrlToBlob("data:text/plain,Hello%20Nora");
  assert.equal(plain.type, "text/plain");
  assert.equal(await plain.text(), "Hello Nora");

  assert.equal(dataUrlToBlob(`data:;base64,${Buffer.from(jpegHeader).toString("base64")}`).type, "image/jpeg");
  assert.throws(() => dataUrlToBlob("not a data address"), /could not be prepared/);
  assert.throws(() => dataUrlToBlob("data:image/jpeg;base64,@@@"), /could not be prepared/);

  const form = readFileSync(
    new URL("../src/components/employee-portal/medical-rep-expenses.tsx", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    form,
    /fetch\(\s*prepared\.dataUrl|fetch\(\s*[`"']data:/,
    "the rep's photo must never go through fetch() of a data: address — the security policy refuses it",
  );
  assert.match(form, /dataUrlToBlob\(prepared\.dataUrl\)/);
}

export async function runMedicalRepExpensesTests() {
  await photoDecodesWithoutFetch();
  samePhotoTwiceIsRefused();
  const normalized = validateMedicalRepSimpleExpenseInput({
    attachments: [attachment, secondPhoto],
    goTicketAmount: 120,
    notes: "Doctor visit in assigned territory",
    returnTicketAmount: 130,
    toLocation: "Mansoura Hospital",
    tripEndDate: "2026-05-19",
    tripStartDate: "2026-05-19",
  });

  assert.equal(normalized.toLocation, "Mansoura Hospital");
  assert.equal(normalized.ticketAmount, 250);
  assert.equal(normalized.notes, "Doctor visit in assigned territory");

  // AT LEAST TWO PHOTOS, EVERY ONE AN IMAGE, AT MOST SIX (owner, 2026-11-11: "upload photo or
  // multiple and all required", answered "Minimum two photos") — replaces the 2026-10-01 rule that
  // the upload was optional.
  const base = {
    goTicketAmount: 120,
    notes: "Doctor visit",
    returnTicketAmount: 130,
    toLocation: "Mansoura Hospital",
    tripEndDate: "2026-05-19",
    tripStartDate: "2026-05-19",
  };
  assert.throws(
    () => validateMedicalRepSimpleExpenseInput({ ...base, attachments: [] }),
    /at least 2 photos are required/i,
    "a claim with no photo must be refused",
  );
  assert.throws(
    () =>
      validateMedicalRepSimpleExpenseInput({
        ...base,
        attachments: undefined as unknown as MedicalRepSimpleExpenseAttachment[],
      }),
    /at least 2 photos are required/i,
    "a client that posts no attachments field must be refused, never waved through",
  );
  assert.throws(
    () => validateMedicalRepSimpleExpenseInput({ ...base, attachments: [attachment] }),
    /add 1 more/i,
    "one photo is not enough — the minimum is two",
  );
  assert.throws(
    () =>
      validateMedicalRepSimpleExpenseInput({
        ...base,
        attachments: [attachment, { ...attachment, contentType: "application/pdf", fileName: "ticket.pdf" }],
      }),
    /must be a photo/i,
    "every attachment must be a photo",
  );
  assert.throws(
    () => validateMedicalRepSimpleExpenseInput({ ...base, attachments: Array(MEDICAL_REP_MAX_PHOTOS + 1).fill(attachment) }),
    /must be 6 or fewer/i,
  );
  assert.equal(MEDICAL_REP_MIN_PHOTOS, 2, "the owner's minimum is two photos");
  assert.equal(
    validateMedicalRepSimpleExpenseInput({ ...base, attachments: [attachment, { ...secondPhoto, contentType: "image/png" }] })
      .attachments.length,
    2,
  );
  assert.equal(medicalRepPhotoProblem([{ contentType: "image/jpeg" }, { contentType: "image/png" }], { noTicket: false }), null);

  // The form's Submit reads the SAME rule, so it cannot send a claim the server refuses.
  const form = readFileSync(
    new URL("../src/components/employee-portal/medical-rep-expenses.tsx", import.meta.url),
    "utf8",
  );
  assert.ok(form.includes("medicalRepPhotoProblem("), "the form must judge photos with the server's own rule");
  assert.ok(form.includes("!photoProblem &&"), "Submit must stay locked until the photos are enough");
  assert.match(form, /medicalRepPhotoProblem\([\s\S]{0,120}\{ noTicket \},?\s*\)/, "the form tells the rule which choice the rep made");
  assert.match(form, /noTicket \? "Photos \(optional\)" : `Photos \(at least/, "the upload is optional with No ticket only");

  assert.throws(
    () =>
      validateMedicalRepSimpleExpenseInput({
        attachments: [attachment, secondPhoto],
        goTicketAmount: 0,
        notes: "",
        returnTicketAmount: 0,
        toLocation: "Mansoura Hospital",
        tripEndDate: "2026-05-19",
        tripStartDate: "2026-05-19",
      }),
    /note is required/i,
  );

  assert.throws(
    () =>
      validateMedicalRepSimpleExpenseInput({
        attachments: [attachment, secondPhoto],
        goTicketAmount: 120,
        notes: "Doctor visit",
        returnTicketAmount: 130,
        toLocation: "Mansoura Hospital",
        tripEndDate: "2026-05-18",
        tripStartDate: "2026-05-19",
      }),
    /to date must be after from date/i,
  );

  assert.throws(
    () =>
      validateMedicalRepSimpleExpenseInput({
        attachments: [attachment, secondPhoto],
        goTicketAmount: -1,
        notes: "Doctor visit",
        returnTicketAmount: 130,
        toLocation: "Mansoura Hospital",
        tripEndDate: "2026-05-19",
        tripStartDate: "2026-05-19",
      }),
    /cannot be negative/i,
  );
}
