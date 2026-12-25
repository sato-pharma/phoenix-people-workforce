// The login page must fit a phone — and on a phone SIGN IN must be on the first screen, without a scroll.
//
// WHY THIS EXISTS. `/login` is the one page every employee sees before anything else, and since
// 2026-09-29 it is also the mobile app's own login: the Expo app renders this exact page in a
// WebView (`mobile/src/app/login.tsx`), because the owner asked for the app's login to be "exactly
// as the web app". So a regression here is not one page — it is the front door on every phone, every
// tablet and the web at once, and on the app it is the only screen standing between a rep and the
// portal.
//
// Nothing guarded it. Measured 2026-09-29: every test touching `/login` graded auth, sessions,
// WebAuthn or access control — not one asserted the FITS-THE-SCREEN GOLDEN RULE (AGENTS.md §4:
// never a horizontal scroll, always mobile AND desktop friendly). The page happens to be correct
// today; this keeps it correct.
//
// 🔴 THE LOAD-BEARING PROPERTY IS THAT THE PICTURE GIVES WAY TO THE FORM. Until 25 Dec 2026 the form simply came first on a
// phone and the picture lay under it. The owner then drew the phone himself — the phoenix on his stone at the top, the form
// below — so the promise is kept another way: the hall's height is what the screen has left over once Sign in is on it. Make
// the hall a little taller, or a field, and on a small phone the button slides under the edge while every large screen and
// every desktop picture still looks right, so review would not catch it. Section 1 does that sum from the style itself.
//
// WHAT THIS DELIBERATELY DOES NOT ASSERT. There is one `whitespace-nowrap` on the biometric sign-in
// button. It is not a layout floor: the button is `w-full`, and it only renders when
// `isUserVerifyingPlatformAuthenticatorAvailable()` resolves true (so, never in the app's WebView).
// Banning it would be asserting a defect that has not been shown to exist, against a design the
// owner froze as "exactly the web app". The rule this file enforces is the sideways-scroll one, and
// `min-w-*` / `overflow-x-*` are its actual causes.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import sharp from "sharp";

import { systemUiText } from "../src/config/system-settings.ts";
import { stripComments } from "./support/comment-strip.ts";

const LOGIN_PAGE = "src/components/auth/premium-login-page.tsx";
const HALL = "src/components/auth/auth-poster.tsx";
const POSTER = "src/components/auth/auth-poster.module.css";
const ROUTE = "app/login/page.tsx";
const RULE = "FITS-THE-SCREEN GOLDEN RULE (AGENTS.md §4)";

const read = (relativePath: string) =>
  readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");

