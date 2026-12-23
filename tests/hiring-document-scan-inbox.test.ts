import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { PDFDocument } from "pdf-lib";

import { scanFileKey, settledScanKeys, startScanWatch } from "../src/lib/hiring-documents/scan-folder.ts";
import {
  arabicNameParts,
  compareNames,
  decideScan,
  SCAN_MAX_READ_PAGES,
  type ScanRead,
  type ScanRosterPerson,
  type ScanSlot,
} from "../src/lib/hiring-documents/scan-match.ts";
import { describeSlots, normalizeScanRead, openScan } from "../src/lib/hiring-documents/scan-reader.ts";
import { stripComments } from "./support/comment-strip.ts";

/**
 * THE OFFICE SCANNER'S INBOX (owner, 23 Dec 2026: "Office scanner" — scan a signed paper and it files itself under
 * the right employee). A paper files alone only when the person AND the paper are certain. One filed under the wrong
 * person is the mistake nobody would notice, so every doubt below has to come out as a question.
 */

const AHMED: ScanRosterPerson = {
  current: true,
  fullName: "Ahmed Mohamed Abdelbaky Hoseiny",
  hrId: "CN-9001",
  namesAr: ["أحمد محمد علي حسن"],
  nationalId: "29001010100011",
};
const ABDELRAHMAN: ScanRosterPerson = {
  current: true,
  fullName: "Abdelrahman Samy Fathy Omar",
  hrId: "PD-9002",
  namesAr: ["عبد الرحمن سامي فتحي عمر"],
  nationalId: "29102020100022",
};
const LEAVER: ScanRosterPerson = {
  current: false,
  fullName: "Mona Adel Fouad Saleh",
  hrId: "AI-9003",
  namesAr: ["منى عادل فؤاد صالح"],
  nationalId: null,
};
const HR_MANAGER: ScanRosterPerson = {
  current: true,
  fullName: "The HR Manager",
  hrId: "B-10",
  namesAr: ["سمير لطفي نبيل كامل"],
  nationalId: "29303030100033",
};
const ROSTER = [AHMED, ABDELRAHMAN, LEAVER, HR_MANAGER];
const SLOTS: ScanSlot[] = [
  { id: "contract", needsSignature: true },
  { id: "id-card", needsSignature: false },
];

function read(overrides: Partial<ScanRead> = {}): ScanRead {
  return {
    documentCertain: true,
    documentId: "contract",
    nameAr: AHMED.namesAr[0]!,
    nameEn: null,
    nationalId: AHMED.nationalId,
    severalPapers: false,
    signed: true,
    ...overrides,
  };
}

function decide(overrides: Partial<ScanRead> = {}, options: { pageCount?: number; roster?: ScanRosterPerson[] } = {}) {
  return decideScan({ pageCount: options.pageCount ?? 1, read: read(overrides), roster: options.roster ?? ROSTER, slots: SLOTS });
}

function asks(decision: ReturnType<typeof decideScan>, reason: string, employeeHrId: string | null, why: string) {
  assert.equal(decision.action, "check", why);
  assert.equal(decision.action === "check" ? decision.reason : null, reason, why);
  assert.equal(decision.employeeHrId, employeeHrId, `${why} (the suggestion)`);
}

function testNames() {
  assert.deepEqual(arabicNameParts("عبد الرحمن أحمد"), arabicNameParts("عبدالرحمن احمد"), "one name, printed with a space or without");
  assert.deepEqual(arabicNameParts("د. فاطمة  يحيى"), arabicNameParts("د فاطمه يحيي"), "spellings and punctuation fold away");
  const four = arabicNameParts(AHMED.namesAr[0]);
  assert.equal(compareNames(arabicNameParts("أحمد محمد علي حسن السيد"), four), "whole", "the paper may carry one name more");
  assert.equal(compareNames(arabicNameParts("أحمد محمد علي"), four), "part", "three names of four are names a stranger can also have");
  assert.equal(compareNames(arabicNameParts("أحمد علي حسن"), four), "part", "a skipped father's name is never certain");
  assert.equal(compareNames(arabicNameParts("أحمد سيد محمد علي حسن"), four), "part", "four names that agree only by skipping the father's");
  assert.equal(compareNames(arabicNameParts("محمد أحمد علي حسن"), four), "none", "another first name is another person");
  assert.equal(compareNames(arabicNameParts("أحمد"), four), "none", "one name says nothing");
}

