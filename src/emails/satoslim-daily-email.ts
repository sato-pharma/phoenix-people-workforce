// ─────────────────────────────────────────────────────────────────────────────
// THE SATOSLIM DAILY EMAIL, IN SATOSLIM'S OWN IDENTITY.
//
// Owner, 10 Dec 2026: "make a new identity for the Satoslim to be sent to the email with it … very premium
// polished, and of course any table is a zebra table". Every other Phoenix email wears the shared layout
// (src/emails/phoenix-email-layout.tsx); this one wears the product's own dress, taken from its box:
//
//   FOREST  #276a05  the box's deep green swirl: the top bar, the date band, table heads, the button.
//   LIME    #a0d106  the box's bright green: the headline figures' rule and the seam.
//   GARCINIA #fad50e the fruit's yellow: the other half of the seam, and nothing else.
//   INK     #101a0b  the wordmark's near-black, on white — "Satoslim" is set as text, as on the box.
//
// The box itself sits in the masthead (public/brand/satoslim-email/satoslim-box.png, cut from the owner's own
// pack picture on a white ground). Every word and figure is HTML text.
//
// THE LOOK: flat colour, square edges, no gradient, no glow, no shadow (the owner's standing rule: nothing may
// look machine-made). Outlook-safe tables, a bulletproof square button, light only.
//
// 🔴 THE FIGURES AND TABLES REACH THE EMAIL AS {{detailsTable}}, THROUGH sanitizeEmailTemplateHtml. That
// sanitizer keeps a short list of style properties — no margin, no per-side border, no height, no display, no
// class, no valign — so every rule is a cell of its own with a `bgcolor`, the labels are upper-cased in code and
// the spacing is padding. Zebra stripes are written as BOTH `bgcolor` and `background-color` (Outlook's Word
// engine reads only the first). Pinned by tests/satoslim-daily-email.test.ts, which runs them through it.
//
// 🔴 THIS FILE IMPORTS NOTHING FROM phoenix-email-layout.tsx: the test loader swaps that module for a stub.
//
// 🔴 CONFIDENTIAL PRODUCT. The email goes only to the five people daily-report.ts names; it never carries a
// buyer's name, phone or address.
// ─────────────────────────────────────────────────────────────────────────────

import { systemDeployment, systemIdentity } from "@/config/system-settings";

import type { DailyReportFigure, DailyReportTable } from "@/lib/satoslim-orders/daily-report-content";

export const SATOSLIM_EMAIL_COLOURS = {
  forest: "#276a05",
  forestDeep: "#123a02",
  lime: "#a0d106",
  garcinia: "#fad50e",
  ink: "#101a0b",
  soft: "#5d6a55",
  hair: "#dfe7d6",
  zebra: "#f3f8e9",
  totalGround: "#e7f1d4",
  paper: "#eef2e8",
  frame: "#d3dcc8",
  onForest: "#d4e8bd",
} as const;

const C = SATOSLIM_EMAIL_COLOURS;
const SANS = "Arial, Helvetica, sans-serif";
const SERIF = "Georgia, 'Times New Roman', Times, serif";

/** Where the box picture lives in the repository (served from /brand/…). */
export const SATOSLIM_EMAIL_BOX_PATH = "public/brand/satoslim-email/satoslim-box.png";

/**
 * The box picture's absolute URL. Always the PRODUCTION domain: an email is read hours later on a phone, and
 * only a public HTTPS address loads there (the email sanitizer refuses anything else for an <img>).
 */
export function satoslimEmailBoxUrl(): string {
  return `${systemDeployment.productionUrl.replace(/\/+$/, "")}/brand/satoslim-email/satoslim-box.png`;
}

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** A colour pair the way every engine reads it: `color` and the WebKit fill that wins where both are set. */
const ink = (colour: string) => `color:${colour};-webkit-text-fill-color:${colour}`;

/** A full-width rule as its own row: the only kind of border the sanitizer lets through. */
function ruleRow(colour: string, px: number, colspan = 1): string {
  // The sanitizer's line-height takes one digit of px, which is all a rule (1–3px) needs.
  return `<tr><td colspan="${colspan}" bgcolor="${colour}" style="padding:0;background-color:${colour};font-size:1px;line-height:${px}px">&nbsp;</td></tr>`;
}