export async function runLoginPageMobileFitTests() {
  const source = read(LOGIN_PAGE);
  const hall = read(HALL);
  const css = stripComments(read(POSTER));
  const route = read(ROUTE);

  // Anchors first. Without these the whole file could pass against a page that moved or was gutted,
  // which is the failure mode that makes a guard worse than none.
  assert.match(
    route,
    /PremiumLoginPage/,
    `${ROUTE} no longer renders PremiumLoginPage — this test grades a component the /login route has stopped using. ` +
      "Point it at whatever draws the login page now, rather than deleting it.",
  );
  assert.ok(
    source.includes("<PhoenixHall heading") && hall.includes("<aside>") && hall.includes("<section>{children}</section>"),
    `${LOGIN_PAGE} no longer stands in ${HALL}'s hall — find where the picture and the form live now and re-point the assertions.`,
  );

  // 1 · Sign in is on the first screen of every phone. This is the property worth a test.
  assert.ok(hall.indexOf("<aside>") < hall.indexOf("<section>"), "the hall is over the form, as the owner drew it, and in the order a screen reader meets it");
  const phone = css.slice(0, css.indexOf("@media (min-width: 1024px) and (min-aspect-ratio: 5 / 4) {"));
  const number = (pattern: RegExp) => {
    const found = pattern.exec(phone)?.[1];
    assert.ok(found, `${POSTER}: ${pattern} is not there any more, so the sum below has nothing to add up. Re-point it, never delete it.`);
    return Number(found);
  };
  // clamp(least, the whole form still on the screen, or on a short phone everything down to Sign in; across)
  const hallIs = (part: string) => number(new RegExp(String.raw`--k: calc\(clamp\(` + part + String.raw`\) / 866\)`));
  const least = hallIs(String.raw`(\d+)px, max\(100dvh - \d+px, min\(100dvh - \d+px, \d+px\)\), \d+cqw`);
  const whole = hallIs(String.raw`\d+px, max\(100dvh - (\d+)px, min\(100dvh - \d+px, \d+px\)\), \d+cqw`);
  const kept = hallIs(String.raw`\d+px, max\(100dvh - \d+px, min\(100dvh - (\d+)px, \d+px\)\), \d+cqw`);
  const short = hallIs(String.raw`\d+px, max\(100dvh - \d+px, min\(100dvh - \d+px, (\d+)px\)\), \d+cqw`);
  const across = hallIs(String.raw`\d+px, max\(100dvh - \d+px, min\(100dvh - \d+px, \d+px\)\), (\d+)cqw`);
  const heading = number(/\.heading \{[^}]*font-size: (\d+)px/) * number(/\.heading \{[^}]*line-height: ([\d.]+)/);
  const under = number(/\.subheading,\s*\.words \{[^}]*margin-top: (\d+)px/) + number(/\.subheading,\s*\.words \{[^}]*font-size: (\d+)px/) * 1.45;
  const field = number(/\.label \{[^}]*margin-bottom: (\d+)px/) + number(/\.label \{[^}]*line-height: (\d+)px/) + number(/\.input \{[^}]*height: (\d+)px/);
  const row = number(/\.row \{[^}]*margin-top: calc\((\d+)px/) + number(/\.tick \{[^}]*min-height: (\d+)px/); // one line: his drawing, and the reason for the row's own type size
  const go = number(/\.goAlone \{[^}]*margin-top: calc\((\d+)px/) + number(/\.go \{[^}]*height: (\d+)px/);
  const slip = number(/\.slip \{[^}]*margin-top: calc\((\d+)px/) + 2 * field + number(/\.cell \+ \.cell \{[^}]*margin-top: calc\((\d+)px/) + row + go;
  const biometrics = number(/\.wide \{[^}]*margin-top: calc\((\d+)px/) + number(/\.wide \{[^}]*min-height: (\d+)px/);
  // What a tall phone has left over is shared out between the lines, and none of it is taken on a phone that has nothing left.
  const shared = number(/--air: clamp\(0px, \(100dvh - 866 \* var\(--k\) - (\d+)px\) \/ 6, \d+px\);/);
  assert.ok(shared >= heading + under + slip + biometrics + 20, "the room it shares out is only what is left under the whole form");
  // An iPhone SE of 2016, one of 2022 inside Safari's own bars and without them, a small and a common Android, an iPhone 15.
  for (const [width, height] of [[320, 548], [375, 553], [375, 667], [360, 640], [360, 740], [393, 852]]) {
    const picture = Math.max(least, Math.min(Math.max(height - whole, Math.min(height - kept, short)), (width * across) / 100));
    const foot = picture + heading + under + slip;
    assert.ok(
      foot <= height,
      `${RULE}: on a phone of ${width} x ${height} the Sign in button ends at ${foot.toFixed(0)}, under the edge of the screen. ` +
        "The hall gives way to the form, never the other way round.",
    );
    if (height >= 740) assert.ok(foot + biometrics <= height, `on a phone of ${width} x ${height} the biometrics button is on the first screen too`);
  }

  // The same on the password pages, whose words are four lines over their two boxes. Their hall is a rule of its own, and it
  // weighs no more than the page's first one (:where), or it would beat the laptop's further down the sheet.
  const small = /\.stage:where\(:has\(\.words, \.hint\)\) > \* \{\s*--k: calc\(clamp\((\d+)px, max\(100dvh - (\d+)px, min\(100dvh - (\d+)px, (\d+)px\)\), (\d+)cqw\) \/ 866\);/.exec(phone)?.slice(1).map(Number);
  assert.ok(small, `${POSTER}: the password pages' hall is not where this reads it any more`);
  const [floor, all, button, brief, edge] = small;
  const [low, share, high] = /\.heading:has\(\+ \.words\) \{\s*font-size: clamp\((\d+)px, ([\d.]+)cqw, (\d+)px\);/.exec(phone)!.slice(1).map(Number);
  const said = under + 3 * 16 * 1.45 + number(/\.words p \+ p \{[^}]*margin-top: (\d+)px/);
  const boxes = number(/\.slip \{[^}]*margin-top: calc\((\d+)px/) + 2 * field + number(/\.cell \+ \.cell \{[^}]*margin-top: calc\((\d+)px/) + go;
  for (const [width, height] of [[320, 548], [375, 553], [375, 667], [360, 640], [360, 740], [393, 852]]) {
    const picture = Math.max(floor, Math.min(Math.max(height - all, Math.min(height - button, brief)), (width * edge) / 100));
    const foot = picture + Math.max(low, Math.min((width * share) / 100, high)) * 1.1 + said + boxes;
    assert.ok(foot <= height, `${RULE}: on a phone of ${width} x ${height} the password button ends at ${foot.toFixed(0)}, under the edge of the screen`);
  }
  assert.match(phone, /\.words p \{\s*text-wrap: balance;/, "no word is left alone on the last line");
  assert.match(css, /\.hint \{[^}]*text-wrap: balance;/, "nor under a box");

  // The hint in the first box, whole: "HR ID or name@satopharma.com" is 17.32em of Montserrat, and on 25 Dec 2026 a phone 360
  // across cut its last letter, because it was sized from the screen and not from the room beside the sign.
  const taken = number(/--sign: (\d+)px;/) + number(/\.input \{[^}]*padding: 0 \d+px 0 calc\(var\(--sign\) \+ (\d+)px\)/) + number(/\.input \{[^}]*padding: 0 (\d+)px/) + 2;
  const [largest, beside, long] = /\.input::placeholder \{[^}]*font-size: min\((\d+)px, \(100cqw - 2 \* var\(--margin\) - (\d+)px\) \/ ([\d.]+)\);/.exec(phone)!.slice(1).map(Number);
  assert.match(source, /HR ID or name@satopharma\.com/, "the words this was measured on");
  for (const width of [320, 345, 346, 360, 375, 390, 412, 430]) {
    const room = width - 2 * (width <= 345 ? number(/max-width: 345px\) \{\s*\.page \{\s*--margin: (\d+)px;/) : number(/--margin: (\d+)px;/)) - taken;
    const hint = Math.min(largest, (room + taken - beside) / long);
    assert.ok(hint * 17.32 <= room && hint >= 12, `on a phone ${width} wide the hint needs ${(hint * 17.32).toFixed(0)} of the ${room} its box has`);
  }

  // Why the page said no is under the button, so on a short phone it brings itself into view: red boxes alone say nothing.
  const refusal = read("src/components/auth/refusal.tsx");
  assert.match(refusal, /useEffect\(\(\) => \{[^]*scrollIntoView\(\{ behavior: still \? "auto" : "smooth", block: "nearest" \}\);\s*\}, \[children\]\);/, "it comes into view each time it changes, and without movement for a person who asked for less");
  assert.match(refusal, /role="alert"/, "and a screen reader says it");
  for (const page of [LOGIN_PAGE, "src/components/auth/password-setup-form.tsx", "src/components/auth/password-reset-request-page.tsx"]) {
    assert.match(read(page), /<Refusal[^>]*>\{error\}<\/Refusal>/, `${page} says no in that box`);
    assert.doesNotMatch(read(page), /className=\{styles\.error\}/, `${page} has no other box for it`);
  }

  // 2 · No width floor. A min-width is the classic cause of a sideways scroll.
  const markup = source + hall;
  const minWidth = markup.match(/\bmin-w-[^\s"']+/g) ?? [];
  assert.deepEqual(
    minWidth,
    [],
    `${RULE}: ${LOGIN_PAGE} declares ${minWidth.join(", ")}. A min-width floor is what forces a page wider than the ` +
      "screen. Fit by letting the panels stack and by capping with max-w-*, never by pinning a minimum.",
  );

  // 3 · No sideways scroller. AGENTS.md is explicit that overflow-x-auto over a min-width IS the bug.
  const overflowX = markup.match(/\boverflow-x-(?:auto|scroll)\b/g) ?? [];
  assert.deepEqual(
    overflowX,
    [],
    `${RULE}: ${LOGIN_PAGE} declares ${overflowX.join(", ")}. A horizontal scroller is the bug this rule forbids, ` +
      "not the fix for it — merge or stack the content instead.",
  );

  // 4 · No ellipsis. The owner's rule is that text wraps; it is never truncated.
  const ellipsis = markup.match(/\b(?:truncate|text-ellipsis|overflow-ellipsis)\b/g) ?? [];
  assert.deepEqual(
    ellipsis,
    [],
    `${LOGIN_PAGE} declares ${ellipsis.join(", ")}. The owner's standing rule is NEVER truncate text with an ` +
      "ellipsis, and where it collides with the no-horizontal-scroll rule, wrapping wins (AGENTS.md §4).",
  );

  // 5 · The hall is the owner's own picture, and so is the form in front of it (owner, 25 Dec 2026, with his drawing of the
  // boxes: "where I write the credentials make it like this"). What he drew is allowed here and nothing else: a small round
  // corner, and one shaded button. The glowing card before it was "very look as chatgpt": no card, no glow, no shadow, no blur.
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ body, selector: selector.trim() }));
  const paints = (selector: string) => rules.filter((rule) => rule.selector.split(/,\s*/).includes(selector)).map((rule) => /background(?:-color)?:\s*([^;]+);/.exec(rule.body)?.[1]).filter(Boolean);
  assert.deepEqual(paints(".page"), ["var(--night)"], "the page has one ground, laid on the whole of it");
  for (const half of [".stage", ".stage > aside", ".stage > section", ".form", ".title", ".bird"]) {
    assert.ok(rules.some((rule) => rule.selector.split(/,\s*/).includes(half)), `${half} is still a part of the page`);
    assert.deepEqual(paints(half), [], `${half} paints no ground of its own, or a seam or a card comes back`);
  }
  // Two fades are the hall's: its picture runs into the dark at its own edges, and its polished floor mirrors the name.
  const inFront = css.replace(/(?:mask-image|-webkit-box-reflect):[^;]+;/g, "");
  const glossy = inFront.match(/blur\(|text-shadow|filter:|box-shadow:/g) ?? [];
  assert.deepEqual(glossy, [], `${POSTER}: a glow, a shadow or a blur in front of the hall is the look he refused`);
  const shaded = rules.filter((rule) => /gradient\(/.test(rule.body.replace(/(?:mask-image|-webkit-box-reflect):[^;]+;/g, ""))).map((rule) => rule.selector);
  const itself = shaded.map((selector) => selector.replace(/^:global\(html\[data-season="christmas"\]\) /, "")); // in its Christmas crimson it is the same button
  assert.deepEqual([...new Set(itself)], [".go", ".go:hover"], "one thing is shaded, his Sign in button");
  const corners = [...css.matchAll(/border-radius:\s*([^;]+);/g)].map(([, corner]) => corner);
  assert.ok(corners.length > 4 && corners.every((corner) => corner === "var(--round)" || corner === "4px"), "one round corner for every box, and a smaller one for the tick");
  assert.ok(number(/--round: (\d+)px;/) > 5 && /\.input \{[^}]*border-radius: var\(--round\);/.test(phone), "he drew the corners of these boxes round: this form is not squared off with the rest of Phoenix");
  assert.doesNotMatch(markup, /gradient|shadow-|backdrop-blur|animate-/, "and the page's own markup adds none");

  const light = (hex: string) => {
    const [red, green, blue] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255).map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const apart = (one: string, other: string) => (Math.max(light(one), light(other)) + 0.05) / (Math.min(light(one), light(other)) + 0.05);
  for (const { body, selector } of rules.filter((rule) => shaded.includes(rule.selector) && rule.body.includes("gradient("))) {
    // His shading: lighter at the top, and darker to the right.
    const [, dark, top, foot] = /linear-gradient\(90deg, transparent, rgb\(20 0 0 \/ (\d+)%\)\), linear-gradient\((#[0-9a-f]{6}), (#[0-9a-f]{6})\);/.exec(body) ?? [];
    assert.ok(dark && top && foot, `${selector}: its shades are read from here`);
    const at = (across: number, down: number) => `#${[0, 1, 2].map((part) => {
      const [high, low] = [top, foot].map((hex) => Number.parseInt(hex.slice(1 + part * 2, 3 + part * 2), 16));
      const shade = (Number(dark) / 100) * across;
      return Math.round((high + (low - high) * down) * (1 - shade) + (part === 0 ? 20 : 0) * shade).toString(16).padStart(2, "0");
    }).join("")}`;
    assert.ok(apart("#fdeedb", at(0.5, 0.5)) > 4.4 && apart("#fdeedb", at(0.35, 0.3)) > 3.9, `${selector}: the words on the button are easy to read across the whole of its shading`);
  }
  // His boxes are clear: the wall is seen through them, also when the browser fills in a saved name, which paints a pale box.
  assert.deepEqual(paints(".input"), ["transparent"], "a filled box is not the box he drew");
  assert.deepEqual(paints(".quiet"), ["transparent"], "nor is a filled biometrics button");
  const saved = /\.input:-webkit-autofill,[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.ok(/-webkit-text-fill-color: var\(--cream\);/.test(saved) && /(^|\s)background-clip: text;/.test(saved), "the browser's own pale box lies under the letters alone, however early it fills them in");
  assert.ok(css.indexOf(".input:-webkit-autofill,") > css.indexOf(".input:hover {"), "and it is said after the hover, which clears it");
  // The lettering is his drawing's: the page asks for no weight it has no file for, or the browser smears one of its own.
  const files = [...css.matchAll(/url\("(\/fonts\/montserrat-latin-(\d+)\.woff2)"\)[^}]*font-weight: (\d+);/g)];
  assert.ok(files.length === 3 && files.every(([, file, inName, weight]) => inName === weight && existsSync(new URL(`../public${file}`, import.meta.url))), "every weight has its own file");
  for (const [, weight] of css.matchAll(/font-weight: (\d+);/g)) assert.ok(files.some(([, , , has]) => has === weight), `${weight} has no file`);
  assert.doesNotMatch(css, /text-stroke/, "and none is thickened by hand");
  // Every box has its sign and its line, on the password pages as well, and the way to a lost password is over the button.
  for (const page of [LOGIN_PAGE, "src/components/auth/password-setup-form.tsx", "src/components/auth/password-reset-request-page.tsx"]) {
    const drawn = read(page);
    const boxes = drawn.match(/className=\{styles\.field\}>\s*<\w+ aria-hidden="true" className=\{styles\.icon\}/g) ?? [];
    assert.ok(boxes.length > 0 && boxes.length === (drawn.match(/\$?\{?styles\.input\}/g) ?? []).length, `${page}: a box without its sign is not the form he drew`);
  }
  assert.ok(source.indexOf("Set or reset my password\n") < source.indexOf('"Sign in"}'), "Remember and the reset link stand between the password and the button");

  // 6 · The name is the owner's own gold letters (25 Dec 2026, of the flat letters before them: "awful 1 out 10"). On a laptop
  // the line under it is inlaid in the picture, so words changed in the settings alone would say one thing to a screen reader
  // and on a phone, and another on the stone.
  assert.match(hall, /<HallPicture alt=\{systemIdentity\.brandName\}[^>]*phone="\/brand\/phoenix-bird\/name-phone\.webp" wide="\/brand\/phoenix-bird\/name\.webp"/, "the name is his picture, with the name in words for who cannot see it");
  // Each window keeps the room of its own letters: with the other's shape the line under them, or the whole form, jumped when they came.
  const shapes = [...css.matchAll(/\.name img \{[^}]*aspect-ratio: (\d+) \/ (\d+);/g)].map(([, across, down]) => [Number(across), Number(down)]);
  const letters = await Promise.all(["name-phone", "name"].map((file) => sharp(`public/brand/phoenix-bird/${file}.webp`).metadata()));
  assert.deepEqual(shapes, letters.map(({ height, width }) => [width, height]), "the room kept for the name is the picture's own shape");
  assert.equal(systemUiText.login.tagline, "CRM - Sales - HR and more", "these words are inlaid in name.webp: a new line needs a new picture of it (name.py), then change this check");
}
