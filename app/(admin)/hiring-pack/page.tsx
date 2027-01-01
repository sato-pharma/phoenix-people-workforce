import { redirect } from "next/navigation";
import { Suspense } from "react";

import { HiringPackManager } from "@/components/hiring-pack/hiring-pack-manager";
import { AppRouteLoadingState } from "@/components/ui/loading-state";
import type { AccessContext } from "@/lib/auth/permissions";
import { resolveAccessContextFromPage } from "@/lib/auth/server";
import { BANK_LETTER_PAGE } from "@/lib/hiring-pack/bank-account-letter";
import { loadFormsLayoutOrDefault } from "@/lib/hiring-pack/forms-layout-store";
import { hrFormsAccessFor, packForViewer, type HrFormsAccess } from "@/lib/hiring-pack/paper-access";
import { printsOnlyCompletePeople } from "@/lib/hiring-pack/print-approval";
import {
  getHiringPack,
  hiringPackErrorMessage,
  isHiringPackEmployeeMissing,
  isHiringPackSchemaMissing,
  listHiringPackCandidates,
  listHiringPackLines,
} from "@/lib/hiring-pack/service";
import type { HiringPackCandidate, HiringPackData } from "@/lib/hiring-pack/types";

export const dynamic = "force-dynamic";

// Gated by `employee_documents`, the same permission as the hiring documents tracker — see the note
// on the API route. Whoever can see an employee's document checklist is whoever can print the
// contract that fills it in.

function hiringPackPageError(error: unknown) {
  if (isHiringPackSchemaMissing(error)) {
    return "This page is not set up yet. Tell the system administrator.";
  }
  if (isHiringPackEmployeeMissing(error)) {
    return "That employee does not exist. Choose one from the list.";
  }

  return hiringPackErrorMessage(error);
}

export default async function HiringPackPage({
  searchParams,
}: {
  searchParams: Promise<{ hrId?: string; tab?: string }>;
}) {
  const access = await resolveAccessContextFromPage();
  // An HR seat holding employee_documents (the HR Operations Specialist too since 2026-11-02), or a
  // seat named in SEAT_PRINTABLE_DOCUMENTS on its own papers' grants.
  const forms = await hrFormsAccessFor(access);

  if (!forms.canRead) {
    redirect("/employee-portals");
  }

  const { hrId, tab } = await searchParams;

  return (
    <Suspense
      fallback={
        <AppRouteLoadingState
          description="Preparing the contract, Form 1, Form 6 and the two exit forms."
          title="Loading HR Forms"
        />
      }
    >
      <HiringPackContent access={access} forms={forms} hrId={hrId ?? null} openPrintApprovals={tab === "approvals"} />
    </Suspense>
  );
}

async function HiringPackContent({
  access,
  forms,
  hrId,
  openPrintApprovals,
}: {
  access: AccessContext;
  forms: HrFormsAccess;
  hrId: string | null;
  openPrintApprovals: boolean;
}) {
  let candidates: HiringPackCandidate[] = [];
  let lines: { id: number; name: string }[] = [];
  let initialPack: HiringPackData | null = null;
  let initialError: string | null = null;

  try {
    candidates = await listHiringPackCandidates();
  } catch (error) {
    initialError = hiringPackPageError(error);
  }

  // Never blocks the screen — the department picker just falls back to free text (see the
  // manager component) if this list cannot be loaded.
  try {
    lines = await listHiringPackLines();
  } catch {
    lines = [];
  }

  // A `?hrId=` deep link opens straight on that person — that is how the hiring documents tracker
  // hands over. A bad id reports itself and still leaves the picker usable, rather than 404ing the
  // whole screen.
  if (hrId) {
    try {
      initialPack = packForViewer(access, await getHiringPack(hrId));
    } catch (error) {
      initialError = hiringPackPageError(error);
    }
  }

  // The order the Control tab arranged; the standard order when nothing is stored or the read fails.
  const formsLayout = await loadFormsLayoutOrDefault();

  return (
    <>
      <h1 className="sr-only">HR Forms</h1>
      <HiringPackManager
        // "Edit any form" — every step, every person, every paper (owner, 2026-11-27). Super Admin only.
        canEditAnyForm={access.role === "Super Admin"}
        bankLetterHref={forms.paperScope === null ? BANK_LETTER_PAGE.href : null}
        canManage={forms.canManage}
        candidates={candidates}
        formsLayout={formsLayout}
        initialError={initialError}
        initialPack={initialPack}
        lines={lines}
        paperScope={forms.paperScope}
        salaryReadOnly={forms.salaryReadOnly}
        contractTermsReadOnly={forms.contractTermsReadOnly}
        factsReadOnly={forms.factsReadOnly}
        openPrintApprovals={openPrintApprovals}
        printNeedsCompletePapers={printsOnlyCompletePeople(access.role)}
      />
    </>
  );
}
