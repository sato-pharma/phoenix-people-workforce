import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

import { GET } from "../app/api/staff-photos/[key]/route.ts";
import { companyPhotoBytes } from "../src/lib/employees/employee-photo.ts";
import { CEO_PORTRAIT_SRC, companyPhotoKeyForHrId, employeeProfileImageForHrId, isCompanyPhotoKey, SFE_PORTRAIT_SRC } from "../src/lib/employees/profile-images.ts";
import { withPostgrestStandIn, type Seen } from "./support/postgrest-stand-in.ts";

/**
 * The photos HR held before people could upload their own are private (owner, 31 December 2026): this repository is
 * public and `public/` answers anybody, so a picture of a person is a file in neither. They are read from the private
 * bucket by one route, for a signed-in person alone. The route runs for real here against the in-memory stand-in.
 */
const ENV = { NODE_ENV: "development", PHOENIX_ENABLE_DEV_AUTH_HEADERS: "true" };

async function ask(key: string, signedIn: boolean) {
  const reads: Seen[] = [];
  let status = 0;
  let cache = "";
  await withPostgrestStandIn(
    {
      storage: (seen) => {
        reads.push(seen);
        return { body: { picture: "bytes" }, status: 200 };
      },
      tables: { app_auth_users: [], employees: [] },
    },
    async () => {
      const headers: Record<string, string> = { host: "localhost:3000", ...(signedIn ? { "x-phoenix-hr-id": "T-1", "x-phoenix-role": "Employee" } : {}) };
      const response = await GET(new Request(`http://localhost:3000/api/staff-photos/${key}`, { headers }), { params: Promise.resolve({ key }) });
      status = response.status;
      cache = response.headers.get("cache-control") ?? "";
    },
    { env: ENV },
  );
  return { cache, reads: reads.map((seen) => seen.target), status };
}

export async function runStaffPhotosPrivateTests() {
  // ── Who may see one ──────────────────────────────────────────────────────────────────────────
  const guest = await ask("B1", false);
  assert.equal(guest.status, 401, "somebody not signed in is refused");
  assert.deepEqual(guest.reads, [], "and nothing is read for them");

  const member = await ask("B1", true);
  assert.equal(member.status, 200);
  assert.deepEqual(member.reads, ["/storage/v1/object/employee-photos/company/B1"], "the picture comes from the private bucket");
  assert.match(member.cache, /^private\b/, "no shared cache keeps a copy");

  // ── Only the pictures on the list: the bucket also holds everybody's own uploads ─────────────
  for (const other of ["B9999", "../b-1/photo.jpg", "b1", ""]) {
    const refused = await ask(other, true);
    assert.equal(refused.status, 404, `"${other}" is not a company photo`);
    assert.deepEqual(refused.reads, [], "and the bucket is never asked for it");
  }

  // ── One spelling rule, the portal's and the milestone card's alike ───────────────────────────
  for (const spelling of ["B-1", "b-1", " B 1 ", "B1"]) assert.equal(employeeProfileImageForHrId(spelling), "/api/staff-photos/B1", spelling);
  assert.equal(employeeProfileImageForHrId("ZZ-0001"), null, "nobody without a photo gets an address");
  assert.equal(companyPhotoKeyForHrId(null), null);
  for (const src of [CEO_PORTRAIT_SRC, SFE_PORTRAIT_SRC]) assert.ok(isCompanyPhotoKey(src.split("/").pop() ?? ""), `${src} is served`);
  await withPostgrestStandIn({ tables: {} }, async () => assert.equal(await companyPhotoBytes("B-1"), null, "a picture that cannot be read leaves the card its monogram"));

  // ── And none of them is a file here ──────────────────────────────────────────────────────────
  for (const folder of ["public/images/hr", "public/people"]) assert.equal(existsSync(folder), false, `${folder} would be open to the internet`);
  const pictures = execFileSync("git", ["ls-files", "public", "assets"], { encoding: "utf8" }).split("\n").filter((file) => /\.(jpe?g|png|webp|avif|gif)$/i.test(file));
  const named = pictures.filter((file) => /(^|\/)(A|B|CN|PD|AI|OF|HR)-?\d{1,4}\.[a-z]+$/i.test(file));
  assert.deepEqual(named, [], "a picture named by an HR ID is a person's photo: upload it, never commit it");
}
