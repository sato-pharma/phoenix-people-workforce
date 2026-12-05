// ─────────────────────────────────────────────────────────────────────────────
// THE "MONTHLY CLOSING PUBLISHED" EMAIL, IN ITS LINE'S OWN DRESS.
//
// Owner, 4 Dec 2026, holding the bare resend on his phone: "the fired email needs a … premium
// polish". Every other Phoenix email wears the shared layout (src/emails/phoenix-email-layout.tsx);
// this one goes to a whole sales line at once, from the publish button, and it now wears that
// line's identity — the same field, seam and typography as its rep ranking workbook.
//
// WHAT IS PICTURE AND WHAT IS TEXT — the split the ranking chrome established:
//
//   THE MASTHEAD IS A PICTURE, AND IT CARRIES NO MONTH. public/brand/closing-email/<line>.jpg
//   (anti-infective, cns, pedia) is rendered from the line's identity skill,
//   reference/ranking-chrome.html?piece=email, at 1200 × 520 and shown at 600 × 260. It names the line and "Monthly closing · Published", and
//   nothing else — so the same file is right for every month, for ever.
//
//   THE MONTH, THE LINE AND EVERY WORD ARE HTML TEXT. The wording still comes from the template
//   in /admin/email-templates ("Monthly Closing Published"), so the owner can edit it; this file
//   only dresses it.
//
// THE LOOK: flat colour, square edges, no gradient, no glow, no shadow (the owner's standing rule:
// nothing may look machine-made). Outlook-safe tables, a bulletproof square button, light only.
//
// 🔴 NO SALES FIGURE, EVER. The same single message reaches every rep on the line and the Cc
// roster; a number one reader may see is not safe for another (closing-publish-notification.ts).
//
// 🔴 THIS FILE IMPORTS NOTHING FROM phoenix-email-layout.tsx. The test loader swaps that module for
// a stub (tests/stubs/phoenix-email-layout.ts) that renders a bare <h1>; anything built on it
// cannot be tested, and a send run through that loader went out bare on 4 Dec 2026.
// ─────────────────────────────────────────────────────────────────────────────

import { systemDeployment, systemIdentity } from "@/config/system-settings";

export type ClosingEmailDress = {
  /** The dress key, which is also the masthead's file name. */
  key: "anti_infective" | "cns" | "pedia";
  /** The line as it is written in prose and in the masthead's alt text. */
  lineName: string;
  /** The field's body tone: the masthead cell's ground and the button. */
  field: string;
  /** The field's deepest tone: the base bar. */
  base: string;
  /** The small capitals above the month, on white. */
  eyebrow: string;
  /** The seam's two halves, in the identity's own order (never derived from each other). */
  seamLeft: string;
  seamRight: string;
};

const INK = "#0a1322";
const SOFT = "#69757e";
const HAIR = "#dde4e8";
const PAPER = "#eef1f5";
const FRAME = "#d5dce4";

/**
 * The three dresses, each in its identity's own tokens (the CNS and Pedia values are the
 * `--leaf`/`--amber` and `--gold`/`--aqua` pairs of their reference/ranking-chrome.html; the
 * Anti-Infective pair is Royafloxacin red into Saginkgo blue, as its one sheet runs it).
 */
const DRESSES: readonly ClosingEmailDress[] = [
  {
    key: "anti_infective",
    lineName: "Anti Infective",
    field: "#052462",
    base: "#000a26",
    eyebrow: "#052462",
    seamLeft: "#d20000",
    seamRight: "#0384db",
  },
  {
    key: "cns",
    lineName: "CNS",
    field: "#1d5226",
    base: "#04210f",
    eyebrow: "#3d7f2d",
    seamLeft: "#63b24a",
    seamRight: "#e5732a",
  },
  {
    key: "pedia",
    lineName: "Pedia",
    field: "#136356",
    base: "#032427",
    eyebrow: "#2a7a69",
    seamLeft: "#c17e11",
    seamRight: "#3eab95",
  },
];

/** "Anti Infective", "anti-infective", "ANTI_INFECTIVE" → the same dress. */
function lineKey(line: string | null | undefined): string {
  return String(line ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "_");
}

/** The dress for a line, or null — a line with no identity keeps the shared Phoenix layout. */
export function closingEmailDressFor(line: string | null | undefined): ClosingEmailDress | null {
  const key = lineKey(line);
  return DRESSES.find((dress) => dress.key === key) ?? null;
}

/** The lines that have a dress — the test's side of the masthead-file check. */
export function dressedClosingEmailLines(): string[] {
  return DRESSES.map((dress) => dress.key);
}

/** The masthead's file name: the dress key with hyphens, as public/brand/<line>-ranking/ is named. */
function mastheadFile(dress: ClosingEmailDress): string {
  return `${dress.key.replace(/_/g, "-")}.jpg`;
}

