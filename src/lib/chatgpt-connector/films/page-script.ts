import { randomUUID } from "node:crypto";

/**
 * The script a film adds to every page it opens, before the page's own code runs: the MASKING, and the
 * film's own OVERLAYS (the title card and the captions).
 *
 * Masking (owner, 20 Nov 2026: "Masked data" — real screens, names, phones, salaries and sales swapped for
 * made-up ones, safe to post). Every text the page shows is rewritten before it is painted, and again
 * whenever the page changes it (a MutationObserver), so no frame carries the real value:
 *   - NAMES — every person, doctor, customer and pharmacy name of two words or more Phoenix holds
 *     (connector_film_mask_names(), ~130,000) is swapped, whole words only, for a made-up name in the same
 *     script (Arabic for Arabic). The same real name always gets the same made-up one, so a film stays
 *     consistent from frame to frame, and a made-up name that happens to be a real one is skipped. The list
 *     holds the SHORT names too: until 15 Dec 2026 it held the full legal names alone, so 141 staff stood in
 *     the first film under the name every screen prints. FILM_KEEP is what the customer list holds that is
 *     no person: the company's own name and two labels the screens print.
 *   - EMAILS — swapped for personNNNN@example.com.
 *   - NUMBERS — every run of three digits or more (salaries, sales, counts) becomes a made-up one that keeps
 *     its place: the larger real number is still the larger one, and what was under 100% stays under it. With
 *     random digits a ranking ran 40, 58, 22 and sales stood at three times a target "75.8%" met (15 Dec 2026).
 *     A SHORTER number changes too when it is money, a percentage or a shortened amount (EGP 27, 81%, 3.4M), and
 *     the sign is looked for in the text beside it as well, because a screen often prints "81" and "%" as two
 *     pieces. Until 15 Dec 2026 a short number was always kept, so a film showed the company's real net payroll.
 *     How far each number moves is drawn anew for every film and written nowhere. Phone numbers, national ids,
 *     HR ids (B-10) and codes get random digits. A real date or time is left alone, and so are the years
 *     1900–2099, 100, the top of a scale, the strength of a medicine (500 mg), and the 360 of Employee 360 and
 *     Customer 360. A leave balance in quarter days stays too ("21 total / 17.5 used"), or the days beside it no
 *     longer add up. A hyphen, a slash or a colon beside a number does not make it a date: "450-500" is masked.
 *   - INITIALS — the letters in the box beside a masked name (OG) become those of the made-up name.
 *   - PICTURES are blurred, and so are videos and embedded documents, unless the file is one of the logos in
 *     /brand/. Input boxes are masked like text.
 * What it cannot reach: a picture drawn on a canvas, and text inside a picture. The tool's answer says so.
 *
 * Overlays live in a CLOSED shadow root on the document element, so the page's styles cannot touch them
 * and the masking observer never sees (or rewrites) the film's own words.
 *
 * MASK_CORE and LOADING_CORE are plain JavaScript in a string, not compiled functions, so what runs in the
 * page is exactly what the tests run (tests/chatgpt-connector-films.test.ts evaluates the same strings).
 */

/** The masking functions, self-contained. Defines foldText, buildNameIndex, makeMasker, initialsFor,
 * textBeside, swapInitials. */
