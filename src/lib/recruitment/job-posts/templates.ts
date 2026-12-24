// Recruitment — the job-post pictures. Ten looks, one set of fields.
//
// 🔒 THE FIRST FIVE LOOKS ARE THE OWNER'S APPROVED RENDERS, PORTED ONE TO ONE. He saw them on 2026-10-15 as
// PNGs (F:\Hiring Posts\2026-10-15 Job Post Templates\, built by build-templates.mjs there) and
// answered "build the job post module with all rendered templates". Executive is the v7 look he
// approved on 2026-10-06; Split, Editorial, Bold Blue and Night Blueprint are its four siblings. A
// change of colour, spacing or type here is a change to a design he signed off — fix defects, never
// restyle. The sixth, Brand Brief, is the design he asked for on 2026-10-16 for product managers. The last
// four are his hand-made posts, in hand-made-designs.ts (2026-12-22).
//
// 🔒 A TEMPLATE IS A LOOK, NEVER A SOURCE OF WORDS. Every word on a post comes from the job title's
// row (ats_job_post_titles) or the post's own choices (areas, line). Nothing here invents copy: no
// headline is printed when the title has none, no line is printed unless one was chosen.
//
// 🔴 PURE AND ISOMORPHIC. The builder runs in the browser for the live preview and in Chromium on the
// server for the download, so the two can never disagree. No Node import, no database, no React.
// Assets (the two Montserrat faces and the logo) arrive as URLs — data URIs in both places, because
// Chromium's setContent has no origin and the preview iframe is sandboxed without one.
//
// 🔴 EVERY USER STRING IS ESCAPED. Titles, duties and areas are typed by people; a "<" in a duty must
// print as a "<", and a <script> must print as text.
//
// 🔴 A WORD IS FITTED, NEVER CUT, AND NOTHING ENDS IN AN ELLIPSIS (house rule). The layout pass at the
// bottom shrinks a long title until it fits its box ("Representative" in Split's narrow column was the
// case that proved it), then steps the list type down until the page holds everything.
//
// 🔒 NOT ONE ROUNDED CORNER (AGENTS.md §4).

import { encodeQrText, qrSvgPath, QR_QUIET_ZONE } from "@/lib/qr/qr-code";
import { jobPostAdvertCode, jobPostAdvertLink, type JobPostAdvert } from "@/lib/recruitment/job-posts/advert-code";
import { printedAreaName } from "@/lib/recruitment/job-posts/area-names";
import { antiInfective, calligraphy, cns, hrPremium, type HandMadeParts } from "@/lib/recruitment/job-posts/hand-made-designs";

export type JobPostLine = { lead: string; rest: string };

/** Each area or region of a post with the governorates it sits in (`places.ts`). */
export type JobPostPlaces = Record<string, readonly string[]>;

/** Everything one picture prints. Built from a title row plus the choices made for this post. */
export type JobPostContent = {
  title: string;
  department: string;
  /** Up to two lines, split on a newline. Null prints no statement. */
  headline: string | null;
  reportsTo: string | null;
  employment: string;
  /** The title's own location, printed when the post names no area. */
  location: string;
  /** Where the areas are. With it, a post that names areas prints their governorates as its Location. */
  places?: JobPostPlaces;
  duties: JobPostLine[];
  needs: JobPostLine[];
  /** The areas this post is open in. One area means one rep — never a count. */
  areas: string[];
  /**
   * What `areas` holds — individual areas, or whole regions (owner, 2026-10-16: "also add regions
   * for district managers"). A district manager covers a district, so his post names the region it
   * sits in rather than listing every area under it. It only changes the WORD the band and the
   * WhatsApp line print; the list itself travels the same way either way.
   */
  areaNoun?: "area" | "region";
  /** CNS, Anti Infective or Pedia — printed only when the person chose to show it. */
  line: string | null;
  /** The wording after "choose" on the WhatsApp line. */
  menuName: string;
  /** Local form, e.g. 01159888247. */
  whatsapp: string;
  careers: string;
  /**
   * WORDS EDITED ON THE PICTURE ITSELF, per post (owner, 2026-10-16: "edit anywhere and write anything,
   * exactly as the HR form is"). Keyed by the text as the template wrote it, valued by what the person
   * typed over it. Duties and requirements are NOT here — they write back into the draft's lists, so
   * "Save to title" keeps them. Applied to the finished HTML, so the preview, the per-area pictures and
   * the download all print the same words.
   */
  edits?: Record<string, string>;
  /**
   * Where this post is going: the code of a place in the list of places we post in. Chosen, the picture
   * carries a QR code of its own for this job, these areas and that place (`jobPostAdvertOf`). Absent, the
   * post looks exactly as the approved design does.
   */
  postedIn?: string | null;
};

/**
 * The mark comes in the variant each ground needs, so no design ever sets it on a white box:
 * `logo` is the on-light mark (black SATO) for white paper, `logoOnDark` the on-dark mark (white SATO)
 * for navy grounds, `logoOnBlue` the reverse mark (white SATO and PHARMA, the waves in graded light blues)
 * for the brand-blue ground, and `arabic` the Arabic wordmark, drawn only as a one-ink watermark.
 */
export type JobPostAssets = {
  fontRegular: string;
  fontBold: string;
  logo: string;
  logoOnDark: string;
  logoOnBlue: string;
  arabic: string;
  /** Inter and Playfair Display (upright, italic), for the designs that began as hand-made posts. */
  inter: string;
  serif: string;
  serifItalic: string;
  /** The CNS design's network drawing and its two Tebofortin cartons. */
  connectome: string;
  packForte: string;
  packIntens: string;
};

/** Where each asset lives under public/ — one list, so the preview and the download load the same files. */
export const JOB_POST_ASSET_FILES: Record<keyof JobPostAssets, { mime: string; path: string }> = {
  fontRegular: { mime: "font/ttf", path: "fonts/montserrat-regular.ttf" },
  fontBold: { mime: "font/ttf", path: "fonts/montserrat-bold.ttf" },
  logo: { mime: "image/png", path: "brand/sato-pharma-logo-on-light.png" },
  logoOnDark: { mime: "image/svg+xml", path: "brand/sato-pharma-logo-on-navy-reverse.svg" },
  logoOnBlue: { mime: "image/svg+xml", path: "brand/sato-pharma-logo-on-blue.svg" },
  arabic: { mime: "image/png", path: "brand/sato-pharma-arabic-on-light.png" },
  inter: { mime: "font/woff2", path: "fonts/inter-latin.woff2" },
  serif: { mime: "font/woff2", path: "fonts/playfair-display-latin.woff2" },
  serifItalic: { mime: "font/woff2", path: "fonts/playfair-display-italic-latin.woff2" },
  connectome: { mime: "image/svg+xml", path: "brand/job-posts/connectome.svg" },
  packForte: { mime: "image/webp", path: "brand/job-posts/tebofortin-forte-80.webp" },
  packIntens: { mime: "image/webp", path: "brand/job-posts/tebofortin-intens-120.webp" },
};

const JOB_POST_TEMPLATE_KEYS = ["executive", "split", "editorial", "bold-blue", "night-blueprint", "brand-brief", "anti-infective", "cns", "hr-premium", "calligraphy"] as const;
export type JobPostTemplateKey = (typeof JOB_POST_TEMPLATE_KEYS)[number];

export const JOB_POST_TEMPLATES: ReadonlyArray<{ key: JobPostTemplateKey; name: string; description: string }> = [
  { key: "executive", name: "Executive", description: "Navy hero, floating key-facts card, blue apply band" },
  { key: "split", name: "Split", description: "Navy title column, duties and requirements beside it" },
  { key: "editorial", name: "Editorial", description: "White magazine page, numbered duties, checklist panel" },
  { key: "bold-blue", name: "Bold Blue", description: "The whole post in brand blue, white card, ink shadow" },
  { key: "night-blueprint", name: "Night Blueprint", description: "Dark page on a blueprint grid, light-blue glow" },
  { key: "brand-brief", name: "Brand Brief", description: "For product managers: a brand artboard at proof stage, key message and call to action" },
  { key: "anti-infective", name: "Anti-Infective", description: "Navy field, serif title, the areas on one red and blue rail" },
  { key: "cns", name: "CNS", description: "Green field, the areas as a network, the Tebofortin packs" },
  { key: "hr-premium", name: "HR Premium", description: "Night navy and gold, diamond seal, security frame" },
  { key: "calligraphy", name: "Calligraphy", description: "The Arabic Sato mark large on a navy hero" },
];

export function isJobPostTemplateKey(value: unknown): value is JobPostTemplateKey {
  return typeof value === "string" && (JOB_POST_TEMPLATE_KEYS as readonly string[]).includes(value);
}

/** The careers page every post sends people to. */
export const JOB_POST_CAREERS = "satopharma.com/careers";
/** One post's picture size — the 4:5 portrait LinkedIn and Facebook show uncropped. */
export const JOB_POST_WIDTH = 1080;
export const JOB_POST_HEIGHT = 1350;
/** The most areas one post lists. Enough for a district; beyond it the picture stops reading. */
export const JOB_POST_MAX_AREAS = 12;

export function escapeHtml(value: string): string {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** 01159888247 → "011 5988 8247", the way every approved post prints it. Anything else passes through. */
function formatPostNumber(raw: string): string {
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("01")) return `${digits.slice(0, 3)} ${digits.slice(3, 7)} ${digits.slice(7)}`;
  return String(raw).trim();
}

/**
 * The title over two lines: everything but the last word, then the last word. "Talent Acquisition /
 * Specialist", "Medical / Representative" — the split every approved render used. One word stays one line.
 */
export function titleLines(title: string): string[] {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return words;
  return [words.slice(0, -1).join(" "), words[words.length - 1]!];
}

function headlineLines(headline: string | null): string[] {
  if (!headline) return [];
  return headline.split(/\r?\n/).map((part) => part.trim()).filter(Boolean).slice(0, 2);
}

/**
 * One line of a list: the bold lead, then the rest. A rest that opens with punctuation joins the lead
 * directly ("Own HR systems, workforce data…"); anything else gets a space ("Cairo-based / able…").
 */
function lineHtml(line: JobPostLine): string {
  const lead = escapeHtml(line.lead.trim());
  const rest = line.rest.trim();
  if (!rest) return `<b>${lead}</b>`;
  const joiner = /^[,.;:)]/.test(rest) ? "" : " ";
  return `<b>${lead}</b>${joiner}${escapeHtml(rest)}`;
}

/** The same post narrowed to one area — the per-area picture. Names that area and no other. */
export function jobPostForArea(content: JobPostContent, area: string): JobPostContent {
  return { ...content, areas: [area] };
}

/** Every picture of the full set, in its order: the all-areas post first, then one for each area when there are several. */
export function jobPostBundleContents(content: JobPostContent): JobPostContent[] {
  return content.areas.length > 1 ? [content, ...content.areas.map((area) => jobPostForArea(content, area))] : [content];
}

/** The advert a post is: this job, the areas THIS picture names, and the place chosen. Null with no place. */
export function jobPostAdvertFields(content: JobPostContent): JobPostAdvert | null {
  if (!content.postedIn) return null;
  return {
    areaNoun: content.areaNoun === "region" ? "region" : "area",
    areas: content.areas,
    channelCode: content.postedIn,
    line: content.line,
    title: content.title,
  };
}

