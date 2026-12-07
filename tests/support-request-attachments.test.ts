import assert from "node:assert/strict";

import { GET as attachmentGet } from "../app/api/support/requests/[id]/attachments/[fileId]/route.ts";
import { POST as uploadUrlPost } from "../app/api/support/requests/attachments/upload-url/route.ts";
import { createAccessContext, normalizeHrId } from "../src/lib/auth/permissions.ts";
import {
  SUPPORT_ATTACHMENT_BUCKET,
  SUPPORT_ATTACHMENT_MAX_BYTES,
  buildSupportAttachmentPath,
  isOwnSupportAttachmentPath,
  parseSupportAttachmentPath,
  storedSupportAttachment,
  supportAttachmentContentType,
  supportAttachmentHref,
  supportAttachmentProblem,
  supportAttachmentViews,
} from "../src/lib/support-requests/attachment-rules.ts";
import {
  assertCanOpenSupportRequestAttachment,
  createSupportAttachmentUploadSlot,
  findSupportRequestAttachment,
  isSupportAttachmentError,
  signSupportRequestAttachment,
} from "../src/lib/support-requests/attachments.ts";
import { createSupportRequest } from "../src/lib/support-requests/service.ts";
import {
  DEV_AUTH_ENV,
  RATE_LIMIT_ALLOWS,
  STAND_IN_ORIGIN,
  devAuthRequest,
  withPostgrestStandIn,
  writesTo,
  writtenRow,
  type Row,
  type RpcAnswer,
  type Seen,
  type StandIn,
} from "./support/postgrest-stand-in.ts";

// ─────────────────────────────────────────────────────────────────────────────
// A SUPPORT REQUEST'S FILES (7 Dec 2026) — the Request Support form's attach box used to send only each
// file's name, size and type, so HR received names and no file. Now the file is really stored on the
// private `support-request-attachments` bucket, and this suite calls the real code against the shared
// in-memory database (with its Storage answered by `storage`), never a regex over the source:
//
//   1. The type and size limits the form shows (PDF, PNG or JPG, 10 MB) are the server's limits too,
//      and an upload slot lives only in the caller's OWN folder (`<hr id>/<file id>/<name>`).
//   2. A request accepts a file only when it is in the caller's own folder, really in storage, and
//      inside the limits by what STORAGE recorded — never by what the browser claimed. One bad file
//      refuses the whole request with its name, and nothing is written.
//   3. Only the employee who sent the request and HR (`support_requests:read`) may open a file; anyone
//      else is refused before anything is signed. A missing request or file, and an id that is not one,
//      answer the same 404.
//   4. The storage path never reaches a page: the request lists carry a file id, and a name-only entry
//      from before this change says so instead of offering a link that cannot work.
// ─────────────────────────────────────────────────────────────────────────────

const TABLE = "employee_support_requests";
const BUCKET = SUPPORT_ATTACHMENT_BUCKET;
const REP = createAccessContext({ hrId: "MR-41", loginId: "mr.41", role: "Medical Rep", source: "session" });
const OTHER_REP = createAccessContext({ hrId: "PD-7", loginId: "pd.7", role: "Medical Rep", source: "session" });
const OWNER = createAccessContext({ hrId: "B-10", loginId: "b-10", role: "Super Admin", source: "session" });
const HR_OPERATIONS = createAccessContext({ hrId: "HR-5", loginId: "hr.5", role: "HR Operations", source: "session" });

const REQUEST_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const FILE_ID = "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b";
const UNKNOWN_FILE_ID = "0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const PATH = `mr41/${FILE_ID}/Payslip-October.pdf`;
const STORED = { fileId: FILE_ID, name: "Payslip October.pdf", path: PATH, size: 245_760, type: "application/pdf" };

type StoredObject = { mimetype: string; size: number };