export const MASK_CORE = String.raw`
function foldText(s) {
  return String(s).toLowerCase()
    .replace(/[ً-ْٰـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه");
}
var FILM_TOKEN = /[\p{L}\p{M}\p{N}]+/gu;
function tokensOf(s) { return foldText(s).match(FILM_TOKEN) || []; }
function filmHash(s) {
  var h = 2166136261;
  for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
var FAKE_EN_FIRST = ["Liam","Nora","Adam","Lina","Omar","Maya","Karim","Hana","Sami","Dina","Yusuf","Rana","Ziad","Laila","Tarek","Mira","Nadim","Salma","Rami","Jana","Fadi","Noor","Hadi","Rita"];
var FAKE_EN_LAST = ["Carter","Haddad","Morgan","Fares","Bennett","Saleh","Hayes","Nassar","Brooks","Khoury","Ellis","Mansour","Reed","Azar","Porter","Darwish","Shaw","Rizk","Hale","Tawfik","Lane","Barakat","Wells","Sabri"];
var FAKE_AR_FIRST = ["لينا","آدم","نورا","زياد","ميا","كريم","هنا","سامي","دينا","يوسف","رنا","طارق","ميرا","نديم","جنى","فادي","نور","هادي","ريتا","رامي"];
var FAKE_AR_LAST = ["الحداد","فارس","صالح","نصار","الخوري","منصور","عازر","درويش","رزق","توفيق","بركات","صبري","الشامي","نعيم","سليم","شاكر"];
var FILM_KEEP = { "sato pharma": 1, "ساتو فارما": 1, "unnamed customer": 1, "whatsapp business": 1 };
function buildNameIndex(names) {
  var index = new Map();
  var known = new Set();
  for (var i = 0; i < names.length; i++) {
    var toks = tokensOf(names[i]);
    if (toks.length < 2 || FILM_KEEP[toks.join(" ")] === 1) continue;
    known.add(toks.join(" "));
    var list = index.get(toks[0]);
    if (!list) { list = []; index.set(toks[0], list); }
    list.push(toks);
  }
  index.forEach(function (list) { list.sort(function (a, b) { return b.length - a.length; }); });
  return { index: index, known: known };
}
function fakeName(original, tokenCount, known) {
  var arabic = /[؀-ۿ]/.test(original);
  var first = arabic ? FAKE_AR_FIRST : FAKE_EN_FIRST;
  var last = arabic ? FAKE_AR_LAST : FAKE_EN_LAST;
  var seed = filmHash(foldText(original));
  for (var attempt = 0; attempt < 12; attempt++) {
    var h = filmHash(seed + ":" + attempt);
    var parts = [first[h % first.length]];
    if (tokenCount >= 3) parts.push(first[(h >>> 8) % first.length]);
    parts.push(last[(h >>> 16) % last.length]);
    var fake = parts.join(" ");
    if (!known.has(tokensOf(fake).join(" "))) return fake;
  }
  return arabic ? "اسم مخفي" : "Name Hidden";
}
function makeMasker(nameIndex, seed) {
  var index = nameIndex.index, known = nameIndex.known;
  var phase = (filmHash("phase:" + seed) % 6283) / 1000;
  var bend = 0.6 + (filmHash("bend:" + seed) % 1000) / 1000 * 0.14;
  // An amount grows by 15% to 65%, by how much depends on its size; the slope stays above zero, so order holds.
  function movedAmount(value) { return value * Math.exp(0.32 + 0.18 * Math.sin(3 * Math.log(value) + phase)); }
  // A percentage or a score is bent around 100, which stays 100.
  function movedShare(value) { return 100 * Math.pow(value / 100, bend); }
  function newDigits(m) {
    for (var salt = 0; salt < 9; salt++) {
      var h = filmHash(seed + ":" + salt + ":" + m), first = true;
      var out = m.replace(/\d/g, function (d) {
        h = (Math.imul(h, 1103515245) + 12345) >>> 0;
        var n = (h >>> 16) % 10;
        if (first && d !== "0" && n === 0) n = 1 + (h % 9);
        first = false;
        return String(n);
      });
      if (out !== m) return out;
    }
    return out;
  }
  function maskNames(text, swaps) {
    if (!index.size) return text;
    var spans = [];
    var re = new RegExp(FILM_TOKEN.source, "gu");
    var m;
    while ((m = re.exec(text))) spans.push({ start: m.index, end: m.index + m[0].length, tok: foldText(m[0]) });
    if (spans.length < 2) return text;
    var out = "", cursor = 0, i = 0;
    while (i < spans.length) {
      var list = index.get(spans[i].tok);
      var hit = null;
      if (list) {
        for (var c = 0; c < list.length && !hit; c++) {
          var name = list[c];
          if (i + name.length > spans.length) continue;
          var ok = true;
          for (var k = 1; k < name.length && ok; k++) {
            var gap = text.slice(spans[i + k - 1].end, spans[i + k].start);
            if (spans[i + k].tok !== name[k] || gap.length > 3 || /[\p{L}\p{N}]/u.test(gap)) ok = false;
          }
          if (ok) hit = name;
        }
      }
      if (hit) {
        var start = spans[i].start, end = spans[i + hit.length - 1].end;
        var real = text.slice(start, end), madeUp = fakeName(real, hit.length, known);
        if (swaps) swaps.push({ from: real, to: madeUp });
        out += text.slice(cursor, start) + madeUp;
        cursor = end;
        i += hit.length;
      } else {
        i += 1;
      }
    }
    return out + text.slice(cursor);
  }
  function maskEmails(text) {
    return text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, function (m) {
      return "person" + (1000 + (filmHash(m.toLowerCase()) % 9000)) + "@example.com";
    });
  }
  // The only things a hyphen, a slash, a dot or a colon between numbers may mean for the number to be kept.
  var DATE_OR_TIME = /(?<![\d\/:,\-]|\d\.)(?:(?:1[34]|19|20)\d\d-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?)?|(?:0?[1-9]|[12]\d|3[01])([\/.\-])(?:0?[1-9]|[12]\d|3[01])\1(?:19|20)\d\d|(?:[01]?\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?)(?!\d|[\/:\-.,]\d)/g;
  var PHONE = /(?<![\d\p{L}])(?:\+\d{1,3}|0\d{1,3})(?:[ \-]\d{2,4}){2,}(?!\d)/gu;
  function spansOf(re, text, least) {
    var spans = [], m;
    re.lastIndex = 0;
    while ((m = re.exec(text))) if (m[0].replace(/\D/g, "").length >= least) spans.push([m.index, m.index + m[0].length]);
    return function (at) { return spans.some(function (span) { return at >= span[0] && at < span[1]; }); };
  }
  // Arabic digits are the same numbers: read as 0-9, one character for one, and written back as they came.
  function toLatin(text) {
    return text.replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 1632); }).replace(/٬/g, ",").replace(/٫/g, ".");
  }
  function toArabic(text) {
    return text.replace(/\d/g, function (d) { return String.fromCharCode(1632 + Number(d)); }).replace(/,/g, "٬").replace(/\./g, "٫");
  }
  var MONEY_BEFORE = /(?:(?:^|[^\p{L}])(?:EGP|USD|LE|L\.E\.?|ج\s?\.?\s?م\.?|جنيه)|[$£€])\s*[-+−(]?\s*$/iu;
  var MONEY_AFTER = /^\s*(?:(?:EGP|USD|LE|L\.E\.?|ج\s?\.?\s?م|جنيه|جنيها|pounds?)(?![\p{L}])|[$£€])/iu;
  var UNIT = /^\s?(?:([KMBk]|[Bb]n|[Mm]n)(?![\p{L}\p{N}\-])|(thousand|million|billion|ألف|الف|مليون|مليار)(?!\p{L}))/u;
  var SCALE = { k: 1e3, thousand: 1e3, "ألف": 1e3, "الف": 1e3, m: 1e6, mn: 1e6, million: 1e6, "مليون": 1e6, b: 1e9, bn: 1e9, billion: 1e9, "مليار": 1e9 };
  // A leave balance comes in quarter days: 21 total / 17.5 used has to add up with the 3.5 days left beside it.
  var QUARTER_DAYS = /^[1-5]?\d\.(?:5|25|75)$/;
  var DAYS_BEFORE = /(?:^|[^\p{L}])(?:used|of)\s*:?\s*$/iu;
  var DAYS_AFTER = /^\s*(?:days?|used|total|left|remaining|taken)(?!\p{L})/iu;
  function maskNumber(m, offset, whole, before, after, isDate, isPhone) {
    if (isDate(offset)) return m;
    if (isPhone(offset)) return newDigits(m);
    var own = whole.slice(0, offset), rest = whole.slice(offset + m.length);
    // What stands beside the number, in its own text or in the next piece of the screen.
    var pre = before + own, post = rest + after;
    var money = MONEY_BEFORE.test(pre) || MONEY_AFTER.test(post);
    var unit = UNIT.exec(post);
    var percent = /^\s*[%٪]/.test(post) || /(?:^|\s)[%٪]$/.test(own);
    if (/^\d{1,4}$/.test(m) && /(?:^|[^\p{L}\p{N}\-])\p{Lu}{1,4}-$/u.test(own) && !/^(19|20)\d\d$/.test(m)) return newDigits(m);
    if (!money && !unit) {
      if (!percent && m.replace(/\D/g, "").length < 3) return m;
      if (/^(19|20)\d\d$/.test(m) || /^100(\.0+)?$/.test(m)) return m;
      if (!percent && QUARTER_DAYS.test(m) && (DAYS_BEFORE.test(pre) || DAYS_AFTER.test(post))) return m;
      if (m === "360" && /(employee|customer)\s$/i.test(own)) return m;
      if (/^\s?(mg|mcg|ml|gm|iu)(?![A-Za-z])/i.test(rest)) return m;
    }
    var plain = m.replace(/,/g, ""), parts = plain.split(".");
    // A phone number, a national id, a code or a version is not a quantity.
    if (/^0\d/.test(plain) || (/\p{L}[-_#]?$/u.test(own) && !money) || parts.length > 2 || (parts[0].length >= 9 && m.indexOf(",") < 0)) return newDigits(m);
    var places = (parts[1] || "").length, value = Number(plain);
    if (!(value > 0)) return m;
    var scale = unit ? SCALE[(unit[1] || unit[2]).toLowerCase()] : 1;
    var share = percent || (places > 0 && value < 1000 && !unit && !money);
    var out = (share ? movedShare(value) : movedAmount(value * scale) / scale).toFixed(places);
    // "EGP 1M" moved by 15% still rounds to 1: an amount never comes back as itself.
    if (!share && Number(out) === value) out = (value + Math.pow(10, -places)).toFixed(places);
    if (m.indexOf(",") < 0) return out;
    var halves = out.split(".");
    halves[0] = halves[0].replace(/\B(?=(\d{3})+$)/g, ",");
    return halves.join(".");
  }
  function maskNumbers(text, before, after) {
    var latin = toLatin(text);
    var isDate = spansOf(DATE_OR_TIME, latin, 1), isPhone = spansOf(PHONE, latin, 9);
    return text.replace(/[\d٠-٩](?:[\d٠-٩,.٬٫]*[\d٠-٩])?/g, function (m, offset) {
      var plain = toLatin(m), out = maskNumber(plain, offset, latin, before, after, isDate, isPhone);
      return out === plain ? m : /[٠-٩]/.test(m) ? toArabic(out) : out;
    });
  }
  // "before" and "after" are what stands beside this text on the page; "swaps" collects the names it changed.
  return function maskText(text, before, after, swaps) {
    if (!text || !/\S/.test(text)) return text;
    return maskNumbers(maskNames(maskEmails(text), swaps), toLatin(before || ""), toLatin(after || ""));
  };
}
/** The letters of the made-up name for an avatar that held the letters of the real one, or null if they are not its. */
function initialsFor(letters, from, to) {
  var real = tokensOf(from), madeUp = tokensOf(to), held = foldText(letters).trim();
  if (!held || !real.length || !madeUp.length || real[0].charAt(0) !== held.charAt(0)) return null;
  if (held.length === 1) return madeUp[0].charAt(0).toUpperCase();
  for (var w = 1; w < real.length; w++) {
    if (real[w].charAt(0) === held.charAt(1)) return (madeUp[0].charAt(0) + madeUp[madeUp.length - 1].charAt(0)).toUpperCase();
  }
  return real[0].charAt(1) === held.charAt(1) ? madeUp[0].slice(0, 2).toUpperCase() : null;
}
var FILM_INITIALS = /^\s*(?:\p{Lu}{1,2}|[ء-ي]{1,2})\s*$/u;
var FILM_CELL = { TD: 1, TH: 1, TR: 1, LI: 1, BODY: 1 };
/** The text next to this piece: React prints "{n}%" as two pieces with a comment between them. */
function textBeside(node, forward) {
  for (var el = node, up = 0; el && up < 3; up++, el = el.parentNode) {
    if (up && (el.nodeType !== 1 || FILM_CELL[el.nodeName])) return "";
    for (var s = forward ? el.nextSibling : el.previousSibling; s; s = forward ? s.nextSibling : s.previousSibling) {
      var t = s.nodeType === 8 ? "" : String(s.textContent || "").trim();
      if (t) return forward ? t.slice(0, 12) : t.slice(-12);
    }
  }
  return "";
}
/** Puts the made-up name's letters in an avatar, from the nearest masked name; "seen" holds what each text was. */
function swapInitials(node, seen) {
  var held = String(node.nodeValue).trim(), found = null;
  function look(el) {
    for (var c = el.firstChild; c && !found; c = c.nextSibling) {
      if (c.nodeType === 1) { look(c); continue; }
      var swaps = (seen.get(c) || {}).swaps || [];
      for (var i = 0; i < swaps.length && !found; i++) found = initialsFor(held, swaps[i].from, swaps[i].to);
    }
  }
  // One letter alone may be a grade or a size, so only a name right beside it counts.
  var reach = held.length > 1 ? 4 : 2;
  for (var el = node.parentNode, up = 0; el && el.nodeType === 1 && up < reach && !found; up++, el = el.parentNode) {
    if (String(el.textContent || "").length > 600) break;
    look(el);
  }
  return found;
}
`;

