import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { COMPANY_DETAILS_DEFAULT } from "../src/lib/hiring-pack/company-details.ts";
import { renderExperienceCertificateEnHtml } from "../src/lib/hiring-pack/experience-certificate-en.ts";
import {
  HR_PAPER_DISCIPLINARY_WARNING_V1,
  HR_PAPER_NDA_V1,
} from "../src/lib/hiring-pack/hr-paper-text.ts";
import {
  cleanAddressee,
  documentTakesLetterOptions,
  hrLetterQuery,
  HR_LETTER_ADDRESSEE_MAX,
  parseHrLetterOptions,
} from "../src/lib/hiring-pack/letter-options.ts";
import { buildManualHiringPack } from "../src/lib/hiring-pack/manual-pack.ts";
import {
  documentTakesSigner,
  isCompanySigningRow,
  parsePaperSigner,
  templateNamesItsSignatory,
} from "../src/lib/hiring-pack/paper-signer.ts";
import { renderClearanceCompanyHtml } from "../src/lib/hiring-pack/render-clearance.ts";
import { renderHrPaperHtml } from "../src/lib/hiring-pack/render-hr-paper.ts";
import { renderSalaryLetterArHtml } from "../src/lib/hiring-pack/salary-letter-ar.ts";
import { renderSalaryLetterEnHtml } from "../src/lib/hiring-pack/salary-letter-en.ts";
import type { HiringPackData } from "../src/lib/hiring-pack/types.ts";

// ─────────────────────────────────────────────────────────────────────────────────────────────
// WHO SIGNS, AND THE HR LETTER'S CHOICES — chosen at print (owner, 2026-12-17: an HR letter to a bank
// "men gher mathot package", "put my name and my title", "in hr forms put the same and make me able
// to choose between me or dr anwar", "in all forms not only this").
// ─────────────────────────────────────────────────────────────────────────────────────────────

const SAMPLE: Record<string, string> = {
  "employee.fullName": "Sample Person",
  "employee.nameAr": "شخص عيّنة",
  "employee.gender": "male",
  "employee.hrId": "T-1",
  "employee.nationalId": "29001011234567",
  "employee.hireDate": "2023-03-01",
  "employee.jobTitle": "Medical Representative",
  "profile.jobTitleAr": "مندوب دعاية طبية",
  "employee.baseSalary": "18000",
};

const pack = (extra: Partial<HiringPackData> = {}): HiringPackData => ({
  ...buildManualHiringPack(SAMPLE, COMPANY_DETAILS_DEFAULT),
  ...extra,
});

