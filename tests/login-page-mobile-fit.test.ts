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
import { readFileSync } from "node:fs";

import { systemUiText } from "../src/config/system-settings.ts";
import { stripComments } from "./support/comment-strip.ts";

const LOGIN_PAGE = "src/components/auth/premium-login-page.tsx";
const HALL = "src/components/auth/auth-poster.tsx";
const POSTER = "src/components/auth/auth-poster.module.css";
const ROUTE = "app/login/page.tsx";
const RULE = "FITS-THE-SCREEN GOLDEN RULE (AGENTS.md §4)";

const read = (relativePath: string) =>
  readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");

export function runLoginPageMobileFitTests() {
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
  const least = number(/--k: calc\(clamp\((\d+)px, 100dvh - \d+px, \d+cqw\) \/ 866\)/);
  const kept = number(/--k: calc\(clamp\(\d+px, 100dvh - (\d+)px, \d+cqw\) \/ 866\)/);
  const across = number(/--k: calc\(clamp\(\d+px, 100dvh - \d+px, (\d+)cqw\) \/ 866\)/);
  const heading = number(/\.heading \{[^}]*font-size: (\d+)px/) * number(/\.heading \{[^}]*line-height: ([\d.]+)/);
  const under = number(/\.subheading,\s*\.words \{[^}]*margin-top: (\d+)px/) + number(/\.subheading,\s*\.words \{[^}]*font-size: (\d+)px/) * 1.45;
  const slip = number(/\.slip \{[^}]*margin-top: (\d+)px/) + 2 * number(/\.input \{[^}]*height: (\d+)px/) + number(/\.go \{[^}]*height: (\d+)px/) + 4;
  // An iPhone SE of 2016, one of 2022 inside Safari's own bars and without them, a small and a common Android, an iPhone 15.
  for (const [width, height] of [[320, 548], [375, 553], [375, 667], [360, 640], [360, 740], [393, 852]]) {
    const picture = Math.max(least, Math.min(height - kept, (width * across) / 100));
    const foot = picture + heading + under + slip;
    assert.ok(
      foot <= height,
      `${RULE}: on a phone of ${width} x ${height} the Sign in button ends at ${foot.toFixed(0)}, under the edge of the screen. ` +
        "The hall gives way to the form, never the other way round.",
    );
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

  // 5 · The hall is the owner's own picture, and everything in front of it is flat ink (owner, 25 Dec 2026: "it very look as
  // chatgpt", of the glowing card before it, then "3ayz background zy di", of his hall).
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ body, selector: selector.trim() }));
  const paints = (selector: string) => rules.filter((rule) => rule.selector.split(/,\s*/).includes(selector)).map((rule) => /background(?:-color)?:\s*([^;]+);/.exec(rule.body)?.[1]).filter(Boolean);
  assert.deepEqual(paints(".page"), ["var(--night)"], "the page has one ground, laid on the whole of it");
  for (const half of [".stage", ".stage > aside", ".stage > section", ".form", ".title", ".bird"]) {
    assert.ok(rules.some((rule) => rule.selector.split(/,\s*/).includes(half)), `${half} is still a part of the page`);
    assert.deepEqual(paints(half), [], `${half} paints no ground of its own, or a seam or a card comes back`);
  }
  // Two fades are the hall's: its picture runs into the dark at its own edges, and its polished floor mirrors the name.
  const inFront = css.replace(/(?:mask-image|-webkit-box-reflect):[^;]+;/g, "");
  const glossy = inFront.match(/gradient\(|blur\(|text-shadow|filter:|border-radius|box-shadow:(?! inset 0 0 0 100px var\(--cell\))/g) ?? [];
  assert.deepEqual(glossy, [], `${POSTER}: in front of the hall there are flat inks only; a fade, a glow, a blur or a soft corner is the look he refused`);
  assert.doesNotMatch(markup, /gradient|shadow-|backdrop-blur|animate-/, "and the page's own markup adds none");

  // 6 · The name is the owner's own gold letters (25 Dec 2026, of the flat letters before them: "awful 1 out 10"). On a laptop
  // the line under it is inlaid in the picture, so words changed in the settings alone would say one thing to a screen reader
  // and on a phone, and another on the stone.
  assert.match(hall, /<source media=\{PHONE\} srcSet="\/brand\/phoenix-bird\/name-phone\.webp" \/>\s*<img alt=\{systemIdentity\.brandName\}[^>]*src="\/brand\/phoenix-bird\/name\.webp"/, "the name is his picture, with the name in words for who cannot see it");
  assert.equal(systemUiText.login.tagline, "CRM - Sales - HR and more", "these words are inlaid in name.webp: a new line needs a new picture of it (name.py), then change this check");
}
