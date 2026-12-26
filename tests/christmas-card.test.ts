import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { cookies } from "next/headers";

import { CARD_LAYOUT_SCRIPT, CARD_OPENING, CARD_WIDTH, christmasCardHtml } from "../src/lib/christmas-card/card.ts";
import { CHRISTMAS_CARD_COOKIE, christmasCardSavedCookie } from "../src/lib/christmas-card/door.ts";
import { christmasCardSaved } from "../src/lib/christmas-card/saved.ts";
import { hatFocus } from "../src/lib/christmas-card/service.ts";
import { stripComments } from "./support/comment-strip.ts";

const code = (path: string) => stripComments(readFileSync(path, "utf8").replace(/\r\n/g, "\n"));

const PHOTO = "data:image/jpeg;base64,AAAA";
const card = (over: Partial<Parameters<typeof christmasCardHtml>[0]> = {}) =>
  christmasCardHtml({ jobTitle: "Medical Representative", name: "Mona Example", photo: PHOTO, ...over });

/** Drawn in a browser with no network: a picture or a letter it had to fetch would be a hole in somebody's card. */
function itCarriesEverything() {
  const html = card();
  const asked = [...html.matchAll(/(?:src="|url\(")([^"]+)"/g)].map(([, address]) => address);
  assert.ok(asked.length >= 8, `the pictures and letters were found (${asked.length})`);
  for (const address of asked) assert.match(address, /^data:/, `the card would have to fetch ${address.slice(0, 80)}`);
  assert.ok(html.includes('alt="Sato Pharma"') && html.includes('alt="Phoenix Workforce"') && html.includes('alt="2027"'), "both logos and the year are on it");
}

function itSaysOnlyWhoTheyAre() {
  assert.match(card(), /<span class="name fit">Mona Example<\/span>/);
  assert.match(card(), /<span class="title fit">Medical Representative<\/span>/);
  assert.doesNotMatch(card({ jobTitle: null }), /class="title fit"/, "no title on file, no empty line");
  const odd = card({ name: `<b>"Mona" & Co</b>` });
  assert.ok(!odd.includes("<b>") && odd.includes("&#60;b&#62;"), "a name is words, never code");
}

function whoeverHasNoPhotoHasThePhoenix() {
  assert.ok(card().includes(`src="${PHOTO}"`) && !card().includes('class="photo stand-in"'));
  assert.ok(card({ photo: null }).includes('class="photo stand-in"'), "never an empty frame");
  assert.match(card({ photoFocus: 72 }), /object-position: 72% 0/);
  assert.match(card(), /object-position: 50% 0/, "the middle when nothing is said");
}

/** Down the middle, one wide photo in ten lost the ball of the hat. */
function aWidePhotoIsCutRoundTheHat() {
  const picture = (width: number, height: number, from: number, to: number) => {
    const pixels = new Uint8Array(width * height * 3).fill(60);
    for (let y = 4; y < height * 0.3; y += 1) for (let x = from; x < to; x += 1) pixels.set([170, 12, 20], (y * width + x) * 3);
    return pixels;
  };
  const shown = (width: number, height: number, focus: number) => {
    const seen = height * (CARD_OPENING.width / CARD_OPENING.height);
    const start = ((width - seen) * focus) / 100;
    return [start, start + seen];
  };
  for (const [from, to] of [[4, 60], [50, 110], [100, 156]]) {
    const focus = hatFocus(picture(160, 100, from, to), 160, 100);
    const [start, end] = shown(160, 100, focus);
    assert.ok(start <= from && end >= to, `the hat from ${from} to ${to} is whole in ${start} to ${end}`);
  }
  assert.equal(hatFocus(picture(160, 100, 0, 0), 160, 100), 50, "no red hat to be found: the middle");
  assert.equal(hatFocus(picture(80, 120, 4, 30), 80, 120), 50, "a tall photo is not cut at its sides");
}

/** A long name is drawn smaller. Cut, or on two lines, it is not his name any more. */
function aLongNameIsDrawnWhole() {
  const room = Number(/width > (\d+)/.exec(CARD_LAYOUT_SCRIPT)?.[1]);
  assert.ok(room > 0 && room <= CARD_WIDTH - 200, "a finger's width stays clear on both sides, for whoever cuts the paper");
  const words = /\.name \{[^}]*\}/.exec(card())?.[0] ?? "";
  assert.ok(words.includes("white-space: nowrap") && !words.includes("ellipsis"));
  assert.match(code("src/lib/christmas-card/render.ts"), /sizes\.length === 0\) \{\s*throw/, "a card whose letters were never fitted is not handed out");
}

/** Nobody can take a colleague's photo out with it, and it is gone with the season. */
function itIsOnlyEverYourOwn() {
  const route = code("app/api/christmas-card/route.ts");
  assert.deepEqual([...route.matchAll(/searchParams\.get\("([^"]+)"\)/g)].map(([, name]) => name), ["format"], "the address says the kind of file and nothing else");
  assert.match(route, /loadChristmasCard\(access\.hrId\)/);
  assert.deepEqual([...route.matchAll(/export async function (\w+)/g)].map(([, name]) => name), ["GET"], "it reads, it writes nothing");
  const refused = route.indexOf('access.source === "guest"');
  const over = route.indexOf("if (!seasonNow(null))");
  assert.ok(refused > 0 && over > refused && route.indexOf("loadChristmasCard(access") > over, "who asks, then the season, then the card");
  for (const path of ["src/components/christmas-card/christmas-card-door.tsx", "src/components/christmas-card/christmas-card-offer.tsx"]) {
    assert.match(code(path), /if \(!(?:useSeason\(\)|seasonNow\(null\))[^\n]*return null;/, `${path} is not there out of the season`);
  }
}

function theCookieNamesNobody() {
  assert.equal(christmasCardSavedCookie(false), "phoenix-christmas-card=saved; path=/; max-age=1814400; samesite=lax");
  assert.match(christmasCardSavedCookie(true), /; secure$/);
}

/**
 * Next's own request, as it stands while a page is drawn and after the person has gone. On 26 Dec 2026 the offer asked for its
 * cookie after the page's reads, somebody had left by then, and Next's refusal was filed as an error on the portal's home.
 */
async function whoeverHasLeftIsAskedNothing() {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external.js");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external.js");
  const { RequestCookies } = require("next/dist/server/web/spec-extension/cookies.js");
  const during = <T>(phase: "after" | "render", cookie: string, ask: () => T): T =>
    workAsyncStorage.run({ route: "/employee-portals" }, () =>
      workUnitAsyncStorage.run({ cookies: new RequestCookies(new Headers({ cookie })), phase, type: "request" }, ask),
    );

  assert.equal(await during("render", "", christmasCardSaved), false, "nothing saved: the line is offered");
  assert.equal(await during("render", `${CHRISTMAS_CARD_COOKIE}=saved`, christmasCardSaved), true, "saved: it is not");
  assert.throws(() => during("after", "", () => cookies()), /inside `after\(\)`/, "Next still refuses a cookie to a page nobody waits for");
  assert.equal(await during("after", "", christmasCardSaved), true, "and whoever has left is offered nothing, without an error");

  // Asked before the page waits for anything, so the answer is the person's own and never the one above.
  const drawn = ["app/employee-portals/page.tsx", "app/employee-portals/training-manager/page.tsx"];
  for (const page of drawn) {
    const body = code(page).split(/export default async function \w+\([^\n]*\{\n/)[1] ?? "";
    const asked = body.indexOf("void christmasCardSaved();");
    assert.ok(asked !== -1 && asked < body.indexOf("await "), `${page} asks before its first wait`);
  }
  assert.doesNotMatch(code("src/components/christmas-card/christmas-card-offer.tsx"), /next\/headers/, "the offer never reads the request itself");
}

export async function runChristmasCardTests() {
  itCarriesEverything();
  itSaysOnlyWhoTheyAre();
  whoeverHasNoPhotoHasThePhoenix();
  aWidePhotoIsCutRoundTheHat();
  aLongNameIsDrawnWhole();
  itIsOnlyEverYourOwn();
  theCookieNamesNobody();
  await whoeverHasLeftIsAskedNothing();
}