/** The printed page only — the banner, the stylesheet and the script say things the page never does. */
function pageOf(html: string): string {
  return [...html.matchAll(/<article class="[\s\S]*?<\/article>/g)].map((m) => m[0]).join("\n");
}

const count = (text: string, needle: string) => text.split(needle).length - 1;

function testOnlyTheTwoNamedSignersParse() {
  assert.equal(parsePaperSigner("hr-manager"), "hr-manager");
  assert.equal(parsePaperSigner("ceo"), "ceo");
  for (const raw of [null, undefined, "", "CEO", "toString", "__proto__", "B-10"]) {
    assert.equal(parsePaperSigner(raw), null, `"${String(raw)}" is no signer — the box stays blank`);
  }
}

function testTheCompanyRowIsFoundByItsHeading() {
  assert.ok(isCompanySigningRow("إدارة الموارد البشرية"));
  assert.ok(isCompanySigningRow("الطرف الأول — الشركة"));
  assert.ok(!isCompanySigningRow("أقر باستلام هذا الإخطار — العامل"), "the worker's row is never the company's");
  assert.ok(!isCompanySigningRow("المدير المباشر"));
}

function testWhichPapersAskWhoSigns() {
  for (const doc of ["salaryLetterEn", "salaryLetterAr", "experienceCertificate", "clearanceCompany", "disciplinaryWarning"] as const) {
    assert.ok(documentTakesSigner(doc), `${doc} asks who signs`);
  }
  // The papers that NAME their signatory, the Authority's forms, and papers HR does not sign.
  for (const doc of ["contract", "nda", "contractRenewal", "contractNonRenewal", "form1", "form6", "resignation"] as const) {
    assert.ok(!documentTakesSigner(doc), `${doc} never asks who signs`);
  }
  assert.ok(templateNamesItsSignatory(HR_PAPER_NDA_V1.signatoryNoteLinesAr), "the NDA names its signatory");
  assert.ok(!templateNamesItsSignatory(HR_PAPER_DISCIPLINARY_WARNING_V1.signatoryNoteLinesAr));
  assert.ok(documentTakesLetterOptions("salaryLetterEn") && documentTakesLetterOptions("salaryLetterAr"));
  assert.ok(!documentTakesLetterOptions("experienceCertificate"), "only the two HR letters take an addressee");
}

function testTheLetterChoicesAreMadeSafe() {
  assert.deepEqual(parseHrLetterOptions({}), { addressee: null, withoutSalary: false }, "no answer is the letter as before");
  assert.equal(parseHrLetterOptions({ salary: "0" }).withoutSalary, true);
  assert.equal(parseHrLetterOptions({ salary: "1" }).withoutSalary, false);
  assert.equal(cleanAddressee("  Arab \n African\tBank  "), "Arab African Bank", "one line, single spaces");
  assert.equal(cleanAddressee("   "), null);
  assert.equal(cleanAddressee("x".repeat(500))?.length, HR_LETTER_ADDRESSEE_MAX);
  assert.equal(hrLetterQuery(null), "");
  assert.equal(
    hrLetterQuery({ addressee: "Bank & Co", withoutSalary: true }),
    "&to=Bank%20%26%20Co&salary=0",
    "the addressee travels encoded",
  );
}

function testTheEnglishLetterTakesEveryChoice() {
  const html = renderSalaryLetterEnHtml(
    pack({
      letter: { addressee: "Arab African International Bank", withoutSalary: true },
      signer: "ceo",
    }),
    1,
  );
  const page = pageOf(html);
  assert.ok(page.includes("Employment<b>Certificate.</b>"), "without salary it is an employment certificate");
  assert.ok(page.includes("To: Arab African International Bank"), "addressed to the bank");
  assert.ok(!page.includes("To whom it may concern"));
  assert.ok(!/18,000|EGP|base salary/i.test(page), "no salary anywhere on the page");
  assert.equal(count(page, "Dr. Anwar Gaweesh"), 1, "the CEO's name, once");
  assert.equal(count(page, "Chief Executive Officer"), 1, "and his title");
  assert.equal(count(html, 'class="phx-seal"'), 0, "still no printed seal");
}

function testTheArabicLetterTakesEveryChoice() {
  const page = pageOf(
    renderSalaryLetterArHtml(
      pack({ letter: { addressee: "البنك العربي الأفريقي الدولي", withoutSalary: true }, signer: "hr-manager" }),
      1,
    ),
  );
  assert.ok(page.includes("شهادة <b>عمل</b>") || page.includes("شهادة عمل"), "titled «شهادة عمل»");
  assert.ok(page.includes("السادة / البنك العربي الأفريقي الدولي،"), "the salutation names the bank");
  assert.ok(!page.includes("إلى من يهمه الأمر"));
  assert.ok(!/18,000|18000|جنيه/.test(page), "no salary anywhere on the page");
  assert.equal(count(page, "عمر جاويش"), 1);
  assert.equal(count(page, "مدير إدارة الموارد البشرية"), 1);
}

function testNoChoiceIsTheLetterAsBefore() {
  const page = pageOf(renderSalaryLetterEnHtml(pack(), 1));
  assert.ok(page.includes("Salary<b>Certificate.</b>"));
  assert.ok(page.includes("To whom it may concern"));
  assert.ok(page.includes("18,000"), "the base salary is stated, as it always was");
  assert.ok(!page.includes("xc-signer"), "and the name box is blank");
}

function testTheSignerReachesEveryKindOfPaper() {
  assert.equal(count(pageOf(renderExperienceCertificateEnHtml(pack({ signer: "hr-manager" }), 1)), "Omar Gawish"), 1);
  assert.equal(count(pageOf(renderClearanceCompanyHtml(pack({ signer: "ceo" }), 1)), "د. أنور جاويش"), 1);

  const warning = pageOf(renderHrPaperHtml(pack({ signer: "hr-manager" }), 1, HR_PAPER_DISCIPLINARY_WARNING_V1, null, []));
  assert.equal(count(warning, "عمر جاويش"), 1, "typed into the HR row only, never the worker's");
  const blank = pageOf(renderHrPaperHtml(pack(), 1, HR_PAPER_DISCIPLINARY_WARNING_V1, null, []));
  assert.ok(!blank.includes("phx-signer"), "no signer chosen = blank, as it always printed");
}

function testThePaperThatNamesItsSignatoryIsNeverRetyped() {
  const page = pageOf(renderHrPaperHtml(pack({ signer: "hr-manager" }), 1, HR_PAPER_NDA_V1, null, []));
  assert.ok(!page.includes("phx-signer"), "the NDA keeps the legal representative it names — no second signatory");
}

function testItIsWiredIn() {
  const route = readFileSync(new URL("../src/lib/hiring-pack/render-paper.ts", import.meta.url), "utf8");
  assert.ok(route.includes("parsePaperSigner"), "the print path reads signer=");
  assert.ok(route.includes("parseHrLetterOptions"), "the print path reads to= and salary=");
  const manager = readFileSync(new URL("../src/components/hiring-pack/hiring-pack-manager.tsx", import.meta.url), "utf8");
  assert.ok(manager.includes("documentTakesSigner"), "HR Forms asks who signs");
  assert.ok(manager.includes("documentTakesLetterOptions"), "HR Forms asks the letter's questions");
}

export function runHiringPackPaperSignerTests() {
  testOnlyTheTwoNamedSignersParse();
  testTheCompanyRowIsFoundByItsHeading();
  testWhichPapersAskWhoSigns();
  testTheLetterChoicesAreMadeSafe();
  testTheEnglishLetterTakesEveryChoice();
  testTheArabicLetterTakesEveryChoice();
  testNoChoiceIsTheLetterAsBefore();
  testTheSignerReachesEveryKindOfPaper();
  testThePaperThatNamesItsSignatoryIsNeverRetyped();
  testItIsWiredIn();
}