/** That advert's code, and the link its QR code opens. The picture of one area carries that area's own code. */
export function jobPostAdvertOf(content: JobPostContent): { code: string; link: string } | null {
  const advert = jobPostAdvertFields(content);
  if (!advert) return null;
  const code = jobPostAdvertCode(advert);
  const link = jobPostAdvertLink({ code, title: content.title, whatsapp: content.whatsapp });
  return link ? { code, link } : null;
}

/** A filename-safe stem, e.g. "medical-representative-nasr-city". */
export function jobPostFileStem(content: Pick<JobPostContent, "title">, area?: string | null): string {
  const slug = (value: string) =>
    value
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  const base = slug(content.title) || "job-post";
  return area ? `${base}-${slug(printedAreaName(area)) || "area"}` : base;
}

/** More governorates than this no longer read as a place, and the longest four still fit the facts strip. */
const LOCATION_MAX_PLACES = 4;
/** What a post says when its areas are spread wide, or one of them cannot be placed. */
const LOCATION_FIELD_BASED = "Field-based, Egypt";

/**
 * Where the job is, in words: the picture's Location fact and the careers card's starting location.
 *
 * A POST THAT NAMES AREAS SAYS THEIR GOVERNORATES, NEVER THE LOCATION SAVED ON THE TITLE (owner, 23 Dec
 * 2026): the Medical Representative title was saved for Haram-Faisal, so a Suez post printed Haram-Faisal.
 * It never repeats the one area alone either, because the band below carries that, large, and the repeat
 * read as a mistake (owner, 2026-10-16): the Suez area prints "Suez, Egypt".
 */
export function postLocation(content: Pick<JobPostContent, "areas" | "location" | "places">): string {
  const { areas, places } = content;
  if (!areas.length || !places) return content.location;
  const perArea = areas.map((area) => places[area] ?? []);
  const all = [...new Set(perArea.flat())];
  if (perArea.some((list) => !list.length) || all.length > LOCATION_MAX_PLACES) return LOCATION_FIELD_BASED;
  const words = all.length > 1 ? `${all.slice(0, -1).join(", ")} & ${all[all.length - 1]}` : all[0]!;
  return areas.some((area) => area.toLowerCase() === words.toLowerCase()) ? `${words}, Egypt` : words;
}

type Fact = [label: string, value: string];

/** The key facts, in the approved order. */
function facts(content: JobPostContent): Fact[] {
  const out: Fact[] = [];
  if (content.reportsTo) out.push(["Reports to", content.reportsTo]);
  out.push(["Department", content.department]);
  if (content.line) out.push(["Line", content.line]);
  out.push(["Employment", content.employment]);
  out.push(["Location", postLocation(content)]);
  return out;
}

/* ───────────── shared pieces ───────────── */

const BASE_CSS = `
  @page { size: ${JOB_POST_WIDTH}px ${JOB_POST_HEIGHT}px; margin: 0; }
  html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  :root { --ink:#111820; --navy:#14273e; --blue:#0879b8; --blue-deep:#066aa3; --blue-light:#5db7e8;
          --body:#45515a; --soft:#69757e; --faint:#8f9aa2; --line:#dfe5e9; --paper:#f6f8fa; --k: 1; }
  * { box-sizing: border-box; margin: 0; padding: 0; border-radius: 0 !important; }
  html, body { width: ${JOB_POST_WIDTH}px; height: ${JOB_POST_HEIGHT}px; overflow: hidden; background: #fff; }
  body { font-family: "Montserrat", Arial, sans-serif; color: var(--body); -webkit-font-smoothing: antialiased; font-feature-settings: "kern" 1, "tnum" 1; }
  .page { position: relative; width: ${JOB_POST_WIDTH}px; height: ${JOB_POST_HEIGHT}px; display: flex; flex-direction: column; overflow: hidden; }
  ul, ol { list-style: none; }
  li p b { font-weight: 700; }
  .fit { min-height: 0; overflow: hidden; }
  .qr { flex: none; width: 150px; height: 150px; background: #fff; }
  .qr svg { display: block; width: 100%; height: 100%; }
  .tick { position: absolute; width: 36px; height: 36px; z-index: 20; }
  .tick.tl { top: 8px; left: 8px; border-top: 3px solid var(--blue); border-left: 3px solid var(--blue); }
  .tick.tr { top: 8px; right: 8px; border-top: 3px solid var(--blue); border-right: 3px solid var(--blue); }
  .tick.bl { bottom: 8px; left: 8px; border-bottom: 3px solid var(--blue-light); border-left: 3px solid var(--blue-light); }
  .tick.br { bottom: 8px; right: 8px; border-bottom: 3px solid var(--blue-light); border-right: 3px solid var(--blue-light); }
  .frame::before { content: ""; position: absolute; inset: 10px; border: 1px solid rgba(93,183,232,.6); pointer-events: none; z-index: 19; }
  .frame::after { content: ""; position: absolute; inset: 15px; border: 1px solid rgba(93,183,232,.26); pointer-events: none; z-index: 19; }
  .areas { display: flex; align-items: center; gap: 22px; padding: 15px 20px; border: 1px solid #bcd9ea; background: #f3f9fd; flex-shrink: 0; }
  .areas .ak { display: flex; align-items: center; gap: 10px; flex-shrink: 0; font-size: 11px; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: var(--blue); }
  .areas .ak s { display: block; width: 8px; height: 8px; background: var(--blue); }
  .areas .al { display: flex; flex-wrap: wrap; gap: 10px; }
  .areas .al span { display: inline-flex; align-items: center; gap: 10px; padding: 9px 15px; background: #fff; box-shadow: inset 0 0 0 1.5px var(--blue); font-size: 16.5px; font-weight: 700; color: var(--ink); }
  .areas .al span i { display: block; width: 7px; height: 7px; background: var(--blue); }
  .areas.dark { border-color: rgba(93,183,232,.45); background: rgba(8,121,184,.14); }
  .areas.dark .ak { color: var(--blue-light); } .areas.dark .ak s, .areas.dark .al span i { background: var(--blue-light); }
  .areas.dark .al span { background: rgba(17,24,32,.55); color: #fff; box-shadow: inset 0 0 0 1px rgba(93,183,232,.7); }
  .areas.ink { border: 0; background: var(--ink); }
  .areas.ink .ak { color: var(--blue-light); } .areas.ink .ak s, .areas.ink .al span i { background: var(--blue-light); }
  .areas.ink .al span { background: transparent; color: #fff; box-shadow: inset 0 0 0 1px rgba(93,183,232,.7); }
  .areas.stack { flex-direction: column; align-items: stretch; gap: 12px; padding: 0; border: 0; background: none; margin-top: 26px; }
  .areas.stack .al { flex-direction: column; gap: 8px; }
  .areas.stack .al span { background: rgba(255,255,255,.06); color: #fff; box-shadow: inset 0 0 0 1px rgba(93,183,232,.55); }
  .areas.stack .ak { color: var(--blue-light); } .areas.stack .ak s, .areas.stack .al span i { background: var(--blue-light); }
  /* 🔒 EVERY AREA SITS IN ITS OWN FRAME (owner, 2026-10-16: "put every area in separate frame") — one or
     twelve, each area name is boxed on its own, never run together and never a bare line of text. */
  .areas.one { gap: 26px; padding: 17px 22px; }
  .areas.one .ak { font-size: 12px; }
  .areas.one .al span { padding: 11px 20px; gap: 12px; font-size: 28px; letter-spacing: -.01em; line-height: 1.15; box-shadow: inset 0 0 0 2px var(--blue); }
  .areas.one .al span i { width: 9px; height: 9px; }
  .areas.one:not(.dark):not(.ink):not(.stack) { border-color: var(--blue); background: #eaf5fc; }
  .areas.one.stack { gap: 14px; }
  .areas.one.stack .al span { font-size: 30px; padding: 12px 18px; box-shadow: inset 0 0 0 2px var(--blue-light); }
  /* 🔴 A MULTI-AREA POST MUST SHOUT ITS AREAS AS LOUDLY AS A ONE-AREA POST (owner, 2026-10-16:
     "the area or region should clear obvious"). The band shipped the same day set a single area at
     28px but left two or more at 16.5px — body-copy size, in a hairline frame — so the three-area
     District Sales Manager post whispered exactly where a field candidate looks first. The size is
     tiered by COUNT rather than scaled by --k, because --k shrinks the duties to pay for the band:
     2-4 areas stay large, 5-8 step down, and 9-12 keep the original size so a full twelve still fits. */
  .areas.few { gap: 24px; padding: 16px 22px; }
  .areas.few .ak { font-size: 12px; }
  .areas.few .al { gap: 12px; }
  .areas.few .al span { padding: 10px 18px; gap: 11px; font-size: 25px; letter-spacing: -.01em; line-height: 1.15; box-shadow: inset 0 0 0 2px var(--blue); }
  .areas.few .al span i { width: 9px; height: 9px; }
  .areas.few:not(.dark):not(.ink):not(.stack) { border-color: var(--blue); background: #eaf5fc; }
  .areas.some .ak { font-size: 11.5px; }
  .areas.some .al span { padding: 10px 16px; font-size: 20.5px; box-shadow: inset 0 0 0 2px var(--blue); }
  .areas.few.stack .al span { font-size: 26px; padding: 11px 17px; }
  .areas.some.stack .al span { font-size: 21px; }
  .areas.few.dark .al span, .areas.few.ink .al span, .areas.few.stack .al span,
  .areas.some.dark .al span, .areas.some.ink .al span, .areas.some.stack .al span { box-shadow: inset 0 0 0 2px var(--blue-light); }`;

const FOOT_CSS = `
  .foot { position: relative; height: 84px; flex-shrink: 0; background: var(--ink); display: flex; align-items: center; justify-content: space-between; padding: 0 72px; }
  .foot::before { content: ""; position: absolute; left: 72px; right: 72px; top: 0; height: 1px; background: linear-gradient(90deg, rgba(93,183,232,0), rgba(93,183,232,.5) 50%, rgba(93,183,232,0)); }
  .foot .brand { display: flex; align-items: center; gap: 13px; }
  .foot .brand s { display: block; width: 9px; height: 9px; background: var(--blue); }
  .foot .brand span { font-weight: 700; color: #fff; letter-spacing: .3em; text-transform: uppercase; font-size: 13.5px; }
  .foot .ff { display: flex; align-items: center; }
  .foot .fi { display: flex; flex-direction: column; gap: 6px; text-align: right; padding: 0 26px; }
  .foot .fi:last-child { padding-right: 0; }
  .foot .fi + .fi { border-left: 1px solid rgba(255,255,255,.15); }
  .foot .k { font-size: 9.5px; font-weight: 700; letter-spacing: .28em; text-transform: uppercase; color: var(--faint); }
  .foot .val { font-size: 13.5px; color: rgba(255,255,255,.84); letter-spacing: .02em; }`;

/**
 * The Arabic Sato wordmark as a decorative watermark (house rule: a watermark or footer mark, never a
 * masthead). The picture is only a mask — the ink is whatever `background` says — so it is always one
 * flat, very faint colour, and each design places it with its own right/top/width so the whole
 * calligraphy stays inside the trim (its right edge is where both words begin, and is never cropped).
 */