function testWhatFilesAlone() {
  assert.deepEqual(decide(), { action: "file", documentId: "contract", employeeHrId: "CN-9001", matchedBy: "national_id" });
  assert.deepEqual(
    decide({ nameAr: null }),
    { action: "file", documentId: "contract", employeeHrId: "CN-9001", matchedBy: "national_id" },
    "an ID card's back has the number and no name",
  );
  assert.deepEqual(
    decide({ nameAr: "عبدالرحمن سامى فتحى عمر", nationalId: null }),
    { action: "file", documentId: "contract", employeeHrId: "PD-9002", matchedBy: "name" },
    "the full name files a paper that prints no ID number",
  );
  assert.deepEqual(
    decide({ nameAr: LEAVER.namesAr[0]!, nationalId: null }),
    { action: "file", documentId: "contract", employeeHrId: "AI-9003", matchedBy: "name" },
    "someone who left still signs exit papers",
  );
  assert.equal(decide({ documentId: "id-card", signed: false }).action, "file", "a paper the person brings needs no signature of theirs");
}

function testWhatIsAsked() {
  asks(decide({ nameAr: ABDELRAHMAN.namesAr[0]! }), "name_differs", "CN-9001", "the number is one person's and the name another's");
  asks(decide({ nationalId: "29999999900099" }), "id_differs", "CN-9001", "the name is right and the number is not the record's");
  asks(decide({ nameAr: "أحمد محمد علي", nationalId: null }), "name_in_part", "CN-9001", "part of a name only suggests");
  asks(decide({ nameAr: null, nameEn: "Ahmed Mohamed Abdelbaky Hoseiny", nationalId: null }), "name_in_part", "CN-9001", "an English spelling only suggests");
  asks(decide({ nameAr: "كريم رضا وليد شوقي", nationalId: null }), "no_person", null, "nobody here has that name");
  asks(decide({ nameAr: null, nationalId: null }), "no_person", null, "a paper with nobody on it");
  asks(decide({ documentId: null }), "paper_unclear", "CN-9001", "no slot fits");
  asks(decide({ documentCertain: false }), "paper_unclear", "CN-9001", "a paper it is not sure of");
  asks(decide({ documentId: "retired-slot" }), "paper_unclear", "CN-9001", "a slot that is not on the live checklist");
  asks(decide({ signed: false }), "not_signed", "CN-9001", "a contract with no signature");
  asks(decide({ severalPapers: true }), "several_papers", "CN-9001", "two papers in one file");
  asks(decide({}, { pageCount: SCAN_MAX_READ_PAGES + 1 }), "too_many_pages", "CN-9001", "pages nobody read");
  asks(
    decide({ nameAr: HR_MANAGER.namesAr[0]!, nationalId: HR_MANAGER.nationalId }),
    "company_signer",
    "B-10",
    "the company's own signer is printed on everybody's papers",
  );
}

function testSharedNumbersAndNames() {
  const oldRecord: ScanRosterPerson = { ...AHMED, current: false, hrId: "CN-8001" };
  assert.deepEqual(
    decide({}, { roster: [...ROSTER, oldRecord] }),
    { action: "file", documentId: "contract", employeeHrId: "CN-9001", matchedBy: "national_id" },
    "one person rehired under a new number: the record that works here now",
  );
  asks(decide({ nationalId: null }, { roster: [...ROSTER, oldRecord] }), "two_people", "CN-9001", "a name on two records is asked, the current one first");
  const namesake: ScanRosterPerson = { ...AHMED, hrId: "PD-9009", nationalId: "29404040100044" };
  asks(decide({ nationalId: null }, { roster: [...ROSTER, namesake] }), "two_people", null, "two people here with one name: no suggestion at all");
}

async function testTheReader() {
  const { idOf, text } = describeSlots([
    { description: "From HR", hiringPackDocument: "contract", id: "uuid-1", joiningFormUpload: null, name: "Employment contract" },
    { description: "Any paper", hiringPackDocument: null, id: "uuid-2", joiningFormUpload: null, name: "Something new" },
  ]);
  assert.match(text, /^P1 = Employment contract — .*عقد عمل/m, "a known slot is described by what the paper is called");
  assert.match(text, /^P2 = Something new — Any paper$/m, "a slot HR added is described in HR's own words");

  const clean = normalizeScanRead(
    { national_id: "٢٩٠٠١٠١٠١٠٠٠١١", paper: " p1 ", paper_certain: true, person_name_ar: "أحمد محمد", person_name_en: "", several_papers: false, signed: true },
    idOf,
  );
  assert.equal(clean?.documentId, "uuid-1");
  assert.equal(clean?.nameEn, null);
  const unsure = normalizeScanRead({ national_id: "123", paper: "P9", paper_certain: "yes", person_name_ar: "Ahmed", signed: "yes" }, idOf);
  assert.deepEqual(
    unsure,
    { documentCertain: false, documentId: null, nameAr: null, nameEn: null, nationalId: null, severalPapers: true, signed: false },
    "anything short of a clear answer reads as the doubtful one",
  );
  assert.equal(normalizeScanRead("no", idOf), null);

  const long = await PDFDocument.create();
  for (let page = 0; page < SCAN_MAX_READ_PAGES + 3; page += 1) long.addPage([200, 200]);
  const opened = await openScan({ bytes: Buffer.from(await long.save()), contentType: "application/pdf" });
  assert.equal(opened.pageCount, SCAN_MAX_READ_PAGES + 3, "the whole file is counted");
  assert.equal((await PDFDocument.load(opened.bytes)).getPageCount(), 2, "only its opening pages are read");
}