/** An empty row of `px` space. */
function spaceRow(px: number, colspan = 1): string {
  return `<tr><td colspan="${colspan}" style="padding:${px}px 0 0;font-size:1px;line-height:1px">&nbsp;</td></tr>`;
}

/**
 * One headline figure: a lime rule, the label in small capitals, the figure in Georgia, the note under it.
 * Each line is a cell of its own and never a `<p>`: where the <style> block is dropped (the Gmail app on a
 * Sato mailbox) a paragraph takes back its own 16px margins, and the sanitizer lets no `margin` through.
 * The hairline belongs to the grid's cell, not to this table, so two boxes side by side end level when one
 * note wraps on a phone.
 */
function figureTile(figure: DailyReportFigure): string {
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">`
    + ruleRow(C.lime, 3)
    + `<tr><td bgcolor="#ffffff" style="padding:16px 18px 0;background-color:#ffffff;text-align:left;${ink(C.soft)};font-family:${SANS};font-size:10px;font-weight:700;letter-spacing:2px;line-height:1.4">${escapeHtml(figure.label.toUpperCase())}</td></tr>`
    + `<tr><td bgcolor="#ffffff" style="padding:8px 18px 0;background-color:#ffffff;text-align:left;${ink(C.ink)};font-family:${SERIF};font-size:34px;font-weight:400;line-height:1.1">${escapeHtml(figure.value)}</td></tr>`
    + `<tr><td bgcolor="#ffffff" style="padding:8px 18px 18px;background-color:#ffffff;text-align:left;${ink(C.soft)};font-family:${SANS};font-size:12px;line-height:1.5">${escapeHtml(figure.note)}</td></tr>`
    + `</table>`
  );
}

/** The four headline figures, two by two (two columns stay readable on a 375px phone). */
function figureGrid(figures: DailyReportFigure[]): string {
  const pairs: DailyReportFigure[][] = [];
  for (let i = 0; i < figures.length; i += 2) pairs.push(figures.slice(i, i + 2));
  const box = (figure: DailyReportFigure) =>
    `<td valign="top" bgcolor="#ffffff" style="width:49%;padding:0;background-color:#ffffff;border:1px solid ${C.hair}">${figureTile(figure)}</td>`;
  const rows = pairs
    .map((pair, index) => {
      const cells = box(pair[0])
        + `<td style="width:2%;padding:0;font-size:1px;line-height:1px">&nbsp;</td>`
        + (pair[1] ? box(pair[1]) : `<td style="width:49%;padding:0">&nbsp;</td>`);
      return (index === 0 ? "" : spaceRow(10, 3)) + `<tr>${cells}</tr>`;
    })
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">${rows}</table>`;
}

/**
 * One zebra table: a forest head in white small capitals, white and lime-tinted rows in turn, a hairline
 * between rows, and — where the table adds up — a total line on a deeper tint under a rule in ink.
 */
export function satoslimZebraTable(table: DailyReportTable): string {
  const span = table.columns.length;
  const cell = (value: string, index: number, opts: { head?: boolean; bold?: boolean }) => {
    const column = table.columns[index];
    const align = column?.align ?? "left";
    if (opts.head) {
      return `<td style="width:${column.width};padding:11px 8px;${ink("#ffffff")};font-family:${SANS};font-size:10px;font-weight:700;letter-spacing:1.6px;line-height:1.4;text-align:${align}">${escapeHtml(value.toUpperCase())}</td>`;
    }
    return `<td dir="auto" style="width:${column?.width ?? "auto"};padding:12px 8px;${ink(C.ink)};font-family:${SANS};font-size:14px;font-weight:${opts.bold ? 700 : index === 0 ? 700 : 400};line-height:1.45;text-align:${align}">${escapeHtml(value)}</td>`;
  };
  const head = `<tr bgcolor="${C.forest}" style="background-color:${C.forest}">${table.columns.map((c, i) => cell(c.label, i, { head: true })).join("")}</tr>`;
  const body = table.rows
    .map((row, index) => {
      const ground = index % 2 === 0 ? "#ffffff" : C.zebra;
      return (index === 0 ? "" : ruleRow(C.hair, 1, span))
        + `<tr bgcolor="${ground}" style="background-color:${ground}">${row.map((value, i) => cell(value, i, {})).join("")}</tr>`;
    })
    .join("");
  const total = table.total
    ? ruleRow(C.ink, 1, span)
      + `<tr bgcolor="${C.totalGround}" style="background-color:${C.totalGround}">${table.total.map((value, i) => cell(value, i, { bold: true })).join("")}</tr>`
    : ruleRow(C.forest, 2, span);
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">`
    + `<tr><td colspan="${span}" style="padding:0 0 10px;text-align:left;${ink(C.forest)};font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:2.4px;line-height:1.4">${escapeHtml(table.title.toUpperCase())}</td></tr>`
    + head
    + body
    + total
    + `</table>`
  );
}

