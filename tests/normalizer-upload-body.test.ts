// The Source Normalizer's upload door: a cut-off or oversize upload is refused in plain words.
//
// Owner, 12 Dec 2026, on /sales/normalizer: "Failed to parse body as FormData." The routes sat behind
// proxy.ts, which cuts a body at 10 MB, and the Normalizer takes up to 12 sheets in one upload. The
// routes are now out of the proxy matcher (pinned by tests/proxy-upload-body-limit.test.ts), and every
// one reads its form through readNormalizerUploadForm, which holds the ceiling and the wording.

import assert from "node:assert/strict";

import { SalesWorkflowError } from "../src/lib/sales/contracts.ts";
import {
  NORMALIZER_UPLOAD_MAX_BYTES,
  normalizerUploadLengthRefusal,
  readNormalizerUploadForm,
} from "../src/lib/sales/normalizer/upload-body.ts";

const BOUNDARY = "----phoenixtest";

function multipart(fileBytes: string): string {
  return [
    `--${BOUNDARY}`,
    'Content-Disposition: form-data; name="distributorCode"',
    "",
    "PS",
    `--${BOUNDARY}`,
    'Content-Disposition: form-data; name="file"; filename="sales.xlsx"',
    "Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "",
    fileBytes,
    `--${BOUNDARY}--`,
    "",
  ].join("\r\n");
}

function upload(body: string, headers: Record<string, string> = {}): Request {
  return new Request("https://phoenix.test/api/sales/normalizer/preview", {
    method: "POST",
    headers: { "content-type": `multipart/form-data; boundary=${BOUNDARY}`, ...headers },
    body,
  });
}

async function refusal(request: Request): Promise<SalesWorkflowError> {
  try {
    await readNormalizerUploadForm(request);
  } catch (error) {
    assert.ok(error instanceof SalesWorkflowError, `expected a refusal in words, got ${String(error)}`);
    return error;
  }
  assert.fail("the upload was read although it should have been refused");
}

export async function runNormalizerUploadBodyTests() {
  // A whole upload is read as it always was.
  const form = await readNormalizerUploadForm(upload(multipart("PK-sheet-bytes")));
  assert.equal(form.get("distributorCode"), "PS");
  const file = form.get("file");
  assert.ok(file instanceof File && file.name === "sales.xlsx", "the sheet arrives as a file");

  // An upload cut off on the way (what the proxy's 10 MB copy did) is refused in plain words, and the
  // platform's own text never reaches the screen.
  const whole = multipart("PK-sheet-bytes-".repeat(200));
  const cut = await refusal(upload(whole.slice(0, Math.floor(whole.length / 2))));
  assert.equal(cut.code, "upload_unreadable");
  assert.equal(cut.status, 400);
  assert.match(cut.message, /did not arrive whole/);
  assert.ok(!/FormData/i.test(cut.message), "the person never reads the platform's own error text");

  // Over the ceiling, refused on the declared length before a byte is read.
  const over = await refusal(upload(multipart("x"), { "content-length": String(NORMALIZER_UPLOAD_MAX_BYTES + 1) }));
  assert.equal(over.code, "upload_too_large");
  assert.equal(over.status, 413);
  assert.match(over.message, /up to 100 MB/);

  // The ceiling sits well above the proxy's 10 MB copy limit, or leaving the proxy would have bought nothing.
  assert.ok(NORMALIZER_UPLOAD_MAX_BYTES > 10 * 1024 * 1024);
  assert.equal(normalizerUploadLengthRefusal(String(NORMALIZER_UPLOAD_MAX_BYTES)), null, "exactly the ceiling is allowed");
  assert.equal(normalizerUploadLengthRefusal(null), null, "no declared length is not a refusal");
  assert.equal(normalizerUploadLengthRefusal("11534336"), null, "an 11 MB upload, the size that used to fail, is allowed");
}