function testTheFolder() {
  const half = scanFileKey({ lastModified: 1, name: "Scan0001.pdf", size: 10 });
  const whole = scanFileKey({ lastModified: 2, name: "Scan0001.pdf", size: 900 });
  assert.deepEqual(settledScanKeys(new Set([half]), [whole]), [], "still being written: not taken");
  assert.deepEqual(settledScanKeys(new Set([whole]), [whole]), [whole], "the same on two looks: taken");

  const lying = scanFileKey({ lastModified: 1, name: "Scan0000.pdf", size: 500 });
  const handled = scanFileKey({ lastModified: 1, name: "Old.pdf", size: 500 });
  const next = scanFileKey({ lastModified: 9, name: "Scan0002.pdf", size: 700 });
  const isNew = (key: string) => key !== handled;
  const look = startScanWatch();
  assert.deepEqual(look([lying, half, handled], isNew), { arrived: [], pile: null }, "one look cannot tell a finished scan from half of one");
  assert.deepEqual(look([lying, whole, handled], isNew), { arrived: [], pile: [lying] }, "a scan still being written as the page opened is not in the pile half-made");
  assert.deepEqual(look([lying, whole, handled, next], isNew), { arrived: [whole], pile: null }, "it arrives by itself once the scanner has finished it, and the pile still waits for a press");
  assert.deepEqual(look([lying, whole, handled, next], (key) => isNew(key) && key !== whole), { arrived: [next], pile: null }, "and so does the next scan");
  const folder = stripComments(readFileSync("src/lib/hiring-documents/scan-folder.ts", "utf8"));
  assert.ok(!/readwrite"\s*}|createWritable|removeEntry|\.move\(/.test(folder), "the scanner's folder is only ever read");
}

function testTheDoor() {
  const route = stripComments(readFileSync("app/api/hiring-documents/scan-inbox/route.ts", "utf8"));
  const order = ["assertSameOriginMutation(request)", 'assertPermission(access, "employee_documents", "update")', "isHiringPaperworkRole(access.role)", ".formData()", "receiveScan("];
  const places = order.map((step) => route.indexOf(step));
  assert.ok(places.every((place) => place >= 0), "every guard is still there");
  assert.deepEqual([...places].sort((left, right) => left - right), places, "and each one comes before the body is read");

  const inbox = stripComments(readFileSync("src/lib/hiring-documents/scan-inbox.ts", "utf8"));
  assert.ok(inbox.indexOf("findSameFile(employeeHrId, documentId") < inbox.indexOf("attachHiringDocumentFiles(access"), "a file already on record is found before anything is stored");
  const answer = inbox.slice(inbox.indexOf('decision.action === "check"'), inbox.indexOf("const { documentId, employeeHrId } = decision"));
  assert.ok(answer.includes("nameOnPaper") && !answer.includes("nationalId"), "the ID number read off a paper never leaves the server");
}

function testTheLook() {
  const screen = stripComments(readFileSync("src/components/hiring-documents/hiring-scan-inbox.tsx", "utf8"));
  const view = stripComments(readFileSync("src/components/hiring-documents/scan-paper-view.tsx", "utf8"));
  assert.ok(screen.includes("startScanWatch()") && !screen.includes("settledScanKeys"), "the screen watches by the tested steps, not by its own copy of them");
  assert.ok(screen.includes("<ScanPaperView file={row.file}") && !screen.includes("window.open("), "a paper asked about is drawn beside its question: a browser set to download PDFs shows nothing in a new tab");
  assert.ok(view.includes('wasmUrl: "/pdfjs/wasm/"') && existsSync("public/pdfjs/wasm/jbig2.wasm"), "without the decoder a scan stored as JBIG2 is drawn blank");
}

export async function runHiringScanInboxTests() {
  testNames();
  testWhatFilesAlone();
  testWhatIsAsked();
  testSharedNumbersAndNames();
  await testTheReader();
  testTheFolder();
  testTheDoor();
  testTheLook();
}
