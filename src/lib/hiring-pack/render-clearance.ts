import {
  companySigningRowIndex,
  PAPER_SIGNER_CSS,
  signerCellHtml,
  signerLines,
} from "@/lib/hiring-pack/paper-signer";
import type { CompanyDetails } from "@/lib/hiring-pack/company-details";
import {
  houseLetterhead,
  HOUSE_COLORS,
  HOUSE_IDENTITY_CSS,
} from "@/lib/hiring-pack/house-identity";
import { flowFieldLayer, type DocumentFieldRow } from "@/lib/hiring-pack/field-layout";
import {
  PREMIUM_DRESS,
  premiumDocumentStylesheet,
  premiumLetterhead,
  premiumPageChrome,
} from "@/lib/hiring-pack/premium-identity";
import {
  CLEARANCE_BLANK_RULE,
  CLEARANCE_BLANK_RULE_WIDE,
  type ClearanceBlock,
  type ClearanceField,
  type ClearanceTemplate,
  type ClearanceToken,
} from "@/lib/hiring-pack/clearance-template";
import {
  CLEARANCE_COMPANY_V1,
  CLEARANCE_EMPLOYEE_V1,
  clearanceTemplateById,
} from "@/lib/hiring-pack/clearance-text";
import {
  ARABIC_FONT_STACK,
  escapeHtml,
  formatDayMonthYear,
  PRINT_BANNER_CSS,
  pinLtr,
  printBanner,
  resolvePermanentAddress,
} from "@/lib/hiring-pack/render-shared";
import type { HiringPackData } from "@/lib/hiring-pack/types";

// The two clearance papers — إخلاء طرف — laid out for A4 and printed by the browser.
//
// They run in OPPOSITE directions: one is the company certifying the employee is clear and the
// employee keeps it; the other is the employee releasing the company and the company keeps it. The
// full account is at the top of `clearance-template.ts`. What matters here is that the keeper is
// printed on the page, in a strip under the masthead, because the pair is otherwise easy to
// confuse and handing each side the wrong one leaves both unprotected.
//
// Typeset rather than placed over artwork, like the contract and the custody receipt and unlike
// Form 1 and Form 6: these are Sato's own instruments, so they reflow and a long Arabic name
// pushes what follows down instead of colliding with a fixed box.

/** Every blank these forms can fill. The settlement amount is not among them — see the template. */
export function buildClearanceValues(data: HiringPackData): Partial<Record<ClearanceToken, string>> {
  const { employee, profile, offboarding, exit } = data;
  const recital = data.company.contractRecital;

  // THE THREE SOURCES OF A LAST WORKING DAY, in the order the rest of this module reads them: the
  // human's override first, then the resignation record, then the employee row. They are not
  // competing answers — the exit form that writes `employee_resignations` copies ONE date into four
  // of its columns, so the record agreeing with itself proves nothing, and the override exists for
  // the case where the date on the paper is not the date in the table.
  const lastWorkingDate =
    offboarding.lastWorkingDate ?? exit?.lastWorkingDate ?? employee.lastWorkingDate;

  return {
    COMPANY_NAME: data.company.legalNameAr,
    COMPANY_LEGAL_FORM: recital.legalFormAr,
    COMMERCIAL_REGISTER: pinLtr(recital.commercialRegisterNumber),
    COMMERCIAL_REGISTER_OFFICE: recital.commercialRegisterOfficeAr,
    UNIFIED_REGISTER: pinLtr(recital.unifiedRegisterNumber),
    TAX_CARD: pinLtr(recital.taxCardNumber),
    COMPANY_HEAD_OFFICE_FULL: recital.headOfficeAr,

    EMPLOYEE_NAME: employee.nameAr ?? employee.fullName,
    NATIONAL_ID: employee.nationalId ?? "",
    // Arabic only — the English title off the employee record does not belong on an Arabic
    // instrument. Same rule as the contract; see `render-contract.ts`.
    JOB_TITLE: profile.jobTitleAr ?? "",
    DEPARTMENT: employee.departmentAr ?? "",
    HIRE_DATE: employee.hireDate ? formatDayMonthYear(employee.hireDate) : "",
    LAST_WORKING_DATE: lastWorkingDate ? formatDayMonthYear(lastWorkingDate) : "",
    ADDRESS: resolvePermanentAddress({
      addressBuilding: profile.addressBuilding,
      addressStreet: profile.addressStreet,
      residenceAddress: employee.residenceAddress,
      residenceCity: employee.residenceCity,
    }),
  };
}

