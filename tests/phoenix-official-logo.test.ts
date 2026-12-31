import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";

// ─────────────────────────────────────────────────────────────────────────────
// THE OFFICIAL PHOENIX LOGO IS THE RINGED EMBLEM — the phoenix inside a ring, over rising bars.
//
// The owner, 2026-09-11, sending that mark: "This is the original contract logo of Phoenix. So fix
// here and deep audit everywhere in the system and fix with the correct logo." The same night two
// document attempts had carried other Phoenix drawings that sat in `public/brand/` beside the real
// one — a bird with no ring, and a brand-sheet lockup reading PEOPLE • PERFORMANCE • INTELLIGENCE —
// and the browser tab, the phone home-screen icon, the desktop notification and the Excel exports'
// corner mark were all still wearing a glowing bird that is not the logo at all.
//
// WHY A PICTURE TEST, NOT A FILE-NAME TEST. Every wrong mark had a plausible name
// (`phoenix-main-logo.png`, `phoenix-required-brand.png`), and the Excel mark was a base64 string no
// name search can see. So each surface is compared with the official emblem by a 64-bit difference
// hash. Measured when this was written: every correct surface sat 0–5 bits from the reference, and
// every wrong drawing it replaced sat 17–30 bits away.
//
// WHAT IT PINS
//   1. the reference emblem itself, by its own hash — so swapping the reference cannot make every
//      other check agree with a wrong mark;
//   2. a negative control — the Sato mark must read as DIFFERENT, or the comparator is blind and
//      every pass below is vacuous;
//   3. the browser and app icons, the marks the app shell draws, the email signatures, the camera
//      watermark, the notification icon and the Excel exports' embedded mark;
//   4. that the retired drawings are gone from `public/` and no code path points at them.
//
// THE BROWSER TAB AND THE PHONE ICONS WEAR THE FIRE-CRESTED HEAD, FROM THE SIDE (owner, 25 Dec 2026,
// evening: "FAVICON"). The head and chest looking right, his crest burning at its tips: `app/icon.png`,
// `app/apple-icon.png` and `app/favicon.ico`. It replaced the face looking straight out that he had chosen
// that afternoon, and the whole bird in flight he tried in between. He asked for it bigger the same evening,
// so the foot of the chest runs off the lower edge and the face and the fire fill the square. Measured: every
// size sits 0 to 5 bits from the reference; that face, the ringed emblem and his wings sit 21 to 33 bits away.
// IN THE TAB ITSELF, 16 to 64 dots, the feathers of that picture were a blur ("clearer in the tab above … its
// details is not appealing", the same evening), so `favicon.ico` is the same realistic head made for that size:
// closer on the face, the hair-lines softened, the light stronger, the eye larger. NEVER A FLAT DRAWING: he was
// shown two and turned them down ("I wanted the realistic favicon, not the drawn one"). It sits 21 bits from the
// full picture, so it has its own reference. A flat drawing of the same head can sit 8 bits from it, so that is
// told by its tones instead: the eight commonest cover 19 to 20% of the realistic head and 52 to 67% of a flat one.
// Every other surface below keeps the ringed emblem until he names it.
//
// THE ADMIN MENU WEARS HIS FIRE OVER THE NAME (owner, 25 Dec 2026: "3, his fire over the name", from six).
// `adminSidebarLockup` is that drawing. FOLDED, the menu wears his wings (`adminRailMark`), as the portal's
// folded strip does ("the photo in the sidebar when it is collapsed … employee portal and admin", the same
// evening), and so does the top bar beside the person's name (`topbarMark`). The ringed lockup the menu logo
// replaced sits 33 bits away from it, the ringed square mark 26 to 29.
//
// A red here is a wrong logo reaching users. Fix the ASSET, never the hash: the reference hash moves
// only when the owner changes the logo.
// ─────────────────────────────────────────────────────────────────────────────

const OFFICIAL_EMBLEM = "public/brand/identity-strip-emblem.png";

/** Difference hash of the official emblem flattened on white and on black, measured 2026-09-11. */
const OFFICIAL_HASH = { onBlack: "55cc69692f5b0f0e", onWhite: "b20e96c4e8d0c879" } as const;