/** Storage as far as these calls go: sign an upload, list a folder, sign a read. Anything else 404s. */
function storageOf(objects: Record<string, StoredObject>): NonNullable<StandIn["storage"]> {
  const pathAfter = (target: string, prefix: string) => decodeURIComponent(target.slice(prefix.length));
  return (seen: Seen): RpcAnswer | null => {
    const uploadSign = `/storage/v1/object/upload/sign/${BUCKET}/`;
    const readSign = `/storage/v1/object/sign/${BUCKET}/`;
    if (seen.target.startsWith(uploadSign)) {
      return { body: { url: `/object/upload/sign/${BUCKET}/${pathAfter(seen.target, uploadSign)}?token=upload-token` }, status: 200 };
    }
    if (seen.target === `/storage/v1/object/list/${BUCKET}`) {
      const body = (seen.body ?? {}) as { prefix?: unknown; search?: unknown };
      const folder = `${String(body.prefix ?? "")}/`;
      const search = String(body.search ?? "");
      const entries = Object.entries(objects)
        .filter(([path]) => path.startsWith(folder))
        .map(([path, object]) => ({ id: path, metadata: { mimetype: object.mimetype, size: object.size }, name: path.slice(folder.length) }))
        .filter((entry) => entry.name.includes(search));
      return { body: entries, status: 200 };
    }
    if (seen.target.startsWith(readSign)) {
      return { body: { signedURL: `/object/sign/${BUCKET}/${pathAfter(seen.target, readSign)}?token=read-token` }, status: 200 };
    }
    return null;
  };
}

const storageCalls = (seen: Seen[]) => seen.filter((entry) => entry.kind === "storage");
const readsOf = (seen: Seen[], table: string) => seen.filter((entry) => entry.kind === "read" && entry.table === table);
const isRefusal = (pattern: RegExp) => (error: unknown) => isSupportAttachmentError(error) && pattern.test((error as Error).message);
const isForbidden = (error: unknown) => error instanceof Error && error.message.startsWith("Forbidden:");

const ticket = (attachments: unknown[]): Row => ({
  attachments,
  category: "Payroll",
  created_at: "2026-12-07T09:00:00+00:00",
  description: "My October payslip is missing.",
  employee_name: "Stand-in Rep",
  hr_id: normalizeHrId(REP.hrId),
  id: REQUEST_ID,
  status: "Pending",
  subcategory: null,
  subject: "Payslip",
});

const requestInput = (attachments: Array<{ name: string; path: string }>) =>
  ({ attachments, category: "Payroll", description: "My October payslip is missing.", subject: "Payslip" }) as never;

/** A GET to the file route, signed in through the dev headers (or as nobody). */
function openRequest(fileId: string, who: { hrId: string; role: string } | null): Request {
  return new Request(`http://localhost:3000/api/support/requests/${REQUEST_ID}/attachments/${fileId}`, {
    headers: { host: "localhost:3000", ...(who ? { "x-phoenix-hr-id": who.hrId, "x-phoenix-role": who.role } : {}) },
    method: "GET",
  });
}
const routeParams = (fileId: string) => ({ params: Promise.resolve({ fileId, id: REQUEST_ID }) });

export async function runSupportRequestAttachmentsTests(): Promise<void> {
  testTheRules();
  await testTheUploadSlot();
  await testARequestAcceptsOnlyRealOwnFiles();
  await testOnlyTheRequesterAndHrOpenAFile();
  await testTheRoutes();
}

