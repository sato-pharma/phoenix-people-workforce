"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import {
  AR_EDUCATION,
  AR_GENDER,
  JOINING_COPY,
  JOINING_LANG_STORAGE_KEY,
  translateMessage,
  type JoiningCopy,
  type JoiningLang,
} from "@/components/offers/joining-form-copy";
import {
  JOINING_FORM_DOCUMENTS,
  JOINING_FORM_EDUCATION_OPTIONS,
  JOINING_FORM_FACE_PHOTO_FIELD,
  JOINING_FORM_GENDER_OPTIONS,
  JOINING_FORM_GOVERNORATES,
  JOINING_FORM_OTHER_AREA,
  JOINING_FORM_PHOTO_FIELDS,
  JOINING_FORM_PHOTO_TYPES,
  JOINING_FORM_PHOTO_UNREADABLE,
  JOINING_POSTPONE_CHOICES,
  JOINING_WORK_RECORD_FIELD,
  documentsHoldingHire,
  missingRequiredDocuments,
  readEgyptianNationalId,
  validateJoiningDocument,
  validateJoiningFacePhoto,
  validateJoiningForm,
  validateJoiningIdPhotos,
  validateJoiningPostponement,
  validateWorkRecordDate,
  type JoiningDocumentField,
  type JoiningFormAnswers,
  type JoiningFormField,
  type JoiningFormUploadField,
  type WorkRecordDateWindow,
} from "@/lib/offers/joining-form";
import type { JoiningFormView } from "@/lib/offers/joining-form-service";

/**
 * The candidate's joining form — 100% Sato Pharma (owner, 2026-10-08), never Phoenix.
 *
 * Built in satopharma.com's own language, from the `sato-pharma-identity` skill: a navy hero with a
 * header bar and the Arabic calligraphy as its watermark, an eyebrow led by a light-blue rule, a 48px
 * headline, a framed card with white corner ticks beside a vertical tick rule, the 14px tick rule and
 * the 3px brand-blue seam closing the band, and the site's numbered footer with its "Success is
 * Acquired by Talented Operators" line. Every piece of data the candidate reads sits in a zebra
 * table. Micro labels (10.5px bold uppercase, 0.2em tracking), 1px hairlines, one brand blue, and
 * every corner 90°. No soft shadows, no gradient washes, no circles. Exempt from the Phoenix form kit
 * for the same reason `offers/` is — this page is the company's.
 *
 * ENGLISH AND ARABIC (owner, 2026-10-08). A switch in the header bar turns the whole page — every
 * label, hint, message and the layout direction — into Arabic, right to left, set in Cairo, and the
 * choice is remembered on that phone. Every direction in the layout is logical (start/end), so one
 * set of classes serves both. The words live in ./joining-form-copy.ts; the values never change.
 *
 * THE NATIONAL ID PHOTOS (owner, 2026-10-08). Front and back are both required; each is shrunk in the
 * browser before it is sent, and Submit files them on Hiring Documents for the new record.
 *
 * THE PHOTO (owner, 2026-10-08) — optional, labelled just "Photo". Shrunk the same way; Submit makes it
 * the new record's profile photo and files it beside "(6) personal photos" without ticking that slot.
 *
 * THE HIRING DOCUMENTS, THE POSTPONEMENT AND THE INSURANCE ANSWER (owner, 2026-12-09). The gender is
 * read from the national ID, never asked. Each hiring document uploads the moment it is chosen; the
 * qualification certificate, birth certificate and work record are required from everyone and the
 * military certificate from men, the rest only if he has them. With a required one missing he chooses
 * how long to postpone his hire (2 days, 5 days, a week, or a number he types), Submit accepts the offer
 * without making the record, and the page becomes the documents page until the last one arrives. Last,
 * he answers whether he wants the GlobeMed medical insurance.
 *
 * Mobile first: the candidate opens it from a phone's mail app. One column at 375px, the step rail
 * only from 1024px, nothing that scrolls sideways, and nothing cut with an ellipsis.
 */

type OpenView = Extract<JoiningFormView, { kind: "open" }>;
type DocumentsView = Extract<JoiningFormView, { kind: "documents" }>;
type WorkRecordView = Extract<JoiningFormView, { kind: "work_record" }>;
type Done = { hrId: string; satoEmail: string | null; satoEmailReason: string | null; workRecordDue: string | null };
type FieldKey = JoiningFormField | JoiningFormUploadField;
type Photo = { file: File; url: string };

const LATIN_FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const ARABIC_FONT = 'Cairo, "Segoe UI", Tahoma, sans-serif';
const micro = "jf-micro text-[10.5px] font-bold uppercase tracking-[0.2em]";

// A square caret for the selects — the platform's own arrow is rounded on iOS and differs per browser.
const CARET =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M0 0h10L5 6z' fill='%23111820'/%3E%3C/svg%3E\")";

/**
 * The page's motion and engraving, scoped by the `jf-` prefix: the ink grid, the website's tick
 * rules, the Arabic watermark's white ink, outline numerals, a rise and a mask reveal on entry, the
 * check drawing in its seal, the footer's marquee, and the bar that runs while Submit is working.
 * In Arabic the micro label drops its letter-spacing and capitals — tracking pulls joined letters
 * apart — and the drawn rules grow from the right. Reduced motion and print get no motion.
 */
const SATO_CSS = `
.jf-ink-grid{background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);background-size:56px 56px}
.jf-tick-x{background-image:linear-gradient(to right,currentColor 1px,transparent 1px),linear-gradient(to right,currentColor 1px,transparent 1px);background-size:8px 6px,40px 14px;background-repeat:repeat-x;background-position:left bottom,left bottom}
.jf-tick-y{background-image:linear-gradient(to bottom,currentColor 1px,transparent 1px),linear-gradient(to bottom,currentColor 1px,transparent 1px);background-size:6px 8px,14px 40px;background-repeat:repeat-y}
.jf-arabic{filter:brightness(0) invert(1);opacity:.13}
.jf-outline-marquee{color:transparent;-webkit-text-stroke:1px rgba(255,255,255,.22)}
.jf-ghost{color:transparent;-webkit-text-stroke:1px #d3dce1;font-weight:700;line-height:.8;letter-spacing:-.04em;font-variant-numeric:tabular-nums;transition:-webkit-text-stroke-color .5s}
.jf-section:focus-within .jf-ghost{-webkit-text-stroke-color:#0879b8}
[dir=rtl] .jf-micro{letter-spacing:0!important;text-transform:none!important;font-size:12px!important}
@keyframes jf-rise{from{opacity:0;transform:translateY(14px)}}
.jf-rise{animation:jf-rise .9s cubic-bezier(.16,1,.3,1) var(--jf-delay,0ms) backwards}
@keyframes jf-mask{from{clip-path:inset(0 0 100% 0);transform:translateY(.35em)}to{clip-path:inset(0 0 -10% 0);transform:none}}
.jf-mask{animation:jf-mask 1.1s cubic-bezier(.16,1,.3,1) var(--jf-delay,0ms) backwards}
@keyframes jf-draw-x{from{transform:scaleX(0)}}
.jf-draw{transform-origin:left;animation:jf-draw-x 1.1s cubic-bezier(.16,1,.3,1) .35s backwards}
[dir=rtl] .jf-draw{transform-origin:right}
@keyframes jf-check{to{stroke-dashoffset:0}}
.jf-check path{stroke-dasharray:44;stroke-dashoffset:44;animation:jf-check .8s cubic-bezier(.65,0,.35,1) .45s forwards}
@keyframes jf-run{from{transform:translateX(-100%)}to{transform:translateX(340%)}}
.jf-run{animation:jf-run 1.1s cubic-bezier(.65,0,.35,1) infinite}
@keyframes jf-marquee{to{transform:translateX(-50%)}}
.jf-marquee{width:max-content;animation:jf-marquee 70s linear infinite}
.jf-fill{transition:width .6s cubic-bezier(.16,1,.3,1)}
@media (prefers-reduced-motion:reduce){.jf-rise,.jf-mask,.jf-draw,.jf-run,.jf-marquee{animation:none!important}.jf-check path{animation:none!important;stroke-dashoffset:0}.jf-fill{transition:none}}
@media print{.jf-rise,.jf-mask,.jf-draw,.jf-run,.jf-marquee{animation:none!important}.jf-check path{animation:none!important;stroke-dashoffset:0}.jf-no-print{display:none!important}}
`;

// Cairo, the identity's Arabic face — declared only once a reader switches to Arabic, and served from the
// app's own /fonts (integration audit ISS-043, 13 Nov 2026): this page collects a new hire's personal data,
// so their browser asks no third party for a typeface. Never point it back at a font service. One variable
// file per script holds every weight; the ranges are the ones Google Fonts publishes for these files, so a
// browser fetches a file only when the page shows a character in it. Licence: public/fonts/cairo-OFL.txt.
const CAIRO_CSS = `
@font-face{font-family:"Cairo";font-style:normal;font-weight:400 700;font-display:swap;src:url("/fonts/cairo-arabic.woff2") format("woff2");unicode-range: U+0600-06FF, U+0750-077F, U+0870-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC, U+102E0-102FB, U+10E60-10E7E, U+10EC2-10EC7, U+10EC9-10EEE, U+10EF0-10EFF, U+1EE00-1EE03, U+1EE05-1EE1F, U+1EE21-1EE22, U+1EE24, U+1EE27, U+1EE29-1EE32, U+1EE34-1EE37, U+1EE39, U+1EE3B, U+1EE42, U+1EE47, U+1EE49, U+1EE4B, U+1EE4D-1EE4F, U+1EE51-1EE52, U+1EE54, U+1EE57, U+1EE59, U+1EE5B, U+1EE5D, U+1EE5F, U+1EE61-1EE62, U+1EE64, U+1EE67-1EE6A, U+1EE6C-1EE72, U+1EE74-1EE77, U+1EE79-1EE7C, U+1EE7E, U+1EE80-1EE89, U+1EE8B-1EE9B, U+1EEA1-1EEA3, U+1EEA5-1EEA9, U+1EEAB-1EEBB, U+1EEF0-1EEF1}
@font-face{font-family:"Cairo";font-style:normal;font-weight:400 700;font-display:swap;src:url("/fonts/cairo-latin-ext.woff2") format("woff2");unicode-range: U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF}
@font-face{font-family:"Cairo";font-style:normal;font-weight:400 700;font-display:swap;src:url("/fonts/cairo-latin.woff2") format("woff2");unicode-range: U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD}
`;

// ── The language: remembered on the phone, read without a hydration mismatch ─────────────────────
// The server always renders English; the browser then reads the stored choice (or an Arabic phone's
// own language) through useSyncExternalStore. A choice made while storage is blocked still holds for
// the visit, from memory.

const langListeners = new Set<() => void>();
let chosenLang: JoiningLang | null = null;

function readLang(): JoiningLang {
  if (chosenLang) return chosenLang;
  try {
    const stored = window.localStorage.getItem(JOINING_LANG_STORAGE_KEY);
    if (stored === "ar" || stored === "en") return stored;
  } catch {
    // Storage blocked — fall through to the phone's language.
  }
  return /^ar\b/i.test(window.navigator.language || "") ? "ar" : "en";
}

function subscribeLang(listener: () => void) {
  langListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    langListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function chooseLang(next: JoiningLang) {
  chosenLang = next;
  try {
    window.localStorage.setItem(JOINING_LANG_STORAGE_KEY, next);
  } catch {
    // Remembered for this visit only.
  }
  langListeners.forEach((listener) => listener());
}

type CopyContextValue = { lang: JoiningLang; t: JoiningCopy };
const CopyContext = createContext<CopyContextValue>({ lang: "en", t: JOINING_COPY.en });

function useCopy(): CopyContextValue {
  return useContext(CopyContext);
}

/** The page's root: direction, language, face and ground, and the words every child reads. */
function SatoShell({ children }: { children: React.ReactNode }) {
  const lang = useSyncExternalStore(subscribeLang, readLang, () => "en" as const);
  const value = useMemo(() => ({ lang, t: JOINING_COPY[lang] }), [lang]);
  return (
    <CopyContext.Provider value={value}>
      <div
        className="flex min-h-screen flex-col bg-[#f2f5f7] text-[#45515a]"
        dir={lang === "ar" ? "rtl" : "ltr"}
        lang={lang}
        style={{ fontFamily: lang === "ar" ? ARABIC_FONT : LATIN_FONT }}
      >
        <style href="sato-joining-form" precedence="default">
          {SATO_CSS}
        </style>
        {lang === "ar" ? (
          <style href="sato-joining-form-cairo" precedence="default">
            {CAIRO_CSS}
          </style>
        ) : null}
        {children}
      </div>
    </CopyContext.Provider>
  );
}

function delay(ms: number): React.CSSProperties {
  return { "--jf-delay": `${ms}ms` } as React.CSSProperties;
}

function money(value: number, lang: JoiningLang): string {
  const amount = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(value);
  return lang === "ar" ? `${amount} ج.م` : `EGP ${amount}`;
}

function letterDate(iso: string, lang: JoiningLang, month: "long" | "short" = "long"): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || JOINING_COPY[lang].pending;
  const date = new Date(`${iso}T00:00:00Z`);
  // Latin digits in Arabic too, so a date reads the same as the ID, the mobile and the pay beside it.
  const locale = lang === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
  return date.toLocaleDateString(locale, { day: "2-digit", month, timeZone: "UTC", year: "numeric" });
}