/** Where a dress's masthead lives in the repository (the file is served from /brand/…). */
export function closingEmailMastheadPath(dress: ClosingEmailDress): string {
  return `public/brand/closing-email/${mastheadFile(dress)}`;
}

/**
 * The masthead's absolute URL. Always the PRODUCTION domain: an email is read hours later on a
 * phone, outside any VPN, and only a public HTTPS address loads there (the email sanitizer refuses
 * anything else for an <img>).
 */
export function closingEmailMastheadUrl(dress: ClosingEmailDress): string {
  return `${systemDeployment.productionUrl.replace(/\/+$/, "")}/brand/closing-email/${mastheadFile(dress)}`;
}

function escapeHtml(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const SANS = "Arial, Helvetica, sans-serif";
const SERIF = "Georgia, 'Times New Roman', Times, serif";

/**
 * The details as a flat ledger: a 2px rule in ink above, a hairline between rows, a 1px rule below.
 *
 * 🔴 IT MUST SURVIVE sanitizeEmailTemplateHtml, because it reaches the email as the {{detailsTable}}
 * token inside the template body. That sanitizer keeps only a short list of style properties — no
 * margin, no per-side border, no text-transform, no height, no class — so every rule here is a cell
 * of its own with a `bgcolor`, the labels are upper-cased in code, and the spacing is padding.
 * Pinned by tests/closing-published-email.test.ts, which runs it through the real sanitizer.
 */
export function renderClosingLedger(
  dress: ClosingEmailDress,
  rows: ReadonlyArray<{ label: string; value: string | number | null | undefined }>,
): string {
  const clean = rows.filter((row) => String(row.value ?? "").trim());
  if (clean.length === 0) return "";
  const rule = (colour: string, px: number) =>
    `<tr><td colspan="2" bgcolor="${colour}" style="padding:${px}px 0 0;background-color:${colour};font-size:1px;line-height:1px">&nbsp;</td></tr>`;
  const body = clean
    .map((row, index) => {
      const cells =
        `<tr>`
        + `<td style="padding:15px 16px 15px 0;color:${SOFT};-webkit-text-fill-color:${SOFT};font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:2px;line-height:1.4;text-align:left">${escapeHtml(row.label.toUpperCase())}</td>`
        + `<td style="padding:15px 0;color:${INK};-webkit-text-fill-color:${INK};font-family:${SANS};font-size:15px;font-weight:700;line-height:1.4;text-align:right">${escapeHtml(row.value)}</td>`
        + `</tr>`;
      return index === 0 ? cells : `${rule(HAIR, 0)}${cells}`;
    })
    .join("");
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">`
    + `<tr><td colspan="2" style="padding:10px 0 0;font-size:1px;line-height:1px">&nbsp;</td></tr>`
    + rule(dress.field, 1)
    + body
    + rule(INK, 0)
    + `</table>`
  );
}

