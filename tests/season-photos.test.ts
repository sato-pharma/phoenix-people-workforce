import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { SEASON_PHOTO_FOLDER, seasonPhotoName, WEAR_PARAM, wornPhoto } from "../src/lib/employees/season-photos.ts";

const read = (path: string) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");

/** A person who puts up a new photo is shown that photo, never an old one in a hat. */
function aPictureBelongsToOnePhoto() {
  assert.equal(seasonPhotoName("x-1", "x-1/11111111-aaaa.jpg"), "x-1__11111111-aaaa.jpg");
  assert.equal(seasonPhotoName("x-1", "x-1/11111111-aaaa.webp"), "x-1__11111111-aaaa.jpg", "whatever the photo's own kind");
  assert.notEqual(seasonPhotoName("x-1", "x-1/22222222-bbbb.jpg"), seasonPhotoName("x-1", "x-1/11111111-aaaa.jpg"), "a new photo asks for a new picture");
  assert.equal(seasonPhotoName("x-1", null), "x-1__bundled.jpg", "the photo that ships with the app");
}

/** Out of the season every address is what it was, so nothing has to be put back on 10 January. */
function theAddressSaysIt() {
  assert.equal(wornPhoto("/api/employees/X-1/photo", null), "/api/employees/X-1/photo");
  assert.equal(wornPhoto("/api/employees/X-1/photo", "christmas"), `/api/employees/X-1/photo?${WEAR_PARAM}=christmas`);
  assert.equal(wornPhoto("/api/employees/X-1/photo?v=5", "christmas"), `/api/employees/X-1/photo?v=5&${WEAR_PARAM}=christmas`);
}

/** The photo on file is never changed, and whoever does not ask for the clothes gets the photo itself. */
function theRealPhotoIsUntouched() {
  const photos = read("src/lib/employees/employee-photo.ts");
  assert.match(photos, /if \(!seasonNow\(null\) \|\| \(!entry && !employeeProfileImageForHrId\(hrId\)\)\) return null;/, "out of the season there is no dressed picture, whatever is in the folder");
  const stream = photos.slice(photos.indexOf("export async function streamEmployeePhoto("), photos.indexOf("/** The dressed picture the route may give"));
  assert.ok(stream.length > 200 && !/dressed|season/i.test(stream), "the insurer's file and the printed cards read the photo itself");
  assert.ok(!photos.includes(`upload(\`\${SEASON_PHOTO_FOLDER}`) && SEASON_PHOTO_FOLDER.startsWith("season-"), "the app never writes a dressed picture");
  // A leave, a payroll step and the staff list never ask what anybody wears: only a page that draws people does.
  for (const file of ["src/lib/employees/employee-directory.ts", "src/lib/medical-insurance/service.ts"]) assert.ok(!read(file).includes("getShownPhotoMap"), `${file} asks for the photos alone`);
  assert.ok(!photos.slice(photos.indexOf("export async function getEmployeePhotoMap("), photos.indexOf("export async function getShownPhotoMap(")).includes("loadDressedPhotos()"), "and the plain map lists nothing beside itself");
  for (const file of ["app/employee-portals/approvals/early-bird/page.tsx", "app/employee-portals/training-manager/page.tsx", "src/components/admin/command-center/command-center-later.tsx"]) assert.ok(read(file).includes("getShownPhotoMap()") && !read(file).includes("getEmployeePhotoMap"), `${file} draws people, so it asks`);
  const route = read("app/api/employees/[hrId]/photo/route.ts");
  assert.match(route, /const dressed = asked\.has\(WEAR_PARAM\) \? await dressedEmployeePhoto\(hrId\) : null;/, "only an address that asks is given one");
  assert.match(route, /if \(!dressed\.bundled\) await assertCanViewTargetPhoto\(access, hrId\);/, "who may see the photo is who may see it dressed");
  assert.ok(route.indexOf("access.source === \"guest\"") < route.indexOf("dressedEmployeePhoto(hrId)"), "and nobody signed out sees either");
  // Where a photo is changed, and where a printed card is framed, it is shown as it is on file.
  for (const page of ["app/(admin)/admin/profile/page.tsx", "app/employee-portals/profile/page.tsx", "app/employee-portals/milestones/page.tsx"]) {
    const source = read(page);
    assert.ok(source.includes("storedEmployeePhotoUrl(") && !source.includes("uploadedEmployeePhotoUrl("), `${page} shows the photo on file`);
  }
  for (const file of ["src/components/employees/employee-photo-manager.tsx", "src/components/milestones/milestones-workspace.tsx"]) assert.ok(!read(file).includes("wornPhoto"), `${file} shows the photo on file`);
}

export function runSeasonPhotosTests() {
  aPictureBelongsToOnePhoto();
  theAddressSaysIt();
  theRealPhotoIsUntouched();
}