/**
 * One value, laid out in the direction its CONTENT needs.
 *
 * `dir="ltr"` per value, never `dir="auto"` on the line: `auto` reads only the first strong
 * character, so a line holding an Arabic label and a Latin value turns wholly one way and renders
 * the other half backwards — the exact mirror of the bug being fixed.
 */
function fieldValue(field: ClearanceField, values: Partial<Record<ClearanceToken, string>>): string {
  if (field.fixedAr) return `<span class="fixed">${escapeHtml(field.fixedAr)}</span>`;

  const raw = field.token ? values[field.token] : undefined;
  const text = typeof raw === "string" ? raw.trim() : "";
  // The token travels into the markup so the preview screen can offer this value for correction on
  // the page itself. Inert in print. Carried on the BLANK rule too, deliberately — an empty dotted
  // rule is the single most useful thing to be able to fill in from the page.
  const key = field.token ? ` data-hp-key="${escapeHtml(field.token)}"` : "";

  if (text.length === 0) {
    const rule = field.wide ? CLEARANCE_BLANK_RULE_WIDE : CLEARANCE_BLANK_RULE;
    return `<span class="rule-line"${key}>${escapeHtml(rule)}</span>`;
  }
  if (field.ltr) return `<span class="val" dir="ltr"${key}>${escapeHtml(text)}</span>`;
  return `<span class="val"${key}>${escapeHtml(text)}</span>`;
}

function fieldsBlock(
  fields: readonly ClearanceField[],
  values: Partial<Record<ClearanceToken, string>>,
): string {
  const cells = fields
    .map(
      (field) => `<div class="cell${field.wide ? " cell--wide" : ""}">
      <span class="cell__label">${escapeHtml(field.labelAr)}</span>
      <span class="cell__value">${fieldValue(field, values)}</span>
    </div>`,
    )
    .join("");
  return `<div class="grid2">${cells}</div>`;
}

/**
 * The departmental sign-off table.
 *
 * Every cell after the department and its scope is open for the pen. Phoenix's Clearance module
 * holds each desk's recorded decision, and printing it here was considered and refused: this row
 * carries a signature column, and a form that says "لا مستحقات: نعم" beside an unsigned line
 * asserts a sign-off nobody put a pen to. The recorded decision belongs on the screen, where it
 * already is.
 */