/**
 * Whether the page in front of the camera is still loading: a skeleton, a spinner, or a part that says it is
 * busy, on screen now. The small live dots some pages keep pulsing are not loading. Defines stillLoading.
 */
export const LOADING_CORE = String.raw`
function stillLoading(doc, view) {
  function onScreen(el, width, height) {
    var r = el.getBoundingClientRect();
    return r.width >= width && r.height >= height && r.bottom > 0 && r.right > 0 && r.top < view.innerHeight && r.left < view.innerWidth;
  }
  function any(selector, width, height, emptyOnly) {
    var found = doc.querySelectorAll(selector);
    for (var i = 0; i < found.length; i++) {
      if (emptyOnly && /\S/.test(found[i].textContent || "")) continue;
      if (onScreen(found[i], width, height)) return true;
    }
    return false;
  }
  return any('[aria-busy="true"]', 40, 8, false) || any(".animate-spin", 12, 12, false) || any(".animate-pulse", 40, 8, true);
}
`;

/**
 * Blurs every picture but the logos — a staff photo, an evidence photo, a scanned paper, a chat picture —
 * and every video and embedded document. It names what is SAFE, never what is private: staff photos come from
 * the file store, from /api/ addresses and from plain files under /images/hr/ and /people/ alike.
 */
export const FILM_BLUR_CSS =
  'img:not([src^="/brand/"]):not([src^="/_next/image?url=%2Fbrand%2F"]):not([src^="data:image/svg"]), video, iframe, embed, object { filter: blur(28px) saturate(0.5) !important; }';

