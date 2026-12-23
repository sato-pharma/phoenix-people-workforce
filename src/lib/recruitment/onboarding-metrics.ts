import type { CvDatabaseRow } from "@/lib/cv/cv-database";
import { hiringDocumentsFor, startOfToday } from "@/lib/hiring-documents/readiness-signal";
import type { HiringDocumentDefinition, HiringDocumentEmployeeRow } from "@/lib/hiring-documents/types";

export type OnboardingDocumentMetrics = {
  completeDocuments: number;
  dueDocuments: number;
  employees: number;
  missingDocuments: number;
  pendingDocuments: number;
  readinessRate: number;
  /**
   * Submitted documents with at least one scan or upload actually filed against them.
   *
   * SEPARATE FROM `submittedDocuments`, because the two answer different questions and the gap
   * between them is the whole point: on production 2026-09-29 the database held 3 files against 380
   * ticks. A tick is somebody's word that the paper exists; a scan is the paper.
   */
  scannedDocuments: number;
  submittedDocuments: number;
  totalDocumentSlots: number;
};

export type CandidatePipelineMetrics = {
  candidates: number;
  experienced: number;
  fresh: number;
  unknown: number;
};

export type RecruitmentOnboardingMetrics = {
  candidatePipeline: CandidatePipelineMetrics;
  hiringDocuments: OnboardingDocumentMetrics;
};

const emptyHiringDocumentMetrics: OnboardingDocumentMetrics = {
  completeDocuments: 0,
  dueDocuments: 0,
  employees: 0,
  missingDocuments: 0,
  pendingDocuments: 0,
  readinessRate: 1,
  scannedDocuments: 0,
  submittedDocuments: 0,
  totalDocumentSlots: 0,
};

const emptyCandidatePipelineMetrics: CandidatePipelineMetrics = {
  candidates: 0,
  experienced: 0,
  fresh: 0,
  unknown: 0,
};

function isPastDueMissingDocument(entry: { dueDate: string | null; status: string }, today: Date) {
  if (entry.status !== "missing" || !entry.dueDate) return false;
  const dueDate = new Date(`${entry.dueDate}T00:00:00`);
  return !Number.isNaN(dueDate.getTime()) && dueDate <= today;
}

export function summarizeHiringDocumentReadiness(
  employees: HiringDocumentEmployeeRow[],
  documents: HiringDocumentDefinition[],
): OnboardingDocumentMetrics {
  let submittedDocuments = 0;
  let missingDocuments = 0;
  let pendingDocuments = 0;
  let dueDocuments = 0;
  let scannedDocuments = 0;
  // Counted rather than derived from employees x documents: the two are no longer the same number.
  // An exit document does not apply to an active employee (owner ruling, 2026-09-29), so it is not
  // a slot for them at all — it has to leave the denominator as well as the numerator, or the
  // readiness rate can never reach 1 for anybody who has not resigned.
  let totalDocumentSlots = 0;
  // The Cairo calendar day, the same "today" every other hiring-document count uses.
  const today = startOfToday();

  for (const employee of employees) {
    for (const document of hiringDocumentsFor(documents, employee)) {
      totalDocumentSlots += 1;
      const entry = employee.documents[document.id] ?? {
        documentId: document.id,
        dueDate: null,
        // 0 rather than absent: a pair with no status row has no files either, and leaving it
        // undefined would make the scanned count silently depend on `?? 0` at every read site.
        fileCount: 0,
        notes: null,
        status: "pending",
        updatedAt: null,
      };
      if (entry.status === "submitted" && (entry.fileCount ?? 0) > 0) scannedDocuments += 1;
      if (entry.status === "submitted") submittedDocuments += 1;
      if (entry.status === "missing") missingDocuments += 1;
      if (entry.status === "pending") pendingDocuments += 1;
      if (isPastDueMissingDocument(entry, today)) dueDocuments += 1;
    }
  }

  return {
    completeDocuments: submittedDocuments,
    dueDocuments,
    employees: employees.length,
    missingDocuments,
    pendingDocuments,
    readinessRate: totalDocumentSlots > 0 ? submittedDocuments / totalDocumentSlots : 1,
    scannedDocuments,
    submittedDocuments,
    totalDocumentSlots,
  };
}

export function summarizeCandidatePipeline(rows: CvDatabaseRow[]): CandidatePipelineMetrics {
  return {
    candidates: rows.length,
    experienced: rows.filter((row) => row.status === "experienced").length,
    fresh: rows.filter((row) => row.status === "fresh").length,
    unknown: rows.filter((row) => row.status === "unknown").length,
  };
}

export function buildRecruitmentOnboardingMetrics(input: {
  candidateRows?: CvDatabaseRow[];
  hiringDocumentEmployees?: HiringDocumentEmployeeRow[];
  hiringDocumentDefinitions?: HiringDocumentDefinition[];
}): RecruitmentOnboardingMetrics {
  const documentMetrics = input.hiringDocumentEmployees && input.hiringDocumentDefinitions
    ? summarizeHiringDocumentReadiness(input.hiringDocumentEmployees, input.hiringDocumentDefinitions)
    : emptyHiringDocumentMetrics;
  return {
    candidatePipeline: input.candidateRows
      ? summarizeCandidatePipeline(input.candidateRows)
      : emptyCandidatePipelineMetrics,
    hiringDocuments: documentMetrics,
  };
}