function genderLabel(value: string, lang: JoiningLang): string {
  if (lang === "ar") return AR_GENDER[value] ?? value;
  return JOINING_FORM_GENDER_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

/** Corner ticks on a frame, as the website draws them. The frame needs `relative`. */
function FrameTicks({ inset = false, tone = "ink" }: { inset?: boolean; tone?: "brand" | "ink" | "white" }) {
  const colour = tone === "white" ? "border-white" : tone === "brand" ? "border-[#0879b8]" : "border-[#111820]";
  const size = inset ? "h-4 w-4" : "h-5 w-5";
  const at = inset
    ? ["left-2.5 top-2.5", "right-2.5 top-2.5", "bottom-2.5 left-2.5", "bottom-2.5 right-2.5"]
    : ["-left-px -top-px", "-right-px -top-px", "-bottom-px -left-px", "-bottom-px -right-px"];
  const tick = `pointer-events-none absolute z-10 ${size} ${colour}`;
  return (
    <>
      <span aria-hidden className={`${tick} ${at[0]} border-l-2 border-t-2`} />
      <span aria-hidden className={`${tick} ${at[1]} border-r-2 border-t-2`} />
      <span aria-hidden className={`${tick} ${at[2]} border-b-2 border-l-2`} />
      <span aria-hidden className={`${tick} ${at[3]} border-b-2 border-r-2`} />
    </>
  );
}

/** The website's eyebrow: a short rule, then the micro label. */
function Eyebrow({ children, tone = "brand" }: { children: React.ReactNode; tone?: "brand" | "light" }) {
  return (
    <p className={`${micro} flex items-center gap-3 ${tone === "light" ? "text-[#5db7e8]" : "text-[#0879b8]"}`}>
      <span aria-hidden className={`jf-draw h-px w-10 shrink-0 ${tone === "light" ? "bg-[#5db7e8]" : "bg-[#0879b8]"}`} />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** The header bar's switch between English and Arabic — the label names the OTHER language. */
function LanguageSwitch() {
  const { lang, t } = useCopy();
  const next: JoiningLang = lang === "ar" ? "en" : "ar";
  return (
    <button
      aria-label={t.language.switchTo}
      className="jf-no-print border border-[#3a4652] px-3 py-1.5 text-[13px] font-bold leading-none text-white transition-colors hover:border-[#5db7e8] hover:text-[#5db7e8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5db7e8]"
      lang={next}
      onClick={() => chooseLang(next)}
      style={{ fontFamily: next === "ar" ? ARABIC_FONT : LATIN_FONT }}
      type="button"
    >
      {t.language.label}
    </button>
  );
}

type BandRow = { label: string; value: string };
type BandCard = { meta?: string | null; rows: BandRow[]; title: string };

/** The hero's framed card — the website frames a photograph here; this page frames the offer. */
function HeroCard({ card }: { card: BandCard }) {
  return (
    <div className="jf-rise relative ps-6 sm:ps-7" style={delay(260)}>
      <div aria-hidden className="jf-tick-y absolute inset-y-2 start-0 w-4 text-white/50" />
      <div className="relative border border-white/20 bg-[#111820]/35">
        <FrameTicks tone="white" />
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-white/15 px-5 py-3.5">
          <p className={`${micro} text-[#5db7e8]`}>{card.title}</p>
          {card.meta ? (
            <p className={`${micro} text-[#6f7c86] [overflow-wrap:anywhere]`} dir="ltr">
              {card.meta}
            </p>
          ) : null}
        </div>
        <table className="w-full table-fixed border-collapse text-start">
          <caption className="sr-only">{card.title}</caption>
          <colgroup>
            <col className="w-[44%]" />
            <col />
          </colgroup>
          <tbody>
            {card.rows.map((row, index) => (
              <tr className={`border-b border-white/[0.08] last:border-b-0 ${index % 2 ? "bg-white/[0.045]" : ""}`} key={row.label}>
                <th className={`${micro} py-3.5 pe-3 ps-5 text-start align-top leading-[1.6] text-[#8d9aa4]`} scope="row">
                  {row.label}
                </th>
                <td className="py-3 pe-5 text-end align-top text-[15px] font-bold leading-snug tabular-nums text-white [overflow-wrap:anywhere] sm:text-base">
                  {row.value}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SatoBand({
  card,
  eyebrow,
  subtitle,
  tag,
  title,
}: {
  card?: BandCard;
  eyebrow: string;
  subtitle?: string;
  tag?: string;
  title: string;
}) {
  const { t } = useCopy();
  return (
    <header className="relative overflow-hidden bg-[#111820] text-white">
      <div aria-hidden className="jf-ink-grid pointer-events-none absolute inset-0" />
      {/* The company's own Arabic calligraphy (ساتو فارما) as the band's watermark, drawn in white
          behind everything else — on the right (the left in Arabic), its ink laid to the trim and
          never past it, because the right edge is where both words begin (owner, 2026-10-08: the
          Arabic mark, not the English one). The official file Phoenix's documents already use,
          recoloured by a filter, and sized to the band so no stroke is ever clipped. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        alt=""
        aria-hidden
        className="jf-arabic pointer-events-none absolute end-0 top-[92px] max-h-[calc(100%-126px)] w-[86%] max-w-[520px] select-none object-contain object-right sm:top-[100px] sm:w-[60%] lg:bottom-[22px] lg:top-auto lg:h-[min(380px,calc(100%-96px))] lg:max-h-none lg:w-auto lg:max-w-none rtl:object-left"
        src="/brand/sato-pharma-arabic-on-light.png"
      />

      {/* The header bar, as the website opens: the reverse mark, then the page's place. */}
      <div className="relative border-b border-[#26313b]">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          {/* The reverse mark: SATO is drawn in white, so this file belongs on navy only. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="Sato Pharma" className="h-8 w-auto sm:h-9" src="/brand/sato-pharma-logo.png" />
          <div className="flex items-center gap-3 sm:gap-5">
            <span className={`${micro} hidden text-[#9aa6af] md:inline`}>{t.band.humanResources}</span>
            <span aria-hidden className="hidden h-4 w-px bg-[#3a4652] md:inline-block" />
            <span className={`${micro} hidden border border-[#3a4652] px-2.5 py-1.5 text-white sm:inline-block`}>{tag ?? t.band.joiningForm}</span>
            <LanguageSwitch />
          </div>
        </div>
      </div>

      <div
        className={`relative mx-auto grid max-w-6xl gap-10 px-5 pb-12 pt-10 sm:px-8 sm:pb-14 sm:pt-14 ${
          card ? "lg:grid-cols-[minmax(0,1fr)_420px] lg:items-end lg:gap-16 lg:pb-16 lg:pt-20" : "lg:pb-16 lg:pt-20"
        }`}
      >
        <div className="min-w-0">
          <div className="jf-rise">
            <Eyebrow tone="light">{eyebrow}</Eyebrow>
          </div>
          <h1 className="jf-mask mt-5 break-words text-[32px] font-bold leading-[1.15] tracking-[-0.02em] sm:text-[48px] sm:leading-[1.05] rtl:leading-[1.35] rtl:tracking-normal sm:rtl:leading-[1.3]" style={delay(80)}>
            {title}
          </h1>
          {subtitle ? (
            <p className="jf-rise mt-5 max-w-xl text-base leading-relaxed text-[#9aa6af]" style={delay(160)}>
              {subtitle}
            </p>
          ) : null}
        </div>
        {card ? <HeroCard card={card} /> : null}
      </div>

      <div aria-hidden className="jf-tick-x relative h-[14px] text-white/[0.14]" />
      <div aria-hidden className="relative h-[3px] bg-[#0879b8]" />
    </header>
  );
}

const MARQUEE = ["Success is Acquired by Talented Operators", "Sato Pharma", "Success is Acquired by Talented Operators", "Sato Pharma"];

function SatoFooter() {
  const { t } = useCopy();
  return (
    <footer className="relative mt-16 overflow-hidden bg-[#111820] text-white lg:mt-24">
      <div aria-hidden className="relative h-[3px] bg-[#0879b8]" />
      <div aria-hidden className="jf-ink-grid pointer-events-none absolute inset-0" />

      <div className="relative mx-auto grid max-w-6xl gap-10 px-5 pt-12 sm:px-8 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))] lg:gap-12 lg:pt-16">
        <div className="min-w-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="Sato Pharma" className="h-9 w-auto" src="/brand/sato-pharma-logo.png" />
          {/* The company's motto stays in English in both languages — it spells the name. */}
          <p className="mt-6 max-w-sm text-[15px] leading-relaxed text-[#9aa6af]" dir="ltr" lang="en" style={{ fontFamily: LATIN_FONT }}>
            <span className="font-bold text-white">SATO</span> — Success is Acquired by Talented Operators.
          </p>
        </div>
        {t.footer.columns.map((column, index) => (
          <div className="min-w-0 border-t border-[#26313b] pt-5 lg:border-t-0 lg:pt-0" key={column.title}>
            <p className={`${micro} text-[#6f7c86]`}>
              <span className="text-[#5db7e8]">{String(index + 1).padStart(2, "0")}</span> — {column.title}
            </p>
            <p className="mt-3 text-sm leading-relaxed text-[#8d9aa4]">{column.body}</p>
          </div>
        ))}
      </div>

      {/* The website's marquee of outlined lettering — two copies, so the loop never shows a seam. */}
      <div aria-hidden className="relative mt-12 overflow-hidden border-y border-[#26313b] py-5 lg:mt-16 lg:py-7" dir="ltr">
        <div className="jf-marquee flex whitespace-nowrap">
          {[0, 1].map((copy) => (
            <div className="flex shrink-0" key={copy}>
              {MARQUEE.map((word, index) => (
                <span className="flex items-center" key={`${copy}-${index}`}>
                  <span className="jf-outline-marquee px-6 text-[40px] font-bold leading-none tracking-[-0.02em] sm:text-[64px]" style={{ fontFamily: LATIN_FONT }}>
                    {word}
                  </span>
                  <span className="h-2 w-2 shrink-0 bg-[#0879b8]" />
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="relative mx-auto flex max-w-6xl flex-col gap-2 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <p className={`${micro} text-[#6f7c86]`}>{t.footer.rights(new Date().getFullYear())}</p>
        <a className={`${micro} text-[#9aa6af] transition-colors hover:text-white`} dir="ltr" href="https://satopharma.com" rel="noreferrer" target="_blank">
          satopharma.com
        </a>
      </div>
    </footer>
  );
}

function SealCheck() {
  return (
    <span aria-hidden className="relative inline-block h-16 w-16 shrink-0 bg-[#0879b8]">
      <span className="absolute inset-[12%] border border-white/40" />
      <svg className="jf-check absolute inset-0 h-full w-full" viewBox="0 0 72 72">
        <path d="M22 37 L32 47 L51 25" fill="none" stroke="#fff" strokeLinecap="square" strokeWidth="5" />
      </svg>
    </span>
  );
}

function Section({
  children,
  delay: ms = 0,
  flush = false,
  framed = false,
  index,
  note,
  title,
}: {
  children: React.ReactNode;
  delay?: number;
  flush?: boolean;
  framed?: boolean;
  index: string;
  note?: string;
  title: string;
}) {
  const { t } = useCopy();
  return (
    <section
      className={`jf-section jf-rise relative scroll-mt-20 bg-white ${framed ? "border border-[#111820]" : "border border-[#dde4e8]"}`}
      id={`jf-step-${index}`}
      style={delay(ms)}
    >
      {framed ? <FrameTicks /> : null}
      <header className="flex items-end justify-between gap-4 border-b border-[#dde4e8] px-5 pb-5 pt-6 sm:px-7 sm:pt-7">
        <div className="min-w-0">
          <Eyebrow>{t.step(index)}</Eyebrow>
          <h2 className="mt-3 text-[24px] font-bold leading-[1.15] tracking-[-0.015em] text-[#111820] sm:text-[30px] rtl:leading-[1.35] rtl:tracking-normal">{title}</h2>
          {note ? <p className="mt-2 text-[14px] leading-relaxed text-[#69757e]">{note}</p> : null}
        </div>
        <span aria-hidden className="jf-ghost shrink-0 text-[52px] sm:text-[84px]" style={{ fontFamily: LATIN_FONT }}>
          {index}
        </span>
      </header>
      <div className={`px-5 pt-6 sm:px-7 ${flush ? "" : "pb-7"}`}>{children}</div>
    </section>
  );
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className={`${micro} flex items-center gap-3 text-[#8a959d]`}>
      <span>{children}</span>
      <span aria-hidden className="h-px flex-1 bg-[#e1e7eb]" />
    </p>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return <span className={`${micro} inline-block border border-[#b9d8e9] bg-[#f3f9fc] px-1.5 py-0.5 text-[9.5px] text-[#06628f]`}>{children}</span>;
}

type DataRow = { label: string; ltr?: boolean; note?: string | null; tag?: string; value: React.ReactNode | null };
type DataGroup = { rows: DataRow[]; title?: string };

/**
 * Every fact the candidate reads, as one zebra table: a micro-labelled head row per group ruled in
 * ink, then white and canvas rows in turn, edge to edge across the section. Fixed columns, so it fits
 * a 375px phone by wrapping, never by scrolling sideways.
 */
function DataTable({ caption, groups }: { caption: string; groups: DataGroup[] }) {
  const { t } = useCopy();
  return (
    <div className="-mx-5 sm:-mx-7">
      <table className="w-full table-fixed border-collapse text-start">
        <caption className="sr-only">{caption}</caption>
        <colgroup>
          <col className="w-[42%] sm:w-[34%]" />
          <col />
        </colgroup>
        {groups.map((group, groupIndex) => (
          <tbody key={group.title ?? groupIndex}>
            {group.title ? (
              <tr>
                <th
                  className={`${micro} border-b border-[#111820] px-5 pb-2.5 text-start text-[#0879b8] sm:px-7 ${groupIndex === 0 ? "pt-0" : "pt-8"}`}
                  colSpan={2}
                  scope="colgroup"
                >
                  {group.title}
                </th>
              </tr>
            ) : null}
            {group.rows.map((row, index) => (
              <tr className={`border-b border-[#e9eef1] ${index % 2 ? "bg-[#f4f7f9]" : "bg-white"}`} key={row.label}>
                <th className={`${micro} py-3.5 pe-3 ps-5 text-start align-top leading-[1.6] text-[#69757e] sm:ps-7`} scope="row">
                  {row.label}
                </th>
                <td className="py-3 pe-5 align-top sm:pe-7">
                  {row.value ? (
                    <span className="block text-[15px] font-semibold leading-snug text-[#111820] [overflow-wrap:anywhere]" dir={row.ltr ? "ltr" : undefined}>
                      {row.value}
                    </span>
                  ) : (
                    <span className="block text-[15px] leading-snug text-[#8a959d]">{t.pending}</span>
                  )}
                  {row.note ? <span className="mt-0.5 block text-[13px] leading-relaxed text-[#69757e]">{row.note}</span> : null}
                  {row.value && row.tag ? (
                    <span className="mt-2 block">
                      <Tag>{row.tag}</Tag>
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}

function Message({ error, hint, hintTone = "quiet", id }: { error?: string; hint?: string; hintTone?: "quiet" | "confirm"; id: string }) {
  if (error) {
    return (
      <p className="mt-2 flex items-start gap-2 text-[13px] leading-snug text-[#b91c1c]" id={`${id}-message`} role="alert">
        <span aria-hidden className="mt-[5px] h-1.5 w-1.5 shrink-0 bg-[#b91c1c]" />
        <span className="min-w-0">{error}</span>
      </p>
    );
  }
  if (!hint) return null;
  return (
    <p className={`mt-2 flex items-start gap-2 text-[13px] leading-snug ${hintTone === "confirm" ? "text-[#06628f]" : "text-[#69757e]"}`} id={`${id}-message`}>
      {hintTone === "confirm" ? <span aria-hidden className="mt-[5px] h-1.5 w-1.5 shrink-0 bg-[#0879b8]" /> : null}
      <span className="min-w-0">{hint}</span>
    </p>
  );
}

function Field({
  children,
  error,
  hint,
  hintTone = "quiet",
  htmlFor,
  label,
  tag,
}: {
  children: React.ReactNode;
  error?: string;
  hint?: string;
  hintTone?: "quiet" | "confirm";
  htmlFor: string;
  label: string;
  tag?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-3">
        <label className={`${micro} block text-[#111820]`} htmlFor={htmlFor}>
          {label}
        </label>
        {tag ? <Tag>{tag}</Tag> : null}
      </div>
      <div className="mt-2">{children}</div>
      <Message error={error} hint={hint} hintTone={hintTone} id={htmlFor} />
    </div>
  );
}

/**
 * One side of the national ID card: a framed tile at the card's own proportions, with camera corner
 * ticks while empty and the photo itself once chosen. The whole tile is the file input's label, so a
 * tap anywhere opens the phone's camera or gallery. `portrait` draws the optional photo's tile instead:
 * a 3:4 frame with a head-and-shoulders mark, and a tag beside its label.
 *
 * While the tile is empty, a "Trouble choosing a photo?" line under it opens two ways round the
 * gallery: the camera on its own `capture` input, and the system file picker on an input with no
 * `accept`, which Android opens without any Photos permission. Chrome on Android refuses the gallery
 * when it has no Photos permission and only flashes "Unable to select media because permissions were
 * denied" for a few seconds — and it does NOT report the refused chooser to the page (9 Nov 2026: the
 * first fix waited for the `cancel` event and the candidate saw only the toast), so the line is always
 * there and `cancel` merely opens it where a phone does send it. The national ID photos are required.
 */
function IdPhotoTile({
  busy,
  error,
  field,
  label,
  onPick,
  photo,
  portrait = false,
  tag,
}: {
  busy: boolean;
  error?: string;
  field: JoiningFormUploadField;
  label: string;
  onPick: (file: File) => void;
  photo: Photo | null;
  portrait?: boolean;
  tag?: string;
}) {
  const { t } = useCopy();
  const id = `jf-${field}`;
  const chooser = useRef<HTMLInputElement>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  // Some phones send `cancel` when the chooser closes with nothing chosen (React does not bind it on
  // an input). Where one does, the help opens by itself — but Chrome's refused gallery sends nothing.
  useEffect(() => {
    const input = chooser.current;
    if (!input) return;
    const onCancel = () => setHelpOpen(true);
    input.addEventListener("cancel", onCancel);
    return () => input.removeEventListener("cancel", onCancel);
  }, []);
  const take = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    setHelpOpen(false);
    if (file) onPick(file);
  };
  const helpButton =
    "inline-flex min-h-[44px] cursor-pointer items-center border border-[#0879b8] px-4 text-[13px] font-bold leading-none text-[#0879b8] transition-colors hover:bg-[#0879b8] hover:text-white focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#111820]";
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-3">
        <p className={`${micro} text-[#111820]`}>{label}</p>
        {tag ? <Tag>{tag}</Tag> : null}
      </div>
      <label
        className={`group relative mt-2 flex ${portrait ? "aspect-[3/4] max-w-[220px]" : "aspect-[1.585]"} w-full cursor-pointer flex-col items-center justify-center gap-3 overflow-hidden border bg-[#f7f9fa] px-4 text-center transition-colors focus-within:border-[#0879b8] focus-within:shadow-[inset_0_0_0_1px_#0879b8] ${
          error ? "border-[#b91c1c]" : photo ? "border-[#111820]" : "border-[#cdd6dc] hover:border-[#0879b8]"
        }`}
        htmlFor={id}
      >
        {photo ? (
          <>
            {/* A local preview of the photo just chosen — an object URL, never a served image. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt={label} className="absolute inset-0 h-full w-full object-cover" src={photo.url} />
            <span className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 bg-[#111820]/85 px-3 py-2 text-white">
              <span className={`${micro} flex min-w-0 items-center gap-2`}>
                <span aria-hidden className="h-1.5 w-1.5 shrink-0 bg-[#5db7e8]" />
                <span className="min-w-0">{label}</span>
              </span>
              <span className={`${micro} shrink-0 text-[#5db7e8] group-hover:text-white`}>{t.photos.replace}</span>
            </span>
          </>
        ) : (
          <>
            <FrameTicks inset tone={error ? "ink" : "brand"} />
            {portrait ? (
              <svg aria-hidden className="h-12 w-10 text-[#0879b8]" fill="none" viewBox="0 0 40 48">
                <rect height="46" stroke="currentColor" strokeWidth="2" width="38" x="1" y="1" />
                <rect height="13" stroke="currentColor" strokeWidth="2" width="12" x="14" y="10" />
                <path d="M7 43v-6l6-6h14l6 6v6" stroke="currentColor" strokeWidth="2" />
              </svg>
            ) : (
              <svg aria-hidden className="h-9 w-12 text-[#0879b8]" fill="none" viewBox="0 0 48 36">
                <rect height="34" stroke="currentColor" strokeWidth="2" width="46" x="1" y="1" />
                <rect height="14" stroke="currentColor" strokeWidth="2" width="11" x="7" y="9" />
                <path d="M24 11h17M24 17h17M24 23h11" stroke="currentColor" strokeWidth="2" />
              </svg>
            )}
            <span className="text-[13px] font-semibold leading-snug text-[#111820]">{busy ? t.photos.preparing : t.photos.choose}</span>
          </>
        )}
        <input
          accept="image/*"
          aria-describedby={error ? `${id}-message` : undefined}
          aria-invalid={error ? true : undefined}
          aria-label={label}
          className="sr-only"
          id={id}
          onChange={take}
          ref={chooser}
          type="file"
        />
      </label>
      <Message error={error} id={id} />
      {!photo && !busy ? (
        <div className="jf-no-print mt-1">
          <button
            aria-controls={`${id}-help`}
            aria-expanded={helpOpen}
            className="inline-flex min-h-[44px] items-center text-[13px] font-semibold text-[#06628f] underline underline-offset-4 hover:text-[#0879b8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111820]"
            onClick={() => setHelpOpen((open) => !open)}
            type="button"
          >
            {t.photos.trouble}
          </button>
          {helpOpen ? (
            <div className="space-y-3 border border-[#cdd6dc] bg-white p-3" id={`${id}-help`} role="status">
              <p className="text-[13px] leading-snug text-[#69757e]">{t.photos.blocked}</p>
              <div className="flex flex-wrap gap-2">
                <label className={helpButton} htmlFor={`${id}-camera`}>
                  {t.photos.camera}
                  <input accept="image/*" capture={portrait ? "user" : "environment"} className="sr-only" id={`${id}-camera`} onChange={take} type="file" />
                </label>
                <label className={helpButton} htmlFor={`${id}-files`}>
                  {t.photos.files}
                  <input className="sr-only" id={`${id}-files`} onChange={take} type="file" />
                </label>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * HEIC/HEIF by its first bytes, its type or its name. A phone set to save "high efficiency" pictures
 * (Samsung's own setting, an iPhone's default) puts HEIC files in the gallery, and Chrome on Android
 * cannot open one — so the page decodes it itself (6 Nov 2026: the back of a candidate's card arrived
 * as a broken tile and was refused).
 */
async function looksLikeHeic(file: File): Promise<boolean> {
  if (/^image\/hei[cf](-sequence)?$/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) return true;
  try {
    const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const text = String.fromCharCode(...head.subarray(4, 12));
    return /^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(text);
  } catch {
    return false;
  }
}

/**
 * The photo as a picture the page can draw: the browser's own decoder first, then — only for a HEIC
 * file — `heic-to`, loaded on that first HEIC alone (it is about 3 MB). Its `csp` build, because the
 * page policy has no 'unsafe-eval'. Null when neither can open it.
 */
async function decodePhoto(file: File): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(file);
  } catch {
    // Not a picture this browser opens — try HEIC below.
  }
  if (!(await looksLikeHeic(file))) return null;
  try {
    const { heicTo } = await import("heic-to/csp");
    return await heicTo({ blob: file, type: "bitmap" });
  } catch {
    return null;
  }
}

/**
 * Shrink a phone photo before it is sent: the long side to 2,000px, re-encoded as JPEG. A 12MP photo
 * becomes well under a megabyte, the two fit the proxy's 10 MB body limit with room to spare, the
 * upload survives mobile data — and re-encoding drops the photo's location metadata. A HEIC photo is
 * decoded on the phone and leaves as the same JPEG. A file that is not a picture (a PDF) is kept as it
 * is, and the check names it; a picture nothing can open is `unreadable`, and the page keeps nothing.
 */
async function preparePhoto(file: File, name: string): Promise<{ file: File } | { unreadable: true }> {
  if (file.type && !file.type.startsWith("image/") && !(await looksLikeHeic(file))) return { file };
  const bitmap = await decodePhoto(file);
  if (!bitmap) return { unreadable: true };
  // The shrink failed on a picture that did open: send it as it is when the check takes its type.
  const asItIs = () => (JOINING_FORM_PHOTO_TYPES.includes(file.type) ? { file } : { unreadable: true as const });
  try {
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return asItIs();
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ? { file: new File([blob], `${name}.jpg`, { type: "image/jpeg" }) } : asItIs();
  } catch {
    return asItIs();
  } finally {
    bitmap.close();
  }
}

function controlClass(invalid: boolean, extra = ""): string {
  return [
    "block h-12 w-full appearance-none rounded-none border bg-white px-4 text-[15px] text-[#111820] outline-none",
    "placeholder:text-[#8a959d] transition-[border-color,box-shadow] duration-200",
    "focus:border-[#0879b8] focus:shadow-[inset_0_0_0_1px_#0879b8]",
    invalid ? "border-[#b91c1c]" : "border-[#cdd6dc] hover:border-[#8a959d]",
    extra,
  ].join(" ");
}

// An input whose content is always left to right — a number, an email, an English name — keeps
// that direction in Arabic, and lines up with the start of the Arabic labels above it.
const LTR_INPUT = "rtl:text-right";

function selectStyle(lang: JoiningLang): React.CSSProperties {
  return {
    backgroundImage: CARET,
    backgroundPosition: lang === "ar" ? "left 16px center" : "right 16px center",
    backgroundRepeat: "no-repeat",
    backgroundSize: "10px 6px",
  };
}

/** The fields Submit needs, in page order — what the progress rail counts and Submit focuses. */
function requiredFields(answers: JoiningFormAnswers, hasAreaList: boolean, missingDocuments: number, workRecordMissing: boolean): FieldKey[] {
  const fields: FieldKey[] = ["fullName", "fullNameAr", "nationalId", "birthDate", ...JOINING_FORM_PHOTO_FIELDS, "mobileNumber", "personalEmail", "education"];
  if (answers.education === "Other") fields.push("educationOther");
  fields.push("residenceArea");
  if (hasAreaList && answers.residenceArea === JOINING_FORM_OTHER_AREA) fields.push("residenceAreaOther");
  fields.push("residenceCity", "residenceAddress");
  // A day given for the work record is optional, but a day that was given has to be a right one.
  if (workRecordMissing && answers.workRecordDate) fields.push("workRecordDate");
  // A required hiring document missing asks how long to postpone the hire; the insurance answer is last.
  if (missingDocuments > 0) {
    fields.push("postponeChoice");
    if (answers.postponeChoice === "other") fields.push("postponeDaysOther");
  }
  fields.push("medicalInsurance");
  return fields;
}

// ── The hiring documents (owner, 2026-12-09) ─────────────────────────────────────────────────────

type DocumentState = { error?: string; fileName?: string; uploading?: boolean };
type DocumentNeed = "optional" | "required" | "requiredMen";

const DOCUMENTS_FAILED = "We could not upload this file just now. Please try again.";

/**
 * The hiring documents uploaded from this link: each goes to the server the moment it is chosen (a
 * photo shrunk first, exactly like the ID photos; a PDF as it is), so a reload — or a postponed hire
 * finished days later — keeps what was sent. Messages are kept in English and shown translated.
 */
function useJoiningDocuments(token: string, initial: Array<{ field: JoiningDocumentField; fileName: string }>) {
  const [docs, setDocs] = useState<Partial<Record<JoiningDocumentField, DocumentState>>>(() =>
    Object.fromEntries(initial.map((doc) => [doc.field, { fileName: doc.fileName }])),
  );
  const patch = (field: JoiningDocumentField, next: DocumentState) => setDocs((current) => ({ ...current, [field]: { ...current[field], ...next } }));

  async function upload(field: JoiningDocumentField, picked: File): Promise<{ missing: JoiningDocumentField[] | null } | null> {
    patch(field, { error: undefined, uploading: true });
    const stem = picked.name.replace(/\.[A-Za-z0-9]{1,5}$/, "") || field;
    const prepared = await preparePhoto(picked, stem);
    if (!("file" in prepared)) {
      patch(field, { error: JOINING_FORM_PHOTO_UNREADABLE, uploading: false });
      return null;
    }
    const problem = validateJoiningDocument({ contentType: prepared.file.type, size: prepared.file.size });
    if (problem) {
      patch(field, { error: problem, uploading: false });
      return null;
    }
    try {
      const body = new FormData();
      body.append("field", field);
      body.append("file", prepared.file);
      const response = await fetch(`/api/public/offer-acceptance/${encodeURIComponent(token)}/documents`, { body, method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as { fileName?: string; message?: string; missing?: JoiningDocumentField[] | null; ok?: boolean };
      if (response.ok && payload.ok) {
        patch(field, { error: undefined, fileName: payload.fileName ?? prepared.file.name, uploading: false });
        return { missing: payload.missing ?? null };
      }
      patch(field, { error: payload.message ?? DOCUMENTS_FAILED, uploading: false });
    } catch {
      patch(field, { error: DOCUMENTS_FAILED, uploading: false });
    }
    return null;
  }

  const uploaded = (Object.keys(docs) as JoiningDocumentField[]).filter((field) => Boolean(docs[field]?.fileName));
  return { docs, upload, uploaded };
}

function documentNeed(required: "all" | "male" | "optional", gender: "female" | "male" | null): DocumentNeed {
  if (required === "all") return "required";
  if (required === "male") return gender === "male" ? "required" : "requiredMen";
  return "optional";
}

/**
 * One hiring document: its name and whether it is needed, what was uploaded, and a button that is
 * the file input's label — a photo or a PDF, from the camera, the gallery or the files. A second,
 * smaller control opens the camera straight away. Wraps on a phone; never scrolls sideways.
 */
function DocumentRow({
  children,
  due,
  field,
  highlight,
  label,
  need,
  onPick,
  state,
}: {
  /** The work record's own date choice, under its buttons. No other document has one. */
  children?: React.ReactNode;
  /** The day he gave for it: the row then reads as settled, not as missing. */
  due?: string | null;
  field: JoiningDocumentField;
  highlight: boolean;
  label: string;
  need: DocumentNeed;
  onPick: (file: File) => void;
  state: DocumentState | undefined;
}) {
  const { lang, t } = useCopy();
  const id = `jf-doc-${field}`;
  const take = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) onPick(file);
  };
  const missing = need === "required" && !state?.fileName && !due;
  const tag = need === "required" ? t.hiring.required : need === "requiredMen" ? t.hiring.requiredMen : t.hiring.optional;
  const action =
    "relative inline-flex min-h-[44px] cursor-pointer items-center border px-4 text-[13px] font-bold leading-snug transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#111820]";
  return (
    <li className={`border-b border-s-[3px] border-b-[#e9eef1] py-4 pe-5 ps-4 sm:pe-7 sm:ps-6 ${state?.error || (highlight && missing) ? "border-s-[#b91c1c]" : state?.fileName || due ? "border-s-[#0879b8]" : "border-s-transparent"}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-[220px]">
          <p className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-bold leading-snug text-[#111820]">{label}</span>
            <Tag>{tag}</Tag>
          </p>
          <p className={`mt-1 text-[13px] leading-snug [overflow-wrap:anywhere] ${state?.fileName || due ? "text-[#06628f]" : "text-[#69757e]"}`}>
            {state?.uploading ? t.hiring.uploading : state?.fileName ? `${t.hiring.uploaded} · ${state.fileName}` : due ? t.workRecord.due(letterDate(due, lang)) : "—"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className={`${action} ${state?.fileName ? "border-[#cdd6dc] text-[#111820] hover:border-[#0879b8]" : "border-[#0879b8] text-[#0879b8] hover:bg-[#0879b8] hover:text-white"}`} htmlFor={id}>
            {state?.uploading ? t.hiring.uploading : state?.fileName ? t.hiring.replace : t.hiring.file}
            <input
              accept="image/*,application/pdf"
              aria-describedby={state?.error ? `${id}-message` : undefined}
              aria-invalid={state?.error ? true : undefined}
              aria-label={label}
              className="sr-only"
              disabled={state?.uploading}
              id={id}
              onChange={take}
              type="file"
            />
          </label>
          <label className={`${action} border-[#cdd6dc] text-[#45515a] hover:border-[#0879b8]`} htmlFor={`${id}-camera`}>
            {t.hiring.camera}
            <input accept="image/*" capture="environment" className="sr-only" disabled={state?.uploading} id={`${id}-camera`} onChange={take} type="file" />
          </label>
        </div>
      </div>
      <Message error={state?.error ? translateMessage(lang, state.error) : undefined} id={id} />
      {state?.fileName ? null : children}
    </li>
  );
}

/**
 * The day he will upload his work record (owner, 2026-12-17: "only for Kaab El Amal"): from today to 15
 * days after his hiring date. The days come from the server, which checks the answer again.
 */
function WorkRecordDateChoice({
  error,
  onBlur,
  onChange,
  value,
  window: days,
}: {
  error?: string;
  onBlur?: () => void;
  onChange: (value: string) => void;
  value: string;
  window: WorkRecordDateWindow;
}) {
  const { lang, t } = useCopy();
  const id = "jf-workRecordDate";
  return (
    <div className="mt-4 max-w-md">
      <Field error={error} hint={t.workRecord.dateHint(letterDate(days.max, lang))} htmlFor={id} label={t.workRecord.dateLabel}>
        <input
          aria-describedby={`${id}-message`}
          aria-invalid={error ? true : undefined}
          className={controlClass(Boolean(error), LTR_INPUT)}
          dir="ltr"
          id={id}
          max={days.max}
          min={days.min}
          onBlur={onBlur}
          onChange={(event) => onChange(event.target.value)}
          type="date"
          value={value}
        />
      </Field>
    </div>
  );
}

/** The documents, in the order HR files them. A woman is never shown the military certificate. */
function DocumentList({
  docs,
  gender,
  highlight,
  onPick,
  workRecordChoice,
  workRecordDue,
}: {
  docs: Partial<Record<JoiningDocumentField, DocumentState>>;
  gender: "female" | "male" | null;
  highlight: boolean;
  onPick: (field: JoiningDocumentField, file: File) => void;
  workRecordChoice: React.ReactNode;
  workRecordDue: string | null;
}) {
  const { t } = useCopy();
  const shown = JOINING_FORM_DOCUMENTS.filter((doc) => !(doc.required === "male" && gender === "female"));
  return (
    <ul className="-mx-5 border-t border-[#e9eef1] sm:-mx-7">
      {shown.map((doc) => (
        <DocumentRow
          due={doc.field === JOINING_WORK_RECORD_FIELD ? workRecordDue : null}
          field={doc.field}
          highlight={highlight}
          key={doc.field}
          label={t.hiring.labels[doc.field]}
          need={documentNeed(doc.required, gender)}
          onPick={(file) => onPick(doc.field, file)}
          state={docs[doc.field]}
        >
          {doc.field === JOINING_WORK_RECORD_FIELD ? workRecordChoice : null}
        </DocumentRow>
      ))}
    </ul>
  );
}

/** A square choice — never the browser's round radio (the square-edge rule reaches native controls). */
function ChoiceOption({
  checked,
  id,
  label,
  name,
  onChange,
  value,
}: {
  checked: boolean;
  id?: string;
  label: string;
  name: string;
  onChange: (value: string) => void;
  value: string;
}) {
  return (
    <label className={`flex min-h-[52px] cursor-pointer items-center gap-3 border px-4 py-3 text-[15px] leading-snug transition-colors ${checked ? "border-[#0879b8] bg-[#f3f9fc] text-[#111820]" : "border-[#cdd6dc] bg-white hover:border-[#8a959d]"}`}>
      <input
        checked={checked}
        className="h-5 w-5 shrink-0 cursor-pointer appearance-none rounded-none border border-[#8a959d] bg-white checked:border-[#0879b8] checked:bg-[#0879b8] checked:shadow-[inset_0_0_0_3px_#fff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111820]"
        id={id}
        name={name}
        onChange={() => onChange(value)}
        type="radio"
        value={value}
      />
      <span className="min-w-0">{label}</span>
    </label>
  );
}

type RailStep = { index: string; state: "done" | "active" | "waiting"; status: string; title: string };

/** The desktop step rail: where the candidate is, held beside the form while it scrolls. */
function StepRail({ steps }: { steps: RailStep[] }) {
  const { t } = useCopy();
  return (
    <nav aria-label={t.rail.heading} className="sticky top-20">
      <Eyebrow>{t.rail.heading}</Eyebrow>
      <ol className="mt-5 border-t border-[#dde4e8]">
        {steps.map((step) => (
          <li className="border-b border-[#dde4e8]" key={step.index}>
            <a
              className={`group flex gap-4 border-s-[3px] py-3.5 pe-2 ps-4 transition-colors hover:bg-white ${
                step.state === "done" ? "border-[#0879b8]" : step.state === "active" ? "border-[#111820]" : "border-transparent"
              }`}
              href={`#jf-step-${step.index}`}
            >
              <span className={`${micro} mt-[3px] shrink-0 tabular-nums ${step.state === "waiting" ? "text-[#8a959d]" : "text-[#0879b8]"}`}>{step.index}</span>
              <span className="min-w-0">
                <span className="block text-[14px] font-bold leading-snug text-[#111820] group-hover:text-[#0879b8]">{step.title}</span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-[#69757e]">{step.status}</span>
              </span>
            </a>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-[12.5px] leading-relaxed text-[#69757e]">{t.rail.note}</p>
    </nav>
  );
}

function NoticeBody({ body, title }: { body: string; title: string }) {
  const { lang, t } = useCopy();
  return (
    <>
      <SatoBand eyebrow={t.band.eyebrow} tag={t.band.closed} title={translateMessage(lang, title)} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-8 lg:py-14">
        <section className="jf-rise relative max-w-3xl border border-[#111820] bg-white px-5 py-7 sm:px-7" style={delay(200)}>
          <FrameTicks />
          <Eyebrow>{t.notice.whatToDo}</Eyebrow>
          <p className="mt-4 text-[17px] leading-relaxed text-[#45515a]">{translateMessage(lang, body)}</p>
        </section>
      </main>
      <SatoFooter />
    </>
  );
}

/** A closed or invalid link: the same hero and footer, the reason, and what to do. */
export function SatoNotice({ body, title }: { body: string; title: string }) {
  return (
    <SatoShell>
      <NoticeBody body={body} title={title} />
    </SatoShell>
  );
}

function JoiningFormDone({ done, view }: { done: Done; view: OpenView }) {
  const { lang, t } = useCopy();
  const { job, offer } = view;
  // The reason the Sato email could not be made is written for HR in English — in Arabic the page
  // says only that HR will send it.
  const reason = lang === "ar" ? null : done.satoEmailReason;
  const steps = [
    t.done.nextContact(letterDate(job.hireDate, lang)),
    done.satoEmail ? t.done.nextEmail(done.satoEmail) : t.done.nextEmailPending(reason),
    ...(done.workRecordDue ? [t.done.nextWorkRecord(letterDate(done.workRecordDue, lang))] : []),
    t.done.nextEdit,
  ];
  return (
    <>
      <SatoBand
        card={{
          meta: offer.reference,
          rows: [
            { label: t.card.hrId, value: done.hrId },
            { label: t.card.position, value: job.jobTitle || t.pending },
            { label: t.card.startDate, value: letterDate(job.hireDate, lang, "short") },
          ],
          title: t.card.record,
        }}
        eyebrow={t.done.eyebrow}
        subtitle={t.done.subtitle}
        tag={t.band.received}
        title={t.band.welcome(offer.salutationName)}
      />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-8 lg:py-14">
        <div className="mx-auto max-w-3xl space-y-8">
          <section className="jf-rise relative border border-[#111820] bg-white" style={delay(200)}>
            <FrameTicks />
            <div className="flex items-start gap-5 border-b border-[#dde4e8] px-5 py-7 sm:px-7">
              <SealCheck />
              <div className="min-w-0">
                <Eyebrow>{t.done.recorded}</Eyebrow>
                <h2 className="mt-3 text-[24px] font-bold leading-[1.15] tracking-[-0.015em] text-[#111820] sm:text-[30px] rtl:leading-[1.35] rtl:tracking-normal">{t.done.heading}</h2>
              </div>
            </div>
            <div className="px-5 pb-0 pt-6 sm:px-7">
              <DataTable
                caption={t.done.yourRecord}
                groups={[
                  {
                    rows: [
                      { label: t.done.yourHrId, value: <span className="text-[24px] font-bold tabular-nums">{done.hrId}</span> },
                      { label: t.done.yourSatoEmail, ltr: Boolean(done.satoEmail), value: done.satoEmail ?? t.position.satoEmailPending(null) },
                      { label: t.position.jobPosition, value: job.jobTitle },
                      { label: t.card.startDate, value: job.hireDate ? letterDate(job.hireDate, lang) : null },
                      { label: t.position.manager, value: job.managerName ?? job.managerHrId },
                    ],
                    title: t.done.yourRecord,
                  },
                ]}
              />
            </div>
          </section>

          <section className="jf-rise border border-[#dde4e8] bg-white" style={delay(320)}>
            <div className="border-b border-[#dde4e8] px-5 pb-5 pt-6 sm:px-7">
              <Eyebrow>{t.done.next}</Eyebrow>
            </div>
            <table className="w-full table-fixed border-collapse text-start">
              <caption className="sr-only">{t.done.next}</caption>
              <colgroup>
                <col className="w-16 sm:w-20" />
                <col />
              </colgroup>
              <tbody>
                {steps.map((step, index) => (
                  <tr className={`border-b border-[#e9eef1] last:border-b-0 ${index % 2 ? "bg-[#f4f7f9]" : "bg-white"}`} key={step}>
                    <th className={`${micro} py-4 ps-5 text-start align-top leading-[1.9] tabular-nums text-[#0879b8] sm:ps-7`} scope="row">
                      {String(index + 1).padStart(2, "0")}
                    </th>
                    <td className="py-4 pe-5 align-top text-[15px] leading-relaxed sm:pe-7">{step}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      </main>
      <SatoFooter />
    </>
  );
}

/**
 * The documents page (owner, 2026-12-09): the offer is accepted, the hire is postponed to the day he
 * chose, and the record is made only once every required document is here. Each upload goes at once;
 * the last required one completes the hire by itself, and the button does the same by hand.
 */
export function JoiningDocumentsPage({ token, view }: { token: string; view: DocumentsView }) {
  return (
    <SatoShell>
      <JoiningDocuments token={token} view={view} />
    </SatoShell>
  );
}

function JoiningDocuments({ token, view }: { token: string; view: DocumentsView }) {
  const { lang, t } = useCopy();
  const documents = useJoiningDocuments(token, view.uploaded);
  // A day given for the work record, and only for it, lets him finish without it (owner, 2026-12-17).
  const [workRecordDate, setWorkRecordDate] = useState(view.workRecordDate ?? "");
  const absent = missingRequiredDocuments(view.gender, documents.uploaded);
  const workRecord = absent.includes(JOINING_WORK_RECORD_FIELD) ? validateWorkRecordDate(workRecordDate, view.workRecordWindow) : { date: null };
  const missing = documentsHoldingHire(absent, workRecord.date);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<{ hrId: string; satoEmail: string | null; workRecordDue: string | null } | null>(null);

  async function complete() {
    setBusy(true);
    setFailure(null);
    try {
      const body = new FormData();
      body.append("action", "complete");
      if (workRecord.date) body.append("workRecordDate", workRecord.date);
      const response = await fetch(`/api/public/offer-acceptance/${encodeURIComponent(token)}/documents`, { body, method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as { hrId?: string; message?: string; ok?: boolean; satoEmail?: string | null; workRecordDue?: string | null };
      if (response.ok && payload.ok && payload.hrId) {
        setDone({ hrId: payload.hrId, satoEmail: payload.satoEmail ?? null, workRecordDue: payload.workRecordDue ?? null });
        window.scrollTo({ behavior: "smooth", top: 0 });
        return;
      }
      setFailure(payload.message ? translateMessage(lang, payload.message) : t.failure.server);
    } catch {
      setFailure(t.failure.network);
    } finally {
      setBusy(false);
    }
  }

  async function pick(field: JoiningDocumentField, file: File) {
    const result = await documents.upload(field, file);
    // The last required document completes the hire by itself — he never has to find a button.
    if (result?.missing && result.missing.length === 0) await complete();
  }

  const card: BandCard = {
    meta: view.reference,
    rows: [
      { label: t.card.position, value: view.jobTitle || t.pending },
      // The postponed date is when the documents fall due, never his first day (owner, 2026-12-09): the
      // hire is dated the day the last one arrives. Hired on a day given for the work record, that day is what is left.
      { label: t.card.documentsDue, value: letterDate(done?.workRecordDue ?? view.postponedUntil, lang, "short") },
    ],
    title: t.card.yourOffer,
  };

  if (done) {
    return (
      <>
        <SatoBand card={card} eyebrow={t.done.eyebrow} subtitle={done.workRecordDue ? t.done.nextWorkRecord(letterDate(done.workRecordDue, lang)) : t.hiring.doneSubtitle} tag={t.band.received} title={t.band.welcome(view.salutationName)} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-8 lg:py-14">
          <section className="jf-rise relative mx-auto max-w-3xl border border-[#111820] bg-white" style={delay(200)}>
            <FrameTicks />
            <div className="flex items-start gap-5 border-b border-[#dde4e8] px-5 py-7 sm:px-7">
              <SealCheck />
              <div className="min-w-0">
                <Eyebrow>{t.done.recorded}</Eyebrow>
                <h2 className="mt-3 text-[24px] font-bold leading-[1.15] tracking-[-0.015em] text-[#111820] sm:text-[30px] rtl:leading-[1.35] rtl:tracking-normal">{t.hiring.doneHeading}</h2>
              </div>
            </div>
            <div className="px-5 pb-0 pt-6 sm:px-7">
              <DataTable
                caption={t.done.yourRecord}
                groups={[
                  {
                    rows: [
                      { label: t.done.yourHrId, value: <span className="text-[24px] font-bold tabular-nums">{done.hrId}</span> },
                      { label: t.done.yourSatoEmail, ltr: Boolean(done.satoEmail), value: done.satoEmail ?? t.position.satoEmailPending(null) },
                      { label: t.position.jobPosition, value: view.jobTitle },
                      ...(done.workRecordDue ? [{ label: t.hiring.labels.workRecord, value: t.workRecord.due(letterDate(done.workRecordDue, lang)) }] : []),
                    ],
                    title: t.done.yourRecord,
                  },
                ]}
              />
            </div>
          </section>
        </main>
        <SatoFooter />
      </>
    );
  }

  return (
    <>
      <SatoBand card={card} eyebrow={t.hiring.awaitingEyebrow} subtitle={t.hiring.awaitingSubtitle} title={t.band.welcome(view.salutationName)} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-8 lg:py-14">
        <section className="jf-rise relative mx-auto max-w-3xl border border-[#111820] bg-white" style={delay(200)}>
          <FrameTicks />
          <header className="border-b border-[#dde4e8] px-5 pb-5 pt-6 sm:px-7 sm:pt-7">
            <Eyebrow>{t.hiring.title}</Eyebrow>
            <h2 className="mt-3 text-[24px] font-bold leading-[1.15] tracking-[-0.015em] text-[#111820] sm:text-[30px] rtl:leading-[1.35] rtl:tracking-normal">{t.hiring.awaitingHeading}</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-[#45515a]">{t.hiring.awaitingBody(letterDate(view.postponedUntil, lang))}</p>
          </header>
          <div className="px-5 pt-5 sm:px-7">
            <p className={`flex items-start gap-2 text-[14px] font-semibold leading-snug ${missing.length ? "text-[#b91c1c]" : "text-[#06628f]"}`} role="status">
              <span aria-hidden className={`mt-[6px] h-1.5 w-1.5 shrink-0 ${missing.length ? "bg-[#b91c1c]" : "bg-[#0879b8]"}`} />
              <span className="min-w-0">
                {missing.length
                  ? `${t.hiring.awaitingStill(missing.length)} ${t.hiring.missingList}: ${missing.map((field) => t.hiring.labels[field]).join(lang === "ar" ? "، " : ", ")}.`
                  : workRecord.date
                    ? t.workRecord.awaitingPromised(letterDate(workRecord.date, lang))
                    : t.hiring.awaitingDone}
              </span>
            </p>
            <p className="mt-3 text-[13px] leading-relaxed text-[#69757e]">{t.hiring.hint}</p>
          </div>
          <div className="mt-5 px-5 sm:px-7">
            <DocumentList
              docs={documents.docs}
              gender={view.gender}
              highlight
              onPick={(field, file) => void pick(field, file)}
              workRecordChoice={
                view.workRecordWindow ? (
                  <WorkRecordDateChoice
                    error={workRecord.error ? translateMessage(lang, workRecord.error) : undefined}
                    onChange={setWorkRecordDate}
                    value={workRecordDate}
                    window={view.workRecordWindow}
                  />
                ) : null
              }
              workRecordDue={workRecord.date}
            />
          </div>
          <div className="px-5 pb-7 pt-6 sm:px-7">
            {failure ? (
              <p className="mb-5 flex items-start gap-3 border border-[#b91c1c] bg-white px-4 py-3 text-sm leading-relaxed text-[#b91c1c]" role="alert">
                <span aria-hidden className="mt-[6px] h-1.5 w-1.5 shrink-0 bg-[#b91c1c]" />
                <span className="min-w-0">{failure}</span>
              </p>
            ) : null}
            <button
              className="jf-no-print flex h-14 w-full items-center justify-between gap-4 rounded-none border border-[#0879b8] bg-[#0879b8] px-6 text-start text-[11.5px] font-bold uppercase tracking-[0.2em] text-white transition-colors hover:bg-white hover:text-[#0879b8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111820] disabled:cursor-not-allowed disabled:border-[#cdd6dc] disabled:bg-[#e1e7eb] disabled:text-[#69757e] rtl:text-[15px] rtl:normal-case rtl:tracking-normal"
              disabled={busy || missing.length > 0}
              onClick={() => void complete()}
              type="button"
            >
              <span className="min-w-0">{busy ? t.hiring.completing : t.hiring.complete}</span>
              <span aria-hidden className="shrink-0 text-lg">
                {lang === "ar" ? "←" : "→"}
              </span>
            </button>
          </div>
        </section>
      </main>
      <SatoFooter />
    </>
  );
}

/**
 * Hired on a day he gave for his work record (owner, 2026-12-17): the same link takes that one document
 * until it arrives, then reads as completed like any other.
 */
export function JoiningWorkRecordPage({ token, view }: { token: string; view: WorkRecordView }) {
  return (
    <SatoShell>
      <JoiningWorkRecord token={token} view={view} />
    </SatoShell>
  );
}

function JoiningWorkRecord({ token, view }: { token: string; view: WorkRecordView }) {
  const { lang, t } = useCopy();
  const documents = useJoiningDocuments(token, []);
  const received = Boolean(documents.docs[JOINING_WORK_RECORD_FIELD]?.fileName);
  const due = letterDate(view.dueDate, lang);
  const card: BandCard = {
    meta: view.reference,
    rows: [
      { label: t.card.position, value: view.jobTitle || t.pending },
      { label: t.card.documentsDue, value: letterDate(view.dueDate, lang, "short") },
    ],
    title: t.card.yourOffer,
  };
  return (
    <>
      <SatoBand card={card} eyebrow={t.hiring.awaitingEyebrow} subtitle={received ? t.workRecord.lateDone : t.workRecord.lateSubtitle} title={t.band.welcome(view.salutationName)} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-8 lg:py-14">
        <section className="jf-rise relative mx-auto max-w-3xl border border-[#111820] bg-white" style={delay(200)}>
          <FrameTicks />
          <header className="px-5 pb-5 pt-6 sm:px-7 sm:pt-7" role="status">
            <Eyebrow>{t.hiring.labels.workRecord}</Eyebrow>
            <h2 className="mt-3 text-[24px] font-bold leading-[1.15] tracking-[-0.015em] text-[#111820] sm:text-[30px] rtl:leading-[1.35] rtl:tracking-normal">{received ? t.workRecord.lateDone : t.workRecord.lateHeading}</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-[#45515a]">{received ? t.workRecord.lateDoneBody : t.workRecord.lateBody(due)}</p>
            {received ? null : <p className="mt-3 text-[13px] leading-relaxed text-[#69757e]">{t.hiring.hint}</p>}
          </header>
          {received ? null : (
            <ul className="border-t border-[#e9eef1]">
              <DocumentRow
                due={view.dueDate}
                field={JOINING_WORK_RECORD_FIELD}
                highlight={false}
                label={t.hiring.labels.workRecord}
                need="required"
                onPick={(file) => void documents.upload(JOINING_WORK_RECORD_FIELD, file)}
                state={documents.docs[JOINING_WORK_RECORD_FIELD]}
              />
            </ul>
          )}
        </section>
      </main>
      <SatoFooter />
    </>
  );
}

export function JoiningFormPage({ token, view }: { token: string; view: OpenView }) {
  return (
    <SatoShell>
      <JoiningForm token={token} view={view} />
    </SatoShell>
  );
}

function JoiningForm({ token, view }: { token: string; view: OpenView }) {
  const { lang, t } = useCopy();
  const { job, offer, pay, residence } = view;
  const hasAreaList = residence.areaOptions.length > 0;

  const [answers, setAnswers] = useState<JoiningFormAnswers>({
    birthDate: "",
    education: "",
    educationOther: "",
    fullName: offer.candidateName,
    fullNameAr: "",
    gender: "",
    medicalInsurance: "",
    mobileNumber: "",
    nationalId: "",
    personalEmail: offer.candidateEmail,
    postponeChoice: "",
    postponeDaysOther: "",
    residenceAddress: "",
    residenceArea: "",
    residenceAreaOther: "",
    residenceCity: residence.defaultCity ?? "",
    workRecordDate: "",
  });
  const [photos, setPhotos] = useState<Record<JoiningFormUploadField, Photo | null>>({ idBack: null, idFront: null, photo: null });
  const [preparing, setPreparing] = useState<Partial<Record<JoiningFormUploadField, boolean>>>({});
  const [serverErrors, setServerErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  // Set by the first press of Submit: the hiring-document slots light up then, not when the insurance
  // question happens to be touched.
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [fromId, setFromId] = useState<{ birthDate: boolean; gender: boolean }>({ birthDate: false, gender: false });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const documents = useJoiningDocuments(token, view.documents.uploaded);

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // The page's own check, run on every keystroke — shown for a field once it has been left, and for
  // every field once Submit is pressed. The server runs the same functions and has the last word.
  const recognised = readEgyptianNationalId(answers.nationalId);
  // Which required hiring documents are still missing follows the gender the ID gives — a man also owes
  // his military certificate (until the ID is read it is counted, as the server would).
  const absentDocuments = missingRequiredDocuments(recognised?.gender ?? null, documents.uploaded);
  // The work record alone may be given a day instead, and then no longer holds the hire (owner, 2026-12-17).
  const workRecordMissing = absentDocuments.includes(JOINING_WORK_RECORD_FIELD);
  const workRecord = workRecordMissing ? validateWorkRecordDate(answers.workRecordDate, view.workRecordWindow) : { date: null };
  const missingDocuments = documentsHoldingHire(absentDocuments, workRecord.date);
  const missingCount = missingDocuments.length;
  const formErrors = useMemo(() => {
    const answerErrors = validateJoiningForm(answers, { residenceAreaOptions: residence.areaOptions, todayIso: today }).errors;
    const photoErrors = validateJoiningIdPhotos({
      idBack: photos.idBack ? { contentType: photos.idBack.file.type, size: photos.idBack.file.size } : null,
      idFront: photos.idFront ? { contentType: photos.idFront.file.type, size: photos.idFront.file.size } : null,
    });
    const facePhotoError = validateJoiningFacePhoto(photos.photo ? { contentType: photos.photo.file.type, size: photos.photo.file.size } : null);
    return { ...answerErrors, ...photoErrors, ...(facePhotoError ? { photo: facePhotoError } : {}) } as Partial<Record<FieldKey, string>>;
  }, [answers, photos, residence.areaOptions, today]);
  // How long to postpone is asked only while a required document is missing — outside the memo, since
  // it follows the uploads as well as the answers.
  const live: Partial<Record<FieldKey, string>> = {
    ...formErrors,
    ...(workRecord.error ? { workRecordDate: workRecord.error } : {}),
    ...validateJoiningPostponement(answers, missingCount).errors,
  };
  const required = requiredFields(answers, hasAreaList, missingCount, workRecordMissing);
  const filled = (field: FieldKey) =>
    field === "idFront" || field === "idBack" || field === JOINING_FORM_FACE_PHOTO_FIELD
      ? Boolean(photos[field])
      : Boolean(String(answers[field] ?? "").trim());
  const complete = required.filter((field) => filled(field) && !live[field]).length;
  const percent = Math.round((complete / required.length) * 100);

  function errorFor(field: FieldKey): string | undefined {
    const message = serverErrors[field] ?? (touched[field] ? live[field] : undefined);
    return message ? translateMessage(lang, message) : undefined;
  }

  function leave(field: FieldKey) {
    setTouched((current) => (current[field] ? current : { ...current, [field]: true }));
  }

  function set<K extends JoiningFormField>(key: K, value: string) {
    setAnswers((current) => ({ ...current, [key]: value }));
    setServerErrors((current) => (current[key] ? { ...current, [key]: undefined } : current));
    if (key === "birthDate" || key === "gender") setFromId((current) => ({ ...current, [key]: false }));
  }

  // The national ID already states the date of birth and the gender — fill both the moment it is
  // complete, so the candidate only confirms them. Either can still be changed; the check then says
  // they differ from the ID.
  function setNationalId(raw: string) {
    set("nationalId", raw);
    const read = readEgyptianNationalId(raw);
    if (!read) return;
    const fills = { birthDate: !answers.birthDate, gender: !answers.gender };
    setFromId((current) => ({ birthDate: current.birthDate || fills.birthDate, gender: current.gender || fills.gender }));
    setAnswers((current) => ({
      ...current,
      birthDate: current.birthDate || read.birthDate,
      // Never asked any more (owner, 2026-12-09): the ID's gender, always.
      gender: read.gender,
      nationalId: raw,
    }));
  }

  // The cascade: the area chosen picks its governorate when that is recognisable.
  function setResidenceArea(value: string) {
    set("residenceArea", value);
    const city = residence.cityByArea[value];
    if (city) setAnswers((current) => ({ ...current, residenceArea: value, residenceCity: city }));
  }

  async function pickPhoto(field: JoiningFormUploadField, file: File) {
    setPreparing((current) => ({ ...current, [field]: true }));
    const prepared = await preparePhoto(file, field === "idFront" ? "national-id-front" : field === "idBack" ? "national-id-back" : "photo");
    // A photo nothing could open is never kept: no broken tile, and the message names the camera.
    const kept = "file" in prepared ? { file: prepared.file, url: URL.createObjectURL(prepared.file) } : null;
    setPhotos((current) => {
      const previous = current[field];
      if (previous) URL.revokeObjectURL(previous.url);
      return { ...current, [field]: kept };
    });
    setPreparing((current) => ({ ...current, [field]: false }));
    setServerErrors((current) => ({ ...current, [field]: kept ? undefined : JOINING_FORM_PHOTO_UNREADABLE }));
    leave(field);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFailure(null);
    setSubmitAttempted(true);
    // The optional photo never blocks by being absent — only by being the wrong kind of file.
    const checked: FieldKey[] = live.photo ? [JOINING_FORM_FACE_PHOTO_FIELD, ...required] : required;
    if (checked.some((field) => live[field] || (field !== JOINING_FORM_FACE_PHOTO_FIELD && !filled(field)))) {
      setTouched(Object.fromEntries(checked.map((field) => [field, true])));
      const first = checked.find((field) => live[field] || (field !== JOINING_FORM_FACE_PHOTO_FIELD && !filled(field)));
      if (first) document.getElementById(`jf-${first}`)?.focus();
      setFailure(t.failure.attention);
      return;
    }
    setBusy(true);
    try {
      // Multipart: the answers as one JSON field, and the photos beside them. No content-type
      // header — the browser writes the multipart boundary itself.
      const body = new FormData();
      body.append("answers", JSON.stringify(answers));
      if (photos.idFront) body.append("idFront", photos.idFront.file);
      if (photos.idBack) body.append("idBack", photos.idBack.file);
      if (photos.photo) body.append("photo", photos.photo.file);
      const response = await fetch(`/api/public/offer-acceptance/${encodeURIComponent(token)}`, { body, method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as {
        errors?: Partial<Record<FieldKey, string>>;
        hrId?: string;
        message?: string;
        ok?: boolean;
        pending?: boolean;
        satoEmail?: string | null;
        satoEmailReason?: string | null;
        workRecordDue?: string | null;
      };
      if (response.ok && payload.ok && payload.pending) {
        // Accepted with a document missing: the server now serves the documents page for this link.
        window.location.reload();
        return;
      }
      if (response.ok && payload.ok && payload.hrId) {
        setDone({ hrId: payload.hrId, satoEmail: payload.satoEmail ?? null, satoEmailReason: payload.satoEmailReason ?? null, workRecordDue: payload.workRecordDue ?? null });
        window.scrollTo({ behavior: "smooth", top: 0 });
        return;
      }
      if (payload.errors) setServerErrors(payload.errors);
      setFailure(payload.message ? translateMessage(lang, payload.message) : t.failure.server);
    } catch {
      setFailure(t.failure.network);
    } finally {
      setBusy(false);
    }
  }

  if (done) return <JoiningFormDone done={done} view={view} />;

  const ref = (field: JoiningFormField) => `jf-${field}`;
  const aria = (field: JoiningFormField, hasMessage: boolean) => ({
    "aria-describedby": hasMessage ? `${ref(field)}-message` : undefined,
    "aria-invalid": errorFor(field) ? true : undefined,
    id: ref(field),
    onBlur: () => leave(field),
  });

  const sato = job.satoEmail
    ? { ltr: true, tag: t.position.createdOnSubmit, value: job.satoEmail }
    : { ltr: false, tag: undefined, value: t.position.satoEmailPending(lang === "ar" ? null : job.satoEmailReason) };
  const offerRows: BandRow[] = [
    { label: t.card.position, value: job.jobTitle || t.pending },
    { label: t.card.startDate, value: letterDate(job.hireDate, lang, "short") },
    ...(pay ? [{ label: t.card.netMonthly, value: money(pay.netSalary, lang) }] : []),
    { label: t.card.contract, value: job.contractType || t.pending },
  ];
  const first = pay ? 3 : 2;
  const detailsIndex = String(first).padStart(2, "0");
  const documentsIndex = String(first + 1).padStart(2, "0");
  const insuranceIndex = String(first + 2).padStart(2, "0");
  const acceptIndex = String(first + 3).padStart(2, "0");
  const detailsDone = complete === required.length;
  const steps: RailStep[] = [
    { index: "01", state: "done", status: t.rail.setByOffer, title: t.position.title },
    ...(pay ? [{ index: "02", state: "done" as const, status: t.rail.setByOffer, title: t.package.title }] : []),
    {
      index: detailsIndex,
      state: detailsDone ? "done" : "active",
      status: t.rail.complete(complete, required.length),
      title: t.details.title,
    },
    {
      index: documentsIndex,
      state: missingDocuments.length ? "active" : "done",
      status: missingDocuments.length ? t.hiring.awaitingStill(missingDocuments.length) : t.hiring.awaitingDone,
      title: t.hiring.title,
    },
    {
      index: insuranceIndex,
      state: answers.medicalInsurance ? "done" : "active",
      status: answers.medicalInsurance ? t.insurance.answered : t.insurance.notAnswered,
      title: t.insurance.title,
    },
    {
      index: acceptIndex,
      state: detailsDone ? "active" : "waiting",
      status: detailsDone ? t.rail.ready : t.rail.afterDetails,
      title: t.accept.title,
    },
  ];
  const optionLabel = (option: string) => (lang === "ar" ? AR_EDUCATION[option] ?? option : option);

  return (
    <>
      <SatoBand
        card={{ meta: offer.reference, rows: offerRows, title: t.card.yourOffer }}
        eyebrow={t.band.eyebrow}
        subtitle={t.band.subtitle}
        title={t.band.welcome(offer.salutationName)}
      />

      {/* The progress rail: how much of the form is done, held at the top while scrolling. */}
      <div className="jf-no-print sticky top-0 z-30 border-b border-[#dde4e8] bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-2.5 sm:px-8">
          <p className={`${micro} text-[#111820]`}>
            {t.rail.yourDetails} <span className="text-[#8a959d]">·</span>{" "}
            <span className="tabular-nums text-[#0879b8]">{t.rail.count(complete, required.length)}</span>
          </p>
          <p className={`${micro} hidden text-[#8a959d] sm:block`}>{t.rail.acceptance}</p>
        </div>
        <div aria-hidden className="h-[3px] bg-[#e1e7eb]">
          <div className="jf-fill h-full bg-[#0879b8]" style={{ width: `${percent}%` }} />
        </div>
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-8 lg:py-14">
        <div className="lg:grid lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-12">
          <aside className="jf-no-print hidden lg:block">
            <StepRail steps={steps} />
          </aside>

          <div className="min-w-0 space-y-8">
            <div className="jf-rise border-s-[3px] border-[#0879b8] bg-white px-5 py-4 sm:px-6" style={delay(180)}>
              <p className="text-[15px] leading-relaxed">
                {t.intro.lead} <strong className="font-semibold text-[#111820]">{t.intro.accept}</strong> {t.intro.tail}
              </p>
            </div>

            <Section delay={240} flush index="01" note={t.position.note} title={t.position.title}>
              <DataTable
                caption={t.position.title}
                groups={[
                  {
                    rows: [
                      { label: t.position.jobPosition, value: job.jobTitle },
                      { label: t.position.department, value: job.departmentName },
                      { label: t.position.line, value: job.lineName },
                      { label: t.position.contractType, value: job.contractType },
                    ],
                    title: t.position.role,
                  },
                  {
                    rows: [
                      { label: t.position.area, value: job.areaName },
                      { label: t.position.region, value: job.regionName },
                      {
                        label: t.position.manager,
                        note: job.managerName && job.managerHrId ? t.position.managerHrId(job.managerHrId) : null,
                        value: job.managerName ?? job.managerHrId,
                      },
                      { label: t.position.hireDate, value: job.hireDate ? letterDate(job.hireDate, lang) : null },
                    ],
                    title: t.position.whereYouWork,
                  },
                  {
                    rows: [
                      { label: t.position.hrId, tag: job.hrIdPreview ? t.position.confirmedOnSubmit : undefined, value: job.hrIdPreview },
                      { label: t.position.satoEmail, ltr: sato.ltr, tag: sato.tag, value: sato.value },
                    ],
                    title: t.position.accounts,
                  },
                ]}
              />
            </Section>

            {pay ? (
              <Section delay={300} flush index="02" note={t.package.note} title={t.package.title}>
                <div className="-mx-5 sm:-mx-7">
                  <table className="w-full table-fixed border-collapse text-start">
                    <caption className="sr-only">{t.package.title}</caption>
                    <colgroup>
                      <col />
                      <col className="w-[48%] sm:w-[40%]" />
                    </colgroup>
                    <thead>
                      <tr className="border-b border-[#111820]">
                        <th className={`${micro} pb-2.5 ps-5 text-start text-[#0879b8] sm:ps-7`} scope="col">
                          {t.package.component}
                        </th>
                        <th className={`${micro} pb-2.5 pe-5 text-end text-[#0879b8] sm:pe-7`} scope="col">
                          {t.package.monthly}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(
                        [
                          [t.package.base, pay.baseSalary],
                          [t.package.basic, pay.basicSalary],
                          [t.package.fuel, pay.fuelAllowance],
                          [t.package.extraCostOfLiving, pay.extraCostOfLiving],
                          [t.package.gross, pay.grossSalary],
                        ] as const
                      ).map(([label, amount], index) => (
                        <tr className={`border-b border-[#e9eef1] ${index % 2 ? "bg-[#f4f7f9]" : "bg-white"}`} key={label}>
                          <th className="py-3.5 pe-3 ps-5 text-start text-[15px] font-normal leading-snug sm:ps-7" scope="row">
                            {label}
                          </th>
                          <td className="py-3.5 pe-5 text-end text-[15px] font-semibold leading-snug tabular-nums text-[#111820] sm:pe-7">
                            {money(amount, lang)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-[#111820] text-white">
                        <th className="py-5 pe-3 ps-5 text-start align-middle sm:ps-7" scope="row">
                          <span className={`${micro} block text-[#5db7e8]`}>{t.package.net}</span>
                          <span className="mt-1 block text-[12.5px] font-normal leading-snug text-[#9aa6af]">{t.package.netNote}</span>
                        </th>
                        <td className="py-5 pe-5 text-end align-middle text-[22px] font-bold leading-none tabular-nums sm:pe-7 sm:text-[30px]">
                          {money(pay.netSalary, lang)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </Section>
            ) : null}

            <form noValidate onSubmit={submit}>
              <div className="space-y-8">
                <Section delay={360} index={detailsIndex} note={t.details.note} title={t.details.title}>
                  <div className="space-y-8">
                    <div className="space-y-5">
                      <GroupLabel>{t.details.groups.identity}</GroupLabel>
                      <Field error={errorFor("fullName")} hint={t.details.fullNameHint} htmlFor={ref("fullName")} label={t.details.fullName}>
                        <input autoComplete="name" className={controlClass(Boolean(errorFor("fullName")), LTR_INPUT)} dir="ltr" onChange={(e) => set("fullName", e.target.value)} value={answers.fullName} {...aria("fullName", true)} />
                      </Field>
                      <Field error={errorFor("fullNameAr")} hint={t.details.fullNameArHint} htmlFor={ref("fullNameAr")} label={t.details.fullNameAr}>
                        <input autoComplete="off" className={controlClass(Boolean(errorFor("fullNameAr")))} dir="rtl" lang="ar" onChange={(e) => set("fullNameAr", e.target.value)} value={answers.fullNameAr} {...aria("fullNameAr", true)} />
                      </Field>
                      <Field
                        error={errorFor("nationalId")}
                        hint={
                          recognised
                            ? t.details.recognised(letterDate(recognised.birthDate, lang), genderLabel(recognised.gender, lang).toLowerCase())
                            : t.details.nationalIdHint
                        }
                        hintTone={recognised ? "confirm" : "quiet"}
                        htmlFor={ref("nationalId")}
                        label={t.details.nationalId}
                      >
                        <input
                          autoComplete="off"
                          className={controlClass(Boolean(errorFor("nationalId")), `tabular-nums tracking-[0.08em] ${LTR_INPUT}`)}
                          dir="ltr"
                          inputMode="numeric"
                          maxLength={20}
                          onChange={(e) => setNationalId(e.target.value)}
                          placeholder={t.details.nationalIdPlaceholder}
                          value={answers.nationalId}
                          {...aria("nationalId", true)}
                        />
                      </Field>
                      <div className="grid gap-5 sm:grid-cols-2">
                        {/* The gender is read from the national ID, never asked (owner, 2026-12-09). */}
                        <div className="min-w-0">
                          <div className="flex items-center justify-between gap-3">
                            <p className={`${micro} block text-[#111820]`}>{t.details.gender}</p>
                            {recognised ? <Tag>{t.details.fromId}</Tag> : null}
                          </div>
                          <p className={`mt-2 flex min-h-12 items-center border border-[#e1e7eb] bg-[#f7f9fa] px-4 text-[15px] leading-snug ${recognised ? "font-semibold text-[#111820]" : "text-[#8a959d]"}`}>
                            {recognised ? genderLabel(recognised.gender, lang) : t.details.genderFromId}
                          </p>
                        </div>
                        <Field error={errorFor("birthDate")} htmlFor={ref("birthDate")} label={t.details.birthDate} tag={fromId.birthDate && answers.birthDate ? t.details.fromId : undefined}>
                          <input className={controlClass(Boolean(errorFor("birthDate")), LTR_INPUT)} dir="ltr" max={today} onChange={(e) => set("birthDate", e.target.value)} type="date" value={answers.birthDate} {...aria("birthDate", Boolean(errorFor("birthDate")))} />
                        </Field>
                      </div>
                    </div>

                    <div className="space-y-5">
                      <GroupLabel>{t.details.groups.photo}</GroupLabel>
                      <p className="-mt-1 text-[13px] leading-relaxed text-[#69757e]">{t.facePhoto.hint}</p>
                      <IdPhotoTile
                        busy={Boolean(preparing[JOINING_FORM_FACE_PHOTO_FIELD])}
                        error={errorFor(JOINING_FORM_FACE_PHOTO_FIELD)}
                        field={JOINING_FORM_FACE_PHOTO_FIELD}
                        label={t.facePhoto.label}
                        onPick={(file) => void pickPhoto(JOINING_FORM_FACE_PHOTO_FIELD, file)}
                        photo={photos[JOINING_FORM_FACE_PHOTO_FIELD]}
                        portrait
                        tag={t.facePhoto.optional}
                      />
                    </div>

                    <div className="space-y-5">
                      <GroupLabel>{t.details.groups.photos}</GroupLabel>
                      <p className="-mt-1 text-[13px] leading-relaxed text-[#69757e]">{t.photos.hint}</p>
                      <div className="grid gap-5 sm:grid-cols-2">
                        {JOINING_FORM_PHOTO_FIELDS.map((field) => (
                          <IdPhotoTile
                            busy={Boolean(preparing[field])}
                            error={errorFor(field)}
                            field={field}
                            key={field}
                            label={field === "idFront" ? t.photos.front : t.photos.back}
                            onPick={(file) => void pickPhoto(field, file)}
                            photo={photos[field]}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="space-y-5">
                      <GroupLabel>{t.details.groups.contact}</GroupLabel>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field error={errorFor("mobileNumber")} htmlFor={ref("mobileNumber")} label={t.details.mobile}>
                          <input autoComplete="tel" className={controlClass(Boolean(errorFor("mobileNumber")), `tabular-nums ${LTR_INPUT}`)} dir="ltr" inputMode="tel" onChange={(e) => set("mobileNumber", e.target.value)} placeholder="01XXXXXXXXX" type="tel" value={answers.mobileNumber} {...aria("mobileNumber", Boolean(errorFor("mobileNumber")))} />
                        </Field>
                        <Field error={errorFor("personalEmail")} htmlFor={ref("personalEmail")} label={t.details.personalEmail}>
                          <input autoComplete="email" className={controlClass(Boolean(errorFor("personalEmail")), LTR_INPUT)} dir="ltr" inputMode="email" onChange={(e) => set("personalEmail", e.target.value)} type="email" value={answers.personalEmail} {...aria("personalEmail", Boolean(errorFor("personalEmail")))} />
                        </Field>
                      </div>
                    </div>

                    <div className="space-y-5">
                      <GroupLabel>{t.details.groups.education}</GroupLabel>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field error={errorFor("education")} htmlFor={ref("education")} label={t.details.education}>
                          <select className={controlClass(Boolean(errorFor("education")), "pe-10")} onChange={(e) => set("education", e.target.value)} style={selectStyle(lang)} value={answers.education} {...aria("education", Boolean(errorFor("education")))}>
                            <option value="">{t.details.educationChoose}</option>
                            {JOINING_FORM_EDUCATION_OPTIONS.map((option) => (
                              <option key={option} value={option}>
                                {optionLabel(option)}
                              </option>
                            ))}
                          </select>
                        </Field>
                        {answers.education === "Other" ? (
                          <Field error={errorFor("educationOther")} htmlFor={ref("educationOther")} label={t.details.educationOther}>
                            <input className={controlClass(Boolean(errorFor("educationOther")))} dir="auto" onChange={(e) => set("educationOther", e.target.value)} value={answers.educationOther} {...aria("educationOther", Boolean(errorFor("educationOther")))} />
                          </Field>
                        ) : null}
                      </div>
                    </div>

                    <div className="space-y-5">
                      <GroupLabel>{t.details.groups.residence}</GroupLabel>
                      <div className="grid gap-5 sm:grid-cols-2">
                        <Field error={errorFor("residenceArea")} htmlFor={ref("residenceArea")} label={t.details.area}>
                          {hasAreaList ? (
                            <select className={controlClass(Boolean(errorFor("residenceArea")), "pe-10")} onChange={(e) => setResidenceArea(e.target.value)} style={selectStyle(lang)} value={answers.residenceArea} {...aria("residenceArea", Boolean(errorFor("residenceArea")))}>
                              <option value="">{t.details.areaChoose}</option>
                              {residence.areaOptions.map((name) => (
                                <option key={name} value={name}>
                                  {name}
                                </option>
                              ))}
                              <option value={JOINING_FORM_OTHER_AREA}>{t.details.areaNotListed}</option>
                            </select>
                          ) : (
                            <input className={controlClass(Boolean(errorFor("residenceArea")))} dir="auto" onChange={(e) => set("residenceArea", e.target.value)} placeholder={t.details.areaPlaceholder} value={answers.residenceArea} {...aria("residenceArea", Boolean(errorFor("residenceArea")))} />
                          )}
                        </Field>
                        <Field error={errorFor("residenceCity")} htmlFor={ref("residenceCity")} label={t.details.city}>
                          <select className={controlClass(Boolean(errorFor("residenceCity")), "pe-10")} onChange={(e) => set("residenceCity", e.target.value)} style={selectStyle(lang)} value={answers.residenceCity} {...aria("residenceCity", Boolean(errorFor("residenceCity")))}>
                            <option value="">{t.details.cityChoose}</option>
                            {JOINING_FORM_GOVERNORATES.map((option) => (
                              <option key={option.value} value={option.value}>
                                {lang === "ar" ? option.value : option.label}
                              </option>
                            ))}
                          </select>
                        </Field>
                      </div>
                      {hasAreaList && answers.residenceArea === JOINING_FORM_OTHER_AREA ? (
                        <Field error={errorFor("residenceAreaOther")} htmlFor={ref("residenceAreaOther")} label={t.details.areaOther}>
                          <input className={controlClass(Boolean(errorFor("residenceAreaOther")))} dir="auto" onChange={(e) => set("residenceAreaOther", e.target.value)} placeholder={t.details.areaPlaceholder} value={answers.residenceAreaOther} {...aria("residenceAreaOther", Boolean(errorFor("residenceAreaOther")))} />
                        </Field>
                      ) : null}
                      <Field error={errorFor("residenceAddress")} htmlFor={ref("residenceAddress")} label={t.details.address}>
                        <textarea
                          className={controlClass(Boolean(errorFor("residenceAddress")), "h-auto min-h-[96px] py-3 leading-relaxed")}
                          dir="auto"
                          onChange={(e) => set("residenceAddress", e.target.value)}
                          placeholder={t.details.addressPlaceholder}
                          rows={3}
                          value={answers.residenceAddress}
                          {...aria("residenceAddress", Boolean(errorFor("residenceAddress")))}
                        />
                      </Field>
                    </div>
                  </div>
                </Section>

                <Section delay={390} index={documentsIndex} note={t.hiring.note} title={t.hiring.title}>
                  <p className="text-[13px] leading-relaxed text-[#69757e]">{t.hiring.hint}</p>
                  <p className="mt-2 text-[13px] leading-relaxed text-[#69757e]">{t.hiring.idPhotosNote}</p>
                  <div className="mt-5">
                    <DocumentList
                      docs={documents.docs}
                      gender={recognised?.gender ?? null}
                      highlight={submitAttempted}
                      onPick={(field, file) => void documents.upload(field, file)}
                      workRecordChoice={
                        view.workRecordWindow ? (
                          <WorkRecordDateChoice
                            error={errorFor("workRecordDate")}
                            onBlur={() => leave("workRecordDate")}
                            onChange={(value) => set("workRecordDate", value)}
                            value={answers.workRecordDate}
                            window={view.workRecordWindow}
                          />
                        ) : null
                      }
                      workRecordDue={workRecord.date}
                    />
                  </div>
                  {missingDocuments.length > 0 ? (
                    <div className="mt-7 space-y-4">
                      <GroupLabel>{t.hiring.postponeTitle}</GroupLabel>
                      <p className="text-[14px] leading-relaxed text-[#45515a]">
                        {t.hiring.postponeHint}{" "}
                        {workRecordMissing && view.workRecordWindow && !workRecord.date ? `${t.workRecord.postponeHint} ` : null}
                        <span className="font-semibold text-[#b91c1c]">
                          {t.hiring.missingList}: {missingDocuments.map((field) => t.hiring.labels[field]).join(lang === "ar" ? "، " : ", ")}.
                        </span>
                      </p>
                      <div aria-describedby={errorFor("postponeChoice") ? `${ref("postponeChoice")}-message` : undefined} className="grid gap-2 sm:grid-cols-2" role="radiogroup">
                        {JOINING_POSTPONE_CHOICES.map((choice, index) => (
                          <ChoiceOption
                            checked={answers.postponeChoice === choice}
                            id={index === 0 ? ref("postponeChoice") : undefined}
                            key={choice}
                            label={choice === "2" ? t.hiring.postponeTwo : choice === "5" ? t.hiring.postponeFive : choice === "7" ? t.hiring.postponeWeek : t.hiring.postponeOther}
                            name="postponeChoice"
                            onChange={(value) => {
                              set("postponeChoice", value);
                              leave("postponeChoice");
                            }}
                            value={choice}
                          />
                        ))}
                      </div>
                      <Message error={errorFor("postponeChoice")} id={ref("postponeChoice")} />
                      {answers.postponeChoice === "other" ? (
                        <Field error={errorFor("postponeDaysOther")} htmlFor={ref("postponeDaysOther")} label={t.hiring.postponeOtherLabel}>
                          <input className={controlClass(Boolean(errorFor("postponeDaysOther")), `tabular-nums ${LTR_INPUT}`)} dir="ltr" inputMode="numeric" maxLength={2} onChange={(e) => set("postponeDaysOther", e.target.value)} value={answers.postponeDaysOther} {...aria("postponeDaysOther", Boolean(errorFor("postponeDaysOther")))} />
                        </Field>
                      ) : null}
                    </div>
                  ) : null}
                </Section>

                <Section delay={405} index={insuranceIndex} note={t.insurance.hint} title={t.insurance.title}>
                  <p className={`${micro} text-[#111820]`}>{t.insurance.question}</p>
                  <div aria-describedby={errorFor("medicalInsurance") ? `${ref("medicalInsurance")}-message` : undefined} className="mt-3 grid gap-2 sm:grid-cols-2" role="radiogroup">
                    {(["yes", "no"] as const).map((choice, index) => (
                      <ChoiceOption
                        checked={answers.medicalInsurance === choice}
                        id={index === 0 ? ref("medicalInsurance") : undefined}
                        key={choice}
                        label={choice === "yes" ? t.insurance.yes : t.insurance.no}
                        name="medicalInsurance"
                        onChange={(value) => {
                          set("medicalInsurance", value);
                          leave("medicalInsurance");
                        }}
                        value={choice}
                      />
                    ))}
                  </div>
                  <Message error={errorFor("medicalInsurance")} id={ref("medicalInsurance")} />
                </Section>

                <Section delay={420} framed index={acceptIndex} title={t.accept.title}>

                  <DataTable caption={t.accept.caption} groups={[{ rows: offerRows, title: t.accept.caption }]} />
                  <p className="mt-6 text-[15px] leading-relaxed">{t.accept.confirm}</p>

                  {failure ? (
                    <p className="mt-5 flex items-start gap-3 border border-[#b91c1c] bg-white px-4 py-3 text-sm leading-relaxed text-[#b91c1c]" role="alert">
                      <span aria-hidden className="mt-[6px] h-1.5 w-1.5 shrink-0 bg-[#b91c1c]" />
                      <span className="min-w-0">{failure}</span>
                    </p>
                  ) : null}

                  {/* The website's button: micro type, and a white wipe on hover from the reading start. */}
                  <button
                    className="jf-no-print group relative mt-6 flex h-14 w-full items-center justify-between gap-4 overflow-hidden rounded-none border border-[#0879b8] bg-[#0879b8] px-6 text-start text-[11.5px] font-bold uppercase tracking-[0.2em] text-white transition-colors duration-500 before:absolute before:inset-0 before:origin-left before:scale-x-0 before:bg-white before:transition-transform before:duration-500 before:ease-[cubic-bezier(.16,1,.3,1)] hover:text-[#0879b8] hover:before:scale-x-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#111820] disabled:cursor-wait disabled:border-[#111820] disabled:bg-[#111820] disabled:text-white disabled:before:hidden rtl:text-[15px] rtl:normal-case rtl:tracking-normal rtl:before:origin-right"
                    disabled={busy}
                    type="submit"
                  >
                    <span className="relative min-w-0">{busy ? t.accept.busy : t.accept.button}</span>
                    <span aria-hidden className="relative shrink-0 text-lg transition-transform duration-300 group-hover:translate-x-1 group-disabled:translate-x-0 rtl:group-hover:-translate-x-1">
                      {lang === "ar" ? "←" : "→"}
                    </span>
                    {busy ? (
                      <span aria-hidden className="absolute inset-x-0 bottom-0 h-[3px] overflow-hidden bg-white/15">
                        <span className="jf-run block h-full w-1/4 bg-[#5db7e8]" />
                      </span>
                    ) : null}
                  </button>
                  <p className="mt-3 text-[13px] leading-relaxed text-[#69757e]">
                    {complete < required.length ? t.accept.remaining(required.length - complete) : t.accept.done}
                  </p>
                </Section>
              </div>
            </form>
          </div>
        </div>
      </main>
      <SatoFooter />
    </>
  );
}
