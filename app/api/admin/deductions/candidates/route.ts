import { NextResponse } from "next/server";

import { assertPermission } from "@/lib/auth/permissions";
import { resolveAccessContext, jsonError } from "@/lib/deductions/http.ts";
import { loadFieldDayEntries, type FieldDayEntry } from "@/lib/deductions/field-day-entries.ts";
import { assertDeductionsReadActor } from "@/lib/deductions/permissions.ts";
import { loadLiveLeaveBalanceCharges } from "@/lib/deductions/leave-balance-ledger.ts";
import { loadActivePushedLineIdByCandidate } from "@/lib/deductions/pushed-lines.ts";
import { listCandidatesForMonth } from "@/lib/deductions/service.ts";
import { deductionsCategories, type DeductionsCategory } from "@/lib/deductions/types.ts";
import { loadDeductionRowDisputes, type DeductionRowDispute } from "@/lib/dispute-center/row-disputes.ts";
import { logError } from "@/lib/observability/log";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const access = await resolveAccessContext(request);
    await assertPermission(access, "deductions", "read");
    // Every candidate for the month, for every employee — admin audience only. See the export route.
    assertDeductionsReadActor(access);

    const url = new URL(request.url);
    const monthKey = url.searchParams.get("monthKey");
    if (!monthKey) {
      throw new Error("Validation: monthKey query parameter is required (YYYY-MM).");
    }
    const categoryParam = url.searchParams.get("category");
    const category =
      categoryParam && (deductionsCategories as readonly string[]).includes(categoryParam)
        ? (categoryParam as DeductionsCategory)
        : undefined;

    // The workspace shows, per candidate, whether it is already PUSHED (released
    // to the employee's portal; payroll reads the decision, pushed or not) and — when it is — the active line
    // id needed to withdraw it. `pushedLineId` is null for a not-yet-pushed
    // candidate. Loaded once for the month and joined in memory.
    // Also joined: the deductions currently taken from annual leave, with the comment written for
    // the employee (owner, 2026-10-09). Null for a deduction paid from salary.
    const [candidates, pushedLineByCandidate, leaveBalanceCharges] = await Promise.all([
      listCandidatesForMonth({ monthKey, category, showDisplayNames: true }),
      loadActivePushedLineIdByCandidate(monthKey),
      loadLiveLeaveBalanceCharges(),
    ]);
    // Also joined: the employee's dispute on each deduction and what was answered (owner, 2026-12-09 —
    // "show that this day is disputed and the dispute is approved or rejected", on this same screen).
    // A failed read is SAID (`disputesUnavailable`), never left as rows that look undisputed, and it
    // does not take the list down with it: the deductions themselves were read.
    // Also joined: what was entered in Phoenix CRM on each FLAGGED day — the kind of day activity, whole
    // or half day, and the comment written on it (owner, 2026-12-09: "show me the type of the admin work
    // they entered and if their a comment also show me"). Started here so it runs beside the disputes
    // read; no flagged day on the tab means no read at all. A failed read is SAID
    // (`dayEntriesUnavailable`) — an entry that could not be read must never look like "no comment".
    const dayEntriesRead = loadFieldDayEntries(candidates).then(
      (entries) => ({ entries, failed: false as const }),
      (error: unknown) => {
        logError("deductions_field_day_entries_unreadable", { error, labels: { monthKey, route: "admin/deductions/candidates" } });
        return { entries: new Map<string, FieldDayEntry[]>(), failed: true as const };
      },
    );
    let rowDisputes = new Map<string, DeductionRowDispute[]>();
    let disputesUnavailable = false;
    try {
      rowDisputes = await loadDeductionRowDisputes(
        candidates.map((candidate) => ({
          category: candidate.category,
          dates: candidate.dates,
          decisionDecidedAt: candidate.decision?.decidedAt ?? null,
          decisionStatus: candidate.decision?.decisionStatus ?? null,
          employeeHrId: candidate.employeeHrId,
          hasActiveLine: pushedLineByCandidate.has(candidate.id),
          id: candidate.id,
          unit: candidate.unit,
        })),
      );
    } catch (error) {
      disputesUnavailable = true;
      logError("deductions_row_disputes_unreadable", { error, labels: { monthKey, route: "admin/deductions/candidates" } });
    }
    const dayEntries = await dayEntriesRead;
    const withPushState = candidates.map((candidate) => ({
      ...candidate,
      pushedLineId: pushedLineByCandidate.get(candidate.id) ?? null,
      leaveBalanceCharge: leaveBalanceCharges.get(candidate.id) ?? null,
      disputes: rowDisputes.get(candidate.id) ?? [],
      dayEntries: dayEntries.entries.get(candidate.id) ?? [],
    }));
    // tests/deduction-row-dispute-state.test.ts pins the rows and the disputes flag side by side — keep that line whole.
    return NextResponse.json({
      success: true,
      candidates: withPushState, disputesUnavailable,
      dayEntriesUnavailable: dayEntries.failed,
    });
  } catch (error) {
    return jsonError(error, "Failed to load deduction candidates.");
  }
}