export type ClosingPublishedEmailInput = {
  dress: ClosingEmailDress;
  /** "November 2026" — set as the headline. */
  periodLabel: string;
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
export function renderClosingPublishedEmailHtml(input: ClosingPublishedEmailInput): string {
  const { dress } = input;
  const signature = input.signatureName?.trim() || systemIdentity.hrSignatureName;
  const autoNote = `This message was automatically generated from ${systemIdentity.brandName} HR System.`;
  const mastheadAlt = `Sato Pharma · ${dress.lineName} · Monthly closing published`;
  const pad = "padding-left:48px;padding-right:48px";
  const text = `color:${INK};-webkit-text-fill-color:${INK};font-family:${SANS};font-size:15px;line-height:1.7`;

  const button = input.action
    ? `<tr><td class="cp-pad" style="padding-top:30px;${pad}">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">
            <tr><td bgcolor="${dress.field}" style="background-color:${dress.field};border:1px solid ${dress.field}">
              <a href="${escapeHtml(input.action.href)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:16px 34px;color:#ffffff;-webkit-text-fill-color:#ffffff;font-family:${SANS};font-size:13px;font-weight:700;letter-spacing:2px;line-height:1.2;text-decoration:none">${escapeHtml(input.action.label.toUpperCase())}</a>
            </td></tr>
          </table>
        </td></tr>`
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light only" />
    <meta name="supported-color-schemes" content="light" />
    <title>${escapeHtml(input.subject)}</title>
    <style>
      :root { color-scheme: light only; supported-color-schemes: light; }
      body { margin:0; padding:0; }
      .cp-body p { margin:0 0 16px; }
      .cp-body a { color:${dress.field}; }
      @media screen and (max-width: 640px) {
        .cp-outer { padding:0 !important; }
        .cp-shell { width:100% !important; border-left:0 !important; border-right:0 !important; }
        .cp-pad { padding-left:24px !important; padding-right:24px !important; }
        .cp-month { font-size:34px !important; }
      }
    </style>
  </head>
  <body bgcolor="${PAPER}" style="margin:0;padding:0;background-color:${PAPER};-webkit-text-size-adjust:100%;text-size-adjust:100%">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(input.previewText)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAPER}" style="width:100%;background-color:${PAPER};border-collapse:collapse">
      <tr>
        <td class="cp-outer" align="center" style="padding:32px 12px">
          <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
          <table class="cp-shell" role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid ${FRAME};border-collapse:collapse">
            <tr>
              <td bgcolor="${dress.field}" style="padding:0;background-color:${dress.field};font-size:0;line-height:0">
                <img src="${escapeHtml(closingEmailMastheadUrl(dress))}" width="600" height="260" alt="${escapeHtml(mastheadAlt)}" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none;color:#ffffff;font-family:${SANS};font-size:14px;line-height:1.4" />
              </td>
            </tr>
            <tr>
              <td class="cp-pad" style="padding-top:42px;${pad}">
                <p style="margin:0;color:${dress.eyebrow};-webkit-text-fill-color:${dress.eyebrow};font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:3px;line-height:1.4">THE MONTHLY CLOSING FOR</p>
                <h1 class="cp-month" style="margin:12px 0 0;color:${INK};-webkit-text-fill-color:${INK};font-family:${SERIF};font-size:44px;font-weight:400;letter-spacing:0;line-height:1.1">${escapeHtml(input.periodLabel)}</h1>
                <p style="margin:12px 0 0;color:${SOFT};-webkit-text-fill-color:${SOFT};font-family:${SANS};font-size:12px;font-weight:700;letter-spacing:2px;line-height:1.5">${escapeHtml(dress.lineName.toUpperCase())} &nbsp;&middot;&nbsp; NOW LIVE IN ${escapeHtml(systemIdentity.appName.toUpperCase())}</p>
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;border-collapse:collapse">
                  <tr>
                    <td width="56" bgcolor="${dress.seamLeft}" style="width:56px;background-color:${dress.seamLeft};font-size:1px;line-height:3px;height:3px">&nbsp;</td>
                    <td width="56" bgcolor="${dress.seamRight}" style="width:56px;background-color:${dress.seamRight};font-size:1px;line-height:3px;height:3px">&nbsp;</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="cp-pad cp-body" style="padding-top:30px;${pad};${text}">
                ${input.greeting ? `<p style="margin:0 0 16px;${text}">${escapeHtml(input.greeting)}</p>` : ""}
                ${input.bodyHtml}
              </td>
            </tr>
            ${button}
            ${input.closingText
              ? `<tr><td class="cp-pad" style="padding-top:26px;${pad}"><p style="margin:0;color:${SOFT};-webkit-text-fill-color:${SOFT};font-family:${SANS};font-size:14px;line-height:1.7">${escapeHtml(input.closingText)}</p></td></tr>`
              : ""}
            <tr>
              <td class="cp-pad" style="padding-top:34px;padding-bottom:40px;${pad}">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">
                  <tr><td bgcolor="${HAIR}" style="background-color:${HAIR};font-size:1px;line-height:1px;height:1px">&nbsp;</td></tr>
                  <tr><td style="padding-top:20px">
                    <p style="margin:0;color:${INK};-webkit-text-fill-color:${INK};font-family:${SANS};font-size:14px;line-height:1.6">Best regards,</p>
                    <p style="margin:2px 0 0;color:${INK};-webkit-text-fill-color:${INK};font-family:${SANS};font-size:14px;font-weight:700;line-height:1.6">${escapeHtml(signature)}</p>
                  </td></tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:0">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">
                  <tr>
                    <td width="50%" bgcolor="${dress.seamLeft}" style="width:50%;background-color:${dress.seamLeft};font-size:1px;line-height:4px;height:4px">&nbsp;</td>
                    <td width="50%" bgcolor="${dress.seamRight}" style="width:50%;background-color:${dress.seamRight};font-size:1px;line-height:4px;height:4px">&nbsp;</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td class="cp-pad" bgcolor="${dress.base}" style="padding-top:22px;padding-bottom:24px;${pad};background-color:${dress.base}">
                <p style="margin:0;color:#ffffff;-webkit-text-fill-color:#ffffff;font-family:${SANS};font-size:10px;font-weight:700;letter-spacing:2.4px;line-height:1.6">SATO PHARMA &nbsp;&middot;&nbsp; ${escapeHtml(systemIdentity.appName.toUpperCase())}</p>
                <p style="margin:6px 0 0;color:#a9b6c2;-webkit-text-fill-color:#a9b6c2;font-family:${SANS};font-size:12px;line-height:1.6">${escapeHtml(autoNote)}</p>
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