// ── 1. The limits, the folder and the shape of a path ────────────────────────────────────────────
function testTheRules() {
  assert.equal(supportAttachmentContentType("scan.pdf", ""), "application/pdf", "a phone's empty type falls back to the extension");
  assert.equal(supportAttachmentContentType("photo.jpg", "image/jpg"), "image/jpeg", "image/jpg is a JPEG");
  assert.equal(supportAttachmentContentType("receipt.png", "application/octet-stream"), "image/png", "an unknown-binary type falls back to the extension");
  assert.equal(supportAttachmentContentType("page.pdf", "text/html"), null, "a type the browser named off the list is never overruled by the name");

  assert.equal(supportAttachmentProblem({ name: "a.pdf", size: SUPPORT_ATTACHMENT_MAX_BYTES, type: "application/pdf" }), null, "exactly 10 MB is allowed");
  assert.equal(supportAttachmentProblem({ name: "a.pdf", size: SUPPORT_ATTACHMENT_MAX_BYTES + 1, type: "application/pdf" }), "a.pdf is larger than 10 MB.", "HEADLINE: one byte over 10 MB is refused");
  assert.equal(supportAttachmentProblem({ name: "a.pdf", size: 0, type: "application/pdf" }), "a.pdf is empty.");
  assert.equal(
    supportAttachmentProblem({ name: "letter.docx", size: 10, type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }),
    "letter.docx is not a PDF, PNG or JPG file.",
    "a Word file is refused, as the form says",
  );

  assert.equal(
    buildSupportAttachmentPath({ fileId: FILE_ID.toUpperCase(), fileName: "Payslip October (2).PDF", ownerHrId: "MR-41", type: "application/pdf" }),
    `mr41/${FILE_ID}/Payslip-October-2.pdf`,
    "the path is <owner>/<lowercase file id>/<safe name with its type's extension>",
  );
  assert.throws(() => buildSupportAttachmentPath({ fileId: FILE_ID, fileName: "a.pdf", ownerHrId: null, type: "application/pdf" }), /An HR ID is required/);

  assert.deepEqual(parseSupportAttachmentPath(PATH), { fileId: FILE_ID, objectName: "Payslip-October.pdf", owner: "mr41" });
  for (const bad of [
    `mr41/${FILE_ID}/../pd7.pdf`,
    `mr41/${FILE_ID}/a.pdf/b`,
    `mr41/${FILE_ID.toUpperCase()}/a.pdf`,
    `MR41/${FILE_ID}/a.pdf`,
    `mr41/not-a-uuid/a.pdf`,
    `mr41/${FILE_ID}/..pdf`,
    "",
  ]) {
    assert.equal(parseSupportAttachmentPath(bad), null, `${JSON.stringify(bad)} is not an upload slot`);
  }

  assert.equal(isOwnSupportAttachmentPath({ hrId: "MR-41", path: PATH }), true, "MR-41 owns mr41/…");
  assert.equal(isOwnSupportAttachmentPath({ hrId: "PD-7", path: PATH }), false, "HEADLINE: PD-7 does not own MR-41's folder");
  assert.equal(isOwnSupportAttachmentPath({ hrId: null, path: PATH }), false, "nobody owns it without an HR id");

  assert.equal(storedSupportAttachment({ ...STORED, fileId: UNKNOWN_FILE_ID }), null, "an entry whose id is not its path's id is not a stored file");
  const views = supportAttachmentViews([STORED, { name: "old-scan.pdf", size: 1200, type: "application/pdf" }]);
  assert.deepEqual(views, [
    { fileId: FILE_ID, name: "Payslip October.pdf", size: 245_760, type: "application/pdf" },
    { fileId: null, name: "old-scan.pdf", size: 1200, type: "application/pdf" },
  ]);
  assert.ok(views.every((view) => !("path" in view)), "HEADLINE: what a page is told never carries the storage path");
  assert.equal(supportAttachmentHref(REQUEST_ID, FILE_ID), `/api/support/requests/${REQUEST_ID}/attachments/${FILE_ID}`);
}

