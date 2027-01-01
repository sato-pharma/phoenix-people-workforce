import { NextResponse } from "next/server";

import { readJsonBody, satoslimActor, satoslimProblem } from "@/app/api/admin/satoslim/whatsapp/_lib/http";
import { writeAuditLog } from "@/lib/admin/audit";
import { resolveAccessContext } from "@/lib/auth/server";
import { hrIdForStorage } from "@/lib/hr-id";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { logError } from "@/lib/observability/log";
import { canDoSatoslimPharmacistWork } from "@/lib/satoslim-orders/access";
import { markPharmacistDone } from "@/lib/satoslim-orders/whatsapp/pharmacists-store";
import { assertSameOriginMutation } from "@/lib/security/api-csrf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NUMBER = /^[0-9]{8,15}$/;

/**
 * "Answered" or "Checked" beside a pharmacist of the WhatsApp campaign: { work, waId, through }. Each list is marked by its own
 * person and the Super Admin (canDoSatoslimPharmacistWork). `through` is the last message the page showed. It records that
 * a person did it; it sends nothing and pays nothing.
 */
export async function POST(request: Request) {
  try {
    const csrf = assertSameOriginMutation(request);
    if (csrf) return csrf;
    const access = await resolveAccessContext(request);
    const { through, waId, work } = await readJsonBody(request);
    if ((work !== "questions" && work !== "invoices") || access.source === "guest" || !canDoSatoslimPharmacistWork(work, access.role, access.hrId)) {
      return satoslimProblem("Only the person who looks after this list may mark it.", 403);
    }
    if (typeof waId !== "string" || !NUMBER.test(waId) || typeof through !== "string" || !Number.isFinite(Date.parse(through))) {
      return satoslimProblem("That pharmacist could not be read. Refresh the page and try again.", 400);
    }
    if (!(await markPharmacistDone(work, waId, { byHrId: hrIdForStorage(access.hrId), through }))) {
      return satoslimProblem("That pharmacist is no longer in Phoenix. Refresh the page.", 404);
    }
    await writeAuditLog({
      actorLoginId: satoslimActor(access),
      entityId: waId,
      entityType: "satoslim_pharmacist",
      newValues: { through, work },
      summary: work === "questions" ? "Marked a pharmacist's question answered." : "Marked a pharmacist's invoices checked.",
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("A pharmacist's list could not be marked", { error, labels: { event: "satoslim_pharmacist_done_failed" } });
    return satoslimProblem(clientSafeErrorMessage(error, "It was not saved. Try again."), 500);
  }
}
