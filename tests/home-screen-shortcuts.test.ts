import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { phoenixCrmModuleForSlug } from "../src/lib/phoenix-crm/modules.ts";

// Hold the Phoenix icon on an Android phone: My visits, Submit expense (owner, 26 Dec 2026). A shortcut to a page
// that moved would open a "not found" on a phone, and nothing in the app would ever show it.

type Icon = { sizes: string; src: string; type: string };
type Manifest = { icons: Icon[]; shortcuts: { icons: Icon[]; name: string; url: string }[]; start_url: string };

/** A picture's own width and height, read from its first bytes. */
function pngSize(path: string): string {
  const bytes = readFileSync(path);
  assert.equal(bytes.subarray(1, 4).toString("latin1"), "PNG", `${path} is a PNG`);
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

export function runHomeScreenShortcutsTests() {
  const manifest = JSON.parse(readFileSync("public/manifest.json", "utf8")) as Manifest;
  assert.deepEqual(manifest.shortcuts.map(({ name, url }) => [name, url]), [
    ["My visits", "/employee-portals/field-crm/visits"],
    ["Submit expense", "/employee-portals/submit-expense"],
  ]);
  assert.equal(phoenixCrmModuleForSlug("visits")?.key, "visits", "My visits is still a page of Phoenix CRM");
  assert.ok(existsSync("app/employee-portals/field-crm/[module]/page.tsx"));
  // Everyone who can hold the icon lands somewhere of his own: the expense page hands a rep to Expenses.
  assert.match(readFileSync("app/employee-portals/submit-expense/page.tsx", "utf8"), /access\.role === "Medical Rep"\) \{\s*redirect\("\/employee-portals\/expenses"\)/);

  for (const { icons, name } of manifest.shortcuts) {
    assert.equal(icons.length, 1, `${name} has its own picture`);
    const [icon] = icons;
    assert.equal(pngSize(`public${icon!.src.split("?")[0]}`), icon!.sizes, `${name}: the picture is the size it says`);
    const side = Number(icon!.sizes.split("x")[0]);
    assert.ok(side >= 96, `${name}: Android asks for 96 or more`);
  }
}