const WM_CSS = `
  .wm { position: absolute; z-index: 0; aspect-ratio: 1100 / 813; pointer-events: none; background: var(--wm, rgba(17,24,32,.05));
        -webkit-mask-repeat: no-repeat; mask-repeat: no-repeat; -webkit-mask-size: contain; mask-size: contain; -webkit-mask-position: center; mask-position: center; }
  .wm ~ * { position: relative; z-index: 1; }`;

function watermark(style: string): string {
  return `<div class="wm" aria-hidden="true" style="${style}"></div>`;
}

const TICKS = `<div class="tick tl"></div><div class="tick tr"></div><div class="tick bl"></div><div class="tick br"></div>`;

const FOOT = `<footer class="foot"><div class="brand"><s></s><span>Sato Pharma</span></div><div class="ff">
  <div class="fi"><span class="val">www.satopharma.com</span></div>
  <div class="fi"><span class="k">Head Office</span><span class="val">Sheraton, Cairo, Egypt</span></div></div></footer>`;

function blocksCss(size = 30, gap = 8, line = "rgba(255,255,255,.2)"): string {
  return `
  .blocks { display: grid; grid-template-columns: repeat(4, ${size}px); grid-auto-rows: ${size}px; gap: ${gap}px; }
  .blocks u { display: block; }
  .blocks .o { box-shadow: inset 0 0 0 1px ${line}; }
  .blocks .b { background: var(--blue); box-shadow: inset 0 0 0 1px rgba(93,183,232,.75), 0 10px 20px -10px rgba(8,121,184,.9); }`;
}

/** The building-blocks motif: one blue block on the crest (or two), the rest outlined steps. */
function blocks(blue: number[] = [3]): string {
  const map = ["", "", "", "", "", "", "o", "o", "", "o", "o", "o", "o", "o", "o", "o"];
  return `<div class="blocks" aria-hidden="true">${map.map((c, i) => `<u class="${blue.includes(i) ? "b" : c}"></u>`).join("")}</div>`;
}

/** The smallest the list text may shrink to (as a share of its normal size) before a post is too long. */
const JOB_POST_TEXT_FLOOR = 0.6;
/** The smallest a title may shrink to, in px, before it is too long for its box. */
const JOB_POST_TITLE_FLOOR_PX = 24;

/**
 * The layout pass, run in the page once Montserrat has loaded (an unloaded face measures at the
 * fallback's metrics). It exposes its promise as window.__jobPostFit so the server can wait for it
 * and refuse to print a picture it did not run on.
 *   1. Every title shrinks until it fits its box.
 *   2. While the page or any .fit region overflows, the list scale --k steps down.
 * The report says what it cost: `k` is the text size as a share of normal, and `limited` is true
 * when the shrinking ran out — a title at its floor and still too wide, the text at its floor, or
 * anything still overflowing — so the picture is clipped or too small to read. The server refuses to
 * draw a limited post; the preview shows the same verdict (posted to the parent page, the only way
 * out of its sandboxed frame).
 * 🔴 It is wrapped in a function because Download all draws every area on ONE browser page, whose global
 * names survive the next document: a bare `const fit` was "already declared" on the second picture, so its
 * layout pass never ran and the download failed (22 Dec 2026).
 */
const FIT_SCRIPT = `<script>
(() => {
const fit = async () => {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  const report = { titles: 0, k: 1, limited: false };
  document.documentElement.style.removeProperty("--k");
  document.querySelectorAll("h1").forEach((el) => {
    el.style.fontSize = "";
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 1 && size > ${JOB_POST_TITLE_FLOOR_PX}) { size -= 1; el.style.fontSize = size + "px"; }
    if (el.scrollWidth > el.clientWidth + 1) report.limited = true;
    report.titles += 1;
  });
  const page = document.querySelector(".page");
  const regions = Array.from(document.querySelectorAll(".fit"));
  const overflowing = () => (page && page.scrollHeight > page.clientHeight + 1) || regions.some((el) => el.scrollHeight > el.clientHeight + 1);
  let k = 1;
  while (overflowing() && k > ${JOB_POST_TEXT_FLOOR}) { k = Math.round((k - 0.03) * 100) / 100; document.documentElement.style.setProperty("--k", String(k)); }
  report.k = k;
  if (k <= ${JOB_POST_TEXT_FLOOR} || overflowing()) report.limited = true;
  if (window.__jobPostDraw) window.__jobPostDraw();
  try { if (window.parent !== window) window.parent.postMessage({ jobPostFit: report }, "*"); } catch (e) {}
  return report;
};
window.__jobPostFit = fit();
window.__jobPostRefit = fit;
})();
</script>`;

function doc(name: string, assets: JobPostAssets, css: string, body: string, ownFonts?: string): string {
  const fonts = ownFonts ?? `
  @font-face { font-family: "Montserrat"; src: url("${assets.fontRegular}") format("truetype"); font-weight: 400; font-display: block; }
  @font-face { font-family: "Montserrat"; src: url("${assets.fontBold}") format("truetype"); font-weight: 700; font-display: block; }`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Sato Pharma - ${escapeHtml(name)}</title>
<style>${fonts}${BASE_CSS}${WM_CSS}
  .wm { -webkit-mask-image: url("${assets.arabic}"); mask-image: url("${assets.arabic}"); }${css}</style></head><body>${body}
${FIT_SCRIPT}</body></html>`;
}

/**
 * The QR code, drawn as one shape, black on its own white square with the full quiet zone: a phone finds it
 * on a navy band as easily as on paper. The lightest correction level on purpose. The picture is a clean
 * file, and larger squares are what lets a phone read it off a screen or a shrunk copy.
 */
function qrBlock(link: string): string {
  const code = encodeQrText(link, { errorCorrection: "L" });
  const side = code.size + QR_QUIET_ZONE * 2;
  return `<div class="qr"><svg viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges" role="img" aria-label="QR code to apply on WhatsApp"><path d="${qrSvgPath(code)}" fill="#000"/></svg></div>`;
}

/* ───────────── the five looks ───────────── */

type Parts = HandMadeParts;

function parts(c: JobPostContent, a: JobPostAssets): Parts {
  const li = (items: JobPostLine[], kind: "d" | "n") => items.map((line, i) => `<li><s></s><p data-f="${kind}${i}">${lineHtml(line)}</p></li>`).join("");
  const n = c.areas.length;
  const noun = c.areaNoun === "region" ? "region" : "area";
  // 🔴 THE AREA IS THE FIRST THING A FIELD-FORCE CANDIDATE LOOKS FOR, SO IT IS A BAND, NOT A FACT
  // (owner, 2026-10-16: "the area or region we are hiring in must be clear obvious clear"). Before that
  // a one-area picture — the per-area download, the one that actually goes out — named its area only in
  // the small Location fact. It now carries the same band as a multi-area post, with the area set large.
  const areas = (cls = "", style = "") =>
    n > 0
      ? `<div class="areas ${n === 1 ? "one " : n <= 4 ? "few " : n <= 8 ? "some " : ""}${cls}" style="${style}"><div class="ak"><s></s>Hiring in${n > 1 ? ` ${n} ${noun}s` : ""}</div><div class="al">${c.areas
          .map((area) => `<span><i></i>${escapeHtml(printedAreaName(area))}</span>`)
          .join("")}</div></div>`
      : "";
  const advert = jobPostAdvertOf(c);
  const applySub = `${advert ? "Scan to open WhatsApp, send your CV" : "Send your CV on WhatsApp"} and choose <b>${escapeHtml(c.menuName)}</b>${n > 1 ? ` and your ${noun}` : ""} &mdash; or apply at <b>${escapeHtml(c.careers)}</b>`;
  return {
    c,
    a,
    t: titleLines(c.title).map(escapeHtml),
    h: headlineLines(c.headline).map(escapeHtml),
    f: facts(c).map(([k, v]) => [escapeHtml(k), escapeHtml(v)] as Fact),
    duties: li(c.duties, "d"),
    needs: li(c.needs, "n"),
    areas,
    applySub,
    qr: advert ? qrBlock(advert.link) : "",
    num: escapeHtml(formatPostNumber(c.whatsapp)),
    doc,
    esc: escapeHtml,
    line: lineHtml,
    watermark,
    foot: FOOT,
    footCss: FOOT_CSS,
  };
}

