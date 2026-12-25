import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { EMPTY_PICTURES, emptyPictureFor, type EmptyPictureName } from "../src/lib/ui/empty-picture.ts";

/** The words of an empty screen choose its picture, so the picture can never say something else. */
function words() {
  const cases: readonly (readonly [EmptyPictureName, string, string?])[] = [
    ["done", "Nothing is waiting"],
    ["done", "You are all caught up"],
    ["nothing", "No visits yet"],
    ["nothing", "No records"],
    ["match", "No customer matches"],
    ["match", "Employee not found"],
    ["choose", "Choose a rep"],
    ["choose", "Select a month"],
    ["closed", "This day is not yours to open"],
    ["closed", "Your list is not available", "Your account is not linked to a territory."],
    ["signal", "Your team could not be loaded"],
    ["signal", "Sales figures are unavailable"],
    ["signal", "Attendance is not ready", "Nothing is waiting for you."],
  ];
  for (const [picture, title, message] of cases) assert.equal(emptyPictureFor(title, message), picture, `"${title}" shows ${picture}`);
  assert.equal(emptyPictureFor(null), "nothing", "a title that is not plain words still gets a picture");
}

/** Every file named is there and light: an empty screen is often the first thing a phone opens. */
function files() {
  for (const { src } of Object.values(EMPTY_PICTURES)) {
    assert.ok(existsSync(`public${src}`), `${src} is in the app`);
    assert.ok(statSync(`public${src}`).size < 60_000, `${src} is under 60 KB`);
  }
}

const read = (file: string) => readFileSync(file, "utf8");
const under = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(folder, name));
const PHOENIX_PICTURE = /phoenix-bird\/|empty-picture|loginPhoenix|sharedLink/;

/**
 * The owner, 25 Dec 2026, when the pictures reached a candidate's joining form: nothing to do with the company website
 * or the job offers, at all; Phoenix only. An offers screen borrows shared parts, so what it borrows is read too.
 */
function phoenixOnly() {
  const offers = [...under("src/components/offers"), ...under("src/lib/offers"), ...under("app/join"), ...under("app/share")];
  assert.ok(offers.length > 10, "the offer files were found");
  for (const file of offers) {
    const source = read(file);
    assert.doesNotMatch(source, PHOENIX_PICTURE, `${file} carries no phoenix picture`);
    for (const [, name] of source.matchAll(/from "@\/(components\/[^"]+)"/g)) {
      const part = [`src/${name}.tsx`, `src/${name}.ts`].find((path) => existsSync(path));
      if (part) assert.doesNotMatch(read(part), PHOENIX_PICTURE, `${part}, which ${file} is built from, carries no phoenix picture`);
    }
  }
  assert.doesNotMatch(read("app/layout.tsx"), /openGraph|sharedLink/, "the shared-link picture is the sign-in page's alone: in the root layout every offer link would carry it");
  const outside = /return \/(.+)\/\.test\(pathname\);/.exec(read("src/components/ui/route-error-state.tsx"))?.[1];
  assert.ok(outside, "the error page knows the pages people outside Phoenix open");
  for (const path of ["/join/token", "/share/territory/token", "/r/receipt"]) assert.match(path, new RegExp(outside), `an error on ${path} keeps its plain icon`);
  assert.doesNotMatch("/reports/vacancies", new RegExp(outside), "and a Phoenix page gets the picture");
}

export function runEmptyPictureTests() {
  words();
  files();
  phoenixOnly();
}