// ── 1b. An upload slot is in the caller's own folder, and a refused file asks storage nothing ────
async function testTheUploadSlot() {
  await withPostgrestStandIn({ storage: storageOf({}), tables: {} }, async (seen) => {
    const slot = await createSupportAttachmentUploadSlot(REP, { name: "Payslip October.pdf", size: 1000, type: "application/pdf" });
    assert.match(slot.path, /^mr41\/[0-9a-f-]{36}\/Payslip-October\.pdf$/, "HEADLINE: the slot is in the caller's own folder");
    assert.equal(slot.path.split("/")[1], slot.fileId, "the file id is the path's middle segment");
    assert.equal(slot.contentType, "application/pdf");
    assert.equal(slot.token, "upload-token");
    assert.ok(
      slot.signedUrl.startsWith(`${STAND_IN_ORIGIN}/storage/v1/object/upload/sign/${BUCKET}/mr41/`),
      `the browser uploads straight to the private bucket (got ${slot.signedUrl})`,
    );
    assert.equal(storageCalls(seen).length, 1, "one storage call: the upload slot");

    const before = seen.length;
    await assert.rejects(
      createSupportAttachmentUploadSlot(REP, { name: "setup.exe", size: 1000, type: "application/x-msdownload" }),
      isRefusal(/setup\.exe is not a PDF, PNG or JPG file\./),
    );
    await assert.rejects(
      createSupportAttachmentUploadSlot(REP, { name: "big.pdf", size: 11 * 1024 * 1024, type: "application/pdf" }),
      isRefusal(/big\.pdf is larger than 10 MB\./),
    );
    assert.equal(storageCalls(seen.slice(before)).length, 0, "a refused file never reaches storage");
  });
}

// ── 2. A request takes only files that are the caller's own, really stored and inside the limits ─
async function testARequestAcceptsOnlyRealOwnFiles() {
  const accepted: StandIn = { storage: storageOf({ [PATH]: { mimetype: "application/pdf", size: 245_760 } }), tables: { [TABLE]: [], app_auth_users: [] } };
  await withPostgrestStandIn(accepted, async (seen) => {
    const result = await createSupportRequest(REP, requestInput([{ name: "Payslip October.pdf", path: PATH }]));
    const [insert] = writesTo(seen, TABLE);
    assert.ok(insert, "the request was written");
    assert.deepEqual(writtenRow(insert).attachments, [STORED], "HEADLINE: the request keeps the stored file — its id, name, path, and the size storage recorded");
    assert.deepEqual(result.row.attachments, [{ fileId: FILE_ID, name: "Payslip October.pdf", size: 245_760, type: "application/pdf" }]);
    assert.ok(!("path" in (result.row.attachments[0] as object)), "the page that sent it is not handed the path");
  });

  const refusals: Array<{ label: string; attachments: Array<{ name: string; path: string }>; objects: Record<string, StoredObject>; refusal: RegExp; asksStorage: boolean }> = [
    {
      asksStorage: false,
      attachments: [{ name: "Their payslip.pdf", path: `pd7/${FILE_ID}/Their-payslip.pdf` }],
      label: "another employee's file",
      objects: { [`pd7/${FILE_ID}/Their-payslip.pdf`]: { mimetype: "application/pdf", size: 1000 } },
      refusal: /Their payslip\.pdf could not be found\. Attach it again\./,
    },
    {
      asksStorage: false,
      attachments: [{ name: "old-scan.pdf", path: "" }],
      label: "a name with no upload behind it (a page from before this change)",
      objects: {},
      refusal: /old-scan\.pdf could not be found\. Attach it again\./,
    },
    {
      asksStorage: true,
      attachments: [{ name: "Payslip October.pdf", path: PATH }],
      label: "a slot whose upload never finished",
      objects: {},
      refusal: /Payslip October\.pdf did not finish uploading\. Attach it again\./,
    },
    {
      asksStorage: true,
      attachments: [{ name: "Payslip October.pdf", path: PATH }],
      label: "a file storage measured over 10 MB",
      objects: { [PATH]: { mimetype: "application/pdf", size: SUPPORT_ATTACHMENT_MAX_BYTES + 1 } },
      refusal: /Payslip October\.pdf is larger than 10 MB\./,
    },
    {
      asksStorage: true,
      attachments: [{ name: "Payslip October.pdf", path: PATH }],
      label: "a file storage recorded as a web page",
      objects: { [PATH]: { mimetype: "text/html", size: 1000 } },
      refusal: /Payslip October\.pdf is not a PDF, PNG or JPG file\./,
    },
    {
      asksStorage: false,
      attachments: Array.from({ length: 11 }, (_, index) => ({ name: `page-${index}.pdf`, path: `mr41/${FILE_ID.slice(0, -2)}${String(index).padStart(2, "0")}/page-${index}.pdf` })),
      label: "eleven files",
      objects: {},
      refusal: /Attach at most 10 files to one request\./,
    },
  ];
  for (const refused of refusals) {
    const standIn: StandIn = { storage: storageOf(refused.objects), tables: { [TABLE]: [], app_auth_users: [] } };
    await withPostgrestStandIn(standIn, async (seen) => {
      await assert.rejects(createSupportRequest(REP, requestInput(refused.attachments)), isRefusal(refused.refusal), `${refused.label} is refused by name`);
      assert.equal(writesTo(seen, TABLE).length, 0, `HEADLINE: ${refused.label} writes no request`);
      if (!refused.asksStorage) assert.equal(storageCalls(seen).length, 0, `${refused.label} is refused before storage is asked anything`);
    });
    assert.equal(standIn.tables[TABLE].length, 0, `${refused.label}: the table is still empty`);
  }
}