function stationsBlock(block: Extract<ClearanceBlock, { kind: "stations" }>): string {
  const head = block.columnsAr.map((column) => `<th>${escapeHtml(column)}</th>`).join("");
  const body = block.rows
    .map(
      (row) => `<tr>
        <td class="num">${escapeHtml(row.number)}</td>
        <td class="dept">${escapeHtml(row.departmentAr)}</td>
        <td class="scope">${escapeHtml(row.scopeAr)}</td>
        <td class="tick">نعم ☐&nbsp; لا ☐</td>
        <td class="open"></td>
        <td class="open sign"></td>
      </tr>`,
    )
    .join("");
  return `<table class="stations"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function clausesBlock(block: Extract<ClearanceBlock, { kind: "clauses" }>): string {
  const rows = block.clauses
    .map(
      (clause) => `<div class="clause">
        <span class="clause__no">${escapeHtml(clause.number)}</span>
        <span class="clause__body">${escapeHtml(clause.body)}</span>
      </div>`,
    )
    .join("");
  return `<section class="clauses">${rows}</section>`;
}

function proseBlock(block: Extract<ClearanceBlock, { kind: "prose" }>): string {
  const paragraphs = block.paragraphs
    .map((paragraph) => `<p class="prose__p">${escapeHtml(paragraph)}</p>`)
    .join("");
  return `<section class="prose">${paragraphs}</section>`;
}

function renderBlock(
  block: ClearanceBlock,
  values: Partial<Record<ClearanceToken, string>>,
): string {
  const heading = block.headingAr ? `<h2 class="sec">${escapeHtml(block.headingAr)}</h2>` : "";
  if (block.kind === "fields") return heading + fieldsBlock(block.fields, values);
  if (block.kind === "stations") return heading + stationsBlock(block);
  if (block.kind === "clauses") return heading + clausesBlock(block);
  return heading + proseBlock(block);
}

function signatureBlock(
  template: ClearanceTemplate,
  // Who signs for HR on this print (`paper-signer.ts`): typed into the HR column's name line, in
  // place of its rule. Null leaves every line ruled, as the form always printed.
  signer: { name: string; title: string } | null = null,
): string {
  const signerColumn = signer
    ? companySigningRowIndex(template.signatureColumns.map((column) => column.headingAr))
    : -1;
  // NO PRINTED SEAL — owner, 2026-09-29. The الاعتماد وخاتم الشركة column keeps its heading: it is
  // where a human presses the real stamp, and this paper's own clause refuses it until they do.
  const cells = template.signatureColumns
    .map(
      (column, index) => `<div class="sig">
        <p class="sig__head">${escapeHtml(column.headingAr)}</p>
        <div class="sig__body">
          <p class="sig__line">الاسم: ${
            index === signerColumn && signer
              ? signerCellHtml(signer, escapeHtml)
              : '<span class="rule-line">........................</span>'
          }</p>
          <p class="sig__line">التوقيع: <span class="rule-line">......................</span></p>
          <p class="sig__line">التاريخ: <span class="rule-line">......................</span></p>
        </div>
      </div>`,
    )
    .join("");
  return `<section class="sigs">${cells}</section>`;
}

/** One printed copy. */
function renderCopy(
  template: ClearanceTemplate,
  values: Partial<Record<ClearanceToken, string>>,
  // The letterhead names the company in both languages, and only one of those is a document
  // TOKEN — so the resolved record is passed rather than read from the module, which is what
  // makes the masthead follow an edited company name instead of the compiled one.
  company: CompanyDetails,
  // The HR premium identity dresses the CURRENT version only. An archived version keeps the dress it
  // was signed in, so a reprint from the Archive screen still matches the paper on file.
  premium = false,
  signer: { name: string; title: string } | null = null,
): string {
  const registry = `${values.COMPANY_NAME ?? ""} — ${values.COMPANY_LEGAL_FORM ?? ""}`.trim();
  const registryLine = `السجل التجاري رقم ${values.COMMERCIAL_REGISTER ?? ""} (${
    values.COMMERCIAL_REGISTER_OFFICE ?? ""
  }) · الرقم الموحد ${values.UNIFIED_REGISTER ?? ""} · البطاقة الضريبية رقم ${values.TAX_CARD ?? ""}`;

  const letterhead = {
    titleAr: template.titleAr,
    subtitleAr: template.subtitleAr,
    purposeAr: template.keeperAr,
    legalNameAr: company.legalNameAr,
    legalNameEn: company.legalNameEn,
  };
  return `<article class="copy">
    ${premium ? premiumLetterhead(letterhead) : houseLetterhead(letterhead)}

    <section class="recital">
      <p class="recital__name">${escapeHtml(registry)}</p>
      <p class="recital__line">${escapeHtml(registryLine)}</p>
      <p class="recital__line">المركز العام: ${escapeHtml(values.COMPANY_HEAD_OFFICE_FULL ?? "")}</p>
    </section>

    ${template.blocks.map((block) => renderBlock(block, values)).join("\n    ")}
    ${template.closingAr ? `<p class="closing">${escapeHtml(template.closingAr)}</p>` : ""}
    ${signatureBlock(template, signer)}${premium ? premiumPageChrome() : ""}
  </article>`;
}

/**
 * The HR premium identity over this form's own stylesheet, for the current version. APPENDED, never
 * merged, so an archived version renders exactly the stylesheet it always did.
 */
const CLEARANCE_PREMIUM_CSS = `
${premiumDocumentStylesheet(".copy")}
`;

/**
 * The printable clearance form.
 *
 * `fallback` is the form the DOCUMENT asks for; `requestedTemplateId` is an explicit archived
 * version, which only the Archive screen passes. A version id belonging to the OTHER form is
 * ignored rather than obeyed — the two run in opposite directions, so obeying it would hand the
 * employee the paper that releases the company, or file the paper he was supposed to walk out with.
 * The print route validates the pair before this is reached, so falling back beats throwing.
 */
function renderClearance(
  data: HiringPackData,
  copies: number,
  requestedTemplateId: string | null | undefined,
  fallback: ClearanceTemplate,
  fields: readonly DocumentFieldRow[],
): string {
  const requested = clearanceTemplateById(requestedTemplateId);
  const template = requested && requested.variant === fallback.variant ? requested : fallback;
  const values = buildClearanceValues(data);
  const total = Math.max(1, copies);
  // The current form wears the HR premium identity only where the owner said "change"
  // (`PREMIUM_DRESS`); a version asked for from the Archive keeps the dress it was signed in.
  const premium = template.id === fallback.id && PREMIUM_DRESS.clearance;
  const body = Array.from({ length: total }, () =>
    renderCopy(template, values, data.company, premium, signerLines(data.signer, "ar")),
  ).join("\n");
  const employeeName = data.employee.nameAr ?? data.employee.fullName;
  const keptBy = template.variant === "employeeKeeps" ? "the employee keeps it" : "the company files it";

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(template.titleAr)} — ${escapeHtml(employeeName)}</title>
<style>
  @page { size: A4; margin: 10.7mm 10.2mm 12.7mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #e2e8f0; }
  body {
    font-family: ${ARABIC_FONT_STACK};
    color: #1a1a1a;
    font-size: 9pt;
    line-height: 1.5;
  }

  .copy {
    width: 210mm;
    min-height: 297mm;
    margin: 0 auto 8mm;
    padding: 10.7mm 10.2mm 12.7mm;
    background: #fff;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.25);
  }
  .copy + .copy { page-break-before: always; break-before: page; }

  /* The house identity — SATO-DIS-2026-01. One definition, shared by every document; see
     house-identity.ts for why the navy band this replaced was costing 9.97% page coverage. */
  ${HOUSE_IDENTITY_CSS}

  .recital { padding: 2.5mm 3mm; background: ${HOUSE_COLORS.tint}; text-align: center; }
  .recital__name { margin: 0; color: ${HOUSE_COLORS.deep}; font-size: 10pt; font-weight: 700; }
  .recital__line { margin: 0.8mm 0 0; color: #5a6b7c; font-size: 7.5pt; }

  .sec {
    margin: 3.5mm 0 0; padding: 1.5mm 3mm 1.1mm;
    border-bottom: 0.8pt solid ${HOUSE_COLORS.blue}; color: ${HOUSE_COLORS.deep};
    font-size: 9.5pt; font-weight: 700;
  }

  .grid2 { display: flex; flex-wrap: wrap; border: 0.3mm solid #c9d8e8; border-top: 0; }
  .cell {
    flex: 1 1 50%; min-width: 50%; max-width: 50%;
    display: flex; gap: 2mm; align-items: baseline;
    padding: 1.8mm 2.5mm;
    border-top: 0.3mm solid #e3ecf5;
  }
  .cell--wide { flex-basis: 100%; min-width: 100%; max-width: 100%; }
  .cell__label { flex: 0 0 auto; color: #5a6b7c; font-size: 8pt; white-space: nowrap; }
  .cell__value { flex: 1 1 auto; }
  .val { font-weight: 700; color: ${HOUSE_COLORS.deep}; }
  .rule-line { color: #91a4b7; letter-spacing: 0.2mm; }
  .fixed { font-size: 8pt; }

  .stations { width: 100%; border-collapse: collapse; font-size: 8pt; }
  .stations th {
    padding: 1.5mm 1mm; background: ${HOUSE_COLORS.tint}; color: ${HOUSE_COLORS.deep};
    border: 0.3mm solid #c9d8e8; font-weight: 700; text-align: center;
  }
  .stations td { padding: 2.4mm 1.5mm; border: 0.3mm solid #c9d8e8; }
  .stations .num { width: 7mm; text-align: center; color: #5a6b7c; }
  .stations .dept { width: 30mm; font-weight: 700; color: ${HOUSE_COLORS.deep}; }
  .stations .scope { color: #34485c; }
  .stations .tick { width: 24mm; text-align: center; white-space: nowrap; }
  .stations .open { width: 22mm; }
  .stations .sign { width: 34mm; }

  .prose { padding: 2.5mm 3mm; border: 0.3mm solid #c9d8e8; border-top: 0; }
  .prose__p { margin: 0 0 1.8mm; text-align: justify; line-height: 1.6; }
  .prose__p:last-child { margin-bottom: 0; }

  .clauses { border: 0.3mm solid #c9d8e8; border-top: 0; }
  .clause { display: flex; gap: 2mm; padding: 2mm 3mm; border-top: 0.3mm solid #e3ecf5; }
  .clause:first-child { border-top: 0; }
  .clause__no { flex: 0 0 auto; color: ${HOUSE_COLORS.blue}; font-weight: 700; }
  .clause__body { flex: 1 1 auto; text-align: justify; }
  .closing { margin: 3mm 0 0; font-weight: 700; color: ${HOUSE_COLORS.deep}; }

  .sigs { display: flex; gap: 3mm; margin-top: 4mm; }
  .sig { flex: 1 1 0; border: 0.3mm solid #c9d8e8; }
  .sig__head {
    margin: 0; padding: 1.6mm 2mm 1.2mm;
    border-bottom: 0.8pt solid ${HOUSE_COLORS.blue}; color: ${HOUSE_COLORS.deep};
    font-size: 8pt; font-weight: 700; text-align: center;
  }
  .sig__body { padding: 2.5mm; background: ${HOUSE_COLORS.tint}; }
  .sig__line { margin: 0 0 2mm; font-size: 8pt; }
  .sig__line:last-child { margin-bottom: 0; }

  /* A clause, a signature column, a labelled box or a departmental row must not split across two
     sheets — half a sign-off row at a page break is a row somebody skips. */
  .clause, .sig, .cell, .stations tr, .prose__p { page-break-inside: avoid; break-inside: avoid; }

  @media print {
    html, body { background: #fff; }
    .copy { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; }
  }
${PRINT_BANNER_CSS}${PAPER_SIGNER_CSS}${premium ? CLEARANCE_PREMIUM_CSS : ""}
</style>
</head>
<body>
${printBanner([
  `${employeeName} — ${template.titleAr}: ${keptBy}. ${total} ${total === 1 ? "copy" : "copies"}.`,
  "Turn ON “Background graphics” — the title panel, the keeper strip and the table rules are part of the document.",
  template.variant === "employeeKeeps"
    ? "Every departmental sign-off is signed by hand — the paper is not valid until all of them are on it and the company stamp is applied."
    : "The settlement amount prints blank by design, in figures and in words. It is a release of claims: the figure has to be the one finance actually paid.",
])}
${body}
${flowFieldLayer(fields, values)}
</body>
</html>`;
}

/** إخلاء طرف موظف — the company certifies him clear, and he takes it with him. */
export function renderClearanceEmployeeHtml(
  data: HiringPackData,
  copies: number,
  templateId?: string | null,
  fields: readonly DocumentFieldRow[] = [],
): string {
  return renderClearance(data, copies, templateId, CLEARANCE_EMPLOYEE_V1, fields);
}

/** إخلاء طرف شركة — he releases the company, and the company files it. */
export function renderClearanceCompanyHtml(
  data: HiringPackData,
  copies: number,
  templateId?: string | null,
  fields: readonly DocumentFieldRow[] = [],
): string {
  return renderClearance(data, copies, templateId, CLEARANCE_COMPANY_V1, fields);
}
