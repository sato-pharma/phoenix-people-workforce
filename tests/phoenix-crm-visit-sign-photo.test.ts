import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

import * as request from "../src/lib/phoenix-crm/sign-photo-request.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * "New signboard photo needed" is said on the rep's visit too (owner, 25 Dec 2026: "Show it on the visit"). It was
 * drawn on the List alone: 17 clinics had waited since October through 83 visits, and no new photo had come in.
 */

const ADVICE = "This photo does not show the customer's nameplate.";
const waiting = { placeId: "p1", label: null, address: "8 Sample Street", signboardRetake: ADVICE };
const other = { placeId: "p2", label: "Second clinic", address: "9 Sample Street" };

function theRules() {
  assert.deepEqual(request.signPhotoRequestsOf([]), []);
  assert.deepEqual(request.signPhotoRequestsOf([other]), [], "a clinic that waits on nothing asks for nothing");
  assert.deepEqual(request.signPhotoRequestsOf([waiting]), [{ advice: ADVICE, placeId: "p1", where: null }], "one clinic needs no address to tell it from another");
  assert.deepEqual(request.signPhotoRequestsOf([other, waiting]), [{ advice: ADVICE, placeId: "p1", where: "8 Sample Street" }], "of two clinics, the one that waits is named");

  assert.deepEqual(request.signPhotoForVisit(waiting, "rep"), { signboardRetake: ADVICE });
  assert.deepEqual(request.signPhotoForVisit(waiting, "manager"), {}, "a manager's form never carries it: only the territory's own rep may take the photo");
  assert.deepEqual(request.signPhotoForVisit({ ...waiting, sharedPlaceId: "b1" }, "rep"), {}, "a customer seated in a building has no sign of his own there");
  assert.deepEqual(request.signPhotoForVisit({ ...other, signboardRetake: null }, "rep"), {}, "and nothing is sent for every other place");

  assert.equal(request.signPhotosAfterVisit({ farHoldNote: null }, [waiting]).length, 1);
  assert.deepEqual(request.signPhotosAfterVisit({ farHoldNote: "far" }, [waiting]), [], "a visit kept as too far away is not at the clinic, where alone the photo is taken");
}

type Element = { props: { children?: unknown; onClick?: () => void } };

/** The two notes, drawn by React from the file itself. */
function theNotes() {
  const realRequire = createRequire(import.meta.url);
  const { createElement } = realRequire("react") as { createElement: (type: unknown, props: unknown, ...children: unknown[]) => unknown };
  const { renderToStaticMarkup } = realRequire("react-dom/server") as { renderToStaticMarkup: (node: unknown) => string };
  const { outputText } = ts.transpileModule(readFileSync("src/components/phoenix-crm/sign-photo-ask.tsx", "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const buttons: Array<() => void> = [];
  const ui = {
    CrmButton: ({ children, onClick }: { children?: unknown; onClick: () => void }) => {
      buttons.push(onClick);
      return createElement("button", null, children);
    },
    CrmNote: ({ children, title }: { children?: unknown; title?: string }) => createElement("div", null, createElement("b", null, title), children),
  };
  const exported = {} as { SignPhotoAfterVisit: (props: unknown) => Element[]; SignPhotoOnVisit: (props: unknown) => Element[] };
  new Function("require", "exports", outputText)(
    (name: string) => (name === "@/lib/phoenix-crm/sign-photo-request" ? request : name === "@/components/phoenix-crm/ui" ? ui : realRequire(name)),
    exported,
  );
  const draw = (component: unknown, props: unknown) => renderToStaticMarkup(createElement(component, props)).replaceAll("&#x27;", "'");

  assert.equal(draw(exported.SignPhotoOnVisit, { places: [other] }), "", "an ordinary customer's form is unchanged");
  const form = draw(exported.SignPhotoOnVisit, { places: [waiting] });
  for (const words of [request.SIGN_PHOTO_NEEDED_TITLE, ADVICE, request.SIGN_PHOTO_AFTER_THE_VISIT]) assert.ok(form.includes(words), `the form says: ${words}`);
  assert.equal(buttons.length, 0, "the visit form gains no press: leaving it for the camera would lose what he has written");

  const taken: request.SignPhotoRequest[] = [];
  const after = draw(exported.SignPhotoAfterVisit, { customerName: "Customer One", onTake: (one: request.SignPhotoRequest) => taken.push(one), requests: request.signPhotoRequestsOf([waiting]) });
  for (const words of [request.SIGN_PHOTO_NEEDED_TITLE, "Customer One", ADVICE, request.SIGN_PHOTO_BUTTON]) assert.ok(after.includes(words), `after the visit he reads: ${words}`);
  assert.equal(buttons.length, 1);
  buttons[0]!();
  assert.deepEqual(taken.map((one) => one.placeId), ["p1"], "the button opens the camera on the clinic that waits");
  // An Arabic name reads right to left but stands on the left, under the title, like every other name on the screen.
  const named = draw(exported.SignPhotoOnVisit, { places: [other, waiting] });
  for (const note of [after, named]) {
    assert.match(note, /<span dir="auto">[^<]+<\/span>/);
    assert.doesNotMatch(note, /class="[^"]*block[^"]*" dir="auto"|dir="auto" class="[^"]*block/, "never the whole line, which would push the name to the far side");
  }
  // Golden rule #1: the way he hears of it is about the photo, never about him.
  assert.doesNotMatch(`${form} ${after}`, /check|flag|reject|metre|meter|GPS|suspicious|wrong/i);
}

function whereItIsWired() {
  const source = (path: string) => stripComments(readFileSync(path, "utf8")).replaceAll("\r\n", "\n");
  assert.match(source("src/lib/phoenix-crm/server/visits.ts"), /\.\.\.signPhotoForVisit\(place, enteredAs\),/, "the form's read carries the request");
  assert.match(source("src/components/phoenix-crm/visit-log-form.tsx"), /<SignPhotoOnVisit places=\{customer\.places\} \/>/, "the visit form says it");
  const tab = source("src/components/phoenix-crm/visits-tab.tsx");
  assert.match(tab, /signPhotos: signPhotosAfterVisit\(visit, places\)/, "a saved visit carries what its clinics wait on");
  assert.match(tab, /<SignPhotoAfterVisit\s/, "the day screen asks for it");
  assert.match(tab, /setSignPhoto\(null\);\s*setSaved\(\{ kind: "sign_photo", notice \}\);\s*form\.reload\(\);/, "once taken, the form is read again and stops asking");
  assert.equal(tab.match(/setSaved\(null\);\s*setSignPhoto\(null\);/g)?.length, 2, "Add visit and a stop from Today open over the camera, never behind it");
  // One photo form, one door on the server, whichever screen he came from.
  const retake = source("src/components/phoenix-crm/signboard-retake-screen.tsx");
  assert.equal(retake.match(/"\/api\/phoenix-crm\/list\/places\/signboard"/g)?.length, 1);
  assert.match(retake, /<SignboardRetakeForm\s/, "the List draws the same form");
}

export function runPhoenixCrmVisitSignPhotoTests() {
  theRules();
  theNotes();
  whereItIsWired();
}