// ── 3. Opening a file: the requester and HR, nobody else ─────────────────────────────────────────
async function testOnlyTheRequesterAndHrOpenAFile() {
  const standIn: StandIn = { storage: storageOf({ [PATH]: { mimetype: "application/pdf", size: 245_760 } }), tables: { [TABLE]: [ticket([STORED])] } };
  await withPostgrestStandIn(standIn, async (seen) => {
    const target = await findSupportRequestAttachment(REQUEST_ID, FILE_ID);
    assert.deepEqual(target, { file: STORED, requesterHrId: normalizeHrId(REP.hrId) }, "the stored file and whose request it is");
    assert.deepEqual(await findSupportRequestAttachment(REQUEST_ID, FILE_ID.toUpperCase()), target, "a file id is matched in either case");
    assert.equal(await findSupportRequestAttachment(REQUEST_ID, UNKNOWN_FILE_ID), null, "a file the request does not carry is not found");

    const before = seen.length;
    assert.equal(await findSupportRequestAttachment("not-a-uuid", FILE_ID), null, "an id that is not one is not found");
    assert.equal(await findSupportRequestAttachment(REQUEST_ID, "../../pd7"), null);
    assert.equal(readsOf(seen.slice(before), TABLE).length, 0, "and the database is not asked about it");

    await assertCanOpenSupportRequestAttachment(REP, String(target?.requesterHrId));
    await assertCanOpenSupportRequestAttachment(OWNER, String(target?.requesterHrId));
    await assertCanOpenSupportRequestAttachment(HR_OPERATIONS, String(target?.requesterHrId));
    await assert.rejects(
      assertCanOpenSupportRequestAttachment(OTHER_REP, String(target?.requesterHrId)),
      isForbidden,
      "HEADLINE: another employee cannot open the file",
    );

    const beforeSign = seen.length;
    await assert.rejects(signSupportRequestAttachment(OTHER_REP, target!), isForbidden, "the signing function refuses them on its own too");
    assert.equal(storageCalls(seen.slice(beforeSign)).length, 0, "HEADLINE: and nothing is signed for them");

    const signed = await signSupportRequestAttachment(OWNER, target!);
    assert.ok(signed.startsWith(`${STAND_IN_ORIGIN}/storage/v1/object/sign/${BUCKET}/${PATH}?token=read-token`), `HR gets a signed link to the file (got ${signed})`);
    const [signCall] = storageCalls(seen.slice(beforeSign));
    assert.equal((signCall?.body as { expiresIn?: unknown } | null)?.expiresIn, 300, "the link lives five minutes");
  });

  await withPostgrestStandIn({ tables: { [TABLE]: [ticket([{ name: "old-scan.pdf", size: 1200, type: "application/pdf" }])] } }, async () => {
    assert.equal(await findSupportRequestAttachment(REQUEST_ID, FILE_ID), null, "a name-only entry from before 7 Dec 2026 opens nothing");
  });
}

