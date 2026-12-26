import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import sharp from "sharp";

import type { QuarterTurns } from "../src/components/ui/photo-rotation.ts";
import { zoomToPart, type PhotoPart } from "../src/components/ui/photo-zoom-to-part.ts";
import { makeMissingSmallPhotos, SMALL_PHOTO_LONG_SIDE, smallPhotoOf } from "../src/lib/phoenix-crm/server/small-photos.ts";
import { signSpotOf } from "../src/lib/phoenix-crm/sign-spot.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * The light copy a list draws, and "Go to the sign" on Place checks (owner, 26 Dec 2026, items 277 and 274 of
 * the integrations list).
 *
 * What breaks silently here:
 * - a light copy standing in for the photo where somebody reads or judges it;
 * - a copy looked up before the reach check, which would show a photo to a person who may not see it;
 * - the zoom landing beside the sign, on a photo with Phoenix's caption on it or on a turned one;
 * - the button reaching a rep, who would learn that his photo is read (golden rule #1).
 */

const read = (path: string) => stripComments(readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n"));

const sign = (over: Record<string, unknown>) => ({
  box: { height: 0.2, left: 0.1, top: 0.5, width: 0.4 },
  kind: "medical",
  legibility: "clear",
  personNames: [],
  placeNames: [],
  text: null,
  ...over,
});

/** Where the middle of a part ends up on the stage, by the same transform the viewer writes. */
function centreAfter(part: PhotoPart, photo: { width: number; height: number }, turns: QuarterTurns, view: { scale: number; offset: { x: number; y: number } }) {
  const x = (part.left + part.width / 2 - 0.5) * photo.width;
  const y = (part.top + part.height / 2 - 0.5) * photo.height;
  const angle = (turns * Math.PI) / 2;
  return {
    x: view.offset.x + view.scale * (x * Math.cos(angle) - y * Math.sin(angle)),
    y: view.offset.y + view.scale * (x * Math.sin(angle) + y * Math.cos(angle)),
  };
}

export async function runPhoenixCrmPhotoToolsTests() {
  // ── 1. The light copy ────────────────────────────────────────────────────────────────────────────
  const noise = Buffer.alloc(1080 * 1920 * 3);
  for (let index = 0; index < noise.length; index += 1) noise[index] = (index * 7919) % 251;
  const photo = await sharp(noise, { raw: { channels: 3, height: 1920, width: 1080 } }).jpeg({ quality: 90 }).toBuffer();
  const copy = await smallPhotoOf(photo);
  assert.ok(copy, "a real photo gets a copy");
  const size = await sharp(copy).metadata();
  assert.deepEqual([size.width, size.height, size.format], [360, SMALL_PHOTO_LONG_SIDE, "jpeg"], "whole, never cropped, 640 on its long side");
  assert.ok(copy.length < photo.length / 4, "and a fraction of the weight");
  const sideways = await sharp({ create: { background: "#888", channels: 3, height: 600, width: 1200 } }).withMetadata({ orientation: 6 }).jpeg().toBuffer();
  const upright = await sharp((await smallPhotoOf(sideways))!).metadata();
  assert.ok((upright.height ?? 0) > (upright.width ?? 0) && (upright.orientation ?? 1) === 1, "a turn the photo carries as a note is made in the copy, which has no note");
  assert.equal(await smallPhotoOf(Buffer.from("not a photo")), null, "a file nobody can read has no copy, and nothing is thrown");

  // ── 2. Copies made for a screen that found none ──────────────────────────────────────────────────
  const saved: string[] = [];
  const io = {
    read: async (path: string) => {
      if (path === "throws") throw new Error("storage away");
      return path === "gone" ? null : new Uint8Array([1]);
    },
    save: async (path: string) => {
      saved.push(path);
      return true;
    },
  };
  assert.equal(await makeMissingSmallPhotos(["a", "a", "gone", "throws", "b"], io), 2, "one failure costs its own copy and no other");
  assert.deepEqual([...saved].sort(), ["a", "b"]);
  assert.equal(await makeMissingSmallPhotos(["a", "gone", "throws"], io), 0, "a photo is tried once, never on every opening of the list");
  const many = Array.from({ length: 40 }, (_, index) => `many-${index}`);
  assert.equal(await makeMissingSmallPhotos(many, io), 12, "a long list is taken a dozen at a time");
  const [first, second] = await Promise.all([makeMissingSmallPhotos(many.slice(12, 20), io), makeMissingSmallPhotos(many.slice(20, 28), io)]);
  assert.deepEqual([first, second], [8, 0], "one batch at a time in the whole server");
  assert.equal(await makeMissingSmallPhotos(many.slice(20, 28), io), 8, "and the batch that waited is not lost: the next opening makes it");

  // ── 3. The reach check comes first, and the photo itself stays the record ────────────────────────
  const service = read("src/lib/phoenix-crm/server/small-photos.ts");
  const scoped = service.indexOf("await signPhotoPaths(viewer, rawPaths)");
  assert.ok(scoped > 0 && service.indexOf("smallLinks.take(") > scoped, "no copy is looked up before signPhotoPaths has allowed its photo");
  assert.match(service, /smallLinks\.take\(paths, now\)/);
  assert.match(service, /const paths = Object\.keys\(urls\)/, "and only for the photos it signed");
  const route = read("app/api/phoenix-crm/photos/sign/route.ts");
  assert.match(route, /if \(asked\.copies !== true\) return NextResponse\.json\(\{ urls: await signPhotoPaths\(/, "a caller that does not ask for copies (the phone app) is answered as before");
  for (const judge of ["signboard-check", "signboard-sweep", "schedule-check", "signboard-holds"]) {
    assert.doesNotMatch(read(`src/lib/phoenix-crm/server/${judge}.ts`), /small-photos|photos-small/, `${judge} reads the photo itself, never its light copy`);
  }
  assert.doesNotMatch(read("src/lib/offsite-copy/evidence-offsite-copy.ts"), /photos-small/, "the off-site copy never deletes, so it never keeps the light copies");
  const thumb = read("src/components/phoenix-crm/photo.tsx");
  assert.match(thumb, /src=\{large \? state\.url : state\.small \?\? state\.url\}/, "no copy yet: the photo itself is drawn");
  assert.match(thumb, /fullSrc=\{state\.url\}/, "an opened photo is always the photo itself");
  assert.match(read("src/components/place-review-deck/deck-parts.tsx"), /<CrmPhotoThumb[^>]*\blarge\b/, "the one-by-one review is read where it stands, so it draws the photo itself");

  // ── 4. Where the sign stands ─────────────────────────────────────────────────────────────────────
  const customer = { kind: "customer", listType: "PM", name: "سامي علي فريد" } as const;
  const his = sign({ personNames: ["سامي علي فريد"], text: "دكتور سامي علي فريد" });
  const shop = sign({ box: { height: 0.4, left: 0.5, top: 0, width: 0.5 }, kind: "other", text: "ملابس الأمير" });
  const spot = signSpotOf({ croppedFraction: 0.2, signs: [shop, his] }, customer)!;
  assert.deepEqual([spot.left, spot.width], [0.1, 0.4], "his own sign, not the bigger one beside it");
  assert.ok(Math.abs(spot.top - 0.4) < 1e-9 && Math.abs(spot.height - 0.16) < 1e-9, "the reader saw the photo without the caption, so the box is put back on the whole photo");
  assert.equal(signSpotOf({ signs: [his] }, customer)!.top, 0.5, "a check that cropped nothing is read as it is");
  assert.ok(signSpotOf({ signs: [sign({ personNames: ["منصور حلمي"] })] }, customer), "another doctor's plate is still where to look: the note says it is not his");
  assert.equal(signSpotOf({ readFrom: { placeId: "x" }, signs: [his] }, customer), null, "a reading borrowed from another photo places nothing in this one");
  assert.equal(signSpotOf({ signs: [sign({ box: { height: 0.9, left: 0, top: 0, width: 1 }, personNames: ["سامي علي فريد"] })] }, customer), null, "a sign that fills the photo needs no button");
  const nothingToGoTo = [null, "x", {}, { signs: null }, { signs: [] }, { signs: [null, 3, sign({ box: null }), sign({ box: { height: "1", left: 0, top: 0, width: 1 } }), sign({ box: { height: 0, left: 0, top: 0, width: 1 } })] }];
  for (const broken of nothingToGoTo) assert.equal(signSpotOf(broken, customer), null, "no sign, no place for it, or old JSON: no button, never an error");
  const board = sign({ placeNames: ["مركز النزهة الطبي"], text: "مركز النزهة الطبي" });
  assert.deepEqual(signSpotOf({ signs: [shop, board] }, { kind: "building", name: "النزهة" }), { height: 0.2, left: 0.1, top: 0.5, width: 0.4 }, "a building goes to its own board");

  // ── 5. The zoom lands on it, whichever way the photo is turned ───────────────────────────────────
  const part = { height: 0.1, left: 0.05, top: 0.6, width: 0.3 };
  const drawn = { height: 800, width: 450 };
  for (const turns of [0, 1, 2, 3] as const) {
    const view = zoomToPart({ maxScale: 8, part, photo: drawn, stage: { height: 800, width: 375 }, turns })!;
    const centre = centreAfter(part, drawn, turns, view);
    assert.ok(Math.abs(centre.x) < 1e-6 && Math.abs(centre.y) < 1e-6, `turned ${turns} times, the sign stands in the middle of the screen`);
    const [wide, tall] = turns % 2 === 0 ? [part.width * drawn.width, part.height * drawn.height] : [part.height * drawn.height, part.width * drawn.width];
    assert.ok(wide * view.scale <= 375 * 0.8 + 1e-6 && tall * view.scale <= 800 * 0.8 + 1e-6, "with room left round it");
  }
  assert.equal(zoomToPart({ maxScale: 8, part: { height: 0.001, left: 0, top: 0, width: 0.001 }, photo: drawn, stage: { height: 800, width: 375 }, turns: 0 })!.scale, 8, "never past the viewer's own limit");
  assert.equal(zoomToPart({ maxScale: 8, part: { height: 1, left: 0, top: 0, width: 1 }, photo: drawn, stage: { height: 400, width: 200 }, turns: 0 })!.scale, 1, "and never smaller than the whole photo");
  assert.equal(zoomToPart({ maxScale: 8, part, photo: { height: 0, width: 0 }, stage: { height: 800, width: 375 }, turns: 0 }), null, "a photo that has not been laid out yet goes nowhere");

  // ── 6. Who is told ───────────────────────────────────────────────────────────────────────────────
  const spotRead = read("src/lib/phoenix-crm/server/sign-spot.ts");
  const gate = spotRead.indexOf("!readsCompanyPlaceChecks(viewer)");
  assert.ok(gate > 0 && spotRead.indexOf("getSupabaseAdmin()") > gate, "a rep or a district manager is answered nothing, before anything is read");
  assert.match(thumb, /findPart=\{rotatable && path \?/, "and only a Place checks photo ever asks");
}
