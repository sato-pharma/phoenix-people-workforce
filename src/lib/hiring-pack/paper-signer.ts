/**
 * WHO SIGNS FOR THE COMPANY ON AN HR PAPER — chosen per print (owner, 2026-12-17: "make me able to
 * choose between me or dr anwar", then "in all forms not only this").
 *
 * Asked in the print dialog for every paper that has a company or HR signing row
 * (`documentTakesSigner`), carried to the print route as `signer=`, set on the pack as `data.signer`,
 * and typed by each renderer into that ONE row's name box — the name and the title. The rows of the
 * employee, the line manager, a witness, IT or Finance are never touched.
 *
 * ABSENT IS THE PAPER AS IT ALWAYS PRINTED: every link that predates the parameter — the preview
 * panel, an archived reprint, the automatic print after a signature — leaves the box blank.
 *
 * NO SIGNATURE AND NO SEAL ARE EVER DRAWN. Only the name and the title are typed; the signature and
 * the stamp stay blank for the real hand and the real stamp (the seal rule in
 * `.claude/rules/hiring-documents.md`).
 *
 * NOT OFFERED ON: the papers that NAME their company signatory in their own words — the contract, the
 * NDA, the renewal annex and the non-renewal notice, whose recital says «ويمثلها في التوقيع …» and
 * whose foot says «يوقّع عن الطرف الأول: …», both read from the company details (the legal
 * representative). A different name typed into their box would make one paper name two signatories;
 * `templateNamesItsSignatory` refuses it in the renderer too. Nor on the papers the Authority issues (Form 1, Form 6, the resignation
 * request, the mutual termination and the official pack forms print exactly as issued), the custody
 * receipts (IT and Finance sign them, not HR) and the worker data form (the employee's own).
 */

import type { HiringPackDocument, PrintableDocument } from "@/lib/hiring-pack/types";

/** A signer as the paper prints them. */
export type PaperSigner = {
  /** The employee record this signer is (for reference; nothing prints it). */
  hrId: string;
  /** How the print dialog names the choice. */
  labelEn: string;
  nameAr: string;
  nameEn: string;
  titleAr: string;
  titleEn: string;
};

/**
 * THE TWO SIGNERS HE NAMED — himself and the CEO. Names and titles are the ones on their own employee
 * records (B-10: HR Manager, «مدير إدارة الموارد البشرية»; AA: CEO, «الرئيس التنفيذي»), in the short
 * form a signing block carries. A third signer is a line added here.
 */
export const PAPER_SIGNERS = {
  "hr-manager": {
    hrId: "B-10",
    labelEn: "Omar Gawish — HR Manager",
    nameAr: "عمر جاويش",
    nameEn: "Omar Gawish",
    titleAr: "مدير إدارة الموارد البشرية",
    titleEn: "HR Manager",
  },
  ceo: {
    hrId: "AA",
    labelEn: "Dr. Anwar Gaweesh — Chief Executive Officer",
    nameAr: "د. أنور جاويش",
    nameEn: "Dr. Anwar Gaweesh",
    titleAr: "الرئيس التنفيذي",
    titleEn: "Chief Executive Officer",
  },
} as const satisfies Record<string, PaperSigner>;

export type PaperSignerKey = keyof typeof PAPER_SIGNERS;

export const PAPER_SIGNER_KEYS = Object.keys(PAPER_SIGNERS) as PaperSignerKey[];

/** The dialog's first answer in a session: the HR Manager signs, as HR issues the papers. */
export const DEFAULT_PAPER_SIGNER: PaperSignerKey = "hr-manager";

export function parsePaperSigner(raw: string | null | undefined): PaperSignerKey | null {
  return raw && Object.hasOwn(PAPER_SIGNERS, raw) ? (raw as PaperSignerKey) : null;
}

/** The signer's name and title in one language, or null for a blank box. */
export function signerLines(
  key: PaperSignerKey | null | undefined,
  lang: "ar" | "en",
): { name: string; title: string } | null {
  if (!key) return null;
  const signer = PAPER_SIGNERS[key];
  return lang === "ar"
    ? { name: signer.nameAr, title: signer.titleAr }
    : { name: signer.nameEn, title: signer.titleEn };
}

/** The papers the dialog asks "who signs?" for — every paper with a company or HR signing row. */
const SIGNED_DOCUMENTS: ReadonlySet<string> = new Set<HiringPackDocument>([
  "appointmentDocsReceipt",
  "socialStatusSheet",
  "absenceWarning",
  "deemedResignation",
  "appointmentDocsReturn",
  "experienceCertificate",
  "experienceCertificateEn",
  "salaryLetterEn",
  "salaryLetterAr",
  "disciplinaryWarning",
  "disciplinaryPenalty",
  "transferDecision",
  "salaryAdjustment",
  "socialInsuranceAuthorization",
  "healthInsuranceAuthorization",
  "hospitalAuthorization",
  "insurancePrintLetter",
  "handoverRecord",
  "exitInterview",
  "clearanceEmployee",
  "clearanceCompany",
]);

export function documentTakesSigner(document: PrintableDocument): boolean {
  return SIGNED_DOCUMENTS.has(document);
}

/**
 * IS THIS SIGNING ROW THE COMPANY'S? Read from the row's own Arabic heading, because that is the one
 * thing every paper's signing block has in common: «إدارة الموارد البشرية», «مدير الموارد البشرية»,
 * «عن الشركة — …», «الطرف الأول — الشركة». A row that names the worker, the employee or the line
 * manager is never the company's, even when it also mentions HR («أقر باستلام هذا الإخطار — العامل»).
 */
export function isCompanySigningRow(headingAr: string): boolean {
  if (/العامل|الموظف|المدير المباشر|الشاهد|عضو/u.test(headingAr)) return false;
  return /الموارد البشرية|الشركة|الطرف الأول/u.test(headingAr);
}

/**
 * DOES THIS PAPER ALREADY NAME WHO SIGNS FOR THE COMPANY? A template whose signatory note carries the
 * `{{CONTRACT_SIGNATORY}}` token prints the legal representative by name, so a typed signer would
 * contradict it. The renderer checks this as well as the dialog, so no link can produce that paper.
 */
export function templateNamesItsSignatory(signatoryNoteLinesAr: readonly string[]): boolean {
  return signatoryNoteLinesAr.some((line) => line.includes("{{CONTRACT_SIGNATORY}}"));
}

/** The first company row's index, or -1 — the one row a signer is typed into. */
export function companySigningRowIndex(headings: readonly string[]): number {
  return headings.findIndex(isCompanySigningRow);
}

/** The signer as typed into a table cell: the name, then the title under it. HTML-escaped input. */
export function signerCellHtml(
  signer: { name: string; title: string } | null,
  escape: (text: string) => string,
): string {
  if (!signer) return "";
  return `<b class="phx-signer">${escape(signer.name)}</b><i class="phx-signer-title">${escape(signer.title)}</i>`;
}

/** The two lines' style, shared by the papers that draw a signing table. */
export const PAPER_SIGNER_CSS = `
  .phx-signer { display: block; font-weight: 700; line-height: 1.35; }
  .phx-signer-title { display: block; font-style: normal; font-weight: 400; line-height: 1.35; }
`;