function executive(p: Parts): string {
  const cols = p.f.length;
  const keyCols = p.f[0]?.[0] === "Reports to" ? `1.7fr repeat(${cols - 1}, 1fr)` : `repeat(${cols}, 1fr)`;
  const hero = p.h.length
    ? `<h1><span class="l1">${p.h[0]}</span>${p.h[1] ? `<span class="l2">${p.h[1]}</span>` : ""}</h1><div class="statement"><i></i>${p.t.join(" ")}</div>`
    : `<h1>${p.t.length > 1 ? `<span class="l1">${p.t[0]}</span><span class="l2">${p.t[1]}</span>` : `<span class="l2">${p.t[0] ?? ""}</span>`}</h1>`;
  return doc(`${p.c.title} - Executive`, p.a, `
  .page { background: #fff; }
  .rail { position: absolute; top: 0; bottom: 0; left: 44px; width: 1px; background: var(--line); z-index: 0; }
  .rail.right { left: auto; right: 44px; }
  .hero .rail, .apply .rail { background: rgba(255,255,255,.12); z-index: 1; }
  .mast { position: relative; height: 88px; flex-shrink: 0; padding: 0 116px; display: flex; justify-content: space-between; align-items: center; }
  .mast img { height: 44px; }
  .micro { font-size: 12.5px; font-weight: 700; letter-spacing: .24em; text-transform: uppercase; color: var(--soft); text-align: right; }
  .city { font-size: 20px; font-weight: 700; color: var(--ink); margin-top: 5px; text-align: right; }
  .seam { height: 3px; flex-shrink: 0; background: var(--blue); }
  /* min-height, not height: a two-line headline pushes the title's statement line down, and a fixed
     326px hid it under the facts card that overlaps the hero's last 46px. The 66px keeps it 20px clear. */
  .hero { position: relative; min-height: 326px; padding-bottom: 66px; flex-shrink: 0; overflow: hidden;
          background: radial-gradient(ellipse 700px 400px at 18% 30%, rgba(8,121,184,.2), rgba(8,121,184,0) 70%),
                      repeating-linear-gradient(0deg, rgba(255,255,255,.028) 0 1px, transparent 1px 56px),
                      repeating-linear-gradient(90deg, rgba(255,255,255,.028) 0 1px, transparent 1px 56px),
                      linear-gradient(180deg, #1a3555 0%, var(--navy) 50%, var(--ink) 100%); }
  .hero .copy { position: relative; z-index: 2; padding: 38px 0 0 116px; max-width: 800px; }
  .badge { display: flex; align-items: center; gap: 16px; }
  .badge b { display: inline-flex; align-items: center; gap: 11px; background: var(--blue); color: #fff; font-size: 13.5px; letter-spacing: .32em; text-transform: uppercase; padding: 10px 13px 10px 16px; box-shadow: inset 0 0 0 1px rgba(93,183,232,.6); }
  .badge b s { display: block; width: 7px; height: 7px; background: #fff; }
  .badge i { display: block; width: 36px; border-top: 1px solid rgba(93,183,232,.6); }
  .badge span { font-size: 12.5px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; color: var(--blue-light); }
  h1 { margin-top: 24px; font-size: 66px; line-height: 1.04; letter-spacing: -.03em; }
  h1 .l1 { display: block; font-weight: 400; color: rgba(255,255,255,.92); white-space: nowrap; }
  h1 .l2 { display: block; font-weight: 700; color: #fff; white-space: nowrap; }
  .statement { margin-top: 22px; display: flex; gap: 16px; font-size: 32px; font-weight: 700; line-height: 1.15; color: #fff; }
  .statement i { display: block; flex: 0 0 5px; background: var(--blue-light); }
  ${blocksCss()}
  .hero .blocks { position: absolute; right: 116px; top: 56px; z-index: 1; }
  .keys { position: relative; z-index: 5; margin: -46px 84px 0; flex-shrink: 0; background: #fff; display: grid; grid-template-columns: ${keyCols}; padding: 22px 12px 20px; border-top: 3px solid var(--blue); box-shadow: 0 22px 44px -26px rgba(17,24,32,.55), 0 0 0 1px rgba(17,24,32,.06); }
  .keys::after { content: ""; position: absolute; inset: 6px; border: 1px solid #e4ebef; pointer-events: none; }
  .key { position: relative; text-align: center; padding: 0 8px; }
  .key + .key::before { content: ""; position: absolute; left: 0; top: 2px; bottom: 2px; width: 1px; background: var(--line); }
  .key .k { font-size: 10px; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: #7b868e; }
  .key .v { margin-top: 9px; font-size: ${cols > 4 ? 16 : 18.5}px; font-weight: 700; color: var(--ink); line-height: 1.25; }
  .key:first-child .v { color: var(--blue); }
  .body { position: relative; flex: 1; padding: 28px 116px 0; display: flex; flex-direction: column; }
  .cols { flex: 1; display: grid; grid-template-columns: 1fr 1px 1fr; grid-template-rows: auto auto; align-content: center; column-gap: 26px; row-gap: 16px; }
  .cols .sep { grid-column: 2; grid-row: 1 / 3; background: var(--line); }
  .lbl { display: flex; align-items: center; gap: 10px; font-size: 10.5px; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: var(--blue); }
  .lbl::after { content: ""; flex: 1 1 auto; height: 1px; background: #cfe3ef; }
  .lbl.n { color: var(--ink); grid-column: 3; grid-row: 1; }
  ul.d { grid-column: 1; grid-row: 2; } ul.n { grid-column: 3; grid-row: 2; }
  .cols ul { display: flex; flex-direction: column; gap: calc(var(--k) * 21px); }
  .cols li { display: flex; align-items: baseline; gap: 12px; font-size: calc(var(--k) * 18.5px); line-height: 1.42; }
  .cols li b { color: var(--ink); }
  .cols li s { flex: 0 0 7px; height: 7px; background: var(--blue); transform: translateY(-2px); }
  ul.n li s { background: transparent; box-shadow: inset 0 0 0 1.5px var(--blue); }
  .apply { position: relative; height: 150px; flex-shrink: 0; color: #fff; overflow: hidden; margin-top: 28px;
           background: linear-gradient(180deg, #0a82c2 0%, var(--blue) 55%, var(--blue-deep) 100%);
           display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; box-shadow: inset 0 2px 0 rgba(255,255,255,.28); }
  .apply > *:not(.rail) { position: relative; z-index: 2; }
  .apply .eb { display: flex; align-items: center; gap: 18px; font-size: 11.5px; font-weight: 700; letter-spacing: .42em; text-transform: uppercase; color: rgba(255,255,255,.85); }
  .apply .eb i { display: block; width: 36px; border-top: 1px solid rgba(255,255,255,.5); }
  .apply .row { margin-top: 10px; display: flex; align-items: center; gap: 30px; }
  .apply .big { font-size: 33px; color: rgba(255,255,255,.92); }
  .apply .div { width: 1px; height: 44px; background: rgba(255,255,255,.35); }
  .apply .num { font-size: 46px; font-weight: 700; white-space: nowrap; }
  .apply .sub { margin-top: 9px; padding: 0 60px; font-size: 14.5px; color: rgba(255,255,255,.84); }
  .apply .sub b { color: #fff; }
  ${p.qr ? `.apply { height: 186px; padding: 0 236px 0 62px; }
  .apply > .qr { position: absolute; right: 72px; top: 18px; }
  .apply .sub { padding: 0 20px; line-height: 1.4; }` : ""}
  ${FOOT_CSS}`, `
<div class="page frame">${TICKS}
  <div class="rail"></div><div class="rail right"></div>
  ${watermark(`right: 46px; bottom: ${p.qr ? 278 : 242}px; width: 480px`)}
  <header class="mast"><img src="${p.a.logo}" alt="Sato Pharma"><div><div class="micro">Careers</div><div class="city">Cairo, Egypt</div></div></header>
  <div class="seam"></div>
  <section class="hero"><div class="rail"></div><div class="rail right"></div>${blocks()}
    <div class="copy">
      <div class="badge"><b><s></s>We are hiring</b><i></i><span>${escapeHtml(p.c.department)}</span></div>
      ${hero}
    </div>
  </section>
  <section class="keys">${p.f.map(([k, v]) => `<div class="key"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("")}</section>
  <section class="body fit">${p.areas("", "margin-bottom: 16px")}<div class="cols"><i class="sep"></i>
    <div class="lbl">What you will do</div><ul class="d">${p.duties}</ul>
    <div class="lbl n">What you need</div><ul class="n">${p.needs}</ul>
  </div></section>
  <section class="apply"><div class="rail"></div><div class="rail right"></div>
    <div class="eb"><i></i>Join Sato Pharma<i></i></div>
    <div class="row"><div class="big">Ready to apply?</div><div class="div"></div><div class="num">${p.num}</div></div>
    <div class="sub">${p.applySub}</div>${p.qr}
  </section>
  ${FOOT}
</div>`);
}

function split(p: Parts): string {
  const side = p.f.filter(([k]) => k !== "Department");
  return doc(`${p.c.title} - Split`, p.a, `
  .mast { height: 96px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 72px; border-bottom: 3px solid var(--blue); }
  .mast img { height: 46px; }
  .mast .tag { display: flex; align-items: center; gap: 12px; font-size: 12px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; color: var(--ink); }
  .mast .tag s { display: block; width: 8px; height: 8px; background: var(--blue); }
  .main { flex: 1; min-height: 0; display: grid; grid-template-columns: 404px 1fr; }
  .side { position: relative; overflow: hidden; color: #fff; padding: 52px 44px 44px 72px; display: flex; flex-direction: column; min-height: 0;
          background: radial-gradient(ellipse 420px 360px at 20% 18%, rgba(8,121,184,.32), rgba(8,121,184,0) 70%),
                      linear-gradient(180deg, #1a3555 0%, var(--navy) 55%, var(--ink) 100%); }
  .side::after { content: ""; position: absolute; top: 0; bottom: 0; right: 0; width: 4px; background: linear-gradient(180deg, var(--blue-light), var(--blue)); }
  .hire { display: inline-flex; align-self: flex-start; align-items: center; gap: 10px; background: var(--blue); padding: 9px 14px; font-size: 12.5px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; box-shadow: inset 0 0 0 1px rgba(93,183,232,.6); }
  .hire s { display: block; width: 7px; height: 7px; background: #fff; }
  .dept { margin-top: 30px; font-size: 12px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; color: var(--blue-light); }
  h1 { margin-top: 14px; font-size: 50px; line-height: 1.04; letter-spacing: -.03em; font-weight: 700; overflow: hidden; }
  h1 span { display: block; }
  h1 span + span { color: var(--blue-light); }
  .rule { margin-top: 26px; width: 64px; height: 3px; flex-shrink: 0; background: var(--blue-light); }
  .facts { margin-top: 30px; display: flex; flex-direction: column; }
  .fact { padding: 15px 0; border-top: 1px solid rgba(255,255,255,.14); }
  .fact:last-child { border-bottom: 1px solid rgba(255,255,255,.14); }
  .fact .k { font-size: 9.5px; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: rgba(255,255,255,.55); }
  .fact .v { margin-top: 6px; font-size: 19px; font-weight: 700; }
  .content { position: relative; padding: 50px 72px 40px 56px; display: flex; flex-direction: column; justify-content: center; gap: calc(var(--k) * 56px); }
  .content::before { content: ""; position: absolute; inset: 22px; border: 1px solid #edf1f4; pointer-events: none; }
  .grp { position: relative; }
  .lbl { display: flex; align-items: center; gap: 14px; font-size: 12px; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: var(--blue); padding-bottom: 14px; border-bottom: 1px solid var(--line); }
  .lbl em { font-style: normal; font-size: 26px; letter-spacing: -.02em; color: var(--ink); }
  .grp ul { margin-top: 22px; display: flex; flex-direction: column; gap: calc(var(--k) * 19px); }
  .grp li { display: flex; align-items: baseline; gap: 14px; font-size: calc(var(--k) * 19px); line-height: 1.42; }
  .grp li b { color: var(--ink); }
  .grp li s { flex: 0 0 8px; height: 8px; background: var(--blue); transform: translateY(-2px); }
  .grp.n li s { background: transparent; box-shadow: inset 0 0 0 1.5px var(--blue); }
  .apply { flex-shrink: 0; height: 132px; display: grid; grid-template-columns: 404px 1fr; }
  .apply .l { background: var(--ink); color: #fff; padding: 0 44px 0 72px; display: flex; flex-direction: column; justify-content: center; }
  .apply .l .k { font-size: 11px; font-weight: 700; letter-spacing: .36em; text-transform: uppercase; color: var(--blue-light); }
  .apply .l .v { margin-top: 8px; font-size: 30px; }
  .apply .r { background: linear-gradient(180deg, #0a82c2 0%, var(--blue) 55%, var(--blue-deep) 100%); color: #fff; padding: 0 72px 0 56px; display: flex; flex-direction: column; justify-content: center; }
  .apply .num { font-size: 50px; font-weight: 700; letter-spacing: -.01em; line-height: 1; }
  .apply .sub { margin-top: 12px; font-size: 14px; color: rgba(255,255,255,.86); }
  .apply .sub b { color: #fff; }
  ${p.qr ? `.apply { height: 174px; } .apply .r { position: relative; padding-right: 246px; } .apply .num { font-size: 46px; white-space: nowrap; } .apply .sub { line-height: 1.45; }
  .apply .qr { position: absolute; right: 72px; top: 12px; }` : ""}
  ${FOOT_CSS}`, `
<div class="page frame">${TICKS}
  <header class="mast"><img src="${p.a.logo}" alt="Sato Pharma"><span class="tag"><s></s>Careers &middot; Cairo, Egypt</span></header>
  <div class="main">
    <aside class="side fit">
      ${watermark("left: 50%; bottom: 64px; width: 290px; transform: translateX(-50%); --wm: rgba(255,255,255,.08)")}
      <span class="hire"><s></s>We are hiring</span>
      <div class="dept">${escapeHtml(p.c.department)}</div>
      <h1>${p.t.map((t) => `<span>${t}</span>`).join("")}</h1>
      <div class="rule"></div>
      <div class="facts">${side.map(([k, v]) => `<div class="fact"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("")}</div>
      ${p.areas("stack")}
    </aside>
    <section class="content fit">
      <div class="grp d"><div class="lbl"><em>01</em>What you will do</div><ul>${p.duties}</ul></div>
      <div class="grp n"><div class="lbl"><em>02</em>What you need</div><ul>${p.needs}</ul></div>
    </section>
  </div>
  <section class="apply">
    <div class="l"><div class="k">Join Sato Pharma</div><div class="v">Ready to apply?</div></div>
    <div class="r"><div class="num">${p.num}</div><div class="sub">${p.applySub}</div>${p.qr}</div>
  </section>
  ${FOOT}
</div>`);
}

function editorial(p: Parts): string {
  const side = p.f.filter(([k]) => k !== "Department");
  const lede = p.h.length ? `<p class="lede"><b>${p.h[0]}</b>${p.h[1] ? ` ${p.h[1]}` : ""}</p>` : "";
  const numbered = p.c.duties
    .map((line, i) => `<li><em>${String(i + 1).padStart(2, "0")}</em><p data-f="d${i}">${lineHtml(line)}</p></li>`)
    .join("");
  return doc(`${p.c.title} - Editorial`, p.a, `
  .page { background: #fff; }
  .mast { height: 104px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 84px; }
  .mast img { height: 46px; }
  .mast .issue { text-align: right; }
  .mast .issue .k { font-size: 11px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; color: #7b868e; }
  .mast .issue .v { margin-top: 5px; font-size: 15px; font-weight: 700; color: var(--ink); letter-spacing: .04em; }
  .dbl { flex-shrink: 0; margin: 0 84px; height: 7px; border-top: 3px solid var(--ink); border-bottom: 1px solid var(--ink); }
  .head { flex-shrink: 0; padding: 34px 84px 0; display: grid; grid-template-columns: minmax(0, 1fr) 262px; column-gap: 32px; }
  .eyebrow { display: flex; align-items: center; gap: 14px; font-size: 13px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; color: var(--blue); }
  .eyebrow i { display: block; width: 44px; height: 3px; background: var(--blue); }
  h1 { margin-top: 18px; font-size: 80px; line-height: .97; letter-spacing: -.046em; font-weight: 700; color: var(--ink); }
  h1 span { display: block; }
  h1 span + span { color: var(--blue); }
  .lede { margin-top: 20px; font-size: 22px; line-height: 1.35; color: var(--soft); }
  .lede b { color: var(--ink); }
  .facts { border-left: 1px solid var(--line); padding-left: 26px; align-self: end; display: flex; flex-direction: column; gap: 16px; padding-bottom: 6px; }
  .facts .k { font-size: 10px; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: #7b868e; }
  .facts .v { margin-top: 4px; font-size: 17.5px; font-weight: 700; color: var(--ink); }
  .facts div:first-child .v { color: var(--blue); }
  .thin { position: relative; flex-shrink: 0; margin: 30px 84px 0; height: 1px; background: var(--line); }
  .thin::before { content: ""; position: absolute; left: 0; top: -1px; width: 72px; height: 3px; background: var(--blue); }
  .duties { flex-shrink: 0; padding: 26px 84px 0; }
  .sec { display: flex; align-items: baseline; justify-content: space-between; font-size: 12px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; color: var(--ink); }
  .sec span { color: #7b868e; font-size: 10.5px; }
  .duties ol { margin-top: 16px; display: grid; grid-template-columns: 1fr 1fr; column-gap: 44px; row-gap: calc(var(--k) * 16px); }
  .duties li { display: grid; grid-template-columns: 50px 1fr; align-items: baseline; font-size: calc(var(--k) * 17px); line-height: 1.42; padding-top: 12px; border-top: 1px solid var(--line); }
  .duties li em { font-style: normal; font-size: 28px; font-weight: 700; letter-spacing: -.03em; color: var(--blue); line-height: 1; }
  .duties li b { color: var(--ink); }
  .needs { flex: 1; margin: 30px 84px 0; padding: 26px 34px; background: var(--paper); border-left: 4px solid var(--blue); display: flex; flex-direction: column; justify-content: center; }
  .needs ul { margin-top: 16px; display: grid; grid-template-columns: 1fr 1fr; column-gap: 36px; row-gap: calc(var(--k) * 13px); }
  .needs li { display: flex; align-items: baseline; gap: 12px; font-size: calc(var(--k) * 16px); line-height: 1.4; }
  .needs li b { color: var(--ink); }
  .needs li s { flex: 0 0 13px; height: 13px; transform: translateY(1px); box-shadow: inset 0 0 0 1.5px var(--blue); position: relative; }
  .needs li s::after { content: ""; position: absolute; left: 4px; top: 1px; width: 3px; height: 7px; border-right: 2px solid var(--blue); border-bottom: 2px solid var(--blue); transform: rotate(45deg); }
  .apply { flex-shrink: 0; margin: 28px 84px 30px; display: grid; grid-template-columns: auto 1fr; align-items: center; column-gap: 34px; padding: 22px 0; border-top: 3px solid var(--ink); border-bottom: 1px solid var(--ink); }
  .apply .num { font-size: 54px; font-weight: 700; letter-spacing: -.02em; color: var(--blue); line-height: 1; white-space: nowrap; }
  .apply .k { font-size: 11px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; color: var(--ink); }
  .apply .sub { margin-top: 7px; font-size: 14.5px; line-height: 1.45; color: var(--soft); }
  .apply .sub b { color: var(--ink); }
  .apply > div:last-child { padding-left: 34px; border-left: 1px solid var(--line); }
  ${p.qr ? `.apply { grid-template-columns: auto auto 1fr; column-gap: 30px; padding: 14px 0; } .apply .num { font-size: 48px; } .apply .qr { margin-left: -13px; }` : ""}
  ${FOOT_CSS}`, `
<div class="page frame">${TICKS}
  <header class="mast"><img src="${p.a.logo}" alt="Sato Pharma"><div class="issue"><div class="k">Careers</div><div class="v">${escapeHtml(p.c.department)} &middot; Cairo</div></div></header>
  <div class="dbl"></div>
  <section class="head">
    <div>
      <div class="eyebrow"><i></i>We are hiring</div>
      <h1>${p.t.map((t) => `<span>${t}</span>`).join("")}</h1>
      ${lede}
    </div>
    <div class="facts">${side.map(([k, v]) => `<div><div class="k">${k}</div><div class="v">${v}</div></div>`).join("")}</div>
  </section>
  <div class="thin"></div>
  ${p.areas("", "margin: 24px 84px 0")}
  <section class="duties"><div class="sec">What you will do <span>The role</span></div><ol>${numbered}</ol></section>
  <section class="needs fit"><div class="sec">What you need <span>The person</span></div><ul>${p.needs}</ul></section>
  <section class="apply">${p.qr}<div class="num">${p.num}</div><div><div class="k">Ready to apply?</div><div class="sub">${p.applySub}</div></div></section>
  ${FOOT}
</div>`);
}

function boldBlue(p: Parts): string {
  const chips = p.f
    .filter(([k]) => k !== "Department")
    .map(([k, v]) => (k === "Reports to" ? `<span><s></s><em>Reports to</em>${v}</span>` : `<span><s></s>${v}</span>`))
    .join("");
  return doc(`${p.c.title} - Bold Blue`, p.a, `
  .page { background: radial-gradient(ellipse 900px 600px at 15% 10%, #1a95d6 0%, rgba(26,149,214,0) 60%),
                      repeating-linear-gradient(0deg, rgba(255,255,255,.035) 0 1px, transparent 1px 56px),
                      repeating-linear-gradient(90deg, rgba(255,255,255,.035) 0 1px, transparent 1px 56px),
                      linear-gradient(180deg, #0a82c2 0%, var(--blue) 45%, var(--blue-deep) 100%); color: #fff; }
  .page::before { content: ""; position: absolute; inset: 10px; border: 1px solid rgba(255,255,255,.55); z-index: 19; }
  .page::after { content: ""; position: absolute; inset: 15px; border: 1px solid rgba(255,255,255,.22); z-index: 19; }
  .tick.tl, .tick.tr { border-color: #fff; } .tick.bl, .tick.br { border-color: var(--blue-light); }
  .ghost { position: absolute; left: 40px; top: 150px; font-size: 250px; font-weight: 700; letter-spacing: -.04em; line-height: 1; color: rgba(255,255,255,.03); -webkit-text-stroke: 2px rgba(255,255,255,.15); white-space: nowrap; z-index: 0; }
  .mast { position: relative; z-index: 2; height: 96px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 72px; }
  .mast img { display: block; height: 58px; margin-left: -3px; }
  .areas.ink { background: rgba(10,40,66,.34); box-shadow: inset 0 0 0 1px rgba(255,255,255,.42); }
  .areas.ink .al span { box-shadow: inset 0 0 0 1px rgba(255,255,255,.7); }
  .areas.ink .ak { color: #fff; } .areas.ink .ak s, .areas.ink .al span i { background: #fff; }
  .areas.ink.few .al { flex: 1; flex-wrap: nowrap; gap: 0; box-shadow: inset 0 0 0 2px rgba(255,255,255,.75); }
  .areas.ink.few .al span { flex: 1 1 0; justify-content: center; box-shadow: none; background: transparent; }
  .areas.ink.few .al span + span { border-left: 1px solid rgba(255,255,255,.45); }
  .mast .tag { font-size: 12.5px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; color: rgba(255,255,255,.9); }
  .hero { position: relative; z-index: 2; flex-shrink: 0; padding: 40px 72px 0; }
  .hirerow { display: flex; align-items: center; gap: 18px; }
  .hirerow i { display: block; width: 76px; border-top: 1px solid rgba(255,255,255,.6); }
  .hire { display: inline-flex; align-items: center; gap: 12px; background: var(--ink); padding: 11px 16px; font-size: 14px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; }
  .hire s { display: block; width: 8px; height: 8px; background: var(--blue-light); }
  h1 { margin-top: 24px; font-size: 80px; line-height: .98; letter-spacing: -.045em; font-weight: 700; }
  h1 span { display: block; }
  h1 span + span { color: var(--ink); }
  .chips { margin-top: 26px; display: flex; flex-wrap: wrap; gap: 10px; }
  .chips span { display: inline-flex; align-items: center; gap: 10px; padding: 10px 16px; font-size: 17px; font-weight: 700; background: rgba(255,255,255,.1); box-shadow: inset 0 0 0 1px rgba(255,255,255,.5); }
  .chips span em { font-style: normal; font-weight: 400; opacity: .8; }
  .chips span s { display: block; width: 6px; height: 6px; background: var(--blue-light); }
  .card { position: relative; z-index: 2; flex: 1; margin: 34px 56px 0; background: #fff; color: var(--body); padding: 30px 36px; display: grid; grid-template-columns: 1fr 1px 1fr; column-gap: 28px; align-content: center;
          box-shadow: 14px 14px 0 var(--ink); overflow: visible; }
  .card .sep { background: var(--line); }
  .lbl { display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: var(--blue); padding-bottom: 12px; border-bottom: 2px solid var(--blue); }
  .n .lbl { color: var(--ink); border-color: var(--ink); }
  .lbl em { font-style: normal; font-size: 24px; letter-spacing: -.02em; color: var(--ink); line-height: 1; }
  .card .d, .card .n { display: flex; flex-direction: column; }
  .card ul { margin-top: 20px; display: flex; flex-direction: column; gap: calc(var(--k) * 20px); flex: 1; }
  .n ul { justify-content: space-between; }
  .card li { display: flex; align-items: baseline; gap: 11px; font-size: calc(var(--k) * 17.5px); line-height: 1.42; }
  .card li b { color: var(--ink); }
  .card li s { flex: 0 0 7px; height: 7px; background: var(--blue); transform: translateY(-2px); }
  .n li s { background: var(--ink); }
  .apply { position: relative; z-index: 2; flex-shrink: 0; margin: 44px 0 0; height: 140px; background: var(--ink); display: flex; align-items: center; justify-content: space-between; gap: 40px; padding: 0 72px; }
  .apply .k { font-size: 13px; font-weight: 700; letter-spacing: .36em; text-transform: uppercase; color: var(--blue-light); }
  .apply .num { margin-top: 8px; font-size: 52px; font-weight: 700; letter-spacing: -.01em; line-height: 1; white-space: nowrap; }
  .apply .sub { max-width: 470px; font-size: 17px; line-height: 1.5; color: rgba(255,255,255,.8); text-align: left; padding-left: 32px; border-left: 1px solid rgba(255,255,255,.22); }
  .apply .sub b { color: #fff; }
  ${p.qr ? ".apply { height: 178px; gap: 32px; } .apply .num { font-size: 48px; } .apply .sub { flex: 1; font-size: 15.5px; }" : ""}
  .foot { position: relative; z-index: 2; height: 70px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 72px; border-top: 1px solid rgba(93,183,232,.35); background: #0b121a; }
  .foot b { font-size: 15px; letter-spacing: .3em; text-transform: uppercase; }
  .foot span { font-size: 15.5px; color: rgba(255,255,255,.75); }`, `
<div class="page">${TICKS}
  <div class="ghost" aria-hidden="true">HIRING</div>
  <header class="mast"><img src="${p.a.logoOnBlue}" alt="Sato Pharma"><span class="tag">Careers &middot; ${escapeHtml(p.c.department)}</span></header>
  <section class="hero">
    <div class="hirerow"><span class="hire"><s></s>We are hiring</span><i></i></div>
    <h1>${p.t.map((t) => `<span>${t}</span>`).join("")}</h1>
    <div class="chips">${chips}</div>
  </section>
  ${p.areas("ink", "margin: 42px 56px 0; position: relative; z-index: 2")}
  <section class="card fit"><div class="d"><div class="lbl"><em>01</em>What you will do</div><ul>${p.duties}</ul></div><i class="sep"></i><div class="n"><div class="lbl"><em>02</em>What you need</div><ul>${p.needs}</ul></div></section>
  <section class="apply"><div><div class="k">Ready to apply? WhatsApp</div><div class="num">${p.num}</div></div><div class="sub">${p.applySub}</div>${p.qr}</section>
  <footer class="foot"><b>Sato Pharma</b><span>www.satopharma.com &middot; Sheraton, Cairo, Egypt</span></footer>
</div>`);
}

function nightBlueprint(p: Parts): string {
  const cols = p.f.length;
  const keyCols = p.f[0]?.[0] === "Reports to" ? `1.6fr repeat(${cols - 1}, 1fr)` : `repeat(${cols}, 1fr)`;
  const lede = p.h.length ? `<p class="lede">${p.h.join(" ")}</p>` : "";
  return doc(`${p.c.title} - Night Blueprint`, p.a, `
  .page { color: #fff; background:
     radial-gradient(ellipse 760px 520px at 85% 12%, rgba(8,121,184,.34), rgba(8,121,184,0) 70%),
     repeating-linear-gradient(0deg, rgba(93,183,232,.07) 0 1px, transparent 1px 36px),
     repeating-linear-gradient(90deg, rgba(93,183,232,.07) 0 1px, transparent 1px 36px),
     linear-gradient(180deg, #13202e 0%, var(--ink) 60%, #0b1118 100%); }
  .page::before { content: ""; position: absolute; inset: 10px; border: 1px solid rgba(93,183,232,.55); z-index: 19; }
  .page::after { content: ""; position: absolute; inset: 15px; border: 1px solid rgba(93,183,232,.2); z-index: 19; }
  .tick.tl, .tick.tr { border-color: var(--blue-light); }
  .mast { height: 104px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 72px; }
  .mast img { display: block; height: 56px; margin-left: -3px; }
  .coord { text-align: right; font-size: 11.5px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; color: var(--blue-light); line-height: 1.7; }
  .coord span { color: rgba(255,255,255,.55); }
  .hero { position: relative; flex-shrink: 0; padding: 36px 72px 0; }
  .hero .copy { max-width: 760px; }
  .hire { display: flex; align-items: center; gap: 16px; font-size: 15px; font-weight: 700; letter-spacing: .36em; text-transform: uppercase; color: var(--blue-light); }
  .hire s { display: block; width: 10px; height: 10px; background: var(--blue-light); box-shadow: 0 0 18px 2px rgba(93,183,232,.7); }
  .hire i { display: block; width: 60px; border-top: 1px solid rgba(93,183,232,.6); }
  h1 { margin-top: 22px; font-size: 84px; line-height: .98; letter-spacing: -.045em; font-weight: 700; }
  h1 span { display: block; white-space: nowrap; }
  h1 span + span { color: var(--blue-light); text-shadow: 0 0 40px rgba(93,183,232,.45); }
  .lede { margin-top: 18px; font-size: 22px; color: rgba(255,255,255,.72); }
  ${blocksCss(28, 8, "rgba(93,183,232,.32)")}
  .hero .blocks { position: absolute; right: 72px; top: 40px; }
  .keys { flex-shrink: 0; margin: 32px 72px 0; display: grid; grid-template-columns: ${keyCols}; border: 1px solid rgba(93,183,232,.4); background: rgba(8,121,184,.10); }
  .key { padding: 15px 18px; }
  .key + .key { border-left: 1px solid rgba(93,183,232,.25); }
  .key .k { font-size: 10px; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: var(--blue-light); }
  .key .v { margin-top: 7px; font-size: ${cols > 4 ? 15.5 : 17.5}px; font-weight: 700; line-height: 1.25; }
  .cols { flex: 1; margin: 0 72px; display: grid; grid-template-columns: 1fr 1fr; column-gap: 44px; align-content: center; }
  .lbl { display: flex; align-items: center; gap: 12px; font-size: 11px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; color: var(--blue-light); padding-bottom: 12px; border-bottom: 1px solid rgba(93,183,232,.35); }
  .lbl em { font-style: normal; font-size: 22px; letter-spacing: -.02em; color: #fff; line-height: 1; }
  .cols ul { margin-top: 20px; display: flex; flex-direction: column; gap: calc(var(--k) * 21px); }
  .cols li { display: flex; align-items: baseline; gap: 12px; font-size: calc(var(--k) * 18px); line-height: 1.45; color: rgba(255,255,255,.8); }
  .cols li b { color: #fff; }
  .cols li s { flex: 0 0 7px; height: 7px; background: var(--blue-light); transform: translateY(-2px); }
  .n li s { background: transparent; box-shadow: inset 0 0 0 1.5px var(--blue-light); }
  .apply { flex-shrink: 0; margin: 0 72px 34px; display: grid; grid-template-columns: auto 1fr; column-gap: 34px; align-items: center; padding: 22px 30px; border: 1px solid var(--blue-light); background: linear-gradient(90deg, rgba(8,121,184,.38), rgba(8,121,184,.08)); box-shadow: 0 0 46px -14px rgba(93,183,232,.55); }
  .apply .num { font-size: 54px; font-weight: 700; letter-spacing: -.01em; color: #fff; white-space: nowrap; line-height: 1; }
  .apply > div:last-child { padding-left: 34px; border-left: 1px solid rgba(93,183,232,.45); }
  .apply .k { font-size: 11px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; color: var(--blue-light); }
  .apply .sub { margin-top: 7px; font-size: 14px; line-height: 1.5; color: rgba(255,255,255,.78); }
  .apply .sub b { color: #fff; }
  ${p.qr ? ".apply { grid-template-columns: auto auto 1fr; column-gap: 28px; padding: 16px 26px 16px 16px; } .apply .num { font-size: 46px; } .apply > div:last-child { padding-left: 28px; }" : ""}
  .foot { height: 70px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 72px; border-top: 1px solid rgba(93,183,232,.3); background: rgba(0,0,0,.35); }
  .foot b { font-size: 13px; letter-spacing: .3em; text-transform: uppercase; }
  .foot span { font-size: 13.5px; color: rgba(255,255,255,.7); }`, `
<div class="page">${TICKS}
  <header class="mast"><img src="${p.a.logoOnDark}" alt="Sato Pharma"><div class="coord">Careers<br><span>${escapeHtml(p.c.department)} &middot; Cairo</span></div></header>
  <section class="hero">${blocks([3, 6])}
    <div class="copy">
      <div class="hire"><s></s>We are hiring<i></i></div>
      <h1>${p.t.map((t) => `<span>${t}</span>`).join("")}</h1>
      ${lede}
    </div>
  </section>
  <section class="keys">${p.f.map(([k, v]) => `<div class="key"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("")}</section>
  ${p.areas("dark", "margin: 18px 72px 0")}
  <section class="cols fit"><div class="d"><div class="lbl"><em>01</em>What you will do</div><ul>${p.duties}</ul></div><div class="n"><div class="lbl"><em>02</em>What you need</div><ul>${p.needs}</ul></div></section>
  <section class="apply">${p.qr}<div class="num">${p.num}</div><div><div class="k">Ready to apply?</div><div class="sub">${p.applySub}</div></div></section>
  <footer class="foot"><b>Sato Pharma</b><span>www.satopharma.com &middot; Sheraton, Cairo, Egypt</span></footer>
</div>`);
}

/**
 * Brand Brief — the post for marketers (owner, 2026-10-16: "product managers are marketers … detail
 * oriented, create a perfect job post tailored for them"). The page is an artboard on a pasteboard, the
 * way a brand manager sees a visual aid at proof stage: rulers measured from the artboard's own origin,
 * crop marks, the artboard's name above it, a press colour bar, a slug line and a registration mark. On
 * the artboard the headline reads as the KEY MESSAGE, the duties as a numbered plan, the requirements as
 * a checklist, and the WhatsApp number as the CALL TO ACTION button. Every word still comes from the title
 * row; the furniture is the only thing this design adds.
 */
function brandBrief(p: Parts): string {
  const title = escapeHtml(p.c.title);
  const h1 = p.t.length > 1 ? `<span>${p.t[0]}</span><span class="l2"><mark>${p.t[1]}</mark></span>` : `<span class="l2"><mark>${p.t[0] ?? ""}</mark></span>`;
  const message = p.h.length
    ? `<div class="km"><i></i><div><div class="k">Key message</div><p>${p.h.map((line, i) => `<span${i ? ' class="l2"' : ""}>${line}</span>`).join("")}</p></div></div>`
    : "";
  const plan = p.c.duties
    .map((line, i) => `<li><em>${String(i + 1).padStart(2, "0")}</em><p data-f="d${i}">${lineHtml(line)}</p></li>`)
    .join("");
  const top = Array.from({ length: 11 }, (_, i) => `<b style="left: ${21 + i * 100}px">${i * 100}</b>`).join("");
  const left = Array.from({ length: 13 }, (_, i) => `<b style="top: ${21 + i * 100}px">${i * 100}</b>`).join("");
  const swatches = ["#0879b8", "#5db7e8", "#14273e", "#111820", "rgba(17,24,32,.6)", "rgba(17,24,32,.3)", "rgba(17,24,32,.1)", "#fff"]
    .map((colour) => `<u style="background: ${colour}"></u>`)
    .join("");
  return doc(`${p.c.title} - Brand Brief`, p.a, `
  .page { background: #e4e9ed; padding: 36px; }
  .ruler { position: absolute; z-index: 3; background-color: #f7f9fa; }
  .ruler b { position: absolute; font-size: 8px; font-weight: 700; color: #7b868e; letter-spacing: .02em; line-height: 1; }
  .ruler.x { top: 0; left: 18px; right: 0; height: 18px; border-bottom: 1px solid #c3ccd3;
             background-image: linear-gradient(90deg, #8f9aa2 1px, transparent 1px), linear-gradient(90deg, #8f9aa2 1px, transparent 1px), linear-gradient(90deg, #b3bcc3 1px, transparent 1px);
             background-size: 100px 18px, 50px 8px, 10px 4px; background-position: 18px 100%, 18px 100%, 18px 100%; background-repeat: repeat-x; }
  .ruler.x b { top: 2px; }
  .ruler.y { top: 18px; left: 0; bottom: 0; width: 18px; border-right: 1px solid #c3ccd3;
             background-image: linear-gradient(180deg, #8f9aa2 1px, transparent 1px), linear-gradient(180deg, #8f9aa2 1px, transparent 1px), linear-gradient(180deg, #b3bcc3 1px, transparent 1px);
             background-size: 18px 100px, 8px 50px, 4px 10px; background-position: 100% 18px, 100% 18px, 100% 18px; background-repeat: repeat-y; }
  .ruler.y b { left: 2px; writing-mode: vertical-rl; transform: rotate(180deg); }
  .ruler.o { top: 0; left: 0; width: 18px; height: 18px; border-right: 1px solid #c3ccd3; border-bottom: 1px solid #c3ccd3; }
  .ruler.o::after { content: ""; position: absolute; left: 5px; top: 5px; width: 7px; height: 7px; box-shadow: inset 0 0 0 1px #8f9aa2; }
  .crop { position: absolute; z-index: 3; background: var(--ink); }
  .crop.h { width: 12px; height: 1px; } .crop.v { width: 1px; height: 12px; }
  .abname { position: absolute; z-index: 3; top: 22px; left: 44px; font-size: 9.5px; font-weight: 700; letter-spacing: .06em; color: #5b6770; }
  .cbar { position: absolute; z-index: 3; right: 11px; top: 150px; display: flex; flex-direction: column; gap: 4px; }
  .cbar u { display: block; width: 14px; height: 14px; box-shadow: inset 0 0 0 1px rgba(17,24,32,.18); }
  .slug { position: absolute; z-index: 3; bottom: 0; height: 36px; display: flex; align-items: center; font-size: 9px; font-weight: 700; letter-spacing: .24em; text-transform: uppercase; color: #6c7880; }
  .slug.l { left: 56px; } .slug.r { right: 56px; }
  .reg { position: absolute; z-index: 3; left: 527px; bottom: 5px; width: 26px; height: 26px; }
  .reg::before { content: ""; position: absolute; left: 6px; top: 6px; width: 14px; height: 14px; box-shadow: inset 0 0 0 1px var(--ink); }
  .reg::after { content: ""; position: absolute; inset: 0; background: linear-gradient(var(--ink), var(--ink)) 50% 0 / 1px 100% no-repeat, linear-gradient(var(--ink), var(--ink)) 0 50% / 100% 1px no-repeat; }
  .board { position: relative; flex: 1; min-height: 0; background: #fff; display: flex; flex-direction: column; padding: 26px 52px 0; box-shadow: 6px 6px 0 rgba(17,24,32,.13); }
  /* The margin guides sit 20px OUTSIDE the content, never on its edge — a line touching a word reads as
     a clipped column, which is exactly what a proof is meant to rule out. */
  .board::before { content: ""; position: absolute; top: 0; bottom: 0; left: 32px; right: 32px; border-left: 1px solid rgba(93,183,232,.3); border-right: 1px solid rgba(93,183,232,.3); pointer-events: none; }
  .board > * { position: relative; }
  .mast { flex-shrink: 0; height: 62px; display: flex; align-items: center; justify-content: space-between; }
  .mast img { height: 44px; }
  .mast .brief { text-align: right; }
  .mast .brief .k { display: inline-flex; align-items: center; gap: 9px; font-size: 11.5px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; color: var(--blue); }
  .mast .brief .k s { display: block; width: 8px; height: 8px; background: var(--blue); }
  .mast .brief .v { margin-top: 5px; font-size: 14px; font-weight: 700; color: var(--ink); letter-spacing: .03em; }
  .rule { flex-shrink: 0; margin-top: 14px; height: 2px; background: var(--ink); }
  .rule::before { content: ""; position: absolute; left: 0; top: -2px; width: 96px; height: 6px; background: var(--blue); }
  .hero { flex-shrink: 0; margin-top: 30px; display: grid; grid-template-columns: minmax(0, 1fr) 270px; column-gap: 44px; }
  .tagrow { display: flex; align-items: center; gap: 14px; }
  .tag { display: inline-flex; align-items: center; gap: 10px; background: var(--blue); color: #fff; padding: 8px 13px 8px 14px; font-size: 12.5px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; }
  .tag s { display: block; width: 7px; height: 7px; background: #fff; }
  .tagrow i { display: block; flex: 0 0 40px; border-top: 1px solid var(--blue); }
  .tagrow .dept { font-size: 12px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; color: var(--blue); }
  h1 { margin-top: 20px; font-size: 92px; line-height: 1; letter-spacing: -.045em; font-weight: 700; color: var(--ink); }
  h1 span { display: block; white-space: nowrap; }
  h1 mark { color: var(--blue); background: linear-gradient(180deg, transparent 62%, rgba(93,183,232,.32) 62%, rgba(93,183,232,.32) 90%, transparent 90%); padding-right: 8px; }
  .km { margin-top: 26px; display: grid; grid-template-columns: 4px minmax(0, 1fr); column-gap: 18px; }
  .km > i { background: var(--blue); }
  .km .k { font-size: 11px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; color: var(--blue); }
  .km p { margin-top: 8px; font-size: 31px; line-height: 1.16; font-weight: 700; letter-spacing: -.02em; color: var(--ink); }
  .km p span { display: block; } .km p .l2 { color: var(--blue); }
  .hero > div:first-child { align-self: center; }
  .spec { align-self: stretch; display: flex; flex-direction: column; border-top: 3px solid var(--ink); border-bottom: 1px solid var(--line); }
  .spec .sh { display: flex; align-items: center; justify-content: space-between; padding: 12px 0 10px; font-size: 11px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; color: var(--ink); }
  .spec .sh s { display: block; width: 8px; height: 8px; box-shadow: inset 0 0 0 1.5px var(--blue); }
  .spec .row { flex: 1; display: flex; flex-direction: column; justify-content: center; padding: 9px 0 10px; border-top: 1px solid var(--line); }
  .spec .row .k { font-size: 9.5px; font-weight: 700; letter-spacing: .28em; text-transform: uppercase; color: #7b868e; }
  .spec .row .v { margin-top: 5px; font-size: 17px; font-weight: 700; color: var(--ink); line-height: 1.25; }
  .spec .sh + .row .v { color: var(--blue); }
  .body { flex: 1; margin-top: 30px; display: grid; grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1fr); column-gap: 34px; align-content: center; }
  .body > i { background: var(--line); }
  .sec { display: flex; align-items: baseline; gap: 12px; padding-bottom: 12px; border-bottom: 2px solid var(--ink); }
  .sec em { font-style: normal; font-size: 24px; font-weight: 700; letter-spacing: -.02em; color: var(--blue); line-height: 1; }
  .sec b { font-size: 12px; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: var(--ink); }
  .sec span { margin-left: auto; font-size: 10px; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: #7b868e; }
  ol.plan { margin-top: calc(var(--k) * 20px); display: flex; flex-direction: column; gap: calc(var(--k) * 16px); }
  ol.plan li { position: relative; display: grid; grid-template-columns: 30px minmax(0, 1fr); column-gap: 16px; align-items: start; }
  ol.plan li:not(:last-child)::after { content: ""; position: absolute; left: 14px; top: 30px; width: 2px; bottom: calc(var(--k) * -16px); background: #b9d8e9; }
  ol.plan li em { position: relative; z-index: 1; width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; font-style: normal; font-size: 12px; font-weight: 700; color: var(--blue); background: #fff; box-shadow: inset 0 0 0 1.5px var(--blue); }
  ol.plan li:first-child em { background: var(--blue); color: #fff; }
  ol.plan li p { padding-top: 3px; font-size: calc(var(--k) * 17px); line-height: 1.42; }
  ol.plan li b, ul.check li b { color: var(--ink); }
  ul.check { margin-top: calc(var(--k) * 20px); display: flex; flex-direction: column; gap: calc(var(--k) * 15px); }
  ul.check li { display: grid; grid-template-columns: 18px minmax(0, 1fr); column-gap: 14px; align-items: start; font-size: calc(var(--k) * 17px); line-height: 1.42; }
  ul.check li s { position: relative; width: 18px; height: 18px; margin-top: 3px; box-shadow: inset 0 0 0 1.5px var(--blue); }
  ul.check li s::after { content: ""; position: absolute; left: 6px; top: 2px; width: 4px; height: 9px; border-right: 2px solid var(--blue); border-bottom: 2px solid var(--blue); transform: rotate(45deg); }
  .cta { flex-shrink: 0; margin-top: 26px; padding-top: 16px; border-top: 1px solid var(--line); display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 40px; align-items: center; }
  .cta .ann { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; margin-bottom: 14px; font-size: 11px; font-weight: 700; letter-spacing: .32em; text-transform: uppercase; color: var(--blue); }
  .cta .ann i { display: block; width: 40px; border-top: 1px solid var(--blue); }
  .btn { display: grid; grid-template-columns: auto 34px; column-gap: 26px; align-items: center; background: var(--blue); color: #fff; padding: 15px 28px 17px; box-shadow: 7px 7px 0 var(--ink); }
  .btn .arr { position: relative; display: block; height: 2px; background: #fff; }
  .btn .arr::after { content: ""; position: absolute; right: 0; top: -6px; width: 12px; height: 12px; border-top: 2px solid #fff; border-right: 2px solid #fff; transform: rotate(45deg); transform-origin: 100% 0; }
  .btn .k { font-size: 11px; font-weight: 700; letter-spacing: .34em; text-transform: uppercase; color: rgba(255,255,255,.82); }
  .btn .num { margin-top: 7px; font-size: 46px; font-weight: 700; letter-spacing: -.01em; line-height: 1; white-space: nowrap; }
  .cta .h { font-size: 26px; font-weight: 700; letter-spacing: -.01em; color: var(--ink); }
  .cta .sub { margin-top: 8px; font-size: 15px; line-height: 1.5; color: var(--soft); }
  .cta .sub b { color: var(--ink); }
  ${p.qr ? `.cta { grid-template-columns: auto minmax(0, 1fr) auto; column-gap: 30px; } .cta .ann { grid-column: 1 / 3; margin-bottom: 0; }
  .btn .num { font-size: 40px; } .cta .h { font-size: 22px; } .cta .sub { font-size: 14px; }
  .cta .qr { grid-column: 3; grid-row: 1 / 3; margin: -6px -13px -6px 0; }` : ""}
  .bf { flex-shrink: 0; margin-top: 26px; height: 56px; border-top: 2px solid var(--ink); display: flex; align-items: center; justify-content: space-between; }
  .bf b { display: flex; align-items: center; gap: 12px; font-size: 12.5px; letter-spacing: .3em; text-transform: uppercase; color: var(--ink); }
  .bf b s { display: block; width: 8px; height: 8px; background: var(--blue); }
  .bf span { font-size: 13px; color: var(--soft); }`, `
<div class="page">
  <div class="ruler o"></div><div class="ruler x" aria-hidden="true">${top}</div><div class="ruler y" aria-hidden="true">${left}</div>
  <div class="crop h" style="left: 20px; top: 36px"></div><div class="crop v" style="left: 36px; top: 20px"></div>
  <div class="crop h" style="left: 1048px; top: 36px"></div><div class="crop v" style="left: 1043px; top: 20px"></div>
  <div class="crop h" style="left: 20px; top: 1313px"></div><div class="crop v" style="left: 36px; top: 1318px"></div>
  <div class="crop h" style="left: 1048px; top: 1313px"></div><div class="crop v" style="left: 1043px; top: 1318px"></div>
  <div class="abname">01 &mdash; ${title}</div>
  <div class="cbar" aria-hidden="true">${swatches}</div>
  <div class="slug l">Sato Pharma &middot; Job brief &middot; ${title}</div><div class="reg" aria-hidden="true"></div><div class="slug r">${JOB_POST_WIDTH} &times; ${JOB_POST_HEIGHT} px &middot; 4:5 &middot; RGB</div>
  <main class="board">
    <header class="mast"><img src="${p.a.logo}" alt="Sato Pharma"><div class="brief"><div class="k"><s></s>Job brief</div><div class="v">Careers &middot; Cairo, Egypt</div></div></header>
    <div class="rule"></div>
    <section class="hero">
      <div>
        <div class="tagrow"><span class="tag"><s></s>We are hiring</span><i></i><span class="dept">${escapeHtml(p.c.department)}</span></div>
        <h1>${h1}</h1>
        ${message}
      </div>
      <div class="spec"><div class="sh">The brief<s></s></div>${p.f.map(([k, v]) => `<div class="row"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("")}</div>
    </section>
    ${p.areas("", "margin-top: 24px")}
    <section class="body fit">
      <div><div class="sec"><em>01</em><b>What you will do</b><span>The plan</span></div><ol class="plan">${plan}</ol></div>
      <i></i>
      <div><div class="sec"><em>02</em><b>What you need</b><span>The profile</span></div><ul class="check">${p.needs}</ul></div>
    </section>
    <section class="cta"><div class="ann">Call to action<i></i></div>
      <div class="btn"><div><div class="k">WhatsApp</div><div class="num">${p.num}</div></div><i class="arr" aria-hidden="true"></i></div>
      <div><div class="h">Ready to apply?</div><div class="sub">${p.applySub}</div></div>${p.qr}
    </section>
    <footer class="bf"><b><s></s>Sato Pharma</b><span>www.satopharma.com &middot; Head Office: Sheraton, Cairo, Egypt</span></footer>
  </main>
</div>`);
}

const BUILDERS: Record<JobPostTemplateKey, (p: Parts) => string> = {
  executive,
  split,
  editorial,
  "bold-blue": boldBlue,
  "night-blueprint": nightBlueprint,
  "brand-brief": brandBrief,
  "anti-infective": antiInfective,
  cns,
  "hr-premium": hrPremium,
  calligraphy,
};

/* ───────────── typing on the picture ───────────── */

/** The most typed-over passages one post carries, and the longest either side of one may be. */
export const JOB_POST_MAX_EDITS = 120;
export const JOB_POST_MAX_EDIT_LENGTH = 400;

/** Whitespace collapsed and trimmed — the one way a passage is compared, in the page and on the server. */
function normText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

const NAMED_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', mdash: "—", middot: "·", times: "×", nbsp: " " };

/** The few entities the templates write, back to the characters the browser reads from them. */
function decodeEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? m);
}

/**
 * Print the words a person typed over the picture. Each key is a passage exactly as the template wrote
 * it; its text, wherever it appears in the BODY as a whole passage, is replaced. Style and script text
 * is never touched, nor is a duty or requirement (those write back to the draft's own lists), and the
 * whitespace around a passage is kept so the layout does not move. Pure, so the browser's preview and
 * the server's download run the same function over the same HTML.
 */
export function applyTextEdits(html: string, edits: Record<string, string> | undefined): string {
  if (!edits) return html;
  const entries = Object.entries(edits).filter(([key]) => normText(key));
  if (!entries.length) return html;
  const map = new Map(entries.map(([key, value]) => [normText(key), value] as const));
  const bodyAt = html.indexOf("<body>");
  if (bodyAt < 0) return html;
  const scriptAt = html.lastIndexOf("<script>");
  const end = scriptAt > bodyAt ? scriptAt : html.length;
  const pieces = html.slice(bodyAt, end).split(/(<[^>]*>)/);
  let raw = false;
  let listItem = false;
  for (let i = 0; i < pieces.length; i += 1) {
    const piece = pieces[i]!;
    if (i % 2 === 1) {
      const tag = /^<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)/.exec(piece);
      if (!tag) continue;
      const closing = tag[1] === "/";
      const name = tag[2]!.toLowerCase();
      if (name === "style" || name === "script") raw = !closing;
      if (name === "p" && closing) listItem = false;
      else if (name === "p" && /\sdata-f=/.test(piece)) listItem = true;
      continue;
    }
    if (raw || listItem) continue;
    const spaced = /^(\s*)([\s\S]*?)(\s*)$/.exec(piece)!;
    const key = normText(decodeEntities(spaced[2]!));
    if (!key) continue;
    const typed = map.get(key);
    if (typed !== undefined) pieces[i] = spaced[1] + escapeHtml(typed) + spaced[3];
  }
  return html.slice(0, bodyAt) + pieces.join("") + html.slice(end);
}

/**
 * Inside the editable preview only — never the download. Every text-bearing element becomes
 * contenteditable, the way the HR paper makes its page the editing surface; Enter, rich paste and
 * formatting keys are refused so a post stays one flat line per element. Two things go to the parent
 * page after a pause in typing: every passage whose text changed (keyed by the text the template wrote),
 * and the bold-then-rest reading of each duty or requirement (data-f), which the page writes back into
 * its lists. The layout pass runs again first, so the "Text 85%" and "Too long" verdicts stay true.
 */
const EDIT_CSS = `
  *::before, *::after, svg, .deco, .tick, .ghost, .monogram, .wm, .rail, .blocks, .blocks u { pointer-events: none !important; }
  [contenteditable] { outline: none; cursor: text; caret-color: #f97316; }
  [contenteditable]:hover { outline: 2px dashed rgba(249,115,22,.9); outline-offset: 3px; }
  [contenteditable]:focus { outline: 2px solid #f97316; outline-offset: 3px; }
  ::selection { background: rgba(249,115,22,.35); }`;

// The script is a plain string with no template placeholders, so it is written once, here, as the
// browser will read it.
const EDIT_SCRIPT = String.raw`<script>
(() => {
  const SKIP = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, text: 1, textPath: 1 };
  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const nodes = () => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (!SKIP[n.parentNode.nodeName]) out.push(n); } return out; };
  const keyed = [];
  const inList = (n) => !!(n.parentNode && n.parentNode.closest && n.parentNode.closest("[data-f]"));
  nodes().forEach((n) => { if (norm(n.data)) { n.__o = n.data; n.__f = inList(n); keyed.push(n); n.parentNode.setAttribute("contenteditable", "true"); } });
  document.body.spellcheck = false;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter") e.preventDefault();
    if ((e.ctrlKey || e.metaKey) && /^[biu]$/i.test(e.key)) e.preventDefault();
  });
  document.addEventListener("beforeinput", (e) => {
    if (/^(insertParagraph|insertLineBreak|insertFromDrop|formatBold|formatItalic|formatUnderline)$/.test(e.inputType)) e.preventDefault();
  });
  document.addEventListener("paste", (e) => {
    e.preventDefault();
    const text = (e.clipboardData && e.clipboardData.getData("text/plain")) || "";
    document.execCommand("insertText", false, text.replace(/\s+/g, " "));
  });
  document.addEventListener("drop", (e) => e.preventDefault());
  const collect = () => {
    nodes().forEach((n) => {
      if (n.__o !== undefined || !n.data) return;
      const before = n.previousSibling && n.previousSibling.__o !== undefined ? n.previousSibling : null;
      const after = n.nextSibling && n.nextSibling.__o !== undefined ? n.nextSibling : null;
      if (before) { before.data += n.data; n.remove(); } else if (after) { after.data = n.data + after.data; n.remove(); }
    });
    const edits = {};
    let unmapped = false;
    nodes().forEach((n) => { if (n.__o === undefined && norm(n.data) && !inList(n)) unmapped = true; });
    keyed.forEach((n) => {
      if (n.__f) return;
      const now = document.body.contains(n) ? n.data : "";
      if (now !== n.__o) { const k = norm(n.__o); if (k) edits[k] = norm(now); }
    });
    const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const bound = {};
    document.querySelectorAll("[data-f]").forEach((p) => {
      const b = p.querySelector("b");
      const all = p.textContent || "";
      let lead = b ? b.textContent || "" : "";
      let rest = b ? all.slice(lead.length) : "";
      if (!b || !norm(rest)) {
        // The whole line was typed over and the bold went with it: read it the way every approved line
        // is written, a short opening that ends in a colon, then the rest.
        const m = /^([^:]{1,40}:)\s*([\s\S]*)$/.exec(all);
        lead = m ? m[1] : all;
        rest = m ? m[2] : "";
      }
      lead = norm(lead);
      rest = norm(rest);
      bound[p.getAttribute("data-f")] = { lead: lead, rest: rest };
      if (!b || norm(b.textContent || "") !== lead) {
        // Typing broke the bold-then-rest shape; draw it again so the picture shows what will print.
        const sel = window.getSelection();
        const here = sel && sel.anchorNode && p.contains(sel.anchorNode);
        p.innerHTML = "<b>" + esc(lead) + "</b>" + (rest ? (/^[,.;:)]/.test(rest) ? "" : " ") + esc(rest) : "");
        if (here && sel) { const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); }
      }
    });
    return { edits: edits, bound: bound, unmapped: unmapped };
  };
  let timer = 0;
  document.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try { await window.__jobPostRefit(); } catch (e) {}
      try { window.parent.postMessage({ jobPostEdit: collect() }, "*"); } catch (e) {}
    }, 250);
  });
})();
</script>`;

export type JobPostRenderOptions = {
  /** The live preview only: the page is typed on. Never set for a download. */
  editable?: boolean;
};

/** One complete, self-contained HTML document for one picture. */
export function renderJobPostHtml(content: JobPostContent, template: JobPostTemplateKey, assets: JobPostAssets, options: JobPostRenderOptions = {}): string {
  const html = applyTextEdits(BUILDERS[template](parts(content, assets)), content.edits);
  if (!options.editable) return html;
  const styled = html.replace("</style></head>", `${EDIT_CSS}</style></head>`);
  const at = styled.lastIndexOf("</body>");
  return styled.slice(0, at) + EDIT_SCRIPT + styled.slice(at);
}
