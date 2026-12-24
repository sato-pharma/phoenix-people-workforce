import type { ValidationReport } from "@/lib/sales/upload-validation";

/**
 * The one line on the Strict validation box. Its warnings never block an upload, but an unmapped
 * pharmacy or brick does, and that is counted beside the report, not in it. So "you can still import"
 * is said only when nothing unmapped is holding the file.
 */
export function validationHeadline(
  report: Pick<ValidationReport, "errorCount" | "warningCount">,
  unmapped: number,
): { text: string; tone: string } {
  const amber = "border-amber-200 bg-amber-50 text-amber-800";
  if (report.errorCount > 0) {
    return { text: `${report.errorCount} issue(s) block this upload — resolve below.`, tone: "border-rose-200 bg-rose-50 text-rose-700" };
  }
  if (unmapped > 0) {
    const noted = report.warningCount > 0 ? `${report.warningCount} warning(s) to review. ` : "";
    return { text: `${noted}Upload is blocked until the unmapped items above are mapped.`, tone: amber };
  }
  if (report.warningCount > 0) {
    return { text: `${report.warningCount} warning(s) — review, but you can still import.`, tone: amber };
  }
  return { text: "Strict validation passed — no warnings.", tone: "border-emerald-200 bg-emerald-50 text-emerald-700" };
}