/** The owner's fire-crested head, from the side: the 512px app icon, hashed on white and on the black an iPhone puts behind it. */
const TAB_ICON = "app/icon.png";
const TAB_ICON_HASH = { onInk: "ae5f33a14d0e2721", onWhite: "d1b8f0e0ccede4e0" } as const;

/** The same realistic head, closer on the face, for the tab's 16 to 64 dots: favicon.ico at 64px, on white. */
const TAB_CLOSE_HASH = "a2f8f0c2989cc9a1";

/** The most of the head its eight commonest tones may cover, from 32px up. Realistic 0.20, a flat drawing 0.52. */
const FLAT_DRAWING_SHARE = 0.35;

/** The admin menu's logo on the menu's own black: the face, the crest over the name, PHOENIX WORKFORCE. */
const MENU_LOGO_HASH = "305c666575514f4a";

/** The same logo drawn for the portal's white menu, its letters running from crimson to gold. On white. */
const PORTAL_LOGO_HASH = "cdc1e178488090b4";

/** His big logo, the phoenix's head between two open wings, on the top bar's near-black. */
const WINGS_HASH = "69494deccc4d692b";

/** Slack for a resampler or libvips upgrade re-rounding the reference itself. */
const REFERENCE_DRIFT_BITS = 4;

/** At most this many bits apart is the same mark. Correct surfaces measured 0–5, wrong ones 17–30. */
const SAME_MARK_BITS = 10;

/**
 * How much of its icon the head fills, across and down ("could it be a bit bigger"). One faint row at 16px is
 * 6%. The whole picture, taller than it is wide, filled 81% of the width and was sent back for it, as the first
 * wings icon was at 63 to 70% of the height.
 */
const ICON_FILL = 0.9;

const WHITE = "#ffffff";
const BLACK = "#000000";
/** Near-black, for reading a clear icon the way an iPhone shows it: the phone paints its own black behind. */
const INK = "#15100e";

/** Drawings that are NOT the logo, removed 2026-09-11. None may come back, and nothing may point at one. */
const RETIRED = [
  "brand/phoenix-favicon-transparent.png",
  "brand/phoenix-icon-transparent.png",
  "brand/phoenix-logo-reference.png",
  "brand/phoenix-main-logo.png",
  "brand/phoenix-primary-icon.png",
  "brand/phoenix-primary-logo.png",
  "brand/phoenix-required-brand.png",
  "brand/sfe-logo.png",
  "assets/branding/phoenix-mindset-banner.png",
] as const;

async function differenceHash(input: string | Buffer, background: string): Promise<string> {
  const flat = await sharp(input).flatten({ background }).png().toBuffer();
  let framed = flat;
  try {
    // Trim the uniform border, so the padding a mark has inside its own canvas does not decide it.
    framed = await sharp(flat).trim({ threshold: 24 }).png().toBuffer();
  } catch {
    framed = flat;
  }
  const grey = await sharp(framed).resize(9, 8, { fit: "fill" }).grayscale().raw().toBuffer();
  let hex = "";
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) byte = (byte << 1) | (grey[y * 9 + x] > grey[y * 9 + x + 1] ? 1 : 0);
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

function hammingBits(a: string, b: string): number {
  let bits = 0;
  for (let i = 0; i < a.length; i += 2) {
    let v = Number.parseInt(a.slice(i, i + 2), 16) ^ Number.parseInt(b.slice(i, i + 2), 16);
    while (v) {
      bits += v & 1;
      v >>= 1;
    }
  }
  return bits;
}

function icoEntries(file: string): { png: Buffer; size: number }[] {
  const buf = readFileSync(file);
  const entries: { png: Buffer; size: number }[] = [];
  for (let i = 0; i < buf.readUInt16LE(4); i++) {
    const at = 6 + i * 16;
    const offset = buf.readUInt32LE(at + 12);
    entries.push({ png: buf.subarray(offset, offset + buf.readUInt32LE(at + 8)), size: buf[at] || 256 });
  }
  return entries;
}

function textFilesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      files.push(...textFilesUnder(full));
    } else if (/\.(ts|tsx|js|mjs|cjs|jsx|json|html|css|sql|toml)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

export async function runPhoenixOfficialLogoTests() {
  const referenceOnWhite = await differenceHash(OFFICIAL_EMBLEM, WHITE);
  const referenceOnBlack = await differenceHash(OFFICIAL_EMBLEM, BLACK);
  assert.ok(
    hammingBits(referenceOnWhite, OFFICIAL_HASH.onWhite) <= REFERENCE_DRIFT_BITS
      && hammingBits(referenceOnBlack, OFFICIAL_HASH.onBlack) <= REFERENCE_DRIFT_BITS,
    `${OFFICIAL_EMBLEM} is no longer the emblem the owner named — every check below compares against it, so a swapped reference would pass a wrong logo everywhere`,
  );

  const satoBits = hammingBits(await differenceHash("public/brand/sato-pharma-logo-on-light.png", WHITE), referenceOnWhite);
  assert.ok(
    satoBits > SAME_MARK_BITS + 4,
    `the comparator reads the Sato mark as the Phoenix emblem (${satoBits} bits apart) — it can no longer tell two marks apart, so every pass below would be vacuous`,
  );

  const sameMark = async (label: string, input: string | Buffer, background: string) => {
    const reference = background === BLACK ? referenceOnBlack : referenceOnWhite;
    const bits = hammingBits(await differenceHash(input, background), reference);
    assert.ok(
      bits <= SAME_MARK_BITS,
      `${label} is not the ringed Phoenix emblem (${bits} bits from it, where the same mark is at most ${SAME_MARK_BITS}) — the owner's original logo is the phoenix inside a ring over rising bars`,
    );
  };

  // The browser tab, the installed app and the iPhone home screen: the owner's fire-crested head, never the ringed emblem.
  const tabOnWhite = await differenceHash(TAB_ICON, WHITE);
  const tabOnInk = await differenceHash(TAB_ICON, INK);
  assert.ok(
    hammingBits(tabOnWhite, TAB_ICON_HASH.onWhite) <= REFERENCE_DRIFT_BITS
      && hammingBits(tabOnInk, TAB_ICON_HASH.onInk) <= REFERENCE_DRIFT_BITS,
    `${TAB_ICON} is no longer the fire-crested head the owner chose for the browser tab`,
  );
  const ringedBits = hammingBits(tabOnWhite, referenceOnWhite);
  assert.ok(
    ringedBits > SAME_MARK_BITS + 4,
    `the comparator reads the fire-crested head and the ringed emblem as one mark (${ringedBits} bits apart), so it could not tell the old tab icon from the new one`,
  );
  const sameTabMark = async (label: string, input: string | Buffer, background: string) => {
    const bits = hammingBits(await differenceHash(input, background), background === INK ? tabOnInk : tabOnWhite);
    assert.ok(
      bits <= SAME_MARK_BITS,
      `${label} is not the owner's fire-crested head (${bits} bits from it, where the same mark is at most ${SAME_MARK_BITS})`,
    );
  };
  // "transparent background" (owner, the same day): the corners of every icon are see-through.
  const isClearAround = async (label: string, input: string | Buffer, chestAtFoot = false) => {
    const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    // In the tab's own drawing his chest runs through the bottom left corner; the other three are clear.
    const second = chestAtFoot ? ([info.width - 1, 0] as const) : ([0, info.height - 1] as const);
    for (const [x, y] of [[0, 0], second, [info.width - 1, info.height - 1]] as const) {
      const alpha = data[(y * info.width + x) * info.channels + 3];
      assert.equal(alpha, 0, `${label} has a painted background at ${x},${y}: the owner asked for a transparent one`);
    }
  };
  await isClearAround(TAB_ICON, TAB_ICON);
  await isClearAround("app/apple-icon.png, the iPhone home-screen icon", "app/apple-icon.png");
  const fillsItsIcon = async (label: string, input: string | Buffer, background: string) => {
    const { height, width } = await sharp(input).metadata();
    const flat = await sharp(input).flatten({ background }).png().toBuffer();
    const { info } = await sharp(flat).trim({ background, threshold: 24 }).toBuffer({ resolveWithObject: true });
    const across = info.width / (width ?? 1);
    const down = info.height / (height ?? 1);
    assert.ok(
      across >= ICON_FILL && down >= ICON_FILL,
      `${label} draws the logo over ${Math.round(across * 100)}% of its width and ${Math.round(down * 100)}% of its height: the owner asked for it bigger, so it fills the icon`,
    );
  };
  await fillsItsIcon(TAB_ICON, TAB_ICON, WHITE);
  await fillsItsIcon("app/apple-icon.png, the iPhone home-screen icon", "app/apple-icon.png", INK);
  await sameTabMark("app/apple-icon.png, the iPhone home-screen icon", "app/apple-icon.png", INK);
  const favicon = icoEntries("app/favicon.ico");
  assert.deepEqual(
    favicon.map((entry) => entry.size).sort((a, b) => a - b),
    [16, 32, 48, 64],
    "favicon.ico carries exactly the 16/32/48/64 sizes app/layout.tsx declares for it",
  );
  for (const entry of favicon) {
    // Every size is held to its picture and its size, 16px included.
    const bits = hammingBits(await differenceHash(entry.png, WHITE), TAB_CLOSE_HASH);
    assert.ok(
      bits <= SAME_MARK_BITS,
      `app/favicon.ico at ${entry.size}px is not the owner's realistic fire-crested head made for the tab (${bits} bits from it): the full picture is a blur at this size, and he turned the flat drawings down`,
    );
    if (entry.size >= 32) {
      const { data } = await sharp(entry.png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const tones = new Map<number, number>();
      let solid = 0;
      for (let at = 0; at < data.length; at += 4) {
        if (data[at + 3] <= 250) continue;
        solid++;
        const tone = ((data[at] >> 4) << 8) | ((data[at + 1] >> 4) << 4) | (data[at + 2] >> 4);
        tones.set(tone, (tones.get(tone) ?? 0) + 1);
      }
      const commonest = [...tones.values()].sort((a, b) => b - a).slice(0, 8).reduce((sum, count) => sum + count, 0);
      assert.ok(
        solid > 0 && commonest / solid <= FLAT_DRAWING_SHARE,
        `app/favicon.ico at ${entry.size}px is a flat drawing (eight tones cover ${Math.round((commonest / solid) * 100)}% of it): the owner asked for the realistic head`,
      );
    }
    await isClearAround(`app/favicon.ico at ${entry.size}px`, entry.png, true);
    await fillsItsIcon(`app/favicon.ico at ${entry.size}px`, entry.png, INK);
  }

  // The marks the app shell draws — read from the brand config, so a repointed key is checked too.
  const settings = readFileSync("src/config/system-settings.ts", "utf8");
  const configured = new Map(
    [...settings.matchAll(/\b(iconLogo|loginEmblem|adminRailMark|adminSidebarLockup|topbarMark):\s*"([^"]+)"/g)].map((m) => [m[1] ?? "", m[2] ?? ""] as const),
  );
  for (const key of ["iconLogo", "loginEmblem", "adminRailMark", "adminSidebarLockup", "topbarMark"]) {
    const src = configured.get(key);
    assert.ok(src, `system-settings.ts no longer names ${key}, so this test can no longer see the mark the app shell draws`);
    assert.ok(existsSync(`public${src}`), `${key} points at ${src}, which is not in public/ — the app shell would draw a broken image`);
  }
  await sameMark("the brand config's iconLogo", `public${configured.get("iconLogo")}`, WHITE);
  await sameMark("the brand config's loginEmblem", `public${configured.get("loginEmblem")}`, WHITE);
  for (const [place, key] of [["beside the name in the top bar", "topbarMark"], ["on the folded admin menu", "adminRailMark"]] as const) {
    const wings = `public${configured.get(key)}`;
    const wingsBits = hammingBits(await differenceHash(wings, INK), WINGS_HASH);
    assert.ok(
      wingsBits <= SAME_MARK_BITS,
      `the picture ${place} (${wings}) is not the owner's wings logo (${wingsBits} bits from it)`,
    );
    await isClearAround(`the wings ${place}`, wings);
  }
  assert.match(
    readFileSync("src/components/layout/sidebar.tsx", "utf8"),
    /className="h-\[43px\] w-\[62px\] object-contain"\s+height=\{43\}\s+priority\s+src=\{systemAssets\.adminRailMark\}/,
    "the folded admin menu draws the wings at the size the portal's folded strip draws them",
  );
  assert.match(
    readFileSync("src/components/layout/topbar.tsx", "utf8"),
    /src=\{systemAssets\.topbarMark\}/,
    "the top bar draws the wings beside the person's name, the picture the owner picked from four",
  );

  // The portal's identity banner, and the saved performance card that restates it in print: the same wings,
  // in their own colours and very pale ("1", from three, 25 Dec 2026). The rest of the banner never moved.
  const bannerWings = "public/brand/identity-wings-watermark.webp";
  const strongest = (await sharp(bannerWings).stats()).channels[3]?.max ?? 255;
  assert.ok(strongest > 20 && strongest <= 64, `${bannerWings} is ${strongest} of 255 at its strongest: a watermark stays pale behind the name, and still shows`);
  const bannerInFull = await sharp(bannerWings).linear([1, 1, 1, 6], [0, 0, 0, 0]).png().toBuffer();
  const bannerBits = hammingBits(await differenceHash(bannerInFull, INK), WINGS_HASH);
  assert.ok(bannerBits <= SAME_MARK_BITS, `the identity banner's watermark is not the owner's wings logo (${bannerBits} bits from it)`);
  for (const [file, times] of [["src/components/phoenix-signature-card/PhoenixSignatureCard.tsx", 2], ["src/lib/employee-portal/performance-card-render.ts", 1]] as const) {
    const source = readFileSync(file, "utf8");
    assert.equal(source.split("brand/identity-wings-watermark.webp").length - 1, times, `${file} draws the wings behind the name, on every size it draws the banner at`);
    assert.ok(!source.includes("brand/identity-watermark.png"), `${file} is back on the old bird in the ring`);
  }
  const menuLogo = `public${configured.get("adminSidebarLockup")}`;
  const menuBits = hammingBits(await differenceHash(menuLogo, BLACK), MENU_LOGO_HASH);
  assert.ok(
    menuBits <= SAME_MARK_BITS,
    `the admin menu's logo (${menuLogo}) is not the phoenix with his fire over the name (${menuBits} bits from it, where the same mark is at most ${SAME_MARK_BITS})`,
  );
  // It is painted on the menu's own black, so a ground of any other colour shows as a box round it.
  const { data: menuPixels, info: menuInfo } = await sharp(menuLogo).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (const [x, y] of [[0, 0], [menuInfo.width - 1, 0], [0, menuInfo.height - 1], [menuInfo.width - 1, menuInfo.height - 1]] as const) {
    const at = (y * menuInfo.width + x) * menuInfo.channels;
    assert.deepEqual([...menuPixels.subarray(at, at + 3)], [0, 0, 0], `${menuLogo} is not on pure black at ${x},${y}, so its edge would show in the menu`);
  }

  // The employee portal's menu: the logo for its white panel, the gold twin for dark mode.
  const portalLogos = [
    { background: WHITE, file: "public/brand/phoenix-portal-logo.webp", hash: PORTAL_LOGO_HASH },
    { background: BLACK, file: "public/brand/phoenix-portal-logo-dark.webp", hash: MENU_LOGO_HASH },
  ];
  for (const { background, file, hash } of portalLogos) {
    const bits = hammingBits(await differenceHash(file, background), hash);
    assert.ok(bits <= SAME_MARK_BITS, `${file} is not the owner's logo with his fire over the name (${bits} bits from it)`);
    await isClearAround(file, file);
  }
  // The folded menu wears the wings, the picture held to his logo above ("remove this logo and put the
  // wings up one", 25 Dec 2026).
  assert.equal(
    readFileSync("src/components/employee-portal/employee-portal-layout.tsx", "utf8").split(`src="${configured.get("topbarMark")}"`).length - 1,
    1,
    "the portal's folded menu draws the owner's wings, the same picture as the top bar",
  );

  // Every notification, on a computer and on a phone: his fire-crested head, the fire whole ("Change the
  // icon", 26 Dec 2026). It was the ringed emblem until then.
  const notice = settings.match(/\bnotificationIcon:\s*"(\/brand\/[^"?]+\.png)\?v=[\w-]+"/)?.[1];
  assert.ok(notice, "system-settings.ts names the notifications' picture with a ?v=, or a phone keeps the old one");
  await sameTabMark("the notification icon", `public${notice}`, WHITE);
  await sameTabMark("the notification icon", `public${notice}`, INK);
  await isClearAround("the notification icon", `public${notice}`);
  await fillsItsIcon("the notification icon", `public${notice}`, WHITE);
  const raising = textFilesUnder("src").filter((file) => /\bnew Notification\(/.test(readFileSync(file, "utf8")));
  assert.ok(raising.length >= 2, `only ${raising.length} file raises a desktop notification: this check can no longer see them`);
  for (const file of raising) {
    const source = readFileSync(file, "utf8");
    assert.equal(
      source.split("icon: systemAssets.notificationIcon").length,
      source.split("new Notification(").length,
      `${file} raises a notification without the owner's fire-crested head`,
    );
  }

  // Everywhere the mark leaves the app.
  await sameMark("the HR email signature", "public/assets/branding/phoenix-hr-email-signature.png", WHITE);
  await sameMark("the small HR email signature", "public/assets/branding/phoenix-hr-signature-small.png", WHITE);
  await sameMark("the camera evidence watermark", "public/brand/phoenix-camera-watermark.png", WHITE);

  const assets = readFileSync("src/lib/export/phoenix-pdf-assets.ts", "utf8");
  const quote = assets.indexOf('"');
  const exportMark = Buffer.from(assets.slice(quote + 1, assets.indexOf('"', quote + 1)), "base64");
  await sameMark("the Excel exports' corner mark (PHOENIX_RAIL_MARK_PNG_BASE64)", exportMark, BLACK);

  // The retired drawings stay retired.
  for (const retired of RETIRED) {
    assert.ok(!existsSync(`public/${retired}`), `public/${retired} is back — it is not the Phoenix logo, and it was removed so no session reaches for it again`);
  }
  // ── The Sato Arabic mark carries no dots BELOW the line ─────────────────────────────────
  // The owner, 2026-09-12: "you will find 2 point under س and another 2 under ا remove them". Four
  // diamonds sat under the baseline of the calligraphy and came off by hand — 5,461 pixels, two
  // connected components, nothing else touched.
  //
  // 🔴 THIS IS A PIXEL TEST BECAUSE THE FILE IS DERIVED. The mark was built from a source image
  // by a recipe (trim, resize to 1100, luminance to alpha, flatten to the house blue, 4-colour
  // palette), and re-running that recipe puts every one of these dots straight back. Nothing about
  // the file name, its size or its hash would say so. The two boxes below are where they were.
  const MARK = "public/brand/sato-pharma-arabic-on-light.png";
  // One box per dot, 25px square on the dot's own centre. MEASURED: each was 625 of 625 cells solid
  // ink before the edit and 0 after. A box round the whole PAIR cannot be used — a real stroke clips
  // the corner of the left pair's bounding box, so that test could never read zero.
  const DOTS = [
    { name: "the right dot under the right group", cx: 984, cy: 786 },
    { name: "the left dot under the right group", cx: 937, cy: 786 },
    { name: "the right dot under the alif", cx: 430, cy: 767 },
    { name: "the left dot under the alif", cx: 384, cy: 771 },
  ];
  {
    const { data, info } = await sharp(MARK).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, 1100, "the boxes below are measured in this artwork's own pixels, so its size is part of the check");
    assert.equal(info.height, 813, "the same — a resized mark would move the boxes off the dots and pass while still wearing them");
    const inkAt = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3] > 8;
    let total = 0;
    for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) if (inkAt(x, y)) total++;
    assert.ok(total > 150_000, `the mark has almost no ink in it (${total} px) — an empty file would pass every box below`);
    for (const dot of DOTS) {
      let found = 0;
      for (let y = dot.cy - 12; y <= dot.cy + 12; y++) for (let x = dot.cx - 12; x <= dot.cx + 12; x++) if (inkAt(x, y)) found++;
      assert.equal(
        found, 0,
        `${dot.name} is back on the Arabic mark (${found} px of ink where it stood) — the owner had it removed, `
          + "and rebuilding the file from its source image restores it silently",
      );
    }
  }

  const pointers: string[] = [];
  for (const file of ["src", "app", "public", "lib", "scripts", "supabase"].flatMap(textFilesUnder)) {
    const text = readFileSync(file, "utf8");
    for (const retired of RETIRED) if (text.includes(retired)) pointers.push(`${file} -> ${retired}`);
  }
  assert.deepEqual(pointers, [], "a code path points at a retired Phoenix drawing, which would render a broken image or a wrong logo");
}