/**
 * What {{detailsTable}} carries in the Satoslim email: the four headline figures, then every zebra table, with
 * air between them. It is built to come through sanitizeEmailTemplateHtml unchanged.
 */
export function renderSatoslimReportBlocks(input: { figures: DailyReportFigure[]; tables: DailyReportTable[] }): string {
  const blocks = [input.figures.length > 0 ? figureGrid(input.figures) : "", ...input.tables.map(satoslimZebraTable)].filter(Boolean);
  if (blocks.length === 0) return "";
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">`
    + blocks.map((block, index) => `${spaceRow(index === 0 ? 8 : 30)}<tr><td style="padding:0">${block}</td></tr>`).join("")
    + spaceRow(24)
    + `</table>`
  );
}

/** The words this dress prints around the template's own: the date band, the sign-off and the foot. */
export type SatoslimEmailBand = { eyebrow: string; note: string; signOff: string; signature?: string; foot: string; rtl?: boolean };

const SATOSLIM_REPORT_BAND: SatoslimEmailBand = {
  eyebrow: "THE ORDERS OF",
  note: "Through the agency's Easy Orders store, with the returns from its daily sheet.",
  signOff: "Best regards,",
  foot: `Confidential: for the people this report is addressed to. This message was automatically generated from ${systemIdentity.brandName} HR System.`,
};

/** The 11:00 returns reminder is Arabic, right to left (owner, 22 Dec 2026: "make it arabic"). It reports no orders. */
export const SATOSLIM_RETURNS_REMINDER_BAND: SatoslimEmailBand = {
  eyebrow: "المرتجعات المطلوب رفعها",
  note: "المرتجعات لا تظهر على فينيكس إلا من الملف الذي يتم رفعه.",
  signOff: "مع خالص التحية،",
  signature: "فريق الموارد البشرية",
  foot: "هذا التذكير سري ومخصص للمرسل إليهم فقط، وقد أُرسل تلقائيًا من نظام فينيكس.",
  rtl: true,
};

export type SatoslimDailyEmailInput = {
  /** The date band's words; the report's own when not given. */
  band?: SatoslimEmailBand;
  /** "Wednesday, 9 December 2026" — the headline of the date band. */
  periodLabel: string;
  /** The line under the wordmark; "Daily online orders report" when not given (the weekly and monthly emails name theirs). */
  reportName?: string;
  subject: string;
  previewText: string;
  greeting: string;
  /** The template body, ALREADY sanitized by the caller. */
  bodyHtml: string;
  closingText: string;
  action?: { href: string; label: string };
  signatureName?: string;
};