// ── 3b. The two routes, called for real with the dev sign-in headers ─────────────────────────────
async function testTheRoutes() {
  const standIn: StandIn = {
    rpc: RATE_LIMIT_ALLOWS,
    storage: storageOf({ [PATH]: { mimetype: "application/pdf", size: 245_760 } }),
    tables: { [TABLE]: [ticket([STORED])] },
  };
  await withPostgrestStandIn(
    standIn,
    async (seen) => {
      for (const who of [{ hrId: "MR-41", role: "Medical Rep" }, { hrId: "B-10", role: "Super Admin" }, { hrId: "HR-5", role: "HR Operations" }]) {
        const response = await attachmentGet(openRequest(FILE_ID, who), routeParams(FILE_ID));
        assert.equal(response.status, 303, `${who.role} ${who.hrId} is sent to the file (got ${response.status})`);
        assert.ok(String(response.headers.get("location")).startsWith(`${STAND_IN_ORIGIN}/storage/v1/object/sign/${BUCKET}/${PATH}?token=`), "a signed link to that one file");
      }

      const before = seen.length;
      const refused = await attachmentGet(openRequest(FILE_ID, { hrId: "PD-7", role: "Medical Rep" }), routeParams(FILE_ID));
      assert.equal(refused.status, 403, "HEADLINE: another employee is refused by the route");
      assert.equal(storageCalls(seen.slice(before)).length, 0, "and nothing is signed");
      assert.equal(refused.headers.get("location"), null);

      assert.equal((await attachmentGet(openRequest(UNKNOWN_FILE_ID, { hrId: "B-10", role: "Super Admin" }), routeParams(UNKNOWN_FILE_ID))).status, 404, "a file the request does not carry is 404");
      assert.equal((await attachmentGet(openRequest("nope", { hrId: "B-10", role: "Super Admin" }), routeParams("nope"))).status, 404, "an id that is not one is the same 404");
      assert.equal((await attachmentGet(openRequest(FILE_ID, null), routeParams(FILE_ID))).status, 401, "nobody signed in is 401");

      const slot = await uploadUrlPost(
        devAuthRequest("POST", "/api/support/requests/attachments/upload-url", { hrId: "MR-41", role: "Medical Rep" }, { fileName: "Payslip October.pdf", size: 1000, type: "application/pdf" }),
      );
      const slotBody = (await slot.json()) as { path?: string; signedUrl?: string };
      assert.equal(slot.status, 200, `the requester gets an upload slot (got ${slot.status} ${JSON.stringify(slotBody)})`);
      assert.match(String(slotBody.path), /^mr41\//, "in their own folder");

      const beforeRefusal = seen.length;
      const exe = await uploadUrlPost(
        devAuthRequest("POST", "/api/support/requests/attachments/upload-url", { hrId: "MR-41", role: "Medical Rep" }, { fileName: "setup.exe", size: 1000, type: "application/x-msdownload" }),
      );
      assert.equal(exe.status, 400, "a file off the list is refused with a 400");
      assert.equal(((await exe.json()) as { message?: string }).message, "setup.exe is not a PDF, PNG or JPG file.");
      assert.equal(storageCalls(seen.slice(beforeRefusal)).length, 0, "and storage is never asked");

      const crossSite = new Request("http://localhost:3000/api/support/requests/attachments/upload-url", {
        body: JSON.stringify({ fileName: "a.pdf", size: 1000, type: "application/pdf" }),
        headers: { "content-type": "application/json", host: "localhost:3000", origin: "https://elsewhere.example", "x-phoenix-hr-id": "MR-41", "x-phoenix-role": "Medical Rep" },
        method: "POST",
      });
      const beforeCross = seen.length;
      assert.equal((await uploadUrlPost(crossSite)).status, 403, "a slot asked for from another site is refused");
      assert.equal(storageCalls(seen.slice(beforeCross)).length, 0, "before anything is reserved");
    },
    { env: DEV_AUTH_ENV },
  );
}