// The caption strip is centred by its margins: centred by `left: 50%` it could only ever be half the screen wide,
// so a caption that fits on one line dropped its last word onto a second (measured 15 Dec 2026 at 1440).
const OVERLAY_CSS = `
:host { all: initial; }
.film-title { position: fixed; inset: 0; z-index: 2147483646; display: none; background: #000000; color: #fafafa;
  font-family: "Noto Sans", "Noto Sans Arabic", "Segoe UI", Arial, sans-serif; }
.film-title.on { display: flex; flex-direction: column; justify-content: center; padding: 0 9vw; }
/* The picture has empty space of its own: 7% of its width on the left, 15% on the right. Taken back, the mark
   starts where the rule and the heading under it start, in either direction. */
.film-title img { width: min(260px, 34vw); height: auto; margin-bottom: 5vh; margin-inline-start: calc(-0.07 * min(260px, 34vw)); }
.film-title[dir="rtl"] img { margin-inline-start: calc(-0.152 * min(260px, 34vw)); }
.film-title .rule { width: 72px; height: 4px; background: #f97316; margin-bottom: 3.2vh; }
.film-title h1 { font-size: clamp(30px, 5.2vw, 76px); line-height: 1.08; font-weight: 700; margin: 0; letter-spacing: -0.01em; max-width: 18ch; }
.film-title p { font-size: clamp(14px, 1.5vw, 22px); color: #a1a1aa; margin: 2.6vh 0 0; letter-spacing: 0.08em; text-transform: uppercase; }
.film-cap { position: fixed; left: 0; right: 0; bottom: 5.5vh; margin: 0 auto; width: fit-content; box-sizing: border-box; z-index: 2147483647; display: none;
  max-width: min(1100px, 86vw); background: rgba(11, 11, 12, 0.86); color: #fafafa; padding: 14px 26px 16px;
  font-family: "Noto Sans", "Noto Sans Arabic", "Segoe UI", Arial, sans-serif; text-align: center; border-top: 3px solid #f97316; }
.film-cap.on { display: block; }
.film-cap .label { display: block; font-size: 13px; letter-spacing: 0.14em; text-transform: uppercase; color: #fdba74; margin-bottom: 6px; }
.film-cap[dir="rtl"] .label { font-size: 18px; letter-spacing: 0; }
.film-cap .label:empty { display: none; }
.film-cap .text { font-size: clamp(18px, 1.9vw, 28px); line-height: 1.35; font-weight: 500; text-wrap: balance; }
.film-cap .text:empty { display: none; }
`;