/** The whole document. */
export function renderSatoslimDailyEmailHtml(input: SatoslimDailyEmailInput): string {
  const band = input.band ?? SATOSLIM_REPORT_BAND;
  const signature = input.signatureName?.trim() || band.signature || systemIdentity.hrSignatureName;
  // Right to left mirrors the whole sheet: the tables turn by `dir`, the text and the one-sided paddings here.
  // Arabic letters are joined, so an Arabic label carries no letter-spacing.
  const rtl = band.rtl === true;
  const dir = rtl ? ' dir="rtl"' : "";
  const start = rtl ? "right" : "left";
  const end = rtl ? "left" : "right";
  const spaced = (px: number) => (rtl ? "0" : `${px}px`);
  // Arial draws Arabic small and thin, so the Arabic email takes a clearer face, two sizes up.
  const sans = rtl ? "'Segoe UI', Tahoma, Arial, sans-serif" : SANS;
  const size = (px: number) => `${rtl ? px + 2 : px}px`;
  // 🔴 Every space and size inline is the PHONE's; the computer's come back in the min-width rules below.
  // The Gmail app on a mailbox that is not Google's drops the whole <style> block (2026-12-26), so what is
  // inline is all it reads.
  const pad = "padding-left:20px;padding-right:20px";
  const text = `text-align:${start};${ink(C.ink)};font-family:${sans};font-size:${size(15)};line-height:1.7`;

  const button = input.action
    ? `<tr><td class="ss-pad" align="${start}" style="padding-top:4px;${pad}">
          <table role="presentation"${dir} cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">
            <tr><td bgcolor="${C.forest}" style="background-color:${C.forest};border:1px solid ${C.forest}">
              <a href="${escapeHtml(input.action.href)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:16px 32px;${ink("#ffffff")};font-family:${sans};font-size:${rtl ? 15 : 12}px;font-weight:700;letter-spacing:${spaced(2)};line-height:1.2;text-decoration:none">${escapeHtml(input.action.label.toUpperCase())}</a>
            </td></tr>
          </table>
        </td></tr>`
    : "";

  const seam = (px: number) => `<tr>
              <td style="padding:0">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">
                  <tr>
                    <td width="72%" bgcolor="${C.lime}" style="width:72%;background-color:${C.lime};font-size:1px;line-height:${px}px;height:${px}px">&nbsp;</td>
                    <td width="28%" bgcolor="${C.garcinia}" style="width:28%;background-color:${C.garcinia};font-size:1px;line-height:${px}px;height:${px}px">&nbsp;</td>
                  </tr>
                </table>
              </td>
            </tr>`;

  return `<!doctype html>
<html lang="${rtl ? "ar" : "en"}"${dir}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light only" />
    <meta name="supported-color-schemes" content="light" />
    <title>${escapeHtml(input.subject)}</title>
    <style>
      :root { color-scheme: light only; supported-color-schemes: light; }
      body { margin:0; padding:0; }
      .ss-body p { margin:0 0 16px; }
      .ss-body table p { margin:0; }
      .ss-body a { color:${C.forest}; }
      @media screen and (min-width: 641px) {
        .ss-outer { padding:32px 12px !important; }
        .ss-pad { padding-left:40px !important; padding-right:40px !important; }
        .ss-word { font-size:48px !important; }
        .ss-date { font-size:32px !important; }
        .ss-box { width:190px !important; max-width:190px !important; }
        .ss-mast-text { padding-${start}:40px !important; }
        .ss-mast-box { padding-${end}:28px !important; }
        .ss-eyebrow { font-size:10px !important; letter-spacing:2.6px !important; }
      }
      @media screen and (max-width: 640px) {
        .ss-shell { width:100% !important; border-left:0 !important; border-right:0 !important; }
      }
    </style>
  </head>
  <body bgcolor="${C.paper}" style="margin:0;padding:0;background-color:${C.paper};-webkit-text-size-adjust:100%;text-size-adjust:100%">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(input.previewText)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.paper}" style="width:100%;background-color:${C.paper};border-collapse:collapse">
      <tr>
        <td class="ss-outer" align="center" style="padding:0;mso-padding-alt:32px 12px">
          <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
          <table class="ss-shell" role="presentation"${dir} width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid ${C.frame};border-collapse:collapse">
            <tr><td bgcolor="${C.forest}" style="background-color:${C.forest};font-size:1px;line-height:6px;height:6px">&nbsp;</td></tr>
            <tr>
              <td style="padding:0">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">
                  <tr>
                    <td class="ss-mast-text" valign="middle" style="padding:${rtl ? "30px 20px 26px 0" : "30px 0 26px 20px"};mso-padding-alt:${rtl ? "30px 40px 26px 0" : "30px 0 26px 40px"};vertical-align:middle;text-align:${start}">
                      <p class="ss-eyebrow" style="margin:0;${ink(C.forest)};font-family:${SANS};font-size:9px;font-weight:700;letter-spacing:1.2px;line-height:1.4">SATO PHARMA &nbsp;&middot;&nbsp; ONLINE STORE</p>
                      <p class="ss-word" style="margin:8px 0 0;${ink(C.ink)};font-family:${SANS};font-size:38px;font-weight:700;letter-spacing:-1px;line-height:1">Satoslim</p>
                      <p style="margin:10px 0 0;${ink(C.soft)};font-family:${sans};font-size:${size(13)};line-height:1.5">${escapeHtml(input.reportName?.trim() || "Daily online orders report")}</p>
                    </td>
                    <td class="ss-mast-box" valign="middle" align="${end}" style="padding:${rtl ? "18px 8px 14px 16px" : "18px 16px 14px 8px"};mso-padding-alt:${rtl ? "18px 8px 14px 28px" : "18px 28px 14px 8px"};vertical-align:middle;text-align:${end}">
                      <img class="ss-box" src="${escapeHtml(satoslimEmailBoxUrl())}" width="190" alt="Satoslim box" style="display:inline-block;width:128px;max-width:128px;height:auto;border:0;outline:none;text-decoration:none;${ink(C.soft)};font-family:${sans};font-size:${size(12)}" />
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            ${seam(4)}
            <tr>
              <td class="ss-pad" bgcolor="${C.forest}" style="padding-top:26px;padding-bottom:28px;${pad};background-color:${C.forest};text-align:${start}">
                <p style="margin:0;${ink(C.lime)};font-family:${sans};font-size:${rtl ? 13 : 10}px;font-weight:700;letter-spacing:${spaced(2.6)};line-height:1.4">${escapeHtml(band.eyebrow)}</p>
                <h1 class="ss-date" style="margin:10px 0 0;${ink("#ffffff")};font-family:${rtl ? sans : SERIF};font-size:25px;font-weight:400;letter-spacing:0;line-height:1.15">${escapeHtml(input.periodLabel)}</h1>
                <p style="margin:10px 0 0;${ink(C.onForest)};font-family:${sans};font-size:${size(12)};line-height:1.6">${escapeHtml(band.note)}</p>
              </td>
            </tr>
            <tr>
              <td class="ss-pad ss-body" style="padding-top:32px;${pad};${text}">
                ${input.greeting ? `<p style="margin:0 0 16px;${text}">${escapeHtml(input.greeting)}</p>` : ""}
                ${input.bodyHtml}
              </td>
            </tr>
            ${button}
            ${input.closingText
              ? `<tr><td class="ss-pad" style="padding-top:24px;${pad};text-align:${start}"><p style="margin:0;${ink(C.soft)};font-family:${sans};font-size:${size(14)};line-height:1.7">${escapeHtml(input.closingText)}</p></td></tr>`
              : ""}
            <tr>
              <td class="ss-pad" style="padding-top:32px;padding-bottom:36px;${pad}">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">
                  <tr><td bgcolor="${C.hair}" style="background-color:${C.hair};font-size:1px;line-height:1px;height:1px">&nbsp;</td></tr>
                  <tr><td style="padding-top:20px;text-align:${start}">
                    <p style="margin:0;${ink(C.ink)};font-family:${sans};font-size:${size(14)};line-height:1.6">${escapeHtml(band.signOff)}</p>
                    <p style="margin:2px 0 0;${ink(C.ink)};font-family:${sans};font-size:${size(14)};font-weight:700;line-height:1.6">${escapeHtml(signature)}</p>
                  </td></tr>
                </table>
              </td>
            </tr>
            ${seam(4)}
            <tr>
              <td class="ss-pad" bgcolor="${C.forestDeep}" style="padding-top:22px;padding-bottom:24px;${pad};background-color:${C.forestDeep};text-align:${start}">
                <p style="margin:0;${ink("#ffffff")};font-family:${SANS};font-size:10px;font-weight:700;letter-spacing:2.4px;line-height:1.6">SATOSLIM &nbsp;&middot;&nbsp; SATO PHARMA &nbsp;&middot;&nbsp; ${escapeHtml(systemIdentity.appName.toUpperCase())}</p>
                <p style="margin:6px 0 0;${ink(C.onForest)};font-family:${sans};font-size:${size(12)};line-height:1.6">${escapeHtml(band.foot)}</p>
              </td>
            </tr>
          </table>
          <!--[if mso]></td></tr></table><![endif]-->
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
