import { NextResponse } from "next/server";

import { assertPermission, resolveEmployeeIdentityId } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { hrIdForStorage } from "@/lib/hr-id";
import { SalesWorkflowError } from "@/lib/sales/contracts";
import { addCustomerMapRow } from "@/lib/sales/normalizer/customer-map";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BATCH = 500;

type AcceptMapping = {
  address?: string;
  brickId?: string;
  customerCode?: string;
  customerName?: string;
  distributorCode?: string;
};

// Accept one or more suggested customer→brick mappings from the preview modal. Each accepted row is
// written to the customer mapping sheet (the source of truth) via the audited addCustomerMapRow, so a
// confirmed suggestion resolves that customer on every future import. Partial success is reported
// per-row — one bad row never rolls back the good ones.
export async function POST(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "sales", "import");
    const actorLoginId = hrIdForStorage(access.hrId) ?? resolveEmployeeIdentityId(access) ?? access.loginId ?? "system";

    const body = (await request.json().catch(() => ({}))) as { mappings?: AcceptMapping[] };
    const mappings = Array.isArray(body.mappings) ? body.mappings : [];
    if (mappings.length === 0) {
      return NextResponse.json({ error: "No mappings to accept.", success: false }, { status: 400 });
    }
    // The per-request cap is a legitimate bound, but it used to be applied with a silent
    // `.slice(0, MAX_BATCH)`: submitting 501+ mappings saved the first 500 and discarded the rest
    // while reporting success, so the operator believed every mapping had been accepted. Refuse
    // instead, and say exactly how many to send.
    if (mappings.length > MAX_BATCH) {
      return NextResponse.json(
        {
          error: `Too many mappings in one request — ${mappings.length} sent, ${MAX_BATCH} is the maximum. Accept them in smaller batches so none are dropped.`,
          limit: MAX_BATCH,
          submitted: mappings.length,
          success: false,
        },
        { status: 400 },
      );
    }

    // Each result carries distributorCode so the client can reconcile by the composite
    // (distributorCode|customerCode) identity — the same customerCode can appear under two distributors.
    const results: { customerCode: string; distributorCode: string; error?: string; ok: boolean }[] = [];
    let accepted = 0;
    const egdLists: string[] = [];
    for (const mapping of mappings) {
      const distributorCode = String(mapping.distributorCode ?? "").trim();
      const customerCode = String(mapping.customerCode ?? "").trim();
      const brickId = String(mapping.brickId ?? "").trim();
      if (!distributorCode || !customerCode || !brickId) {
        results.push({ customerCode, distributorCode, error: "Distributor, customer code, and brick are required.", ok: false });
        continue;
      }
      try {
        const saved = await addCustomerMapRow({
          actorLoginId,
          address: String(mapping.address ?? "").trim(),
          brickId,
          customerCode,
          customerName: String(mapping.customerName ?? "").trim(),
          distributorCode,
        });
        accepted += 1;
        if (saved.egdLists) egdLists.push(saved.egdLists);
        results.push({ customerCode, distributorCode, ok: true });
      } catch (error) {
        results.push({ customerCode, distributorCode, error: clientSafeErrorMessage(error, "Failed to map this customer."), ok: false });
      }
    }

    return NextResponse.json({
      data: { accepted, failed: mappings.length - accepted, results },
      message: [`${accepted} of ${mappings.length} mapping${mappings.length === 1 ? "" : "s"} added.`, ...egdLists].join(" "),
      success: accepted > 0,
    });
  } catch (error) {
    if (isForbiddenError(error)) {
      return NextResponse.json({ error: clientSafeErrorMessage(error, "Forbidden."), success: false }, { status: 403 });
    }
    if (error instanceof SalesWorkflowError) {
      return NextResponse.json({ code: error.code, error: error.message, success: false }, { status: error.status });
    }
    return NextResponse.json({ error: clientSafeErrorMessage(error, "Failed to accept mappings."), success: false }, { status: 500 });
  }
}
