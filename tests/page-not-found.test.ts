import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

/** An address with no page answers in the app's own look, in every shell, and never says why. */
export function runPageNotFoundTests() {
  for (const file of ["app/not-found.tsx", "app/(admin)/not-found.tsx", "app/employee-portals/not-found.tsx"]) {
    assert.ok(existsSync(file), `${file}: without it a wrong address shows the framework's own bare 404 on a black screen`);
    assert.match(readFileSync(file, "utf8"), /<PageNotFound \/>/, `${file} draws the one shared screen`);
  }

  // `notFound()` is also how a page declines a viewer, so what is on the screen may not hint at it.
  const screen = readFileSync("src/components/ui/page-not-found.tsx", "utf8");
  const drawn = screen.slice(screen.indexOf("return ("));
  assert.doesNotMatch(drawn, /access|permission|allowed|role|administrator|denied/i, "the screen never tells a declined viewer that a page is there");
  assert.match(drawn, /loading="eager"/, "its picture is the top of the screen: told to wait its turn, it left an empty space there on a slow line");
  assert.match(drawn, /href="\/"/, "and it offers the way back: / sends each role to its own home page");
}