/**
 * The whole init script: masking on, overlays ready, and `window.__phoenixFilm` for the renderer —
 * title(heading, subtitle), untitle(), caption(label, text).
 */
export function buildFilmPageScript(input: { names: string[]; lockupDataUri: string | null; rtl: boolean; seed?: string }): string {
  const names = JSON.stringify(input.names);
  const lockup = JSON.stringify(input.lockupDataUri ?? "");
  const css = JSON.stringify(OVERLAY_CSS);
  return `(() => {
  if (window.__phoenixFilm) return;
  ${MASK_CORE}
  ${LOADING_CORE}
  var maskText = makeMasker(buildNameIndex(${names}), ${JSON.stringify(input.seed ?? randomUUID())});
  // What each text on the page was, and what it shows now: read again when what stands beside it changes.
  var seen = new WeakMap();
  var waiting = [];
  var SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1 };
  function masked(node, v) {
    var was = seen.get(node);
    var raw = was && was.shown === v ? was.raw : v;
    var before = /^\\s*[-+−(]?\\s*[\\d٠-٩]/.test(raw) ? textBeside(node, false) : "";
    var after = /[\\d٠-٩]\\s*$/.test(raw) ? textBeside(node, true) : "";
    if (was && was.shown === v && was.before === before && was.after === after) return v;
    var swaps = [];
    var shown = maskText(raw, before, after, swaps);
    seen.set(node, { raw: raw, shown: shown, before: before, after: after, swaps: swaps });
    return shown;
  }
  function maskNode(node) {
    var v = node.nodeValue;
    if (!v) return;
    var p = node.parentNode;
    if (p && SKIP[p.nodeName]) return;
    var shown = masked(node, v);
    if (shown !== v) node.nodeValue = shown;
    else if (FILM_INITIALS.test(v) && seen.get(node).raw === v) waiting.push({ node: node, tries: 0 });
  }
  // The box with a person's letters may be drawn before the name beside it, so it is tried again for a while.
  function maskInitials() {
    waiting = waiting.filter(function (one) {
      if (!one.node.isConnected || (one.tries += 1) > 20) return false;
      var v = one.node.nodeValue, letters = v && FILM_INITIALS.test(v) ? swapInitials(one.node, seen) : "";
      if (!letters) return letters === null;
      // Already these letters: writing them again is a change like any other to the observer, which would bring
      // the same text back here for ever and freeze the page.
      if (letters === v) return false;
      seen.set(one.node, { raw: v, shown: letters, before: "", after: "", swaps: [] });
      one.node.nodeValue = letters;
      return false;
    });
  }
  function maskField(el) {
    try {
      var v = el.value;
      if (!v) return;
      var shown = masked(el, v);
      if (shown !== v) el.value = shown;
    } catch (e) {}
  }
  function maskTree(root) {
    if (!root) return;
    if (root.nodeType === 3) { maskNode(root); return; }
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var n;
    while ((n = walker.nextNode())) maskNode(n);
    if (root.querySelectorAll) {
      var fields = root.querySelectorAll("input, textarea");
      for (var i = 0; i < fields.length; i++) maskField(fields[i]);
    }
  }
  var observer = new MutationObserver(function (records) {
    for (var r = 0; r < records.length; r++) {
      var rec = records[r];
      if (rec.type === "characterData") maskNode(rec.target);
      else if (rec.type === "attributes") maskField(rec.target);
      else {
        for (var a = 0; a < rec.addedNodes.length; a++) maskTree(rec.addedNodes[a]);
        // A "%" that arrives after its "81" changes what the 81 is.
        if (rec.previousSibling && rec.previousSibling.nodeType === 3) maskNode(rec.previousSibling);
        if (rec.nextSibling && rec.nextSibling.nodeType === 3) maskNode(rec.nextSibling);
      }
    }
    maskInitials();
  });
  observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["value"] });
  document.addEventListener("input", function (e) { maskField(e.target); }, true);
  // On the document itself, never a <style> in its head: the masked text no longer matches what the server sent,
  // so React draws the page again from nothing and throws out any element it did not put there. That is how the
  // first film showed three staff photos plainly (15 Dec 2026).
  var blurSheet = null;
  function addBlur() {
    if (!blurSheet) {
      blurSheet = new CSSStyleSheet();
      blurSheet.replaceSync(${JSON.stringify(FILM_BLUR_CSS)});
    }
    if (document.adoptedStyleSheets.indexOf(blurSheet) < 0) document.adoptedStyleSheets = document.adoptedStyleSheets.concat(blurSheet);
  }
  addBlur();
  var host = null, titleEl = null, capEl = null;
  function overlays() {
    if (host && host.isConnected) return true;
    if (!document.documentElement) return false;
    host = document.createElement("phoenix-film-overlay");
    var root = host.attachShadow({ mode: "closed" });
    var style = document.createElement("style");
    style.textContent = ${css};
    root.appendChild(style);
    titleEl = document.createElement("div");
    titleEl.className = "film-title";
    titleEl.dir = ${input.rtl ? '"rtl"' : '"ltr"'};
    titleEl.innerHTML = (${lockup} ? '<img alt="">' : "") + '<div class="rule"></div><h1></h1><p></p>';
    if (${lockup}) titleEl.querySelector("img").src = ${lockup};
    capEl = document.createElement("div");
    capEl.className = "film-cap";
    capEl.dir = ${input.rtl ? '"rtl"' : '"ltr"'};
    capEl.innerHTML = '<span class="label"></span><div class="text"></div>';
    root.appendChild(titleEl);
    root.appendChild(capEl);
    document.documentElement.appendChild(host);
    return true;
  }
  function ready() {
    maskTree(document.documentElement);
    maskInitials();
    addBlur();
    overlays();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready, { once: true });
  else ready();
  Object.defineProperty(window, "__phoenixFilm", {
    configurable: false,
    value: {
      title: function (heading, subtitle) {
        if (!overlays()) return false;
        titleEl.querySelector("h1").textContent = heading || "";
        titleEl.querySelector("p").textContent = subtitle || "";
        titleEl.classList.add("on");
        return true;
      },
      untitle: function () { if (titleEl) titleEl.classList.remove("on"); return true; },
      caption: function (label, text) {
        if (!overlays()) return false;
        capEl.querySelector(".label").textContent = label || "";
        capEl.querySelector(".text").textContent = text || "";
        if (label || text) capEl.classList.add("on"); else capEl.classList.remove("on");
        return true;
      },
      remask: function () { maskTree(document.documentElement); maskInitials(); addBlur(); return true; },
      loading: function () { return document.readyState === "loading" || stillLoading(document, window); }
    }
  });
})();`;
}
