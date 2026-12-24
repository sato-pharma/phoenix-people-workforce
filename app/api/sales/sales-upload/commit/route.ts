import { hrIdForStorage } from "@/lib/hr-id";
import { NextResponse } from "next/server";

import { assertPermission, resolveEmployeeIdentityId } from "@/lib/auth/permissions";
import { isForbiddenError, resolveAccessContext } from "@/lib/auth/server";
import { RESTRICTED_PRODUCT_CODES, canViewRestrictedProducts } from "@/lib/sales/access-scope";
import { SalesWorkflowError } from "@/lib/sales/contracts";
import { removeSalesUploadObjects, resolveUploadedSpreadsheet } from "@/lib/sales/monthly-import-request";
import { commitMonthlyUploadFiles } from "@/lib/sales/sales-upload";
import { spreadsheetTooLargeMessage, spreadsheetUploadLimitBytes, validateSpreadsheetFile, xlsxSpreadsheetValidation } from "@/lib/uploads/spreadsheets";
import { clientSafeErrorMessage } from "@/lib/http/api-errors";
import { plural } from "@/lib/format/plural";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Persist a raw monthly sheet. Only TWO things block (persist nothing): unmapped rows, and a
// duplicate sheet (this distributor's month is already imported). Every other finding is an advisory
// warning that never blocks. Large workbooks (> ~4MB) arrive by Storage reference (storagePath)
// instead of in the body, bypassing Vercel's ~4.5MB function body cap.
export async function POST(request: Request) {
  let cleanupStoragePaths: string[] = [];
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "sales", "import");
    const resolved = await resolveUploadedSpreadsheet(request, access);
    cleanupStoragePaths = resolved.storagePaths;
    if (!resolved.ok) return NextResponse.json({ success: false, error: resolved.error }, { status: resolved.status });
    // One file, or several sheets of the same distributor confirmed as one upload.
    const files = resolved.files;
    const distributorCode = resolved.field("distributorCode");
    const periodOverride = resolved.field("period");
    if (!distributorCode) return NextResponse.json({ success: false, error: "Distributor is required." }, { status: 400 });

    // Every chosen file is held to the same checks; with several, the refusal names the file.
    for (const one of files) {
      const validation = validateSpreadsheetFile(one, {
        ...xlsxSpreadsheetValidation,
        emptyError: "invalid_sales_file", emptyMessage: "The sheet is empty.",
        tooLargeError: "sales_file_too_large",
        // The bucket path exists for files over 4 MB, so it is held to the bucket's limit (audit F-06).
        maxBytes: spreadsheetUploadLimitBytes(resolved.storagePath !== null),
        tooLargeMessage: spreadsheetTooLargeMessage("The sheet", spreadsheetUploadLimitBytes(resolved.storagePath !== null)),
        unsupportedError: "unsupported_sales_file_type", unsupportedMessage: "Upload the raw sheet in .xlsx format.",
      });
      if (!validation.ok) {
        const error = files.length > 1 ? `"${one.name}": ${validation.message}` : validation.message;
        return NextResponse.json({ success: false, error, code: validation.error }, { status: validation.status });
      }
    }

    const uploadedBy = hrIdForStorage(access.hrId) ?? resolveEmployeeIdentityId(access) ?? access.loginId ?? "system";
    // Confidential products (LA003/LA004/SS001) must never appear in the blocked-commit preview
    // either — a blocked commit still returns a raw row sample, same rule as analyze.
    const excludeProductCodes = canViewRestrictedProducts(access.role) ? [] : [...RESTRICTED_PRODUCT_CODES];
    const result = await commitMonthlyUploadFiles({ distributorCode, files, periodOverride, uploadedBy, excludeProductCodes });
    if (result.status === "blocked") {
      // A row no mapping can fix (an unreadable cell, a blank customer) is named with its row and cell;
      // sending that person to Mapping Database was the wrong fix. Any unmapped places are still counted.
      const refused = result.refused;
      const unmapped = result.blockingRows - (refused?.count ?? 0);
      const mapLine = unmapped > 0 ? `${unmapped} ${plural(unmapped, "row")} could not be imported — map them in Mapping Database, then re-upload.` : "";
      return NextResponse.json({
        success: false,
        code: refused ? "blocked_refused_rows" : "blocked_unmapped",
        reconciliation: result.reconciliation,
        data: result.preview,
        error: refused ? [`${refused.title} — ${refused.detail}`, refused.fixHint, mapLine].filter(Boolean).join(" ") : mapLine,
      });
    }
    if (result.status === "blocked_validation") {
      // A hard-block error (duplicate sheet, unreadable/unrecognized file, or broken geography).
      // Surface the first error's message.
      const firstError = result.validation.findings.find((f) => f.severity === "error");
      return NextResponse.json({
        success: false,
        code: "blocked_validation",
        reconciliation: result.reconciliation,
        data: result.preview,
        validation: result.validation,
        error: firstError ? `${firstError.title} — ${firstError.detail}` : "This upload is blocked.",
      });
    }
    // Several files of more than one month land as one batch per month, each named in the message.
    const batches = result.batches ?? null;
    const message = batches && batches.length > 1
      ? `Imported ${result.importedRows.toLocaleString("en-US")} rows: ${batches.map((b) => `${b.period} (${b.importedRows.toLocaleString("en-US")} rows from ${b.fileNames.length} ${b.fileNames.length === 1 ? "file" : "files"})`).join(", ")}.`
      : `Imported ${result.importedRows} rows for ${result.period}.`;
    return NextResponse.json({ success: true, batchId: result.batchId, period: result.period, importedRows: result.importedRows, reconciliation: result.reconciliation, validation: result.validation, batches, message });
  } catch (error) {
    if (isForbiddenError(error)) return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Forbidden.") }, { status: 403 });
    if (error instanceof SalesWorkflowError) return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: error.status });
    return NextResponse.json({ success: false, error: clientSafeErrorMessage(error, "Failed to import the sheet.") }, { status: 500 });
  } finally {
    // Delete the temp Storage objects once the import is persisted (or has failed) — the bucket only
    // ever holds in-flight uploads.
    await removeSalesUploadObjects(cleanupStoragePaths);
  }
}
